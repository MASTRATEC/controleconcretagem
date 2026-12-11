/* MASTRATEC · Controle de Concretagem — regras de gravação no Netlify Blobs.
   Cada documento é um blob em JSON ("concretagens/<id>", "obras/<id>", ...).
   Gravações concorrentes usam escrita condicional (etag), então duas pessoas
   lançando resultados na mesma série ao mesmo tempo não se sobrescrevem. */

const CAMINHO_OK = /^(config|clientes|obras|concretagens)\/[A-Za-z0-9_.:\-]{1,120}$/;
const IDX = '_indice/concretagens';
const VER = '_meta/versao';
const SER = '_meta/serie';
const INI = '_meta/iniciado';
const CLI = '_meta/cliente';
const CAMPOS_INDICE = { id: 1, serie: 1, data: 1, obraId: 1, aberta: 1 };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const ehObjeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Mescla como o update do Firestore: objetos se fundem; listas, null e valores substituem. */
export function mescla(base, patch) {
  const out = ehObjeto(base) ? structuredClone(base) : {};
  for (const k of Object.keys(patch || {})) {
    const v = patch[k];
    out[k] = ehObjeto(v) && ehObjeto(out[k]) ? mescla(out[k], v) : v;
  }
  return out;
}
const entrada = d => ({ serie: Number(d.serie) || null, data: String(d.data || ''), obraId: String(d.obraId || ''), aberta: d.aberta !== false });
function compara(a, op, b) {
  switch (op) {
    case '==': return a === b; case '!=': return a !== b;
    case '>': return a > b; case '>=': return a >= b; case '<': return a < b; case '<=': return a <= b;
    default: throw new Error('Operador não suportado: ' + op);
  }
}

export function nucleo(store, opts = {}) {
  const dadosIniciais = opts.dadosIniciais || {};

  async function lerJSON(k) { return (await store.get(k, { type: 'json' })) ?? null; }

  /** Lê, altera e grava com etag; repete se outra pessoa gravou no meio. fn devolve o novo valor (undefined = não grava). */
  async function atualizaCond(k, fn, tentativas = 12) {
    for (let i = 0; i < tentativas; i++) {
      const cur = await store.getWithMetadata(k, { type: 'json' });
      const novo = await fn(cur ? cur.data : null);
      if (novo === undefined) return cur ? cur.data : null;
      const r = cur ? await store.setJSON(k, novo, { onlyIfMatch: cur.etag }) : await store.setJSON(k, novo, { onlyIfNew: true });
      if (!r || r.modified !== false) return novo;
      await sleep(40 + Math.random() * 120 * (i + 1));
    }
    throw new Error('Muitas gravações ao mesmo tempo: tente de novo.');
  }
  const sobeVersao = () => atualizaCond(VER, v => ({ n: (Number(v && v.n) || 0) + 1 }));
  /** Próximo nº de cliente: contador único, nunca repete (nem se um cliente for apagado). */
  async function reservaCliente() {
    const r = await store.list({ prefix: 'clientes/' });
    const docs = await lerVarios((r.blobs || []).map(b => b.key));
    const maior = docs.reduce((m, d) => Math.max(m, Number(d.data.num) || 0), 0);
    const v = await atualizaCond(CLI, cur => ({ n: Math.max(Number(cur && cur.n) || 0, maior) + 1 }));
    return v.n;
  }
  /** Clientes cadastrados antes da numeração automática recebem nº na ordem de cadastro (ou alfabética). */
  async function numeraClientesAntigos(clientes) {
    const sem = clientes.filter(d => !(Number(d.data.num) > 0))
      .sort((a, b) => String(a.data.criadoEm || '').localeCompare(String(b.data.criadoEm || '')) || String(a.data.nome || '').localeCompare(String(b.data.nome || ''), 'pt-BR'));
    if (!sem.length) return false;
    // só um processo numera os antigos (evita pular números quando duas pessoas abrem o sistema ao mesmo tempo)
    const trava = await store.setJSON('_meta/numeracao-clientes', { em: new Date().toISOString() }, { onlyIfNew: true });
    if (trava && trava.modified === false) return false;
    for (const d of sem) {
      const k = 'clientes/' + d.id;
      const cur = await lerJSON(k); if (!cur || Number(cur.num) > 0) continue;
      const n = await reservaCliente();
      await atualizaCond(k, c => (c && !(Number(c.num) > 0) ? { ...c, num: n } : undefined));
    }
    await sobeVersao();
    return true;
  }
  const indice = async () => (await lerJSON(IDX)) || {};
  async function indexa(id, doc) {
    await atualizaCond(IDX, idx => {
      const novo = { ...(idx || {}) };
      if (doc) novo[id] = entrada(doc); else delete novo[id];
      return novo;
    });
  }
  async function lerVarios(caminhos) {
    const out = [];
    for (let i = 0; i < caminhos.length; i += 25) {
      const lote = await Promise.all(caminhos.slice(i, i + 25).map(async k => ({ k, d: await lerJSON(k) })));
      for (const x of lote) if (x.d) out.push({ id: x.k.split('/')[1], data: x.d });
    }
    return out;
  }
  async function listar(prefixo) {
    const r = await store.list({ prefix: prefixo + '/' });
    return lerVarios((r.blobs || []).map(b => b.key));
  }
  function valida(caminho, dados) {
    if (!CAMINHO_OK.test(String(caminho))) throw new Error('Caminho inválido: ' + caminho);
    if (dados !== undefined && !ehObjeto(dados)) throw new Error('Dados inválidos');
  }

  async function semente() {
    if (await store.get(INI)) return;
    for (const [caminho, doc] of Object.entries(dadosIniciais)) {
      if (caminho.startsWith('arquivos/') && doc && doc.arquivo) {
        await store.set(caminho, Uint8Array.from(Buffer.from(doc.base64, 'base64')), { onlyIfNew: true, metadata: { nome: String(doc.nome || ''), tipo: String(doc.tipo || 'application/octet-stream') } });
        continue;
      }
      const r = await store.setJSON(caminho, doc, { onlyIfNew: true });
      if ((!r || r.modified !== false) && caminho.startsWith('concretagens/')) await indexa(caminho.split('/')[1], doc);
    }
    await store.set(INI, new Date().toISOString(), { onlyIfNew: true });
  }

  const api = {
    async carregar({ desde }) {
      await semente();
      let [config, logo, clientes, obras, idx, ver] = await Promise.all([lerJSON('config/geral'), lerJSON('config/logo'), listar('clientes'), listar('obras'), indice(), lerJSON(VER)]);
      if (await numeraClientesAntigos(clientes)) { clientes = await listar('clientes'); ver = await lerJSON(VER); }
      const ids = Object.entries(idx).filter(([, e]) => e.aberta || (desde && e.data >= desde)).map(([id]) => 'concretagens/' + id);
      return { config, logo, clientes, obras, concretagens: await lerVarios(ids), ia: !!opts.chaveIA, versao: Number(ver && ver.n) || 0 };
    },
    async versao() { const v = await lerJSON(VER); return Number(v && v.n) || 0; },
    async get({ caminho }) { valida(caminho); const d = await lerJSON(caminho); return { exists: !!d, data: d }; },
    async set({ caminho, dados }) {
      valida(caminho, dados);
      if (caminho.startsWith('clientes/')) {
        const ant = await lerJSON(caminho);
        dados = { ...dados, num: ant && Number(ant.num) > 0 ? Number(ant.num) : await reservaCliente(), criadoEm: (ant && ant.criadoEm) || dados.criadoEm || new Date().toISOString() };
      }
      await store.setJSON(caminho, dados);
      if (caminho.startsWith('concretagens/')) await indexa(caminho.split('/')[1], dados);
      await sobeVersao();
      return { doc: dados };
    },
    async update({ caminho, dados }) {
      valida(caminho, dados);
      if (caminho.startsWith('clientes/') && dados) { dados = { ...dados }; delete dados.num; }
      const doc = await atualizaCond(caminho, cur => { if (!cur) throw new Error('Documento não encontrado: ' + caminho); return mescla(cur, dados); });
      if (caminho.startsWith('concretagens/')) await indexa(caminho.split('/')[1], doc);
      await sobeVersao();
      return { doc };
    },
    async delete({ caminho }) {
      valida(caminho);
      await store.delete(caminho);
      if (caminho.startsWith('concretagens/')) await indexa(caminho.split('/')[1], null);
      await sobeVersao();
      return { ok: true };
    },
    async consultar({ colecao, filtros = [], ordem = null, limite = 0 }) {
      if (!['config', 'clientes', 'obras', 'concretagens'].includes(colecao)) throw new Error('Coleção inválida');
      let docs;
      const fora = filtros.filter(f => colecao !== 'concretagens' || !CAMPOS_INDICE[f[0]]);
      if (colecao === 'concretagens') {
        let itens = Object.entries(await indice()).map(([id, e]) => ({ id, ...e }));
        for (const f of filtros) if (CAMPOS_INDICE[f[0]]) itens = itens.filter(x => compara(x[f[0]], f[1], f[2]));
        if (ordem && CAMPOS_INDICE[ordem[0]]) {
          const s = ordem[1] === 'desc' ? -1 : 1;
          itens.sort((a, b) => (a[ordem[0]] > b[ordem[0]] ? 1 : a[ordem[0]] < b[ordem[0]] ? -1 : 0) * s);
          if (limite && !fora.length) itens = itens.slice(0, limite);
        }
        docs = await lerVarios(itens.map(x => 'concretagens/' + x.id));
      } else docs = await listar(colecao);
      for (const f of fora) docs = docs.filter(d => compara(d.data[f[0]], f[1], f[2]));
      if (ordem && (colecao !== 'concretagens' || !CAMPOS_INDICE[ordem[0]])) { const s = ordem[1] === 'desc' ? -1 : 1; docs.sort((a, b) => (a.data[ordem[0]] > b.data[ordem[0]] ? 1 : a.data[ordem[0]] < b.data[ordem[0]] ? -1 : 0) * s); }
      return limite ? docs.slice(0, limite) : docs;
    },
    /** Reserva o próximo nº de série (nunca repete, mesmo com duas fichas salvas ao mesmo tempo). */
    async proximaSerie() {
      const maxIdx = Object.values(await indice()).reduce((m, e) => Math.max(m, e.serie || 0), 0);
      const v = await atualizaCond(SER, cur => ({ n: Math.max(Number(cur && cur.n) || 0, maxIdx) + 1 }));
      return v.n;
    },
    /** Reserva o próximo nº de relatório da obra. */
    async proximoCert({ obraId }) {
      valida('obras/' + obraId);
      const idx = await indice();
      const docs = await lerVarios(Object.entries(idx).filter(([, e]) => e.obraId === obraId).map(([id]) => 'concretagens/' + id));
      let usado = 0;
      for (const d of docs) for (const L of Object.values(d.data.laudos || {})) usado = Math.max(usado, Number(L && L.cert) || 0);
      let n;
      await atualizaCond('obras/' + obraId, o => {
        if (!o) throw new Error('Obra não encontrada');
        n = Math.max(Number(o.proxCert) || 1, usado + 1);
        return { ...o, proxCert: n + 1 };
      });
      await sobeVersao();
      return n;
    },
    async salvarArquivo({ nome, base64, tipo }) {
      if (!base64 || base64.length > 7_000_000) throw new Error('Arquivo vazio ou grande demais');
      const id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
      await store.set('arquivos/' + id, bytes, { metadata: { nome: String(nome || '').slice(0, 200), tipo: String(tipo || 'application/octet-stream') } });
      return { id };
    }
  };

  async function arquivo(id) {
    if (!/^[a-z0-9]{6,40}$/.test(String(id))) return null;
    const r = await store.getWithMetadata('arquivos/' + id, { type: 'arrayBuffer' });
    return r ? { bytes: r.data, tipo: (r.metadata && r.metadata.tipo) || 'application/octet-stream' } : null;
  }

  return { api, arquivo, semente };
}
