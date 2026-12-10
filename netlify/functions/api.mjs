// API do Controle de Concretagem: guarda fichas, clientes e obras no Netlify Blobs.
// Todas as rotas exigem o cabeçalho x-app-key igual à variável de ambiente APP_KEY.
import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual } from "node:crypto";

const ID = /^[a-z0-9]{4,40}$/i;
const MAX_ITEM = 1_000_000;
// tipo de cadastro -> prefixo da chave no Blobs e prefixo da "lápide" (registro de exclusão)
const KINDS = {
  fichas: { key: "ficha/", tomb: "tomb/" },
  clientes: { key: "cliente/", tomb: "tomb-clientes/" },
  obras: { key: "obra/", tomb: "tomb-obras/" },
};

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

    // Sincronização: devolve só o que mudou desde "since"; ids/cids/oids trazem tudo o que existe.
    if (path === "/api/fichas" && method === "GET") {
      const now = Date.now() - 5000;
      const { blobs } = await store.list();
      const etag = createHash("sha1").update(blobs.filter((b) => !b.key.startsWith("hist/")).map((b) => `${b.key}:${b.etag}`).sort().join("|")).digest("hex");
      if (req.headers.get("x-etag") === etag) return json({ unchanged: true });
      const since = Number(url.searchParams.get("since")) || 0;
      const read = async (kind) => {
        const pre = KINDS[kind].key;
        const keys = blobs.filter((b) => b.key.startsWith(pre)).map((b) => b.key);
        const all = await mapLimit(keys, 20, (k) => store.get(k, { type: "json" }).catch(() => null));
        return {
          ids: keys.map((k) => k.slice(pre.length)),
          items: all.filter((x) => x && typeof x === "object" && (x._srv || 0) > since),
        };
      };
      const [f, c, o] = await Promise.all([read("fichas"), read("clientes"), read("obras")]);
      const config = await store.get("config", { type: "json" }).catch(() => null);
      return json({
        now, etag, config,
        ids: f.ids, fichas: f.items,
        cids: c.ids, clientes: c.items,
        oids: o.ids, obras: o.items,
      });
    }

    // Histórico de cada ficha (quem criou, alterou, gerou PDF, excluiu...), guardado à parte da ficha.
    const h = /^\/api\/hist\/([^/]+)$/.exec(path);
    if (h) {
      const id = decodeURIComponent(h[1]);
      if (!ID.test(id)) return json({ error: "Identificador inválido." }, 400);
      const key = `hist/${id}`;
      if (method === "GET") return json({ hist: (await store.get(key, { type: "json" }))?.items || [] });
      if (method === "POST") {
        const b = await readBody(req);
        const a = String(b?.a || "").slice(0, 40), por = String(b?.por || "").slice(0, 60), nota = String(b?.nota || "").slice(0, 200);
        if (!a) return json({ error: "Dados inválidos." }, 400);
        const nowMs = Date.now(), ct = Number(b?.t);
        const t = ct && ct <= nowMs + 300000 && ct > nowMs - 30 * 864e5 ? ct : nowMs;
        for (let i = 0; i < 4; i++) {
          const cur = await store.getWithMetadata(key, { type: "json" });
          const items = Array.isArray(cur?.data?.items) ? cur.data.items : [];
          const last = items[items.length - 1];
          if (a === "alterou" && last && last.a === "alterou" && last.por === por && t - last.t < 30 * 60000 && t >= last.t) { last.t = t; last.n = (last.n || 1) + 1; }
          else items.push({ t, a, por, ...(nota ? { nota } : {}) });
          items.sort((x, y) => x.t - y.t);
          while (items.length > 300) items.shift();
          const res = await store.setJSON(key, { items }, cur?.etag ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
          if (!res || res.modified !== false) return json({ ok: true });
        }
        return json({ error: "Tente de novo." }, 409);
      }
    }

    const m = /^\/api\/(fichas|clientes|obras)\/([^/]+)$/.exec(path);
    if (m) {
      const kind = KINDS[m[1]];
      const id = decodeURIComponent(m[2]);
      if (!ID.test(id)) return json({ error: "Identificador inválido." }, 400);
      const key = kind.key + id;

      if (method === "GET") {
        const x = await store.get(key, { type: "json" });
        return x ? json({ item: x }) : json({ error: "Registro não encontrado." }, 404);
      }

      if (method === "PUT") {
        const b = await readBody(req);
        const item = b?.item ?? b?.ficha; // "ficha" mantém compatível com a versão anterior do app
        if (!item || typeof item !== "object" || Array.isArray(item)) return json({ error: "Dados inválidos." }, 400);
        if (await store.get(kind.tomb + id)) return json({ gone: true }, 410);
        const cur = await store.getWithMetadata(key, { type: "json" });
        const base = Number(b.base) || 0;
        if (cur && (cur.data?._srv || 0) !== base) return json({ conflict: true, item: cur.data, ficha: cur.data }, 409);
        const srv = Math.max(Date.now(), (cur?.data?._srv || 0) + 1);
        const out = { ...item, id, _srv: srv };
        // O app não guarda a imagem das assinaturas no celular; se ela vier sem imagem, mantém a que já está salva.
        for (const k of ["ass562", "ass572", "assFinal", "assFiscal", "assObra"]) {
          const a = out[k], c = cur?.data?.[k];
          if (a && typeof a === "object" && !a.img && c?.img && a.t === c.t) out[k] = { ...a, img: c.img };
        }
        if (JSON.stringify(out).length > MAX_ITEM) return json({ error: "Registro grande demais para salvar." }, 413);
        const res = await store.setJSON(key, out, cur?.etag ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
        if (res && res.modified === false) {
          const now = await store.get(key, { type: "json" });
          return json({ conflict: true, item: now, ficha: now }, 409);
        }
        return json({ ok: true, srv });
      }

      if (method === "DELETE") {
        await store.setJSON(kind.tomb + id, { at: Date.now() });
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
