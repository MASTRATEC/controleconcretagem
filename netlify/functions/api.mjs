// API do Controle de Concretagem: guarda as fichas no Netlify Blobs.
// Todas as rotas exigem o cabeçalho x-app-key igual à variável de ambiente APP_KEY.
import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual } from "node:crypto";

const ID = /^[a-z0-9]{4,40}$/i;
const MAX_FICHA = 1_000_000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const readBody = async (req) => {
  try { return await req.json(); } catch { return null; }
};

const sameKey = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  });
  await Promise.all(workers);
  return out;
}

const cleanNames = (list) =>
  [...new Set(list.map((s) => String(s ?? "").trim().slice(0, 60)).filter(Boolean))].slice(0, 50);

export default async (req) => {
  const appKey = String(globalThis.Netlify?.env?.get("APP_KEY") ?? process.env.APP_KEY ?? "").trim();
  if (!appKey) {
    return json({ error: "O código de acesso ainda não foi configurado. No Netlify, crie a variável de ambiente APP_KEY e publique o site de novo." }, 500);
  }
  if (!sameKey(req.headers.get("x-app-key") || "", appKey)) {
    return json({ error: "Código de acesso incorreto." }, 401);
  }

  const store = getStore({ name: "concretagem", consistency: "strong" });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = req.method;

  try {
    if (path === "/api/ping") return json({ ok: true });

    if (path === "/api/config") {
      if (method === "GET") return json((await store.get("config", { type: "json" })) || {});
      if (method === "PUT") {
        const b = await readBody(req);
        if (!Array.isArray(b?.responsaveis)) return json({ error: "Lista de responsáveis inválida." }, 400);
        const responsaveis = cleanNames(b.responsaveis);
        if (!responsaveis.length) return json({ error: "Mantenha pelo menos um responsável." }, 400);
        await store.setJSON("config", { responsaveis });
        return json({ ok: true, responsaveis });
      }
    }

    // Lista: devolve só o que mudou desde "since"; "ids" traz todas as fichas existentes.
    if (path === "/api/fichas" && method === "GET") {
      const now = Date.now() - 5000;
      const { blobs } = await store.list();
      const etag = createHash("sha1").update(blobs.map((b) => `${b.key}:${b.etag}`).sort().join("|")).digest("hex");
      if (req.headers.get("x-etag") === etag) return json({ unchanged: true });
      const since = Number(url.searchParams.get("since")) || 0;
      const keys = blobs.filter((b) => b.key.startsWith("ficha/")).map((b) => b.key);
      const all = await mapLimit(keys, 20, (k) => store.get(k, { type: "json" }).catch(() => null));
      const config = await store.get("config", { type: "json" }).catch(() => null);
      return json({
        now,
        etag,
        ids: keys.map((k) => k.slice(6)),
        fichas: all.filter((f) => f && typeof f === "object" && (f._srv || 0) > since),
        config,
      });
    }

    const m = /^\/api\/fichas\/([^/]+)$/.exec(path);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (!ID.test(id)) return json({ error: "Identificador inválido." }, 400);
      const key = `ficha/${id}`;

      if (method === "PUT") {
        const b = await readBody(req);
        const f = b?.ficha;
        if (!f || typeof f !== "object" || Array.isArray(f)) return json({ error: "Dados inválidos." }, 400);
        if (await store.get(`tomb/${id}`)) return json({ gone: true }, 410);
        const cur = await store.getWithMetadata(key, { type: "json" });
        const base = Number(b.base) || 0;
        if (cur && (cur.data?._srv || 0) !== base) return json({ conflict: true, ficha: cur.data }, 409);
        const srv = Math.max(Date.now(), (cur?.data?._srv || 0) + 1);
        const out = { ...f, id, _srv: srv };
        if (JSON.stringify(out).length > MAX_FICHA) return json({ error: "Ficha grande demais para salvar." }, 413);
        const res = await store.setJSON(key, out, cur?.etag ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
        if (res && res.modified === false) {
          const now = await store.get(key, { type: "json" });
          return json({ conflict: true, ficha: now }, 409);
        }
        return json({ ok: true, srv });
      }

      if (method === "DELETE") {
        await store.setJSON(`tomb/${id}`, { at: Date.now() });
        await store.delete(key);
        return json({ ok: true });
      }
    }

    return json({ error: "Rota não encontrada." }, 404);
  } catch (err) {
    console.error(err);
    return json({ error: "Erro no servidor ao acessar os dados. Tente de novo." }, 502);
  }
};

export const config = { path: "/api/*" };
