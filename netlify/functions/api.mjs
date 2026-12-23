// API do Controle de Concretagem: guarda fichas, clientes e obras no Netlify Blobs.
// Acesso por usuário e senha. O administrador (GIOVANI) vê tudo; cada funcionário vê só as próprias fichas.
// Variáveis no Netlify: APP_KEY (obrigatória: assina as sessões e é a senha do administrador enquanto
// ADMIN_SENHA não for criada), ADMIN_SENHA (senha do administrador), ADMIN_LOGIN (padrão GIOVANI) e
// ORS_KEY (chave gratuita de account.heigit.org: distância por estrada; sem ela o km é uma estimativa).
import { getStore } from "@netlify/blobs";
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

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

const U = (v) => String(v ?? "").trim().toLocaleUpperCase("pt-BR");
const env = (k) => String(globalThis.Netlify?.env?.get(k) ?? process.env[k] ?? "").trim();
const SESSAO_DIAS = 30;
const b64u = (v) => Buffer.from(v).toString("base64url");
const hmac = (secret, data) => b64u(createHmac("sha256", secret).update(data).digest());
const signTok = (p, secret) => { const body = b64u(JSON.stringify(p)); return `${body}.${hmac(secret, body)}`; };
function readTok(tok, secret) {
  const [body, sig] = String(tok || "").split(".");
  if (!body || !sig || !sameKey(sig, hmac(secret, body))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
const hashSenha = (senha, salt) => scryptSync(U(senha), salt, 32).toString("hex");
const LOGIN_OK = /^[A-Z0-9._-]{2,30}$/;
function adminInfo(appKey) {
  const senha = env("ADMIN_SENHA") || appKey;
  return { login: U(env("ADMIN_LOGIN") || "GIOVANI"), nome: U(env("ADMIN_LOGIN") || "GIOVANI"), senha, padrao: !env("ADMIN_SENHA"),
    ver: createHash("sha1").update(U(senha)).digest("hex").slice(0, 12) };
}
const loadUsers = async (store) => { const d = await store.get("usuarios", { type: "json" }).catch(() => null); return Array.isArray(d?.items) ? d.items : []; };
async function updateUsers(store, fn) {
  for (let i = 0; i < 4; i++) {
    const cur = await store.getWithMetadata("usuarios", { type: "json" });
    const items = Array.isArray(cur?.data?.items) ? cur.data.items : [];
    const r = fn(items);
    if (r?.error) return r;
    const res = await store.setJSON("usuarios", { items }, cur?.etag ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (!res || res.modified !== false) return { ok: true };
  }
  return { error: "Tente de novo." };
}
const pubUser = (u) => ({ login: u.login, nome: u.nome, perfil: u.perfil === "admin" ? "admin" : "funcionario", ativo: u.ativo !== false });

const cleanNames = (list) =>
  [...new Set(list.map((s) => String(s ?? "").trim().slice(0, 60)).filter(Boolean))].slice(0, 50);

// Escritório: Rua Dona Marieta França 11-78, Bauru-SP. Coordenada aproximada da rua até o administrador marcar o ponto exato.
const SEDE = { lat: -22.309783, lng: -49.0927331, exata: false };
const coord = (o) => {
  const lat = Number(o?.lat), lng = Number(o?.lng);
  return o && o.lat != null && o.lng != null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
};
function retaKm(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const km1 = (x) => Math.round(x * 10) / 10;
// Distância de ida e de volta por estrada; se o serviço de rotas falhar, estima pela linha reta + 30%.
async function rota(sede, obra) {
  const chave = env("ORS_KEY");
  let motivo = chave ? "falha" : "semchave";
  if (chave) {
    const pt = (c) => [c.lng, c.lat];
    // Primeiro aceita obra a até 2 km da via mapeada; se o serviço recusar esse raio, usa o padrão dele.
    for (const extra of [{ radiuses: [2000, 2000, 2000] }, {}]) try {
      const r = await fetch("https://api.heigit.org/openrouteservice/v2/directions/driving-car/json", {
        method: "POST", signal: AbortSignal.timeout(4000),
        headers: { authorization: chave, "content-type": "application/json" },
        body: JSON.stringify({ coordinates: [pt(sede), pt(obra), pt(sede)], ...extra, instructions: false, geometry: false }),
      });
      if (r.ok) {
        const g = (await r.json())?.routes?.[0]?.segments;
        // Trecho de tamanho zero vem sem "distance".
        if (Array.isArray(g) && g.length === 2) return { ida: km1((g[0].distance || 0) / 1000), volta: km1((g[1].distance || 0) / 1000), est: false };
      } else { console.error("rota", r.status, (await r.text()).slice(0, 300)); if (r.status === 401 || r.status === 403) { motivo = "chave"; break; } }
    } catch (e) { console.error("rota", e?.message); break; }
  }
  const d = km1(retaKm(sede, obra) * 1.3);
  return { ida: d, volta: d, est: true, motivo };
}

export default async (req) => {
  const appKey = String(globalThis.Netlify?.env?.get("APP_KEY") ?? process.env.APP_KEY ?? "").trim();
  if (!appKey) {
    return json({ error: "O código de acesso ainda não foi configurado. No Netlify, crie a variável de ambiente APP_KEY e publique o site de novo." }, 500);
  }
  const store = getStore({ name: "concretagem", consistency: "strong" });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = req.method;
  const secret = appKey + "|sessao";
  const adm = adminInfo(appKey);

  try {
    // ---- login (única rota sem sessão)
    if (path === "/api/login" && method === "POST") {
      const b = await readBody(req);
      const login = U(b?.login), senha = String(b?.senha ?? "");
      let user = null, ver = "";
      if (login === adm.login && sameKey(U(senha), U(adm.senha))) { user = { login: adm.login, nome: adm.nome, perfil: "admin", padrao: adm.padrao }; ver = adm.ver; }
      else {
        const u = (await loadUsers(store)).find((x) => x.login === login && x.ativo !== false);
        if (u && sameKey(hashSenha(senha, u.salt), u.hash)) { user = pubUser(u); ver = String(u.ver || 1); }
      }
      if (!user) { await new Promise((r) => setTimeout(r, 500)); return json({ error: "Usuário ou senha incorretos." }, 401); }
      const token = signTok({ l: user.login, v: ver, exp: Date.now() + SESSAO_DIAS * 864e5 }, secret);
      return json({ ok: true, token, user });
    }

    // ---- sessão
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const sp = readTok(tok, secret);
    let me = null;
    if (sp && sp.l === adm.login) { if (sp.v === adm.ver) me = { login: adm.login, nome: adm.nome, perfil: "admin", padrao: adm.padrao }; }
    else if (sp) { const u = (await loadUsers(store)).find((x) => x.login === sp.l); if (u && u.ativo !== false && String(u.ver || 1) === sp.v) me = pubUser(u); }
    if (!me) return json({ error: "Entre com seu usuário e senha." }, 401);
    const isAdm = me.perfil === "admin";
    const owns = (f) => isAdm || U(f?.resp) === me.nome;

    if (path === "/api/ping" || path === "/api/me") return json({ ok: true, user: me });

    // ---- usuários (só administrador)
    if (path === "/api/usuarios" && method === "GET") {
      if (!isAdm) return json({ error: "Só o administrador gerencia usuários." }, 403);
      return json({ admin: { login: adm.login, nome: adm.nome, padrao: adm.padrao }, usuarios: (await loadUsers(store)).map(pubUser) });
    }
    const um = /^\/api\/usuarios\/([^/]+)$/.exec(path);
    if (um) {
      if (!isAdm) return json({ error: "Só o administrador gerencia usuários." }, 403);
      const login = U(decodeURIComponent(um[1]));
      if (login === adm.login) return json({ error: "Esse login é do administrador; a senha dele fica no Netlify (ADMIN_SENHA)." }, 400);
      if (!LOGIN_OK.test(login)) return json({ error: "Login inválido. Use letras, números, ponto, hífen ou sublinhado." }, 400);
      if (method === "PUT") {
        const b = await readBody(req) || {};
        const nome = U(b.nome).slice(0, 60), perfil = b.perfil === "admin" ? "admin" : "funcionario", senha = String(b.senha ?? "");
        if (senha && senha.length < 4) return json({ error: "A senha precisa ter pelo menos 4 caracteres." }, 400);
        const r = await updateUsers(store, (items) => {
          let u = items.find((x) => x.login === login);
          if (!u) { if (!senha) return { error: "Informe a senha do novo usuário." }; if (!nome) return { error: "Informe o nome do responsável." }; u = { login, ver: 0 }; items.push(u); }
          if (nome) u.nome = nome;
          u.perfil = perfil;
          if (typeof b.ativo === "boolean") { if (u.ativo !== b.ativo) u.ver = (u.ver || 1) + 1; u.ativo = b.ativo; }
          if (senha) { u.salt = randomBytes(16).toString("hex"); u.hash = hashSenha(senha, u.salt); u.ver = (u.ver || 0) + 1; }
        });
        return r.error ? json({ error: r.error }, 400) : json({ ok: true });
      }
      if (method === "DELETE") { const r = await updateUsers(store, (items) => { const i = items.findIndex((x) => x.login === login); if (i >= 0) items.splice(i, 1); }); return r.error ? json(r, 409) : json({ ok: true }); }
    }

    // O valor cobrado por km só vai para o administrador.
    const pubCfg = (c) => { const d = { sede: SEDE, valorKm: 0, idaVolta: true, ...(c?.desloc || {}) }; if (!isAdm) delete d.valorKm; return { ...(c || {}), desloc: d }; };

    // ---- distância do escritório até a obra
    if (path === "/api/rota" && method === "POST") {
      const obra = coord(await readBody(req));
      if (!obra) return json({ error: "Localização inválida." }, 400);
      const { sede, idaVolta } = pubCfg(await store.get("config", { type: "json" })).desloc;
      const r = await rota(sede, obra);
      return json({ ok: true, ...r, idaVolta, km: km1(r.ida + (idaVolta ? r.volta : 0)) });
    }

    if (path === "/api/config") {
      if (method === "GET") return json(pubCfg(await store.get("config", { type: "json" })));
      if (method === "PUT") {
        if (!isAdm) return json({ error: "Só o administrador altera as configurações." }, 403);
        const b = (await readBody(req)) || {}, novo = {};
        if (b.responsaveis !== undefined) {
          if (!Array.isArray(b.responsaveis)) return json({ error: "Lista de responsáveis inválida." }, 400);
          novo.responsaveis = cleanNames(b.responsaveis);
          if (!novo.responsaveis.length) return json({ error: "Mantenha pelo menos um responsável." }, 400);
        }
        if (b.desloc !== undefined) {
          const c = coord(b.desloc?.sede), v = Number(b.desloc?.valorKm);
          if (!c) return json({ error: "Ponto do escritório inválido." }, 400);
          if (!Number.isFinite(v) || v < 0 || v > 1000) return json({ error: "Valor por km inválido." }, 400);
          novo.desloc = { sede: { ...c, exata: b.desloc.sede.exata === true }, valorKm: v, idaVolta: b.desloc.idaVolta !== false };
        }
        if (!Object.keys(novo).length) return json({ error: "Nada para salvar." }, 400);
        // Junta com o que já existe, para uma configuração não apagar a outra.
        for (let i = 0; i < 4; i++) {
          const cur = await store.getWithMetadata("config", { type: "json" });
          const cfg = { ...(cur?.data || {}), ...novo };
          const res = await store.setJSON("config", cfg, cur?.etag ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
          if (!res || res.modified !== false) return json({ ok: true, ...pubCfg(cfg) });
        }
        return json({ error: "Tente de novo." }, 409);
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
        if (kind === "fichas" && !isAdm) {
          const mine = all.filter((x) => x && typeof x === "object" && owns(x));
          return { ids: mine.map((x) => x.id), items: mine.filter((x) => (x._srv || 0) > since) };
        }
        return {
          ids: keys.map((k) => k.slice(pre.length)),
          items: all.filter((x) => x && typeof x === "object" && (x._srv || 0) > since),
        };
      };
      const [f, c, o] = await Promise.all([read("fichas"), read("clientes"), read("obras")]);
      const config = await store.get("config", { type: "json" }).catch(() => null);
      return json({
        now, etag, config: pubCfg(config),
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
      if (!isAdm) { const f = await store.get(`ficha/${id}`, { type: "json" }).catch(() => null); if (f && !owns(f)) return json({ error: "Sem permissão para esta ficha." }, 403); }
      if (method === "GET") return json({ hist: (await store.get(key, { type: "json" }))?.items || [] });
      if (method === "POST") {
        const b = await readBody(req);
        const a = String(b?.a || "").slice(0, 40), por = me.nome, nota = String(b?.nota || "").slice(0, 200);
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

      const isFicha = m[1] === "fichas";
      if (method === "GET") {
        const x = await store.get(key, { type: "json" });
        if (x && isFicha && !owns(x)) return json({ error: "Sem permissão para esta ficha." }, 403);
        return x ? json({ item: x }) : json({ error: "Registro não encontrado." }, 404);
      }

      if (method === "PUT") {
        const b = await readBody(req);
        const item = b?.item ?? b?.ficha; // "ficha" mantém compatível com a versão anterior do app
        if (!item || typeof item !== "object" || Array.isArray(item)) return json({ error: "Dados inválidos." }, 400);
        if (await store.get(kind.tomb + id)) return json({ gone: true }, 410);
        const cur = await store.getWithMetadata(key, { type: "json" });
        if (isFicha && cur?.data && !owns(cur.data)) return json({ error: "Sem permissão para alterar esta ficha." }, 403);
        if (isFicha && !isAdm) { item.resp = me.nome; if (!cur) item.criadoPor = me.nome; }
        item.updBy = me.nome;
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
        if (!isAdm) return json({ error: "Só o administrador exclui definitivamente." }, 403);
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
