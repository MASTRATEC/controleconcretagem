/* MASTRATEC · Controle de Concretagem — interface (versão Netlify). Dados em /api (Netlify Functions + Blobs); IA opcional em /api/ia. */
{
  'use strict';
  const C = Calc;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const rid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const uid = () => Math.random().toString(36).slice(2, 8);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const brl = v => (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const nowISO = () => new Date().toISOString();
  const VIEWS = ['inicio', 'fichas', 'ficha', 'rupturas', 'laudos', 'relatorios', 'cobranca', 'cadastros', 'config'];

  const S = {
    db: null, codigo: '', me: null, isAdmin: true, canWrite: true, iaOk: false, versao: 0, bloqueado: true,
    cfg: C.cfgFrom({}), cfgDraft: null, logo: null, logoPadrao: null,
    clientes: new Map(), obras: new Map(), open: new Map(), recent: new Map(), hist: new Map(),
    loaded: { conc: false, cad: false }, err: '', view: 'inicio', pending: false,
    draft: null, draftId: null, dirty: false, ai: { files: [], busy: false, ctl: null, msg: '', duvidas: [], flags: new Set(), obraTxt: '', interessado: '' }, aiTypes: 'image/*',
    rupDate: C.hoje(), laudoSel: null, laudoFiltro: 'pendentes', laudoObra: '', laudoObs: {},
    cob: null, fq: '', ff: 'abertas'
  };

  // ---------- utilidades de interface ----------
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200); }
  function modal(html) { $('#mbox').innerHTML = html; $('#modal').classList.add('on'); const f = $('#mbox input,#mbox select,#mbox textarea'); if (f) f.focus(); return $('#mbox'); }
  let askRes = null;
  function fecharModal() { $('#modal').classList.remove('on'); $('#mbox').innerHTML = ''; $('#mbox').onclick = null; if (askRes) { const r = askRes; askRes = null; r(false); } }
  function ask(titulo, msg, ok = 'Confirmar', perigo = false) {
    if (askRes) { const r = askRes; askRes = null; r(false); }
    return new Promise(res => {
      const b = modal(`<h2>${esc(titulo)}</h2><p>${esc(msg)}</p><div class="row"><span class="sp"></span><button class="btn" data-m="n">Cancelar</button><button class="btn ${perigo ? 'dan' : 'pri'}" data-m="s">${esc(ok)}</button></div>`);
      askRes = res;
      b.querySelector('[data-m="s"]').focus();
      b.onclick = e => { const m = e.target.closest('[data-m]'); if (!m) return; askRes = null; fecharModal(); res(m.dataset.m === 's'); };
    });
  }
  function erroDb(e) {
    const c = e && e.code;
    if (c === 'servidor' || c === 'codigo' || c === 'semcodigo') return e.message;
    return { invalid_argument: 'Sem permissão para gravar ou dado inválido.', quota_exceeded: 'Limite de armazenamento do banco atingido.', resource_exhausted: 'Muitas operações seguidas: tente de novo em instantes.', unavailable: 'Sem conexão com o banco de dados: tente de novo.', revoked: 'Seu acesso a este sistema foi retirado.' }[c] || ('Não foi possível gravar' + (e && e.message ? ': ' + e.message : '.'));
  }
  async function grava(p, ok) { try { await p; if (ok) toast(ok); return true; } catch (e) { toast(erroDb(e)); return false; } }
  const getP = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
  function setP(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) { const k = ks[i]; if (a[k] == null) a[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[k]; } a[ks[ks.length - 1]] = v; }
  const nomeArq = s => String(s).normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim();
  const LIBS = {
    jspdf: ['/vendor/jspdf.umd.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'],
    autotable: ['/vendor/jspdf.plugin.autotable.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'],
    xlsx: ['/vendor/xlsx.full.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'],
    qrcode: ['/vendor/qrcode.js', 'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js']
  };
  const libP = {};
  function loadOne(url) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = url; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
  function lib(n) { if (!libP[n]) libP[n] = (async () => { for (const u of LIBS[n]) { try { await loadOne(u); return; } catch (e) { /* tenta o próximo */ } } libP[n] = null; throw new Error('Não foi possível carregar a biblioteca ' + n); })(); return libP[n]; }
  async function jsPDFReady() { await lib('jspdf'); await lib('autotable'); return window.jspdf.jsPDF; }
  async function salvarArquivo(nome, data) {
    const tipo = /\.pdf$/i.test(nome) ? 'application/pdf' : /\.xlsx$/i.test(nome) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/octet-stream';
    const blob = data instanceof Blob ? data : new Blob([data], { type: tipo });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  const paraBase64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
  /** Reduz a foto (lado maior ≤ max px) e devolve JPEG. */
  async function reduzFoto(file, max) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * r); cv.height = Math.round(img.naturalHeight * r);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      return await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.85));
    } finally { URL.revokeObjectURL(url); }
  }
  const fotoCache = new Map();
  async function mostraFotos() {
    for (const img of $$('img[data-foto]')) {
      const id = img.dataset.foto;
      if (!fotoCache.has(id)) fotoCache.set(id, fetch('/api/arquivo?id=' + encodeURIComponent(id), { headers: { 'x-codigo': S.codigo } }).then(r => r.ok ? r.blob() : null).then(b => b ? URL.createObjectURL(b) : '').catch(() => ''));
      const u = await fotoCache.get(id); if (u) { img.src = u; const a = img.closest('a'); if (a) a.href = u; }
    }
  }

  // ---------- servidor (Netlify) ----------
  const LS = { get: k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento local */ } }, del: k => { try { localStorage.removeItem(k); } catch (e) { /* idem */ } } };
  async function API(fn, args) {
    let r, j;
    try { r = await fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fn, codigo: S.codigo, args: args || {} }) }); }
    catch (e) { throw { code: 'unavailable', message: 'Sem conexão com o servidor.' }; }
    try { j = await r.json(); } catch (e) { throw { code: 'unavailable', message: 'Resposta inválida do servidor (' + r.status + ').' }; }
    if (j.erro === 'CODIGO_INVALIDO') { bloqueia('Código de acesso inválido.'); throw { code: 'codigo', message: 'Código de acesso inválido.' }; }
    if (j.erro === 'CODIGO_NAO_DEFINIDO') throw { code: 'semcodigo', message: 'O código de acesso ainda não foi definido no Netlify (variável CODIGO_ACESSO).' };
    if (!r.ok || j.erro) throw { code: 'servidor', message: j.erro || ('Erro ' + r.status) };
    return j.r;
  }
  function aplicaLocal(caminho, doc) {
    const [col, id] = caminho.split('/');
    if (col === 'concretagens') { if (doc) S.recent.set(id, { ...doc, id }); else { S.recent.delete(id); S.open.delete(id); S.hist.delete(id); } }
    else if (col === 'clientes') { if (doc) S.clientes.set(id, { ...doc, id }); else S.clientes.delete(id); }
    else if (col === 'obras') { if (doc) S.obras.set(id, { ...doc, id }); else S.obras.delete(id); }
    else if (caminho === 'config/geral') S.cfg = C.cfgFrom(doc || {});
    else if (caminho === 'config/logo') S.logo = doc || null;
  }
  let recargaT;
  function agendaRecarga() { clearTimeout(recargaT); recargaT = setTimeout(() => carregarTudo().catch(() => { }), 8000); }
  const escrita = (fn, caminho, dados) => API(fn, { caminho, dados }).then(r => { aplicaLocal(caminho, fn === 'delete' ? null : r.doc); agendaRecarga(); onData(); });
  const DB = {
    doc: caminho => ({
      get: async () => { const r = await API('get', { caminho }); return { exists: !!r.exists, id: caminho.split('/')[1], data: () => r.data }; },
      set: dados => escrita('set', caminho, dados),
      update: dados => escrita('update', caminho, dados),
      delete: () => escrita('delete', caminho)
    }),
    collection: colecao => {
      const q = { colecao, filtros: [], ordem: null, limite: 0 };
      const b = {
        where(f, op, v) { q.filtros.push([f, op, v]); return b; },
        orderBy(f, d) { q.ordem = [f, d || 'asc']; return b; },
        limit(n) { q.limite = n; return b; },
        get: async () => { const docs = await API('consultar', q); return { empty: !docs.length, size: docs.length, docs: docs.map(d => ({ id: d.id, data: () => d.data })) }; }
      };
      return b;
    }
  };
  async function carregarTudo() {
    const r = await API('carregar', { desde: C.addDays(C.hoje(), -120) });
    S.cfg = C.cfgFrom(r.config || {}); S.logo = r.logo || null;
    S.clientes = new Map(r.clientes.map(d => [d.id, { ...d.data, id: d.id }]));
    S.obras = new Map(r.obras.map(d => [d.id, { ...d.data, id: d.id }]));
    S.recent = new Map(r.concretagens.map(d => [d.id, { ...d.data, id: d.id }]));
    S.open = new Map();
    S.iaOk = !!r.ia; S.versao = r.versao; S.loaded.conc = true; S.loaded.cad = true; S.err = '';
    if (S.view !== 'config') S.cfgDraft = null;
    onData();
  }
  function bloqueia(msg) { S.bloqueado = true; S.codigo = ''; LS.del('mt_codigo'); S.msgAcesso = msg || ''; $('#nav').hidden = true; render(true); }

  // ---------- dados ----------
  const concs = () => [...new Map([...S.hist, ...S.recent, ...S.open]).values()];
  const getC = id => S.open.get(id) || S.recent.get(id) || S.hist.get(id) || (S.rel && S.rel.mapa && S.rel.mapa.get(id)) || null;
  const obraDe = c => (c && S.obras.get(c.obraId)) || null;
  const clienteDe = c => { const o = obraDe(c); return (o && S.clientes.get(o.clienteId)) || null; };
  const nomeObra = c => { const o = obraDe(c); return o ? o.nome : '(obra não cadastrada)'; };
  const certStr = (obra, n) => (obra && obra.codigo ? obra.codigo + '.' : '') + C.pad(n, 3);
  const serieStr = c => C.pad(c.serie || 0, 4);
  const dec = () => Math.max(0, Math.min(2, C.num(S.cfg.ensaio.dec) ?? 1));
  const logo = () => (S.logo && S.logo.dataUrl) ? S.logo : S.logoPadrao;
  async function carregaLogoPadrao() {
    try {
      const b = await (await fetch('logo.png')).blob();
      const dataUrl = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
      const img = new Image(); img.src = dataUrl; await img.decode();
      S.logoPadrao = { dataUrl, w: img.naturalWidth, h: img.naturalHeight, fmt: 'PNG' };
    } catch (e) { S.logoPadrao = null; }
  }

  function laudosLista() {
    const out = [];
    for (const c of concs()) for (const idade of C.idadesDe(c)) {
      const av = C.avaliar(c, idade, S.cfg);
      const L = c.laudos && c.laudos[String(idade)];
      const status = L ? (C.assinatura(c, idade) !== L.sig ? 'alterado' : 'emitido') : (av.completo ? 'pronto' : 'aguardando');
      const prev = (c.cps || []).find(x => x.idade === idade);
      out.push({ c, idade, av, L, status, prev: prev ? prev.prev : '' });
    }
    const ord = { alterado: 0, pronto: 1, aguardando: 2, emitido: 3 };
    return out.sort((a, b) => (ord[a.status] - ord[b.status]) || (a.status === 'emitido' ? String(b.L.em).localeCompare(String(a.L.em)) : String(a.prev).localeCompare(String(b.prev))) || (a.c.serie - b.c.serie));
  }

  // ---------- render ----------
  function onData() { render(false); }
  function render(force) {
    const main = $('#main');
    if (!force) {
      if (S.view === 'ficha' || S.view === 'config') { navCounts(); return; }
      const ae = document.activeElement;
      if (ae && main.contains(ae) && ae.matches('input,textarea,select')) { S.pending = true; navCounts(); return; }
    }
    S.pending = false;
    const ae = document.activeElement, fid = ae && main.contains(ae) ? ae.id : '';
    const st = window.scrollY;
    $$('#nav a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + (S.view === 'ficha' ? 'fichas' : S.view) ? 'page' : 'false'));
    menuVisivel();
    $('#banner').textContent = S.err || (S.canWrite === false ? 'Você tem acesso somente de leitura: peça ao responsável para dar acesso de editor.' : '');
    let html;
    if (S.bloqueado) { main.innerHTML = telaAcesso(); const f = S.convite ? $('#ac-nome') : $('#ac-codigo'); if (f) f.focus(); return; }
    try { html = V[S.view](); } catch (e) { console.error(e); html = `<div class="empty">Erro ao montar a tela: ${esc(e.message)}</div>`; }
    main.innerHTML = html;
    navCounts();
    if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); } }
    if (force !== 'top') window.scrollTo(0, st); else window.scrollTo(0, 0);
    if (S.view === 'ficha') { refreshFicha(); mostraFotos(); }
    if (S.view === 'config') desenhaQR();
  }
  function telaAcesso() {
    return `<div style="max-width:440px;margin:8vh auto 0" class="card"><h1 style="font-size:26px">Controle de concretagem</h1><p class="muted">Digite o código de acesso da equipe MASTRATEC. Ele fica guardado neste aparelho.</p>
      ${S.convite ? '<p class="sit-ok" style="font-weight:600">Convite recebido: o código já está preenchido. Digite seu nome e toque em Entrar.</p>' : ''}
      <form id="facesso"><label class="f"><span>Código de acesso</span><input id="ac-codigo" type="password" autocomplete="current-password" value="${esc(S.convite || '')}" required></label>
      <div class="gap" style="height:10px"></div><label class="f"><span>Seu nome (aparece no registro dos lançamentos)</span><input id="ac-nome" value="${esc(S.nomeTmp ?? LS.get('mt_nome'))}" autocomplete="name"></label>
      ${S.msgAcesso ? `<p class="sit-bad">${esc(S.msgAcesso)}</p>` : ''}<div class="gap" style="height:12px"></div><button class="btn pri" style="width:100%">Entrar</button></form>
      ${instalado() ? '' : `<p class="small muted" style="margin-top:14px">Dica: depois de entrar, instale o app neste aparelho para abrir direto pelo ícone. ${ehIOS() ? 'No iPhone: botão Compartilhar do Safari → “Adicionar à Tela de Início”.' : 'No Android: menu ⋮ do Chrome → “Instalar app”.'}</p>`}</div>`;
  }
  // ---------- instalação (app na tela inicial) e acesso da equipe ----------
  let promptInstalar = null;
  const instalado = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } };
  const ehIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptInstalar = e; const b = $('#instalar'); if (b) b.hidden = false; if (S.view === 'config' && !S.bloqueado) render(true); });
  window.addEventListener('appinstalled', () => { promptInstalar = null; const b = $('#instalar'); if (b) b.hidden = true; toast('App instalado: procure o ícone MASTRATEC na tela inicial.'); });
  async function instalar() {
    if (!promptInstalar) { toast(ehIOS() ? 'No iPhone: toque em Compartilhar no Safari e depois em “Adicionar à Tela de Início”.' : 'Use o menu do navegador: “Instalar app” ou “Adicionar à tela inicial”.'); return; }
    promptInstalar.prompt();
    try { await promptInstalar.userChoice; } catch (e) { /* ignorado */ }
    promptInstalar = null; const b = $('#instalar'); if (b) b.hidden = true;
  }
  const linkAcesso = () => location.origin + '/' + (S.qrComCodigo && S.codigo ? '#entrar=' + encodeURIComponent(S.codigo) : '');
  function cardAcesso() {
    return `<div class="card"><h2>Acesso da equipe</h2>
      <div class="row" style="align-items:flex-start;gap:20px">
        <div class="qrbox" id="qr-acesso" aria-label="QR code do endereço do sistema"></div>
        <div style="flex:1 1 300px">
          <div class="f"><span>Endereço do sistema</span><b id="link-acesso" style="font-size:16px;word-break:break-all;color:var(--ink)"></b></div>
          <label class="chk" style="margin-top:10px"><input type="checkbox" id="qr-codigo" ${S.qrComCodigo ? 'checked' : ''}> Incluir o código de acesso no link e no QR code (quem receber só digita o nome)</label>
          ${S.qrComCodigo ? '<p class="small sit-warn" style="margin:4px 0 0">Com o código embutido, qualquer pessoa com o link entra. Envie só para a equipe e não cole esse QR em lugar público.</p>' : ''}
          <div class="row" style="margin-top:12px"><button class="btn sm" data-a="copiar-link">Copiar link</button><a class="btn sm" id="wa-acesso" target="_blank" rel="noopener">Enviar pelo WhatsApp</a><button class="btn sm" data-a="baixar-qr">Baixar QR code (PNG)</button></div>
          <h3 style="margin-top:16px">Instalar como app</h3>
          ${instalado() ? '<p class="small sit-ok">Este aparelho já está usando o app instalado.</p>' : promptInstalar ? '<p><button class="btn pri sm" data-a="instalar">Instalar neste aparelho</button></p>' : ''}
          <ul class="small" style="margin:6px 0 0;padding-left:18px;line-height:1.7">
            <li><b>Android</b> (Chrome): abra o endereço, menu ⋮ → “Instalar app” (ou “Adicionar à tela inicial”).</li>
            <li><b>iPhone</b> (Safari): abra o endereço, botão Compartilhar → “Adicionar à Tela de Início”.</li>
            <li><b>Computador</b> (Chrome ou Edge): ícone de instalar na barra de endereço, ou menu → “Instalar MASTRATEC”.</li>
          </ul>
          <p class="small muted" style="margin-top:6px">O app instalado abre em tela cheia, com o ícone MASTRATEC, e já entra com o código guardado no aparelho. Segurando o ícone no Android aparecem atalhos para Rupturas de hoje, Fichas e Laudos.</p>
        </div></div></div>`;
  }
  async function desenhaQR() {
    const box = $('#qr-acesso'); if (!box) return;
    const link = linkAcesso();
    const lk = $('#link-acesso'); if (lk) lk.textContent = link;
    const wa = $('#wa-acesso'); if (wa) wa.href = 'https://wa.me/?text=' + encodeURIComponent('Sistema de concretagem MASTRATEC: ' + link + (S.qrComCodigo ? '\nAbra o link, digite seu nome e toque em Entrar.' : '\nO código de acesso é passado pelo responsável.'));
    try { await lib('qrcode'); const q = window.qrcode(0, 'M'); q.addData(link); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 6, margin: 12, scalable: true, alt: 'QR code: ' + link }); }
    catch (e) { box.innerHTML = '<span class="small muted">QR code indisponível.</span>'; }
  }
  async function baixarQR() {
    await lib('qrcode');
    const link = linkAcesso(), q = window.qrcode(0, 'M'); q.addData(link); q.make();
    const n = q.getModuleCount(), cel = 16, m = 4 * cel, W = n * cel + 2 * m, H = W + 130;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(m + c * cel, m + r * cel, cel, cel);
    g.textAlign = 'center'; g.fillStyle = '#04203a'; g.font = 'bold 36px Archivo, Arial, sans-serif'; g.fillText('MASTRATEC · Concretagem', W / 2, W + 30);
    g.fillStyle = '#333'; g.font = '26px Archivo, Arial, sans-serif'; g.fillText(location.host, W / 2, W + 72);
    g.font = '22px Archivo, Arial, sans-serif'; g.fillText(S.qrComCodigo ? 'Aponte a câmera, digite seu nome e entre' : 'Aponte a câmera do celular para abrir', W / 2, W + 108);
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
    await salvarArquivo('QR code acesso MASTRATEC' + (S.qrComCodigo ? ' com codigo' : '') + '.png', blob);
  }
  /** Menu: visível sempre que a pessoa está dentro do sistema (inclusive ao reabrir o app com o código guardado).
      No celular vira um botão “Menu” que abre a lista de páginas. */
  const NOMES_VIEW = { inicio: 'Início', fichas: 'Fichas', ficha: 'Fichas', rupturas: 'Rupturas', laudos: 'Laudos', relatorios: 'Relatórios', cobranca: 'Cobrança', cadastros: 'Cadastros', config: 'Configurações' };
  function menuVisivel() {
    const fora = !!S.bloqueado, nav = $('#nav'), mb = $('#menu-btn');
    if (nav) nav.hidden = fora;
    if (mb) { mb.hidden = fora; const t = $('#menu-atual'); if (t) t.textContent = NOMES_VIEW[S.view] || 'Menu'; }
    if (fora) fechaMenu();
  }
  function abreMenu(abrir) {
    const top = $('.top'), mb = $('#menu-btn'); if (!top || !mb) return;
    top.classList.toggle('aberto', abrir); mb.setAttribute('aria-expanded', abrir ? 'true' : 'false');
    if (abrir) { const a = $('#nav a[aria-current=page]') || $('#nav a'); if (a) a.focus(); }
  }
  const fechaMenu = () => abreMenu(false);
  document.addEventListener('click', e => {
    if (e.target.closest('#menu-btn')) { abreMenu(!$('.top').classList.contains('aberto')); return; }
    if (e.target.closest('#nav a') || !e.target.closest('.top')) fechaMenu();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('.top.aberto')) { fechaMenu(); const mb = $('#menu-btn'); if (mb) mb.focus(); } });
  window.addEventListener('hashchange', () => fechaMenu());
  function navCounts() {
    if (!S.loaded.conc || S.bloqueado) return;
    const L = C.listaRuptura(concs(), C.hoje());
    const nr = L.doDia.length + L.atrasados.length;
    const nl = laudosLista().filter(x => x.status === 'pronto' || x.status === 'alterado').length;
    for (const a of $$('#nav a')) {
      const h = a.getAttribute('href'); const n = h === '#rupturas' ? nr : h === '#laudos' ? nl : 0;
      let b = a.querySelector('.ct'); if (n && !b) { b = document.createElement('span'); b.className = 'ct'; a.appendChild(b); }
      if (b) { if (n) b.textContent = n; else b.remove(); }
    }
    const mb = $('#menu-btn'); if (mb) { const tot = nr + nl; let b = mb.querySelector('.ct'); if (tot && !b) { b = document.createElement('span'); b.className = 'ct'; b.style.cssText = 'background:#e0462e;color:#fff;border-radius:99px;font-size:11px;padding:2px 6px'; mb.appendChild(b); } if (b) { if (tot) b.textContent = tot; else b.remove(); } }
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (S.pending) { const ae = document.activeElement; if (!(ae && $('#main').contains(ae) && ae.matches('input,textarea,select'))) render(false); } }, 0));

  // ---------- roteamento ----------
  let voltando = false;
  async function rota() {
    const h = (location.hash || '#inicio').slice(1);
    if (h.startsWith('entrar=')) { location.reload(); return; }
    const alvo = VIEWS.includes(h) ? h : 'inicio';
    if (voltando) { voltando = false; return; }
    if (S.view === 'ficha' && alvo !== 'ficha' && S.dirty) {
      voltando = true; location.hash = 'ficha';
      if (!await ask('Descartar alterações?', 'A ficha tem alterações não salvas.', 'Descartar', true)) return;
      S.dirty = false; S.draft = null; location.hash = alvo; return;
    }
    if (alvo === 'ficha' && !S.draft) { location.hash = 'fichas'; return; }
    if (alvo === 'config') S.cfgDraft = C.clone(S.cfg);
    S.view = alvo;
    if (alvo === 'cobranca' && !S.cob) iniciaCob();
    render('top');
    if (S.view === 'ficha' && S.abrirFoto) { S.abrirFoto = false; const bt = $('[data-a="ai-escolher"]'); if (bt) { bt.scrollIntoView({ block: 'center' }); bt.focus(); } }
  }
  window.addEventListener('hashchange', rota);
  function vai(v) { if (location.hash === '#' + v) rota(); else location.hash = v; }

  // ================= TELAS =================
  const V = {};

  // ---------- Início ----------
  V.inicio = () => {
    if (!S.loaded.conc) return carregando();
    const D = C.hoje(), L = C.listaRuptura(concs(), D);
    const ll = laudosLista(), prontos = ll.filter(x => x.status === 'pronto' || x.status === 'alterado');
    const abertas = concs().filter(c => c.aberta !== false);
    const mes = concs().filter(c => String(c.data).slice(0, 7) === D.slice(0, 7));
    const grupos = agrupa([...L.doDia, ...L.atrasados]);
    const pend = [];
    if (!S.cfg.rt.nome || !S.cfg.rt.crea) pend.push('Responsável técnico e CREA (obrigatórios para emitir laudo)');
    if (!S.cfg.prensa.calibCert || !S.cfg.prensa.calibData) pend.push('Dados de calibração da prensa');
    else { const cv = C.calibVence(S.cfg.prensa); if (cv && cv.dias < 0) pend.push('Calibração da prensa vencida em ' + C.br(cv.vence) + ': recalibre antes de emitir laudos'); else if (cv && cv.dias <= 30) pend.push('Calibração da prensa vence em ' + C.br(cv.vence) + ' (' + cv.dias + ' dias): agende a recalibração'); }
    if (!S.cfg.empresa.cnpj || !S.cfg.empresa.endereco) pend.push('CNPJ e endereço da empresa');
    if (!(C.num(S.cfg.cob.diaria) || C.num(S.cfg.cob.horaTec))) pend.push('Valores de cobrança (diária / hora técnica)');
    const fichasAlerta = abertas.map(c => ({ c, v: C.validarFicha(c, S.cfg) })).filter(x => x.v.n.erro || x.v.n.alerta).slice(0, 8);
    const decisoes = [];
    for (const c of abertas) for (const [xid, a] of C.alertas(c, S.cfg)) { const x = (c.cps || []).find(y => y.id === xid); if (x) decisoes.push({ c, x, a }); }
    return `
    <div class="head"><div><h1>${esc(C.DIAS[C.dow(D)].replace(/^./, m => m.toUpperCase()))}, ${C.br(D)}</h1><div class="sub">Resumo do laboratório e das concretagens em andamento</div></div><span class="sp"></span>
      <button class="btn pri" data-a="nova-foto">Nova ficha pela foto</button><button class="btn" data-a="nova">Nova ficha em branco</button></div>
    <div class="grid g4">
      <a class="kpi" href="#rupturas"><b>${L.doDia.length}</b><span>CPs para romper hoje</span></a>
      <a class="kpi ${L.atrasados.length ? 'hot' : ''}" href="#rupturas"><b>${L.atrasados.length}</b><span>CPs atrasados</span></a>
      <a class="kpi" href="#laudos"><b>${prontos.length}</b><span>laudos prontos para emitir</span></a>
      <a class="kpi" href="#fichas"><b>${mes.length}</b><span>concretagens em ${esc(['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][+D.slice(5, 7) - 1])} · ${abertas.length} abertas</span></a>
    </div>
    <div class="gap"></div>
    ${pend.length ? `<div class="card" style="border-color:var(--warn)"><h3>Falta configurar</h3><ul class="msgs">${pend.map(p => `<li class="alerta">${esc(p)}</li>`).join('')}</ul><div class="gap"></div><a class="btn sm" href="#config">Abrir configurações</a></div><div class="gap"></div>` : ''}
    ${decisoes.length ? `<div class="card" style="border-color:var(--bad)"><h2>Aguardando decisão (${decisoes.length})</h2><p class="small muted" style="margin-top:0">O outro CP do mesmo caminhão ficou abaixo do mínimo.</p><table><tbody>${decisoes.map(({ c, x, a }) => `<tr><td>Série ${serieStr(c)} · CP ${C.pad(x.n)} (${x.idade} d, ${C.br(x.prev)})</td><td>${esc(nomeObra(c))}<div class="small muted">${esc((clienteDe(c) || {}).nome || '')}</div></td><td class="sit-bad">CP ${C.pad(a.origem)}: ${C.fmtN(a.pct, 0)}% (mín. ${a.pmin}%)</td><td class="nw">${a.alvo ? `<button class="btn sm pri" data-a="rup-mover" data-k="${esc(c.id + '|' + x.id)}" data-i="${a.alvo}">${a.acao === 'contraprova' ? 'Contraprova' : 'Adiar'} ${a.alvo} d</button>` : ''}</td></tr>`).join('')}</tbody></table></div><div class="gap"></div>` : ''}
    <div class="grid g2">
      <div class="card"><h2>Romper hoje</h2>${grupos.length ? `<table><thead><tr><th>Série</th><th>Obra</th><th>Idade</th><th class="num">CPs</th></tr></thead><tbody>${grupos.map(g => `<tr class="click" data-go="rupturas"><td>${serieStr(g.c)}</td><td>${esc(nomeObra(g.c))}<div class="small muted">${esc(g.c.peca || '')}</div></td><td>${g.idade} d ${g.itens.some(i => i.atraso) ? '<span class="tag bad">atrasado</span>' : ''}</td><td class="num">${g.itens.length}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhum CP para romper hoje.</div>'}</div>
      <div class="card"><h2>Laudos prontos</h2>${prontos.length ? `<table><tbody>${prontos.slice(0, 10).map(x => `<tr class="click" data-laudo="${esc(x.c.id)}|${x.idade}"><td>${serieStr(x.c)} · ${x.idade} dias</td><td>${esc(nomeObra(x.c))}</td><td>${statusTag(x.status)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhum laudo aguardando emissão.</div>'}</div>
    </div>
    ${fichasAlerta.length ? `<div class="gap"></div><div class="card"><h2>Fichas com inconsistências</h2><table><tbody>${fichasAlerta.map(x => `<tr class="click" data-ficha="${esc(x.c.id)}"><td>${serieStr(x.c)}</td><td>${C.br(x.c.data)}</td><td>${esc(nomeObra(x.c))}</td><td>${x.v.n.erro ? `<span class="tag bad">${x.v.n.erro} erro(s)</span> ` : ''}${x.v.n.alerta ? `<span class="tag warn">${x.v.n.alerta} alerta(s)</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  };
  const carregando = () => S.err ? `<div class="empty">${esc(S.err)}</div>` : '<div class="empty">Carregando dados…</div>';
  function agrupa(itens) {
    const m = new Map();
    for (const it of itens) { const k = it.c.id + '|' + it.x.idade; if (!m.has(k)) m.set(k, { c: it.c, idade: it.x.idade, itens: [] }); m.get(k).itens.push(it); }
    for (const g of m.values()) g.itens.sort((a, b) => a.x.n - b.x.n);
    return [...m.values()].sort((a, b) => (a.c.serie - b.c.serie) || (a.idade - b.idade));
  }
  const statusTag = s => ({ pronto: '<span class="tag acc">pronto para emitir</span>', alterado: '<span class="tag warn">alterado após emissão</span>', emitido: '<span class="tag ok">emitido</span>', aguardando: '<span class="tag">aguardando ruptura</span>' }[s] || '');

  // ---------- Fichas ----------
  V.fichas = () => {
    if (!S.loaded.conc) return carregando();
    const q = S.fq.trim().toLowerCase();
    let lista = concs();
    if (S.ff === 'abertas') lista = lista.filter(c => c.aberta !== false);
    if (q) lista = lista.filter(c => [serieStr(c), c.ficha, nomeObra(c), (clienteDe(c) || {}).nome, c.peca, ...(c.cam || []).map(t => t.nf)].join(' ').toLowerCase().includes(q));
    lista.sort((a, b) => String(b.data).localeCompare(String(a.data)) || b.serie - a.serie);
    return `
    <div class="head"><div><h1>Fichas de concretagem</h1><div class="sub">Cada ficha de campo vira uma série; os CPs e as datas de ruptura são gerados ao salvar.</div></div><span class="sp"></span>
      <button class="btn pri" data-a="nova-foto">Nova ficha pela foto</button><button class="btn" data-a="nova">Nova ficha em branco</button></div>
    <div class="card"><div class="row">
      <label class="f" style="flex:2 1 240px"><span>Buscar (obra, série, NF, peça)</span><input id="fq" value="${esc(S.fq)}" data-v="fq"></label>
      <label class="f" style="flex:1 1 160px"><span>Mostrar</span><select id="ff" data-v="ff"><option value="abertas" ${S.ff === 'abertas' ? 'selected' : ''}>Em andamento</option><option value="todas" ${S.ff === 'todas' ? 'selected' : ''}>Todas carregadas (120 dias)</option></select></label>
      <label class="f" style="flex:0 1 150px"><span>Abrir série antiga nº</span><input id="serieBusca" inputmode="numeric"></label><button class="btn" data-a="busca-serie" style="align-self:flex-end">Abrir</button>
    </div></div><div class="gap"></div>
    ${lista.length ? `<div class="card scroll"><table class="stack"><thead><tr><th>Série</th><th>Data</th><th>Obra / cliente</th><th>Peça</th><th class="num">fck</th><th class="num">Cam.</th><th class="num">m³</th><th class="num">CPs rompidos</th><th>Laudos</th><th>Ficha</th></tr></thead><tbody>
      ${lista.map(c => { const v = C.validarFicha(c, S.cfg); const tot = (c.cps || []).length, feitos = (c.cps || []).filter(x => C.temResultado(c, x.id)).length; return `<tr class="click" data-ficha="${esc(c.id)}"><td><b>${serieStr(c)}</b></td><td class="nw">${C.br(c.data)}</td><td>${esc(nomeObra(c))}<div class="small muted">${esc((clienteDe(c) || {}).nome || '')}</div></td><td>${esc(c.peca || '—')}</td><td class="num">${esc(c.fck)}</td><td class="num">${(c.cam || []).length}</td><td class="num">${C.fmtN(C.volTotal(c), 1)}</td><td class="num">${feitos}/${tot}</td><td>${C.idadesDe(c).map(i => `<span class="tag ${c.laudos && c.laudos[i] ? 'ok' : ''}">${i}d</span>`).join(' ')}</td><td>${v.n.erro ? `<span class="tag bad">${v.n.erro} erro${v.n.erro > 1 ? 's' : ''}</span> ` : ''}${v.n.alerta ? `<span class="tag warn">${v.n.alerta} alerta${v.n.alerta > 1 ? 's' : ''}</span>` : ''}${!v.n.erro && !v.n.alerta ? '<span class="tag ok">ok</span>' : ''}</td></tr>`; }).join('')}
    </tbody></table></div>` : `<div class="empty">${q ? 'Nada encontrado.' : 'Nenhuma ficha ainda. Comece por “Nova ficha pela foto”.'}</div>`}`;
  };

  // ---------- Ficha (edição) ----------
  function novoCam() { return { uid: uid(), nf: '', bt: '', hMis: '', hCheg: '', hIni: '', hFim: '', temp: null, vol: null, agC: null, agO: null, slC: null, slCh: null, slAp: null, hMold: '', qcp: null, cpIni: null, obs: '' }; }
  function novoDraft() {
    return { serie: null, ficha: '', data: C.hoje(), obraId: '', central: '', local: '', peca: '', fiscal: '', responsavel: '', fck: null, slumpNom: null, slumpTol: null, volPrev: null, cargasPrev: null, clima: [], lanc: 'bombeado', dos: { cimento: null, areia: null, p1: null, p2: null, agua: null, aditivo: null }, chegada: '', saida: '', almocoMin: null, plano: C.clone(S.cfg.plano), cam: [novoCam()], cps: [], res: {}, laudos: {}, fotos: [] };
  }
  function abrirFicha(id, comFoto) {
    S.ai = { files: [], busy: false, ctl: null, msg: '', duvidas: [], flags: new Set(), obraTxt: '', interessado: '' };
    if (id) { const c = getC(id); if (!c) { toast('Ficha não encontrada.'); return; } S.draft = C.clone(c); S.draftId = id; }
    else { S.draft = novoDraft(); S.draftId = null; }
    S.dirty = false; S.abrirFoto = !!comFoto;
    vai('ficha');
  }
  const CAMPOS = [['nf', 'Nota fiscal', 's', 'w8'], ['bt', 'BT nº', 's', 'w3'], ['hMis', 'Início mistura', 'h', 'w5'], ['hCheg', 'Chegada obra', 'h', 'w5'], ['hIni', 'Início descarga', 'h', 'w5'], ['hFim', 'Término descarga', 'h', 'w5'], ['temp', 'Temp. (°C)', 'n', 'w4'], ['vol', 'Volume (m³)', 'n', 'w4'], ['acum', 'Acum. (m³)', 'x', ''], ['agC', 'Água central (L)', 'n', 'w4'], ['agO', 'Água obra (L)', 'n', 'w4'], ['slC', 'Abat. central (mm)', 'n', 'w4'], ['slCh', 'Abat. chegada (mm)', 'n', 'w4'], ['slAp', 'Abat. após água (mm)', 'n', 'w4'], ['hMold', 'Hora moldagem', 'h', 'w5'], ['qcp', 'Qtd. CPs', 'n', 'w3'], ['cpIni', '1º CP', 'n', 'w3'], ['cps', 'CPs (idade)', 'x', ''], ['obs', 'Observações', 's', 'wobs']];

  /** Texto do plano com a regra de numeração (ímpares/pares). */
  function descOrdem(d) {
    const base = C.descPlano(d.plano) || '—';
    if (d.ordemCps !== 'alternada') return base;
    const p = C.paridade(d.plano);
    return base + (p ? ' · ímpares aos ' + p[0] + ' d, pares aos ' + p[1] + ' d' : ' · idades alternadas');
  }
  /** Ordem de numeração vale para séries ainda sem resultado; séries travadas mantêm a sua. */
  const ordemDraft = d => { const trv = (d.cps || []).some(x => C.temResultado(d, x.id)) || Object.keys(d.laudos || {}).length; if (!trv) d.ordemCps = S.cfg.ensaio.ordem || 'alternada'; return trv; };
  V.ficha = () => {
    const d = S.draft; if (!d) return '';
    const inp = (lab, p, t = 's', extra = '', cls = '') => `<label class="f ${cls}"><span>${lab}</span><input id="f-${p}" data-f="${p}" data-t="${t}" value="${esc(getP(d, p) ?? '')}" ${t === 'n' ? 'inputmode="decimal"' : ''} ${t === 'h' ? 'inputmode="numeric" placeholder="hh:mm"' : ''} ${extra}></label>`;
    const obras = [...S.obras.values()].filter(o => o.ativa !== false || o.id === d.obraId).sort((a, b) => a.nome.localeCompare(b.nome));
    const travado = ordemDraft(d);
    const planoTot = C.expandPlano(d.plano).length;
    const gp = C.gerarCps(d), iniDe = u => { const ns = gp.cps.filter(x => x.cam === u).map(x => x.n); return ns.length ? Math.min(...ns) : ''; };
    return `
    <div class="head"><div><h1>${S.draftId ? 'Série ' + serieStr(d) : 'Nova ficha'}</h1><div class="sub">${S.draftId ? esc(nomeObra(d)) + ' · ' + C.br(d.data) : 'Preencha pela foto (IA) ou digitando a ficha de campo'}${travado ? ' · <span class="tag warn">numeração dos CPs travada: já há resultados</span>' : ''}</div></div><span class="sp"></span>
      ${S.draftId && !travado ? '<button class="btn dan" data-a="excluir-ficha">Excluir</button>' : ''}<button class="btn" data-a="cancelar-ficha">Fechar</button><button class="btn pri" data-a="salvar-ficha">Salvar ficha</button></div>

    ${!S.iaOk ? `<div class="card small muted">Leitura da foto por IA desativada: cadastre a variável ANTHROPIC_API_KEY no Netlify para ligar.${(d.fotos || []).length ? ` Fotos guardadas: ${(d.fotos || []).map((f, i) => `<a target="_blank" rel="noopener"><img data-foto="${esc(f.id)}" alt="Foto ${i + 1}" style="height:60px;vertical-align:middle"></a>`).join(' ')}` : ''}</div><div class="gap"></div>` : ''}
    ${S.iaOk ? `<div class="card" id="ai-card"><div class="row"><h2>Ler a foto da ficha com IA</h2><span class="sp"></span><span class="small muted">A IA preenche os campos; confira tudo antes de salvar.</span></div><div class="gap" style="height:10px"></div>
      <div class="row"><button class="btn" data-a="ai-escolher">Escolher foto(s)</button><input type="file" id="aifile" accept="${esc(S.aiTypes)}" multiple hidden>
      <div class="fotos" id="aithumbs">${S.ai.files.map((f, i) => `<img alt="Foto ${i + 1}" data-i="${i}" src="${esc(f.url)}">`).join('')}${(d.fotos || []).map((f, i) => `<a target="_blank" rel="noopener"><img alt="Foto salva ${i + 1}" data-foto="${esc(f.id)}"></a>`).join('')}</div>
      <span class="sp"></span>${S.ai.busy ? '<button class="btn" data-a="ai-parar">Parar</button>' : `<button class="btn pri" data-a="ai-ler" ${S.ai.files.length ? '' : 'disabled'}>Ler com IA</button>`}</div>
      <div class="aiout" id="aimsg">${esc(S.ai.msg)}</div>
      ${S.ai.duvidas.length ? `<h3 style="margin-top:10px">A IA pediu conferência em:</h3><ul class="msgs">${S.ai.duvidas.map(x => `<li class="alerta">${x.linha ? 'Caminhão ' + esc(x.linha) + ' · ' : ''}${esc(x.campo || '')}${x.motivo ? ': ' + esc(x.motivo) : ''}</li>`).join('')}</ul>` : ''}
      ${S.ai.obraTxt && !d.obraId ? `<p class="small">Obra lida na ficha: <b>${esc(S.ai.obraTxt)}</b> (${esc(S.ai.interessado || 'interessado não lido')}). <button class="btn sm" data-a="nova-obra-ia">Cadastrar esta obra</button></p>` : ''}
    </div><div class="gap"></div>` : ''}

    <div class="card"><h2>Identificação</h2><div class="fg">
      <label class="f w2"><span>Obra *</span><select id="f-obraId" data-f="obraId" data-t="s"><option value="">Selecione…</option>${obras.map(o => `<option value="${esc(o.id)}" ${o.id === d.obraId ? 'selected' : ''}>${esc(o.nome)}${S.clientes.get(o.clienteId) ? ' · ' + esc(S.clientes.get(o.clienteId).nome) : ''}</option>`).join('')}</select></label>
      <div class="f" style="justify-content:flex-end;align-items:flex-start"><button class="btn sm" data-a="nova-obra">+ Nova obra</button></div>
      ${inp('Data da concretagem *', 'data', 'd', 'type="date"')}
      ${inp('Série nº', 'serie', 'n', 'placeholder="automático"')}
      ${inp('Ficha nº', 'ficha')}
      ${inp('Central de concreto', 'central', 's', '', 'w2')}
      ${inp('Local', 'local')}
      ${inp('Peça concretada', 'peca', 's', '', 'w3')}
      ${inp('Fiscal(is) MASTRATEC', 'fiscal', 's', '', 'w2')}
      ${inp('Responsável da obra', 'responsavel')}
      <div class="f w2"><span>Clima</span><div class="row">${['sol', 'nublado', 'chuvoso'].map(k => `<label class="chk"><input type="checkbox" data-a="clima" value="${k}" ${(d.clima || []).includes(k) ? 'checked' : ''}> ${k[0].toUpperCase() + k.slice(1)}</label>`).join('')}</div></div>
      <label class="f"><span>Lançamento</span><select data-f="lanc" data-t="s">${[['convencional', 'Convencional'], ['bombeado', 'Bombeado'], ['submerso', 'Submerso']].map(([v, l]) => `<option value="${v}" ${d.lanc === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div></div><div class="gap"></div>

    <div class="grid g2">
      <div class="card"><h2>Especificação e dosagem</h2><div class="fg">
        ${inp('fck (MPa) *', 'fck', 'n')}${inp('Abatimento (mm)', 'slumpNom', 'n')}${inp('Tolerância ± (mm)', 'slumpTol', 'n')}${inp('Volume previsto (m³)', 'volPrev', 'n')}${inp('Cargas previstas', 'cargasPrev', 'n')}
        ${inp('Cimento', 'dos.cimento', 'n')}${inp('Areia', 'dos.areia', 'n')}${inp('Brita P1', 'dos.p1', 'n')}${inp('Brita P2', 'dos.p2', 'n')}${inp('Água', 'dos.agua', 'n')}${inp('Aditivo', 'dos.aditivo', 'n')}
      </div></div>
      <div class="card"><h2>Equipe e plano de CPs</h2><div class="fg">
        ${inp('Chegada da equipe', 'chegada', 'h')}${inp('Saída da equipe', 'saida', 'h')}${inp('Almoço (min)', 'almocoMin', 'n', `placeholder="padrão ${esc(S.cfg.cob.almocoMin)}"`)}
        <div class="f"><span>Permanência</span><b id="perm" style="font-size:18px;padding-top:8px"></b></div>
      </div>
      <div class="gap" style="height:12px"></div><h3>CPs por caminhão: <span id="plano-desc">${esc(descOrdem(d))}</span></h3>
      <table style="margin-top:6px"><thead><tr><th>Idade (dias)</th><th>Quantidade</th><th></th></tr></thead><tbody>
        ${(d.plano || []).map((p, i) => `<tr><td><input data-f="plano.${i}.idade" data-t="n" data-r="1" value="${esc(p.idade)}" inputmode="numeric" ${travado ? 'disabled' : ''}></td><td><input data-f="plano.${i}.qtd" data-t="n" data-r="1" value="${esc(p.qtd)}" inputmode="numeric" ${travado ? 'disabled' : ''}></td><td>${travado ? '' : `<button class="btn sm" data-a="plano-del" data-i="${i}">Remover</button>`}</td></tr>`).join('')}
      </tbody></table>${travado ? '<p class="small muted">Para mudar a idade de um CP já gerado, use a tela de rupturas.</p>' : '<button class="btn sm" data-a="plano-add" style="margin-top:8px">+ Idade</button>'}
      </div>
    </div><div class="gap"></div>

    <div class="card"><div class="row"><h2>Caminhões (${(d.cam || []).length})</h2><span class="sp"></span><span class="small muted" id="vol-tot"></span><button class="btn sm" data-a="cam-add">+ Caminhão</button></div>
      <div class="scroll" style="margin-top:10px"><table class="cam"><thead><tr><th>#</th>${CAMPOS.map(([, l]) => `<th>${l}</th>`).join('')}<th></th></tr></thead><tbody>
      ${(d.cam || []).map((t, i) => `<tr><td class="calc"><b>${i + 1}º</b></td>${CAMPOS.map(([k, , ty, w]) => {
        if (ty === 'x') return `<td class="calc" id="${k}-${i}"></td>`;
        const ph = k === 'qcp' ? `placeholder="${planoTot}"` : k === 'cpIni' ? `placeholder="${iniDe(t.uid)}" title="Nº do 1º CP deste caminhão. Em branco = continua a contagem; os caminhões seguintes continuam a partir daqui." ${travado && (d.cps || []).some(x => x.cam === t.uid) ? 'disabled' : ''}` : ty === 'h' ? 'placeholder="hh:mm"' : '';
        return `<td data-cell="${i}.${k}" class="${S.ai.flags.has(i + '.' + k) ? 'ia' : ''}"><input class="${w}" id="c-${i}-${k}" data-f="cam.${i}.${k}" data-t="${ty}" value="${esc(t[k] ?? '')}" ${ty === 'n' ? 'inputmode="decimal"' : ty === 'h' ? 'inputmode="numeric"' : ''} ${ph} aria-label="${esc(k)} caminhão ${i + 1}"></td>`;
      }).join('')}<td>${C.camTravado(d, t.uid) ? '<span class="small muted" title="Há CP rompido deste caminhão">travado</span>' : `<button class="btn sm" data-a="cam-del" data-i="${i}" aria-label="Remover caminhão ${i + 1}">✕</button>`}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="small muted">Horas: digite só os números (1412 → 14:12). “1º CP”: deixe em branco para numerar automático, ou digite o número do 1º CP do caminhão (ex.: 201) e os seguintes continuam dali. Células em azul foram marcadas pela IA para conferência.</p>
    </div><div class="gap"></div>
    <div class="card"><h2>Conferência da ficha</h2><div id="val"></div></div>
    <div class="gap"></div><div class="row"><span class="sp"></span><button class="btn" data-a="cancelar-ficha">Fechar</button><button class="btn pri" data-a="salvar-ficha">Salvar ficha</button></div>`;
  };

  function refreshFicha() {
    const d = S.draft; if (!d || S.view !== 'ficha') return;
    const v = C.validarFicha(d, S.cfg);
    const cellLv = new Map();
    v.porCam.forEach(p => p.msgs.forEach(m => { const k = p.i + '.' + m.campo; const cur = cellLv.get(k); if (m.nivel !== 'info' && (!cur || m.nivel === 'erro')) cellLv.set(k, m.nivel); }));
    $$('[data-cell]').forEach(td => { td.classList.remove('erro', 'alerta'); const lv = cellLv.get(td.dataset.cell); if (lv) td.classList.add(lv); });
    let acum = 0;
    const g = C.gerarCps(d);
    (d.cam || []).forEach((t, i) => {
      acum += C.num(t.vol) || 0;
      const a = $('#acum-' + i); if (a) a.textContent = C.fmtN(acum, 1);
      const meus = g.cps.filter(x => x.cam === t.uid), ns = meus.map(x => x.n);
      const ci = $('#c-' + i + '-cpIni'); if (ci) ci.placeholder = ns.length ? String(Math.min(...ns)) : '';
      const porIdade = new Map(); meus.forEach(x => { const k = x.idade || '?'; porIdade.set(k, (porIdade.get(k) || []).concat(x.n)); });
      const cp = $('#cps-' + i); if (cp) cp.innerHTML = ns.length ? [...porIdade].sort((a, b) => (a[0] === '?' ? 999 : a[0]) - (b[0] === '?' ? 999 : b[0])).map(([k, l]) => `<span style="white-space:nowrap">${esc(l.map(n => C.pad(n)).join(', '))} <span class="muted">(${esc(k)} d)</span></span>`).join('<br>') : '—';
    });
    const vt = $('#vol-tot'); if (vt) vt.textContent = C.fmtN(C.volTotal(d), 1) + ' m³ · ' + g.cps.length + ' CPs';
    const pm = $('#perm'); if (pm) { const p = C.dmin(d.chegada, d.saida); pm.textContent = p === null ? '—' : C.fmtDur(p); }
    const pd = $('#plano-desc'); if (pd) pd.textContent = descOrdem(d);
    const cf = C.conflitosCps(d, concs(), S.draftId);
    if (cf) v.geral.push({ nivel: 'alerta', msg: 'Mesma obra e mesma data: ' + cf.lista.map(o => 'CP ' + C.faixaNs(o.ns) + ' já existe na série ' + C.pad(o.serie, 4) + (o.fck ? ' (fck ' + o.fck + ')' : '')).join('; ') + '. Para não repetir etiqueta, digite o “1º CP” do 1º caminhão (ex.: ' + cf.sugestao + ').' });
    const msgs = [...v.geral.map(m => ({ ...m, pre: '' })), ...v.porCam.flatMap(p => p.msgs.map(m => ({ ...m, pre: (p.i + 1) + 'º caminhão: ' })))];
    const ord = { erro: 0, alerta: 1, info: 2 };
    msgs.sort((a, b) => ord[a.nivel] - ord[b.nivel]);
    const val = $('#val'); if (val) val.innerHTML = msgs.length ? `<ul class="msgs">${msgs.map(m => `<li class="${m.nivel}">${esc(m.pre + m.msg)}</li>`).join('')}</ul>` : '<div class="empty">Nenhuma inconsistência encontrada.</div>';
  }

  function campoFicha(el) {
    const d = S.draft, p = el.dataset.f, t = el.dataset.t;
    let v = el.value;
    if (t === 'h') { const n = C.normHora(v); v = n === null ? v.trim() : n; if (n !== null) el.value = n; }
    else if (t === 'n') { v = C.num(v); }
    else if (t === 'd') { v = v || ''; }
    else v = v.trim();
    setP(d, p, v);
    S.dirty = true;
    if (p === 'obraId') { const o = S.obras.get(v); if (o) { if (!d.local) d.local = o.cidade || ''; if (!d.central && o.central) d.central = o.central; } render(true); return; }
    if (el.dataset.r) { render(true); return; }
    refreshFicha();
  }

  async function salvarFicha() {
    const d = S.draft;
    if (S.canWrite === false) { toast('Acesso somente de leitura.'); return; }
    const v = C.validarFicha(d, S.cfg);
    const bloq = [...v.geral.filter(x => x.nivel === 'erro'), ...v.porCam.flatMap(p => p.msgs.filter(m => m.nivel === 'erro' && /^Hora inválida/.test(m.msg)).map(m => ({ msg: (p.i + 1) + 'º caminhão: ' + m.msg })))];
    if (bloq.length) { toast(bloq[0].msg); return; }
    const incons = v.porCam.flatMap(p => p.msgs.filter(m => m.nivel === 'erro'));
    if (incons.length && !await ask('Salvar com inconsistências?', incons.length + ' inconsistência(s) de horário. Confira com a ficha em papel: se estiver assim no papel, salve e registre nas observações.', 'Salvar assim')) return;
    const btns = $$('[data-a="salvar-ficha"]'); btns.forEach(b => { b.disabled = true; b.textContent = 'Salvando…'; });
    try {
      let cur = null;
      const id = S.draftId || rid('c');
      const ref = S.db.doc('concretagens/' + id);
      if (S.draftId) { const sn = await ref.get(); cur = sn.exists ? sn.data() : null; }
      const base = C.clone(d);
      base.res = cur ? C.clone(cur.res || {}) : {}; base.laudos = cur ? C.clone(cur.laudos || {}) : {}; base.cps = cur ? C.clone(cur.cps || []) : [];
      if (cur) {
        const fica = new Set(base.cam.map(t => t.uid));
        if ((cur.cps || []).some(x => !fica.has(x.cam) && C.temResultado(cur, x.id))) { toast('Não é possível remover caminhão com CP já rompido.'); return; }
      }
      base.cam = base.cam.map(t => { const o = { ...t }; for (const k of ['hMis', 'hCheg', 'hIni', 'hFim', 'hMold']) o[k] = C.normHora(o[k]) || o[k] || ''; return o; });
      ordemDraft(base);
      base.cam = base.cam.map(t => { const o = { ...t }; const n = C.num(o.cpIni); o.cpIni = n !== null && n >= 1 ? Math.floor(n) : null; return o; });
      base.cps = C.gerarCps(base).cps;
      let serie = C.num(base.serie);
      if (!serie) serie = await proximaSerie();
      else {
        const dup = await S.db.collection('concretagens').where('serie', '==', serie).limit(3).get();
        if (dup.docs.some(x => x.id !== id)) { toast('Já existe outra ficha com a série ' + C.pad(serie, 4) + '.'); return; }
      }
      base.serie = serie;
      if (S.ai.files.length) {
        for (const f of S.ai.files) {
          try { const jpg = await reduzFoto(f.file, 2000); const a = await API('salvarArquivo', { nome: f.file.name, base64: await paraBase64(jpg), tipo: 'image/jpeg' }); base.fotos = [...(base.fotos || []), { id: a.id, nome: f.file.name }]; }
          catch (e) { toast('A foto não foi guardada (' + (e.message || 'erro') + '); a ficha será salva mesmo assim.'); }
        }
      }
      base.aberta = C.aberta(base);
      base.atualizadoEm = nowISO(); base.atualizadoPor = S.me;
      delete base.id;
      if (!S.draftId) { base.criadoEm = nowISO(); base.criadoPor = S.me; await ref.set(base); }
      else { const { res, laudos, ...resto } = base; await ref.update(resto); }
      base.id = id;
      S.recent.set(id, base);
      S.draft = C.clone(base); S.draftId = id; S.dirty = false; S.ai.files = []; S.ai.flags = new Set();
      toast('Ficha salva: série ' + C.pad(serie, 4) + ', ' + base.cps.length + ' CPs gerados.');
      render(true);
    } catch (e) { toast(erroDb(e)); }
    finally { btns.forEach(b => { b.disabled = false; b.textContent = 'Salvar ficha'; }); }
  }
  async function proximaSerie() { return API('proximaSerie'); }

  // ---------- IA: leitura da foto ----------
  const PROMPT = `Você vai transcrever a foto de uma ficha de campo em papel "CONTROLE DE CONCRETAGEM" da MASTRATEC (controle tecnológico de concreto), preenchida à mão. Leia cada campo manuscrito com atenção. Não invente nada: campo em branco, com traço ("-") ou ilegível vira null; ilegível ou duvidoso também entra em "duvidas".

Estrutura da ficha:
- Cabeçalho: INTERESSADO (construtora), OBRA, CENTRAL DE CONCRETO, REF., FCK (MPa), VOLUME PREV. (m³), LOCAL, DATA, PEÇA CONCRETADA, CLIMA (caixas Sol / Nublado / Chuvoso marcadas), Nº DE CARGAS PREVISTAS. No canto superior direito: FICHA Nº.
- Quadro "DOSAGEM DO CONCRETO FORNECIDO": FCK (MPa); ABATIMENTO: valor ± tolerância (a unidade impressa pode estar errada); LANÇAMENTO (caixas Conv. / Bomb. / Sub.); e a linha CIMENTO, AREIA, P1, P2, ÁGUA, ADITIVO.
- Tabela de caminhões (linhas 1 a 17; ignore as vazias). Colunas, na ordem: Nº; NOTA FISCAL Nº; B.T. Nº; HORÁRIO – TRANSPORTE: INÍCIO DA MISTURA, CHEGADA À OBRA; HORÁRIO – DESCARGA: INÍCIO, TÉRMINO; TEMP. DO CONCRETO (°C); CONCRETO (m³): UNIT., ACUM.; ÁGUA ADICIONADA (L): CENTRAL, OBRA, TOTAL; ABATIMENTO (mm): CENTRAL, CHEGADA À OBRA, APÓS ADIC. ÁGUA; HORA DA MOLDAGEM; QUANTIDADE E Nº DOS CORPOS DE PROVA; OBSERVAÇÕES.
- Rodapé: CHEGADA e SAÍDA (horários da equipe), FISCAL, RESPONSÁVEL; termo de responsabilidade (item 5.6.2 adição de água; item 5.7.2 descarga após 2,5 h): diga se cada um está preenchido/assinado.

Regras de transcrição:
- Horários em "HH:MM" (24 h). Números como número JSON (vírgula decimal vira ponto; "2.880" de cimento é 2880). Nota fiscal e B.T. como texto, mantendo zeros à esquerda.
- Data em "AAAA-MM-DD"; ano abreviado "26" = 2026.
- Abatimento da dosagem: devolva os números como escritos e em "unidadeAbatimento" use "cm" se o valor for menor que 30, senão "mm".
- "qtdCps" é só a quantidade de corpos de prova da linha.
- Em "duvidas" registre cada valor ilegível, ambíguo ou incoerente (por exemplo início da descarga antes da chegada, horas fora de ordem), com "linha" = número do caminhão (1, 2, …) ou null se for do cabeçalho, "campo" = nome do campo deste JSON e "motivo".

Responda somente com um JSON no formato:
{"ficha":"01","interessado":"...","obra":"...","central":"...","ref":"...","local":"...","data":"2026-12-03","peca":null,"clima":["sol","nublado"],"fck":30,"volumePrevisto":90,"cargasPrevistas":10,
"dosagem":{"fck":30,"abatimento":12,"tolerancia":2,"unidadeAbatimento":"cm","lancamento":"bombeado","cimento":2880,"areia":6920,"p1":5920,"p2":null,"agua":1480,"aditivo":11.52},
"caminhoes":[{"nf":"13771","bt":"06","inicioMistura":"14:12","chegada":"14:38","inicioDescarga":"14:58","terminoDescarga":"15:36","temperatura":28,"volume":8.0,"acumulado":null,"aguaCentral":null,"aguaObra":200,"abatCentral":null,"abatChegada":100,"abatApos":140,"horaMoldagem":"15:05","qtdCps":4,"obs":null}],
"chegadaEquipe":"12:00","saidaEquipe":"19:40","fiscal":"...","responsavel":null,"termo":{"item562":false,"item572":false},
"duvidas":[{"linha":4,"campo":"terminoDescarga","motivo":"dígito sobrescrito: 17:18 ou 17:13"}]}`;
  const MAP_CAM = { nf: 'nf', bt: 'bt', inicioMistura: 'hMis', chegada: 'hCheg', inicioDescarga: 'hIni', terminoDescarga: 'hFim', temperatura: 'temp', volume: 'vol', aguaCentral: 'agC', aguaObra: 'agO', abatCentral: 'slC', abatChegada: 'slCh', abatApos: 'slAp', horaMoldagem: 'hMold', qtdCps: 'qcp', obs: 'obs' };
  async function lerIA() {
    if (!S.iaOk || !S.ai.files.length || S.ai.busy) return;
    if (S.draft.cam.some(t => t.nf || t.hMis) && !await ask('Substituir caminhões?', 'A leitura vai substituir os caminhões já digitados nesta ficha.', 'Substituir')) return;
    S.ai.busy = true; S.ai.ctl = new AbortController(); S.ai.msg = 'Enviando a foto… a leitura costuma levar de 30 s a 1 min.'; render(true);
    try {
      const imagens = [];
      for (const f of S.ai.files) { const jpg = await reduzFoto(f.file, 1568); imagens.push({ tipo: 'image/jpeg', base64: await paraBase64(jpg) }); }
      const r = await fetch('/api/ia', { method: 'POST', headers: { 'content-type': 'application/json', 'x-codigo': S.codigo }, body: JSON.stringify({ imagens, prompt: PROMPT }), signal: S.ai.ctl.signal });
      if (!r.ok) { let m = 'Falha na leitura (' + r.status + ')'; try { const e = await r.json(); m = e.erro === 'IA_DESATIVADA' ? 'A IA não está configurada no Netlify.' : e.erro === 'CODIGO_INVALIDO' ? 'Código de acesso inválido.' : (e.erro || m); } catch (e2) { /* corpo vazio */ } throw { code: 'servidor', message: m }; }
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', texto = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let k; while ((k = buf.indexOf('\n\n')) >= 0) {
          const ev = buf.slice(0, k); buf = buf.slice(k + 2);
          for (const ln of ev.split('\n')) {
            if (!ln.startsWith('data:')) continue;
            let o; try { o = JSON.parse(ln.slice(5).trim()); } catch (e) { continue; }
            if (o.type === 'content_block_delta' && o.delta && o.delta.type === 'text_delta') { texto += o.delta.text; const el = $('#aimsg'); if (el) el.textContent = 'Recebendo a transcrição… ' + texto.length + ' caracteres'; }
            if (o.type === 'error') throw { code: 'servidor', message: 'A IA retornou erro: ' + ((o.error && o.error.message) || '') };
          }
        }
      }
      const i0 = texto.indexOf('{'), i1 = texto.lastIndexOf('}');
      if (i0 < 0 || i1 <= i0) throw { code: 'invalid_json' };
      let j; try { j = JSON.parse(texto.slice(i0, i1 + 1)); } catch (e) { throw { code: 'invalid_json' }; }
      aplicarIA(j);
      S.ai.msg = 'Leitura concluída: ' + S.draft.cam.length + ' caminhão(ões). Confira os campos marcados e a conferência no fim da página antes de salvar.';
    } catch (e) {
      if (e && e.name === 'AbortError') e = { code: 'cancelled' };
      const m = { servidor: e && e.message, cancelled: 'Leitura interrompida.', invalid_json: 'A IA não devolveu um resultado legível: tente outra foto, mais nítida e de frente.' };
      S.ai.msg = m[e && e.code] || (e && e.message) || 'Falha na leitura: tente de novo.';
    } finally { S.ai.busy = false; S.ai.ctl = null; render(true); }
  }
  function aplicarIA(j) {
    if (!j || typeof j !== 'object') throw { code: 'invalid_json' };
    const d = S.draft, n = C.num, txt = v => (v === null || v === undefined) ? '' : String(v).trim();
    const set = (k, v) => { if (v !== null && v !== undefined && v !== '') d[k] = v; };
    set('ficha', txt(j.ficha)); if (C.isoDate(j.data)) d.data = j.data;
    set('central', txt(j.central)); set('peca', txt(j.peca)); set('local', txt(j.local)); set('fiscal', txt(j.fiscal)); set('responsavel', txt(j.responsavel));
    const ds = j.dosagem || {};
    set('fck', n(j.fck) ?? n(ds.fck)); set('volPrev', n(j.volumePrevisto)); set('cargasPrev', n(j.cargasPrevistas));
    let nom = n(ds.abatimento), tol = n(ds.tolerancia);
    if (nom !== null && (ds.unidadeAbatimento === 'cm' || nom < 30)) { nom = nom * 10; tol = tol !== null ? tol * 10 : null; }
    set('slumpNom', nom); set('slumpTol', tol);
    if (Array.isArray(j.clima)) d.clima = j.clima.map(x => String(x).toLowerCase()).filter(x => ['sol', 'nublado', 'chuvoso'].includes(x));
    const lc = String(ds.lancamento || '').toLowerCase(); if (lc.startsWith('bomb')) d.lanc = 'bombeado'; else if (lc.startsWith('conv')) d.lanc = 'convencional'; else if (lc.startsWith('sub')) d.lanc = 'submerso';
    d.dos = { cimento: n(ds.cimento), areia: n(ds.areia), p1: n(ds.p1), p2: n(ds.p2), agua: n(ds.agua), aditivo: n(ds.aditivo) };
    if (j.chegadaEquipe) d.chegada = C.normHora(j.chegadaEquipe) || txt(j.chegadaEquipe);
    if (j.saidaEquipe) d.saida = C.normHora(j.saidaEquipe) || txt(j.saidaEquipe);
    const cams = Array.isArray(j.caminhoes) ? j.caminhoes : [];
    if (cams.length) d.cam = cams.map(r => {
      const t = novoCam();
      for (const [a, b] of Object.entries(MAP_CAM)) {
        const v = r[a];
        if (['hMis', 'hCheg', 'hIni', 'hFim', 'hMold'].includes(b)) t[b] = v ? (C.normHora(v) || txt(v)) : '';
        else if (['nf', 'bt', 'obs'].includes(b)) t[b] = txt(v);
        else t[b] = n(v);
      }
      return t;
    });
    S.ai.duvidas = Array.isArray(j.duvidas) ? j.duvidas.slice(0, 40).map(x => ({ linha: x && x.linha ? n(x.linha) : null, campo: txt(x && x.campo), motivo: txt(x && x.motivo) })) : [];
    S.ai.flags = new Set(S.ai.duvidas.filter(x => x.linha && MAP_CAM[x.campo]).map(x => (x.linha - 1) + '.' + MAP_CAM[x.campo]));
    if (j.termo) {
      const ag = d.cam.some(t => (C.num(t.agO) || 0) > 0);
      if (ag && j.termo.item562 === false) S.ai.duvidas.push({ linha: null, campo: 'Termo de responsabilidade', motivo: 'houve água adicionada na obra e o item 5.6.2 não está assinado' });
    }
    S.ai.obraTxt = txt(j.obra); S.ai.interessado = txt(j.interessado);
    if (S.ai.obraTxt && !d.obraId) {
      const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const alvo = norm(S.ai.obraTxt);
      const o = [...S.obras.values()].find(o => { const x = norm(o.nome); return x && (x === alvo || x.includes(alvo) || alvo.includes(x)); });
      if (o) { d.obraId = o.id; if (!d.local) d.local = o.cidade || ''; }
    }
    S.dirty = true;
  }

  // ---------- Rupturas ----------
  let alCache = new WeakMap();
  const alertasDe = c => { if (!alCache.has(c)) alCache.set(c, C.alertas(c, S.cfg)); return alCache.get(c); };
  V.rupturas = () => {
    if (!S.loaded.conc) return carregando();
    alCache = new WeakMap();
    const D = S.rupDate, L = C.listaRuptura(concs(), D), un = S.cfg.ensaio.un;
    const doDia = agrupa([...L.doDia, ...L.feitos]);
    const atras = agrupa(L.atrasados);
    const tabela = g => {
      const c = g.c, cl = clienteDe(c);
      return `<div class="card rup"><div class="row"><div><h3>Série ${serieStr(c)} · ${esc(nomeObra(c))} · ${g.idade} dias</h3><div class="small muted">${esc(cl ? cl.nome : '')} · ${esc(c.peca || 'peça não informada')} · fck ${esc(c.fck)} MPa · moldado ${C.br(c.data)}</div></div></div>
      <div class="scroll"><table><thead><tr><th class="c">CP</th><th>Caminhão</th><th>BT / NF</th><th>Prevista</th><th class="num">Carga (${esc(un)})</th><th class="num">fc (MPa)</th><th class="num">% fck</th><th>Tipo</th><th></th></tr></thead><tbody>
      ${g.itens.map(it => linhaRup(it)).join('')}</tbody></table></div></div>`;
    };
    return `
    <div class="head"><div><h1>Rupturas</h1><div class="sub">Digite a carga lida na prensa (${esc(un)}); o resultado é gravado ao sair do campo, com a data desta lista.</div></div><span class="sp"></span>
      <button class="btn" data-a="dia" data-d="-1" aria-label="Dia anterior">◀</button><input type="date" id="rupdate" value="${esc(D)}" style="width:auto"><button class="btn" data-a="dia" data-d="1" aria-label="Próximo dia">▶</button>
      <button class="btn" data-a="dia" data-d="0">Hoje</button><button class="btn pri" data-a="lista-pdf">Imprimir lista (PDF)</button></div>
    ${D > C.hoje() ? '<div class="card" style="border-color:var(--warn)">Data futura: esta lista serve para planejar; os resultados só podem ser lançados no dia do ensaio.</div><div class="gap"></div>' : ''}
    ${C.dow(D) === 0 ? '<div class="card" style="border-color:var(--warn)">Domingo: CPs de 7 dias têm tolerância de ±6 h (NBR 5739) e não podem ser adiantados; os de 28 dias podem ser rompidos no sábado ou na segunda (±24 h).</div><div class="gap"></div>' : ''}
    ${atras.length ? `<h2 style="color:var(--bad);margin-bottom:8px">Atrasados (${L.atrasados.length})</h2><p class="small muted" style="margin-top:0">Fora da tolerância de idade da NBR 5739: ao romper, o laudo registra a data real do ensaio.</p>${atras.map(tabela).join('')}<div class="gap"></div>` : ''}
    ${legendaTipos()}
    <h2 style="margin-bottom:8px">${D === C.hoje() ? 'Hoje' : C.br(D)} · ${L.doDia.length} pendente(s), ${L.feitos.length} rompido(s)</h2>
    ${doDia.length ? doDia.map(tabela).join('') : '<div class="empty">Nenhum CP previsto para esta data.</div>'}`;
  };
  function linhaRup(it) {
    const { c, x } = it, r = C.resultado(c, x.id) || {};
    const idx = (c.cam || []).findIndex(t => t.uid === x.cam), t = c.cam[idx] || {};
    const ok = r.st === 'ok', perdido = r.st === 'perdido';
    const key = c.id + '|' + x.id, fid = 'cg-' + c.id + '-' + x.id;
    const mpa = ok ? C.num(r.mpa) : null, pct = mpa !== null && c.fck ? mpa / c.fck * 100 : null;
    const lim = C.limiar(x.idade, S.cfg);
    const al = alertasDe(c).get(x.id);
    const aviso = al ? `<div class="small sit-bad" style="margin-top:2px">CP ${C.pad(al.origem)} deu ${C.fmtN(al.pct, 0)}%: ${al.acao === 'contraprova' ? 'contraprova obrigatória' : 'consultar cliente'}</div>` : x.de ? `<div class="small muted">${x.idade > x.de && x.idade >= (C.num(S.cfg.ensaio.contraprova) || 63) ? 'contraprova' : 'adiado'} de ${x.de} d</div>` : '';
    const nota = it.atraso ? `<span class="tag bad">${it.atraso} d de atraso</span>` : it.desloc ? `<span class="tag">${it.desloc < 0 ? 'adiantado' : 'atrasado'} ${Math.abs(it.desloc)} d · na tolerância</span>` : '';
    const cargaTxt = ok ? String(C.num(r.carga)).replace('.', ',') : '';
    return `<tr class="${ok ? 'done' : al ? 'alerta' : ''}"><td class="c"><b>${C.pad(x.n)}</b>${aviso}</td><td>${idx + 1}º</td><td class="small">${esc(t.bt || '—')} / ${esc(t.nf || '—')}</td><td class="nw">${C.br(x.prev)} ${nota}</td>
      <td class="num">${perdido ? `<span class="muted">inutilizado${r.obs ? ': ' + esc(r.obs) : ''}</span>` : `<input id="${esc(fid)}" data-rup="${esc(key)}" inputmode="decimal" value="${esc(cargaTxt)}" aria-label="Carga do CP ${C.pad(x.n)}">${ok && r.un !== S.cfg.ensaio.un ? `<div class="small muted">lido em ${esc(r.un)}</div>` : ''}`}</td>
      <td class="num mpa" id="mp-${esc(c.id + '-' + x.id)}">${mpa !== null ? C.fmtN(mpa, dec()) : ''}</td>
      <td class="num ${pct !== null && pct < lim ? 'sit-bad' : ''}" id="pc-${esc(c.id + '-' + x.id)}">${pct !== null ? C.fmtN(pct, 0) + '%' : ''}</td>
      <td>${perdido ? '' : `<select data-tipo="${esc(key)}" aria-label="Tipo de ruptura do CP ${C.pad(x.n)}"><option value="">—</option>${C.TIPOS_RUPTURA.map(k => `<option value="${k}" ${r.tipo === k ? 'selected' : ''}>${k} · ${NOMES_TIPO[k]}</option>`).join('')}</select>`}</td>
      <td class="nw">${ok || perdido ? `<button class="btn sm" data-a="rup-desfaz" data-k="${esc(key)}">Desfazer</button>` : `${al && al.alvo ? `<button class="btn sm pri" data-a="rup-mover" data-k="${esc(key)}" data-i="${al.alvo}">${al.acao === 'contraprova' ? 'Contraprova' : 'Adiar'} ${al.alvo} d</button> ` : ''}${x.de && !al ? `<button class="btn sm" data-a="rup-voltar" data-k="${esc(key)}">Voltar p/ ${x.de} d</button> ` : ''}<button class="btn sm" data-a="rup-perdido" data-k="${esc(key)}">Inutilizado</button>`}</td></tr>`;
  }
  const tipoTmp = {};
  const NOMES_TIPO = { A: 'cônica', B: 'cônica e bipartida', C: 'colunar com cones', D: 'cônica e cisalhada', E: 'cisalhada', F: 'fratura nas extremidades', G: 'fratura próxima ao topo' };
  const LINHAS_TIPO = { A: [[0, 0, 1, 1], [1, 0, 0, 1]], B: [[.5, 0, .5, .45], [.5, .45, 0, 1], [.5, .45, 1, 1]], C: [[.22, 0, .22, .8], [.5, 0, .44, .8], [.78, 0, .78, .8], [.22, .8, .02, 1], [.44, .8, .5, 1], [.78, .8, .98, 1]], D: [[1, 0, 0, 1], [.5, .5, 1, 1]], E: [[1, .02, 0, .98]], F: [[0, .26, .28, 0], [.72, 1, 1, .74]], G: [[0, .16, .5, .06], [.5, .06, 1, .16]] };
  const svgTipo = k => `<svg viewBox="-2 -2 34 54" width="30" height="48" aria-hidden="true"><rect x="0" y="0" width="30" height="50" fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="1.5"/>${LINHAS_TIPO[k].map(([a, b, c2, d]) => `<line x1="${a * 30}" y1="${b * 50}" x2="${c2 * 30}" y2="${d * 50}" stroke="#c0392b" stroke-width="1.8" stroke-dasharray="3 2.2"/>`).join('')}</svg>`;
  const legendaTipos = () => `<details class="card" style="margin-bottom:14px"><summary style="cursor:pointer;font-weight:600">Tipos de ruptura (ABNT NBR 5739, Anexo A)</summary><div class="row" style="margin-top:10px;gap:18px">${C.TIPOS_RUPTURA.map(k => `<div style="text-align:center;width:92px"><b>${k}</b><div>${svgTipo(k)}</div><div class="small muted">${NOMES_TIPO[k]}</div></div>`).join('')}</div></details>`;
  /** Muda a idade de ruptura de um CP (null = volta para a idade original). */
  async function mudaIdade(cid, xid, nova) {
    const ref = S.db.doc('concretagens/' + cid);
    try {
      const sn = await ref.get(); if (!sn.exists) return;
      const c = { ...sn.data(), id: cid };
      if (C.temResultado(c, xid)) { toast('Este CP já tem resultado: desfaça o lançamento antes.'); return; }
      const cps = C.moverCp(c, xid, nova), x = cps.find(y => y.id === xid);
      await ref.update({ cps, aberta: C.aberta({ ...c, cps }), atualizadoEm: nowISO() });
      toast('CP ' + C.pad(x.n) + (nova === null ? ' voltou para ' : ' passa a romper aos ') + x.idade + ' dias (' + C.br(x.prev) + ').');
    } catch (e) { toast(erroDb(e)); }
  }
  /** Depois de lançar um resultado baixo: pergunta o que fazer com o outro CP do mesmo caminhão. */
  function decisaoIrmao(c, xid, val) {
    const depois = { ...c, res: { ...(c.res || {}), [xid]: val } };
    const x = (c.cps || []).find(y => y.id === xid); if (!x) return;
    const al = C.alertas(depois, S.cfg);
    const irmaos = (c.cps || []).filter(y => y.cam === x.cam && y.idade === x.idade && y.id !== xid && al.has(y.id));
    if (!irmaos.length) return;
    const a = al.get(irmaos[0].id), cam = (c.cam || []).findIndex(t => t.uid === x.cam) + 1;
    const nomes = irmaos.map(y => 'CP ' + C.pad(y.n)).join(', ');
    const contra = a.acao === 'contraprova';
    const txt = 'O CP ' + C.pad(x.n) + ' (' + cam + 'º caminhão) deu ' + C.fmtN(a.pct, 0) + '% do fck aos ' + x.idade + ' dias; o mínimo é ' + a.pmin + '%. ' + (contra ? 'A contraprova é obrigatória: o ' + nomes + ' fica para ' + a.alvo + ' dias e o resultado final sai no laudo ' + C.numeroLaudo(c, a.alvo, clienteDe(c), obraDe(c), S.cfg) + '.' : 'Consulte o cliente: romper o ' + nomes + ' agora ou adiar para ' + a.alvo + ' dias (laudo ' + C.numeroLaudo(c, a.alvo, clienteDe(c), obraDe(c), S.cfg) + ').');
    const m = modal(`<h2>${esc('CP ' + C.pad(x.n) + ' abaixo do mínimo')}</h2><p>${esc(txt)}</p><div class="row">${contra ? '' : '<button class="btn" data-m="depois">Decidir depois</button>'}<span class="sp"></span><button class="btn" data-m="agora">${esc(contra ? nomes + ' já foi rompido' : 'Romper ' + nomes + ' agora')}</button>${a.alvo ? `<button class="btn pri" data-m="mover">${esc((contra ? 'Reservar ' : 'Adiar ') + nomes + ' para ' + a.alvo + ' dias' + (contra ? ' (obrigatório)' : ''))}</button>` : ''}</div>`);
    m.onclick = async e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      m.onclick = null; fecharModal();
      if (b.dataset.m === 'mover') for (const y of irmaos) await mudaIdade(c.id, y.id, a.alvo);
      else if (b.dataset.m === 'agora') { const el = document.getElementById('cg-' + c.id + '-' + irmaos[0].id); if (el) el.focus(); }
    };
  }
  async function gravaRes(key, val) {
    const [cid, xid] = key.split('|');
    if (S.canWrite === false) { toast('Acesso somente de leitura.'); return false; }
    const c = getC(cid), x = c ? x0(c, xid) : {}, antes = c && c.res ? c.res[xid] : null;
    const em = nowISO(), hid = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const depois = val && !val.st && antes ? { ...antes, ...val } : val; // troca só do tipo de ruptura
    const h = C.registroHist({ id: xid, n: x.n, idade: x.idade }, antes, depois, S.me, em);
    return grava(S.db.doc('concretagens/' + cid).update({ res: { [xid]: val }, hist: { [hid]: h }, atualizadoEm: em }));
  }
  async function salvarCarga(el) {
    const key = el.dataset.rup, [cid, xid] = key.split('|'), c = getC(cid); if (!c) return;
    const r = C.resultado(c, xid) || {};
    const raw = el.value.trim();
    if (!raw) { if (r.st === 'ok') { if (await ask('Apagar resultado?', 'Remover a carga lançada para este CP?', 'Apagar', true)) await gravaRes(key, null); else el.value = String(r.carga).replace('.', ','); } return; }
    const v = C.num(raw);
    if (v === null || v <= 0) { toast('Carga inválida: "' + raw + '"'); return; }
    if (S.rupDate > C.hoje()) { toast('Não é possível lançar resultado com data futura (' + C.br(S.rupDate) + ').'); el.value = ''; return; }
    const un = S.cfg.ensaio.un, mpa = C.toMPa(v, un, S.cfg.ensaio.diam);
    if (r.st === 'ok' && C.num(r.carga) === v && r.un === un) return;
    if (!C.naFaixa(v, S.cfg.prensa) && !await ask('Fora da faixa calibrada', 'A leitura ' + raw + ' ' + un + ' está fora da faixa calibrada da prensa (' + S.cfg.prensa.faixaMin + ' a ' + S.cfg.prensa.faixaMax + ' ' + un + '). A classificação da máquina não vale fora dessa faixa. Gravar mesmo assim?', 'Gravar')) { el.focus(); return; }
    const fck = C.num(c.fck) || 0;
    if (fck && (mpa < fck * 0.25 || mpa > fck * 3) && !await ask('Valor fora do esperado', 'A carga ' + raw + ' ' + un + ' dá ' + C.fmtN(mpa, 1) + ' MPa (' + C.fmtN(mpa / fck * 100, 0) + '% do fck). Confirma?', 'Gravar')) { el.focus(); return; }
    const alc = alertasDe(c).get(xid);
    if (alc && alc.acao === 'contraprova' && !await ask('Contraprova obrigatória', 'O CP ' + C.pad(alc.origem) + ' deste caminhão deu ' + C.fmtN(alc.pct, 0) + '% do fck aos ' + x0(c, xid).idade + ' dias. Este CP deveria ficar para a contraprova aos ' + alc.alvo + ' dias. Lançar o resultado agora mesmo assim?', 'Lançar mesmo assim', true)) { el.value = ''; return; }
    const val = { st: 'ok', carga: v, un, mpa, dt: S.rupDate, tipo: tipoTmp[key] || r.tipo || '', obs: r.obs || '', por: S.me, em: nowISO() };
    if (await gravaRes(key, val)) decisaoIrmao(c, xid, val);
  }
  const x0 = (c, xid) => (c.cps || []).find(y => y.id === xid) || {};
  async function aposRes(cid) {
    try {
      const c = getC(cid); if (!c) return;
      const ab = C.aberta(c);
      if ((c.aberta !== false) !== ab) await S.db.doc('concretagens/' + cid).update({ aberta: ab });
    } catch (e) { /* recalculado na próxima gravação */ }
  }

  // ---------- Laudos ----------
  V.laudos = () => {
    if (!S.loaded.conc) return carregando();
    const ll = laudosLista();
    const f = S.laudoFiltro;
    const vis = ll.filter(x => (f === 'todos' || (f === 'pendentes' ? x.status !== 'emitido' : x.status === 'emitido')) && (!S.laudoObra || x.c.obraId === S.laudoObra));
    if (!S.laudoSel && vis.length) S.laudoSel = vis[0].c.id + '|' + vis[0].idade;
    const sel = ll.find(x => x.c.id + '|' + x.idade === S.laudoSel);
    return `
    <div class="head"><div><h1>Laudos</h1><div class="sub">O laudo de cada idade fica pronto quando todos os CPs dessa idade foram rompidos ou inutilizados.</div></div><span class="sp"></span>
      <select id="lfiltro" data-v="laudoFiltro" style="width:auto"><option value="pendentes" ${f === 'pendentes' ? 'selected' : ''}>A emitir / aguardando</option><option value="emitidos" ${f === 'emitidos' ? 'selected' : ''}>Emitidos</option><option value="todos" ${f === 'todos' ? 'selected' : ''}>Todos</option></select>
      <select data-v="laudoObra" style="width:auto" aria-label="Obra"><option value="">Todas as obras</option>${[...S.obras.values()].sort((a, b) => a.nome.localeCompare(b.nome)).map(o => `<option value="${esc(o.id)}" ${S.laudoObra === o.id ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select></div>
    <p class="small muted" style="margin-top:-6px">Os laudos emitidos ficam guardados no sistema. Para ver todos os de uma obra, inclusive os antigos, use <a href="#relatorios" data-a="rel-ir" data-t="laudos">Relatórios → Laudos emitidos</a>.</p>
    <div class="split">
      <div class="list" role="list">${vis.length ? vis.map(x => `<button class="li" role="listitem" data-laudo="${esc(x.c.id)}|${x.idade}" aria-current="${x.c.id + '|' + x.idade === S.laudoSel}"><b>Série ${serieStr(x.c)} · ${x.idade} dias</b><span class="small muted">${esc(nomeObra(x.c))} · ${C.br(x.prev)}</span><div style="margin-top:4px">${statusTag(x.status)} ${x.L ? `<span class="tag">${esc(x.L.certStr || '')} Rev. ${C.pad(x.L.rev || 0)}</span>${x.L.envios && x.L.envios.length ? ' <span class="tag ok">enviado</span>' : ''}` : `<span class="tag">${x.av.resolvidos}/${x.av.total} CPs</span>`}</div></button>`).join('') : '<div class="empty">Nada nesta lista.</div>'}</div>
      <div>${sel ? detalheLaudo(sel) : '<div class="empty">Selecione um laudo.</div>'}</div>
    </div>`;
  };
  function detalheLaudo(x) {
    const { c, idade, av, L, status } = x, o = obraDe(c), cl = clienteDe(c), dc = dec();
    const key = c.id + '|' + idade;
    const obs = S.laudoObs[key] ?? (L ? L.obs || '' : '');
    const concl = C.conclusao(av, S.cfg);
    return `<div class="card"><div class="row"><div><h2>Série ${serieStr(c)} · ${idade} dias ${L ? '· nº ' + esc(L.certStr || '') + ' Rev. ' + C.pad(L.rev || 0) : ''}</h2>
      <div class="small muted">${esc(nomeObra(c))} · ${esc(cl ? cl.nome : '')} · ${esc(c.peca || 'peça não informada')} · fck ${esc(c.fck)} MPa · moldado ${C.br(c.data)}</div></div><span class="sp"></span>${statusTag(status)}</div>
      ${status === 'alterado' ? '<p class="sit-warn">Os resultados mudaram depois da emissão. Emita uma nova revisão para enviar o laudo correto.</p>' : ''}
      ${concl && av.completo ? `<p style="border-left:3px solid var(--${av.fora.length ? (av.controle ? 'bad' : 'warn') : 'ok'});padding-left:10px">${esc(concl)}</p>` : ''}
      <div class="scroll"><table class="stack"><thead><tr><th>Cam.</th><th>NF</th><th>CP</th><th class="num">fc (MPa)</th><th class="num">% fck</th><th class="num">Exemplar</th><th>Situação</th></tr></thead><tbody>
      ${av.linhas.map(l => `<tr><td>${l.seq}º</td><td>${esc(l.t.nf || '—')}</td><td>${l.itens.map(i => C.pad(i.cp.n)).join(' · ')}</td><td class="num">${l.itens.map(i => i.r.st === 'perdido' ? 'inutil.' : i.mpa !== null ? C.fmtN(i.mpa, dc) : '—').join(' · ')}</td><td class="num">${l.itens.map(i => i.pct !== null ? `<span class="${i.baixo ? 'sit-bad' : ''}">${C.fmtN(i.pct, 1)}%</span>` : '—').join(' · ')}</td><td class="num"><b>${l.ex !== null ? C.fmtN(l.ex, dc) : '—'}</b></td><td class="${l.sit === 'Conforme' || l.sit === 'OK' ? 'sit-ok' : l.sit === 'Não conforme' ? 'sit-bad' : l.sit === 'Alerta' ? 'sit-warn' : 'muted'}">${esc(C.sitTexto(l, av))}${l.notas.length ? `<div class="small muted">${esc(l.notas.join('; '))}</div>` : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${av.n ? `<p class="small muted">Exemplares: ${av.n} · mínimo ${C.fmtN(av.min, dc)} · média ${C.fmtN(av.media, dc)} · máximo ${C.fmtN(av.max, dc)} MPa${av.sd !== null ? ' · desvio-padrão ' + C.fmtN(av.sd, 2) + ' MPa' : ''}</p>` : ''}
      <label class="f"><span>Observação deste laudo (sai no PDF)</span><textarea id="lobs" data-lobs="${esc(key)}">${esc(obs)}</textarea></label>
      <div class="gap" style="height:12px"></div>
      <div class="row"><button class="btn" data-a="laudo-previa" data-k="${esc(key)}">Prévia (PDF)</button><span class="sp"></span>
        ${!L ? `<button class="btn pri" data-a="laudo-emitir" data-k="${esc(key)}" ${av.completo ? '' : 'disabled'}>Emitir laudo</button>` : ''}
        ${L && status === 'emitido' ? `<button class="btn" data-a="laudo-email" data-k="${esc(key)}">Enviar por e-mail</button><button class="btn" data-a="laudo-rev" data-k="${esc(key)}">Nova revisão</button><button class="btn pri" data-a="laudo-baixar" data-k="${esc(key)}">Baixar PDF</button>` : ''}
        ${L && status === 'alterado' ? `<button class="btn pri" data-a="laudo-rev" data-k="${esc(key)}">Emitir Rev. ${C.pad((L.rev || 0) + 1)}</button>` : ''}
      </div>
      ${!av.completo ? `<p class="small muted">Faltam ${av.total - av.resolvidos} CP(s) desta idade para liberar a emissão.</p>` : ''}
      ${!L && av.completo && clienteDe(c) ? `<p class="small muted">Este laudo sai com o nº <b>${esc(C.numeroLaudo(c, idade, clienteDe(c), o, S.cfg))}</b>.</p>` : ''}
      ${L && L.arq ? `<p class="small muted">PDF guardado no sistema: emitido em ${esc(dataHora(L.arq.em))}${L.arq.por ? ' por ' + esc(L.arq.por) : ''}.</p>` : ''}
      ${L && L.envios && L.envios.length ? `<p class="small muted">Envios: ${L.envios.slice(-5).reverse().map(e => esc(dataHora(e.em) + ' · ' + (e.por || '?') + ' · ' + (e.meio === 'compartilhado' ? 'PDF compartilhado' : (e.para || []).join(', ')))).join('<br>')}</p>` : ''}
      ${!o ? '<p class="sit-bad">A obra desta série não está cadastrada.</p>' : ''}
    </div>`;
  }
  async function pdfLaudo(c, idade, L, obs) {
    const jsPDF = await jsPDFReady();
    const o = obraDe(c);
    return PDF.laudo(jsPDF, { Calc: C, cfg: S.cfg, logo: logo(), c, obra: o, cliente: clienteDe(c), idade, laudo: L, certStr: L ? (L.certStr || certStr(o, L.cert)) : '', obs });
  }
  const arqLaudo = (c, idade, L) => nomeArq('Relatorio ' + (L ? (L.certStr || '') + ' R' + C.pad(L.rev || 0) : 'PREVIA') + ' - ' + nomeObra(c) + ' - Serie ' + serieStr(c) + ' - ' + idade + ' dias') + '.pdf';
  async function proximoCert(obraId) {
    const n = await API('proximoCert', { obraId });
    const o = S.obras.get(obraId); if (o) S.obras.set(obraId, { ...o, proxCert: n + 1 });
    return n;
  }
  async function emitir(key, novaRev) {
    const [cid, idS] = key.split('|'), idade = +idS;
    if (S.canWrite === false) { toast('Acesso somente de leitura.'); return; }
    if (!S.cfg.rt.nome || !S.cfg.rt.crea) { toast('Cadastre o responsável técnico e o CREA em Configurações antes de emitir.'); return; }
    const c = getC(cid), o = obraDe(c); if (!c || !o) { toast('Série ou obra não encontrada.'); return; }
    const cl = clienteDe(c); if (!cl) { toast('Cadastre o cliente da obra ' + o.nome + ' antes de emitir.'); return; }
    const cv = C.calibVence(S.cfg.prensa);
    if (cv && cv.dias < 0 && !await ask('Calibração vencida', 'A calibração da prensa venceu em ' + C.br(cv.vence) + '. Emitir mesmo assim?', 'Emitir', true)) return;
    const av = C.avaliar(c, idade, S.cfg); if (!av.completo) { toast('Ainda há CPs pendentes nesta idade.'); return; }
    const atual = c.laudos && c.laudos[idS];
    if (novaRev && !await ask('Emitir nova revisão?', 'O relatório ' + (atual.certStr || '') + ' passará para a revisão ' + C.pad((atual.rev || 0) + 1) + '. Envie a nova versão ao cliente e descarte a anterior.', 'Emitir revisão')) return;
    const nLaudo = C.numeroLaudo(c, idade, cl, o, S.cfg);
    if (!novaRev && !await ask('Emitir laudo?', 'O laudo sai com o nº ' + nLaudo + '. O PDF fica guardado no sistema (por obra) e também é baixado.', 'Emitir')) return;
    try {
      let L;
      if (atual && novaRev) L = { ...atual, rev: (atual.rev || 0) + 1 };
      else if (atual) L = { ...atual };
      else L = { cert: null, rev: 0, certStr: nLaudo };
      L.em = nowISO(); L.por = S.me; L.sig = C.assinatura(c, idade); L.obs = S.laudoObs[key] ?? (atual ? atual.obs || '' : '');
      const depois = { ...c, laudos: { ...(c.laudos || {}), [idS]: L } };
      await S.db.doc('concretagens/' + cid).update({ laudos: { [idS]: L }, aberta: C.aberta(depois), atualizadoEm: nowISO() });
      delete S.laudoObs[key];
      toast('Laudo ' + L.certStr + ' Rev. ' + C.pad(L.rev) + ' emitido.');
      const buf = await pdfLaudo(depois, idade, L, L.obs);
      const nome = arqLaudo(depois, idade, L);
      await salvarArquivo(nome, buf);
      await arquivaLaudo(cid, idS, L, nome, buf);
    } catch (e) { toast('Falha ao emitir: ' + ((e && e.message) || e)); }
  }
  /** Guarda o PDF exatamente como foi emitido (cada revisão), para consulta por obra. */
  async function arquivaLaudo(cid, idS, L, nome, buf) {
    try {
      const a = await API('salvarArquivo', { nome, base64: await paraBase64(new Blob([buf], { type: 'application/pdf' })), tipo: 'application/pdf' });
      const arq = { id: a.id, nome, rev: L.rev || 0, em: L.em, por: L.por || '' };
      const c = getC(cid), atual = (c && c.laudos && c.laudos[idS]) || L;
      await S.db.doc('concretagens/' + cid).update({ laudos: { [idS]: { arq, arqs: [...(atual.arqs || []).filter(x => x.rev !== arq.rev), arq] } } });
    } catch (e) { toast('O laudo foi emitido e baixado, mas não foi possível guardar o PDF no sistema: ' + ((e && e.message) || e)); }
  }
  /** PDF guardado do laudo (ou gerado de novo, para laudos emitidos antes do arquivo existir). */
  async function pdfGuardado(c, idS) {
    const L = c.laudos && c.laudos[idS];
    if (L && L.arq && L.arq.id) {
      const r = await fetch('/api/arquivo?id=' + encodeURIComponent(L.arq.id), { headers: { 'x-codigo': S.codigo } });
      if (r.ok) return { blob: await r.blob(), nome: L.arq.nome || arqLaudo(c, +idS, L), guardado: true };
    }
    const buf = await pdfLaudo(c, +idS, L, L ? L.obs : '');
    return { blob: new Blob([buf], { type: 'application/pdf' }), nome: arqLaudo(c, +idS, L), guardado: false };
  }
  const dataHora = iso => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const podeCompartilhar = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })); } catch (e) { return false; } };
  /** Envio do laudo: e-mails do cadastro do cliente + novos e-mails; abre o app de e-mail ou compartilha o PDF (celular). */
  function modalEmail(c, idS) {
    const idade = +idS, L = c.laudos[idS], cl = clienteDe(c), t = textoEmail(c, idade, L);
    const cad = C.listaEmails(cl && cl.emails);
    const m = modal(`<h2>Enviar laudo ${esc(L.certStr || '')} Rev. ${C.pad(L.rev || 0)}</h2>
      <p class="small muted" style="margin-top:-4px">Cliente: ${esc(C.codCliente(cl) || 'não cadastrado')} · ${esc(nomeObra(c))} · série ${serieStr(c)} · ${idade} dias</p>
      <div class="f"><span>Para (e-mails do cadastro do cliente)</span>${cad.length ? cad.map(e => `<label class="chk"><input type="checkbox" name="para" value="${esc(e)}" checked> ${esc(e)}</label>`).join('') : '<div class="small sit-warn">Nenhum e-mail cadastrado para este cliente: digite abaixo.</div>'}</div>
      <label class="f"><span>Incluir outros e-mails (separe por vírgula)</span><input id="em-novos" inputmode="email" placeholder="ex.: engenharia@cliente.com.br"></label>
      ${cl ? '<label class="chk"><input type="checkbox" id="em-salvar" checked> Guardar os novos e-mails no cadastro do cliente</label>' : ''}
      <label class="f"><span>Assunto</span><input id="em-assunto" value="${esc(t.assunto)}"></label>
      <label class="f"><span>Mensagem</span><textarea id="em-corpo" rows="7">${esc(t.corpo)}</textarea></label>
      <p class="small muted">“Abrir e-mail” abre o seu app de e-mail com destinatários, assunto e mensagem prontos: anexe o PDF baixado em “Baixar PDF”. No celular, “Compartilhar PDF” já manda o arquivo anexado para o app escolhido (Gmail, Outlook, WhatsApp).</p>
      <div class="row"><button class="btn" data-m="x">Fechar</button><span class="sp"></span><button class="btn" data-m="copiar">Copiar texto</button><button class="btn" data-m="pdf">Baixar PDF</button>${podeCompartilhar() ? '<button class="btn" data-m="share">Compartilhar PDF</button>' : ''}<button class="btn pri" data-m="abrir">Abrir e-mail</button></div>`);
    const destinos = () => { const marc = [...m.querySelectorAll('input[name="para"]:checked')].map(i => i.value); const novos = C.listaEmails($('#em-novos').value); return { todos: C.listaEmails([...marc, ...novos].join(',')), novos: novos.filter(e => !cad.some(x => x.toLowerCase() === e.toLowerCase())) }; };
    const registra = async (meio, para) => {
      try {
        const atual = (getC(c.id) || c).laudos[idS] || L;
        await S.db.doc('concretagens/' + c.id).update({ laudos: { [idS]: { envios: [...(atual.envios || []), { meio, para, em: nowISO(), por: S.me || '' }] } } });
      } catch (e) { /* o envio em si já foi feito pelo app de e-mail */ }
    };
    const guardaNovos = async novos => { if (cl && novos.length && $('#em-salvar') && $('#em-salvar').checked) await grava(S.db.doc('clientes/' + cl.id).update({ emails: [...cad, ...novos].join(', ') }), 'E-mails guardados no cadastro do cliente.'); };
    m.onclick = async e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      const acao = b.dataset.m;
      if (acao === 'x') { fecharModal(); return; }
      const assunto = $('#em-assunto').value, corpo = $('#em-corpo').value;
      if (acao === 'copiar') { const d = destinos(); try { await navigator.clipboard.writeText('Para: ' + d.todos.join(', ') + '\nAssunto: ' + assunto + '\n\n' + corpo); toast('Texto copiado.'); } catch (er) { toast('Não foi possível copiar.'); } return; }
      if (acao === 'pdf') { try { const f = await pdfGuardado(c, idS); await salvarArquivo(f.nome, f.blob); } catch (er) { toast('Não foi possível baixar: ' + er.message); } return; }
      if (acao === 'share') {
        try { const f = await pdfGuardado(c, idS); await navigator.share({ files: [new File([f.blob], f.nome, { type: 'application/pdf' })], title: assunto, text: corpo }); await registra('compartilhado', destinos().todos); toast('PDF compartilhado.'); }
        catch (er) { if (er && er.name !== 'AbortError') toast('Não foi possível compartilhar: ' + er.message); }
        return;
      }
      if (acao === 'abrir') {
        const d = destinos(); if (!d.todos.length) { toast('Marque ou digite pelo menos um e-mail.'); return; }
        await guardaNovos(d.novos);
        await registra('e-mail', d.todos);
        fecharModal();
        location.href = 'mailto:' + d.todos.join(',') + '?subject=' + encodeURIComponent(assunto) + '&body=' + encodeURIComponent(corpo);
      }
    };
  }
  function textoEmail(c, idade, L) {
    const o = obraDe(c), cl = clienteDe(c), av = C.avaliar(c, idade, S.cfg);
    const para = cl && cl.emails ? cl.emails : '(cadastre os e-mails do cliente)';
    const assunto = 'Relatório de ensaio ' + (L.certStr || '') + ' – ruptura ' + idade + ' dias – ' + (o ? o.nome : '') + ' – série ' + serieStr(c);
    const corpo = 'Prezados,\n\nSegue em anexo o relatório de ensaio nº ' + (L.certStr || '') + ' (revisão ' + C.pad(L.rev || 0) + '), com os resultados de resistência à compressão aos ' + idade + ' dias dos corpos de prova moldados em ' + C.br(c.data) + (c.peca ? ' (' + c.peca + ')' : '') + ', obra ' + (o ? o.nome : '') + '.\n\n' + C.conclusao(av, S.cfg) + '\n\nAtenciosamente,\n' + (S.cfg.empresa.nome || 'MASTRATEC');
    return { para, assunto, corpo, tudo: 'Para: ' + para + '\nAssunto: ' + assunto + '\n\n' + corpo };
  }

  // ---------- Relatórios ----------
  const TIPOS_REL = [['horarios', 'Horários em campo'], ['historico', 'Histórico de rupturas'], ['laudos', 'Laudos emitidos']];
  const fimMes = de => C.addDays(C.addDays(de, 32).slice(0, 8) + '01', -1);
  function iniciaRel() { const de = C.hoje().slice(0, 8) + '01'; S.rel = { tipo: 'horarios', de, ate: fimMes(de), cli: '', obra: '', dados: null, mapa: new Map(), chave: '', carregando: false }; }
  const chaveRel = R => (R.tipo === 'horarios' ? 'p:' + R.de + ':' + R.ate : 'o:' + (R.obra || '*'));
  async function carregaRel(forca) {
    const R = S.rel, k = chaveRel(R);
    if (!S.db || (!forca && R.chave === k && R.dados) || (R.carregando && R.chave === k)) return;
    R.carregando = true; R.chave = k; R.dados = null; if (S.view === 'relatorios') render(true);
    try {
      let q = S.db.collection('concretagens');
      if (R.tipo === 'horarios') q = q.where('data', '>=', R.de).where('data', '<=', R.ate);
      else if (R.obra) q = q.where('obraId', '==', R.obra);
      const sn = await q.get();
      if (S.rel !== R || R.chave !== k) return;
      R.dados = sn.docs.map(d => ({ ...d.data(), id: d.id }));
      R.mapa = new Map(R.dados.map(c => [c.id, c]));
    } catch (e) { if (R.chave === k) { R.dados = []; toast(erroDb(e)); } }
    if (R.chave === k) { R.carregando = false; if (S.view === 'relatorios') render(true); }
  }
  /** Horários de cada concretagem, como estão na ficha (o almoço é o informado na ficha; a cobrança aplica a regra do cliente). */
  function dadosHorarios() {
    const R = S.rel; if (!R.dados) return null;
    const vis = R.dados.filter(c => C.isoDate(c.data) && c.data >= R.de && c.data <= R.ate && (!R.obra || c.obraId === R.obra) && (!R.cli || ((obraDe(c) || {}).clienteId === R.cli)))
      .sort((a, b) => String(a.data).localeCompare(String(b.data)) || (a.serie || 0) - (b.serie || 0))
      .map(c => {
        const perm = C.dmin(c.chegada, c.saida), alm = C.num(c.almocoMin), cam = c.cam || [];
        return { c, cl: clienteDe(c), perm, alm, liq: perm === null ? null : Math.max(0, perm - (alm || 0)), cam: cam.length, vol: C.volTotal(c),
          ini: cam.map(t => C.normHora(t.hIni)).find(Boolean) || '', fim: cam.map(t => C.normHora(t.hFim)).filter(Boolean).pop() || '' };
      });
    const ok = vis.filter(x => x.perm !== null), soma = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);
    return { vis, tot: { n: vis.length, sem: vis.length - ok.length, perm: soma(ok, x => x.perm), alm: soma(ok, x => x.alm), liq: soma(ok, x => x.liq), cam: soma(vis, x => x.cam), vol: soma(vis, x => x.vol) } };
  }
  function dadosHistorico() {
    const R = S.rel; if (!R.dados) return null;
    const out = [];
    for (const c of R.dados) if (!R.obra || c.obraId === R.obra) out.push(...C.historicoSerie(c));
    return out.sort((a, b) => String(b.em || '').localeCompare(String(a.em || '')));
  }
  function dadosLaudos() {
    const R = S.rel; if (!R.dados) return null;
    const out = [];
    for (const c of R.dados) if (!R.obra || c.obraId === R.obra) for (const [idS, L] of Object.entries(c.laudos || {})) if (L && L.em) out.push({ c, idS, idade: +idS, L });
    return out.sort((a, b) => String(b.L.em).localeCompare(String(a.L.em)));
  }
  const durTxt = m => (m === null || m === undefined ? '—' : C.fmtDur(m) || '0h00');
  const cargaTxt = h => (h.carga === null || h.carga === undefined ? '—' : String(h.carga).replace('.', ',') + ' ' + (h.un || ''));
  const antesTxt = h => (h.antes ? (h.antes.st === 'perdido' ? 'inutilizado' : cargaTxt(h.antes) + (h.antes.mpa !== null && h.antes.mpa !== undefined ? ' / ' + C.fmtN(h.antes.mpa, dec()) + ' MPa' : '') + (h.antes.tipo ? ' / tipo ' + h.antes.tipo : '')) : '');
  V.relatorios = () => {
    if (!S.rel) iniciaRel();
    const R = S.rel;
    if (R.chave !== chaveRel(R) && !R.carregando) setTimeout(() => carregaRel(), 0);
    const cls = [...S.clientes.values()].sort((a, b) => (a.num || 1e9) - (b.num || 1e9));
    const obs = [...S.obras.values()].filter(o => R.tipo !== 'horarios' || !R.cli || o.clienteId === R.cli).sort((a, b) => a.nome.localeCompare(b.nome));
    const selObra = (vazio) => `<label class="f" style="flex:2 1 220px"><span>Obra</span><select data-rel="obra"><option value="">${vazio}</option>${obs.map(o => `<option value="${esc(o.id)}" ${R.obra === o.id ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select></label>`;
    const filtros = R.tipo === 'horarios'
      ? `<label class="f" style="flex:1 1 140px"><span>Mês</span><input type="month" data-rel="mes" value="${esc(R.de.slice(0, 7))}"></label>
         <label class="f" style="flex:1 1 150px"><span>De</span><input type="date" data-rel="de" value="${esc(R.de)}"></label>
         <label class="f" style="flex:1 1 150px"><span>Até</span><input type="date" data-rel="ate" value="${esc(R.ate)}"></label>
         <label class="f" style="flex:2 1 220px"><span>Cliente</span><select data-rel="cli"><option value="">Todos</option>${cls.map(c => `<option value="${esc(c.id)}" ${R.cli === c.id ? 'selected' : ''}>${esc(C.codCliente(c))}</option>`).join('')}</select></label>${selObra('Todas')}`
      : selObra(R.tipo === 'historico' ? 'Selecione a obra…' : 'Todas as obras');
    const pronto = R.dados && !R.carregando && !(R.tipo === 'historico' && !R.obra);
    let corpo;
    if (R.tipo === 'historico' && !R.obra) corpo = '<div class="empty">Escolha a obra para ver todos os lançamentos de ruptura: CP, resultado, data e hora e quem lançou.</div>';
    else if (!pronto) corpo = '<div class="empty">Carregando…</div>';
    else if (R.tipo === 'horarios') {
      const H = dadosHorarios(), t = H.tot;
      corpo = H.vis.length ? `<div class="card"><div class="row"><h2>${t.n} concretagem(ns)</h2><span class="sp"></span><span class="small muted">Permanência ${durTxt(t.perm)} · almoço ${durTxt(t.alm)} · líquidas <b>${durTxt(t.liq)}</b></span></div>
        ${t.sem ? `<p class="small sit-warn">${t.sem} ficha(s) sem chegada ou saída da equipe: complete a ficha para entrar no total.</p>` : ''}
        <div class="scroll"><table><thead><tr><th>Data</th><th>Série</th><th>Cliente / obra</th><th>Peça</th><th class="c">Chegada</th><th class="c">Saída</th><th class="c">Almoço</th><th class="num">Permanência</th><th class="num">Horas líq.</th><th class="c">Descarga</th><th class="num">Cam.</th><th class="num">m³</th></tr></thead><tbody>
        ${H.vis.map(x => `<tr class="click" data-ficha="${esc(x.c.id)}"><td class="nw">${C.br(x.c.data)} <span class="small muted">${C.DIAS[C.dow(x.c.data)].slice(0, 3)}</span></td><td>${serieStr(x.c)}${x.c.ficha ? `<div class="small muted">ficha ${esc(x.c.ficha)}</div>` : ''}</td><td>${esc(x.cl ? x.cl.nome : '—')}<div class="small muted">${esc(nomeObra(x.c))}</div></td><td class="small">${esc(x.c.peca || '—')}</td><td class="c">${esc(x.c.chegada || '—')}</td><td class="c">${esc(x.c.saida || '—')}</td><td class="c">${x.alm !== null ? x.alm + ' min' : '<span class="muted">—</span>'}</td><td class="num">${x.perm !== null ? durTxt(x.perm) : '<span class="sit-warn">sem horário</span>'}</td><td class="num"><b>${durTxt(x.liq)}</b></td><td class="c nw">${x.ini || x.fim ? esc((x.ini || '?') + '–' + (x.fim || '?')) : '—'}</td><td class="num">${x.cam}</td><td class="num">${C.fmtN(x.vol, 1)}</td></tr>`).join('')}
        </tbody><tfoot><tr><th colspan="7">Total</th><th class="num">${durTxt(t.perm)}</th><th class="num">${durTxt(t.liq)}</th><th></th><th class="num">${t.cam}</th><th class="num">${C.fmtN(t.vol, 1)}</th></tr></tfoot></table></div>
        <p class="small muted">Horários conforme as fichas de campo. Almoço: o informado na ficha (em branco = não descontado aqui). Na Cobrança vale a regra de almoço do cliente.</p></div>` : '<div class="empty">Nenhuma concretagem no período.</div>';
    } else if (R.tipo === 'historico') {
      const L = dadosHistorico();
      corpo = L.length ? `<div class="card"><div class="row"><h2>${L.length} lançamento(s) · ${esc((S.obras.get(R.obra) || {}).nome || '')}</h2></div>
        <div class="scroll"><table><thead><tr><th>Registrado em</th><th>Por</th><th>Série</th><th class="c">CP</th><th class="c">Idade</th><th>Ação</th><th class="num">Carga</th><th class="num">fc (MPa)</th><th class="c">Tipo</th><th>Ensaio</th><th>Valor anterior</th></tr></thead><tbody>
        ${L.map(h => `<tr><td class="nw">${esc(dataHora(h.em))}${h.original ? '<div class="small muted">registro anterior ao histórico</div>' : ''}</td><td>${esc(h.por || '—')}</td><td>${serieStr(h.c)}</td><td class="c"><b>${C.pad(h.cp)}</b></td><td class="c">${h.idade} d</td><td class="${h.acao === 'apagado' || h.acao === 'corrigido' ? 'sit-warn' : ''}">${esc(h.acao)}${h.obs ? `<div class="small muted">${esc(h.obs)}</div>` : ''}</td><td class="num">${esc(cargaTxt(h))}</td><td class="num">${h.mpa !== null && h.mpa !== undefined ? C.fmtN(h.mpa, dec()) : '—'}</td><td class="c">${esc(h.tipo || '—')}</td><td class="nw">${h.dt ? C.br(h.dt) : '—'}</td><td class="small">${esc(antesTxt(h))}</td></tr>`).join('')}
        </tbody></table></div></div>` : '<div class="empty">Nenhum resultado lançado nesta obra ainda.</div>';
    } else {
      const L = dadosLaudos();
      corpo = L.length ? `<div class="card"><div class="row"><h2>${L.length} laudo(s) emitido(s)${R.obra ? ' · ' + esc((S.obras.get(R.obra) || {}).nome || '') : ''}</h2></div>
        <div class="scroll"><table><thead><tr><th>Nº do laudo</th><th>Série</th><th>Obra</th><th class="c">Idade</th><th>Moldagem</th><th>Emitido em</th><th>Por</th><th>Envio</th><th></th></tr></thead><tbody>
        ${L.map(x => { const e = (x.L.envios || []).slice(-1)[0]; return `<tr><td><b>${esc(x.L.certStr || '—')}</b> <span class="small muted">Rev. ${C.pad(x.L.rev || 0)}</span></td><td>${serieStr(x.c)}</td><td>${esc(nomeObra(x.c))}</td><td class="c">${x.idade} d</td><td>${C.br(x.c.data)}</td><td class="nw">${esc(dataHora(x.L.em))}</td><td>${esc(x.L.por || '—')}</td><td class="small">${e ? esc(dataHora(e.em) + (e.meio === 'compartilhado' ? ' · PDF compartilhado' : ' · ' + (e.para || []).join(', '))) : '<span class="muted">não enviado</span>'}</td><td class="nw"><button class="btn sm" data-a="laudo-baixar" data-k="${esc(x.c.id + '|' + x.idS)}">PDF</button>${x.L.arq ? '' : ' <span class="small muted" title="Emitido antes do arquivo de laudos: o PDF é gerado de novo">*</span>'}</td></tr>`; }).join('')}
        </tbody></table></div>${L.some(x => !x.L.arq) ? '<p class="small muted">* Laudo emitido antes do arquivamento automático: o PDF é gerado de novo com os dados gravados.</p>' : ''}</div>` : '<div class="empty">Nenhum laudo emitido' + (R.obra ? ' nesta obra' : '') + '.</div>';
    }
    return `
    <div class="head"><div><h1>Relatórios</h1><div class="sub">Relatórios a partir das fichas, dos lançamentos de ruptura e dos laudos emitidos.</div></div></div>
    <div class="row" style="gap:6px;margin-bottom:12px">${TIPOS_REL.map(([k, l]) => `<button class="btn ${R.tipo === k ? 'pri' : ''}" data-a="rel-tipo" data-t="${k}" aria-pressed="${R.tipo === k}">${l}</button>`).join('')}<a class="btn" href="#cobranca">Fechamento por cliente</a></div>
    <div class="card"><div class="row" style="align-items:flex-end;gap:10px">${filtros}
      ${R.tipo !== 'laudos' ? `<button class="btn pri" data-a="rel-pdf" style="align-self:flex-end" ${pronto ? '' : 'disabled'}>PDF</button>` : ''}<button class="btn" data-a="rel-xlsx" style="align-self:flex-end" ${pronto ? '' : 'disabled'}>Excel</button><button class="btn" data-a="rel-atualiza" style="align-self:flex-end" title="Buscar de novo">Atualizar</button></div></div><div class="gap"></div>
    ${corpo}`;
  };
  function filtroTxt() {
    const R = S.rel, p = [];
    if (R.tipo === 'horarios') { p.push('Período: ' + C.br(R.de) + ' a ' + C.br(R.ate)); if (R.cli) p.push('Cliente: ' + C.codCliente(S.clientes.get(R.cli))); }
    if (R.obra) p.push('Obra: ' + ((S.obras.get(R.obra) || {}).nome || ''));
    return p.join(' · ');
  }
  async function relPdf() {
    const R = S.rel, jsPDF = await jsPDFReady();
    let ctx, nome;
    if (R.tipo === 'horarios') {
      const H = dadosHorarios(), t = H.tot;
      ctx = { titulo: 'RELATÓRIO DE HORÁRIOS EM CAMPO', linha2: filtroTxt(), direita: ['Horários em campo', C.br(R.de) + ' a ' + C.br(R.ate), t.n + ' concretagem(ns)'],
        cab: ['Data', 'Dia', 'Série', 'Ficha', 'Cliente', 'Obra', 'Peça', 'Chegada', 'Saída', 'Almoço', 'Permanência', 'Horas líq.', 'Descarga', 'Cam.', 'Vol. (m³)'],
        linhas: H.vis.map(x => [C.br(x.c.data), C.DIAS[C.dow(x.c.data)].slice(0, 3), serieStr(x.c), x.c.ficha || '—', { content: x.cl ? x.cl.nome : '—', styles: { halign: 'left' } }, { content: nomeObra(x.c), styles: { halign: 'left' } }, { content: x.c.peca || '—', styles: { halign: 'left' } }, x.c.chegada || '—', x.c.saida || '—', x.alm !== null ? x.alm + ' min' : '—', x.perm !== null ? durTxt(x.perm) : 'sem horário', durTxt(x.liq), x.ini || x.fim ? (x.ini || '?') + '–' + (x.fim || '?') : '—', String(x.cam), C.fmtN(x.vol, 1)]),
        pe: ['Total', '', String(t.n), '', '', '', '', '', '', durTxt(t.alm), durTxt(t.perm), durTxt(t.liq), '', String(t.cam), C.fmtN(t.vol, 1)],
        colunas: { 0: { cellWidth: 17 }, 1: { cellWidth: 9 }, 2: { cellWidth: 11 }, 3: { cellWidth: 10 }, 4: { cellWidth: 32 }, 5: { cellWidth: 32 }, 7: { cellWidth: 13 }, 8: { cellWidth: 13 }, 9: { cellWidth: 14 }, 10: { cellWidth: 17 }, 11: { cellWidth: 15 }, 12: { cellWidth: 20 }, 13: { cellWidth: 9 }, 14: { cellWidth: 13 } },
        notas: ['Horários conforme as fichas de campo. Almoço conforme informado na ficha.' + (t.sem ? ' ' + t.sem + ' ficha(s) sem chegada ou saída da equipe.' : '')], rodape: 'Horários em campo', vazio: 'Nenhuma concretagem no período.' };
      nome = 'Horarios em campo ' + C.br(R.de).replace(/\//g, '-') + ' a ' + C.br(R.ate).replace(/\//g, '-');
    } else {
      const L = dadosHistorico(), ob = (S.obras.get(R.obra) || {}).nome || '';
      ctx = { titulo: 'HISTÓRICO DE LANÇAMENTOS DE RUPTURA', linha2: filtroTxt(), direita: ['Histórico de rupturas', ob, L.length + ' lançamento(s)'],
        cab: ['Registrado em', 'Por', 'Série', 'CP', 'Idade', 'Ação', 'Carga', 'fc (MPa)', 'Tipo', 'Ensaio', 'Valor anterior'],
        linhas: L.map(h => [dataHora(h.em) + (h.original ? ' *' : ''), h.por || '—', serieStr(h.c), C.pad(h.cp), h.idade + ' d', h.acao + (h.obs ? ': ' + h.obs : ''), cargaTxt(h), h.mpa !== null && h.mpa !== undefined ? C.fmtN(h.mpa, dec()) : '—', h.tipo || '—', h.dt ? C.br(h.dt) : '—', { content: antesTxt(h), styles: { halign: 'left' } }]),
        colunas: { 0: { cellWidth: 28 }, 1: { cellWidth: 26 }, 2: { cellWidth: 13 }, 3: { cellWidth: 10 }, 4: { cellWidth: 11 }, 5: { cellWidth: 34 }, 6: { cellWidth: 18 }, 7: { cellWidth: 15 }, 8: { cellWidth: 11 }, 9: { cellWidth: 18 } },
        notas: L.some(h => h.original) ? ['* Registro anterior ao histórico: data, hora e autor gravados junto com o resultado.'] : [], rodape: 'Histórico de rupturas · ' + ob, vazio: 'Nenhum lançamento.' };
      nome = 'Historico de rupturas ' + ob;
    }
    const buf = PDF.tabela(jsPDF, { Calc: C, cfg: S.cfg, logo: logo(), ...ctx });
    await salvarArquivo(nomeArq(nome) + '.pdf', buf);
  }
  async function relXlsx() {
    const R = S.rel; await lib('xlsx'); const X = window.XLSX;
    let linhas, aba, nome;
    if (R.tipo === 'horarios') {
      linhas = dadosHorarios().vis.map(x => ({ Data: C.br(x.c.data), Dia: C.DIAS[C.dow(x.c.data)], 'Série': serieStr(x.c), Ficha: x.c.ficha || '', 'Nº cliente': x.cl && x.cl.num ? C.pad(x.cl.num, 4) : '', Cliente: x.cl ? x.cl.nome : '', Obra: nomeObra(x.c), 'Peça': x.c.peca || '', Chegada: x.c.chegada || '', 'Saída': x.c.saida || '', 'Almoço (min)': x.alm ?? '', 'Permanência (h)': x.perm !== null ? +(x.perm / 60).toFixed(2) : '', 'Horas líquidas (h)': x.liq !== null ? +(x.liq / 60).toFixed(2) : '', 'Início 1ª descarga': x.ini, 'Fim última descarga': x.fim, 'Caminhões': x.cam, 'Volume (m³)': x.vol }));
      aba = 'Horários'; nome = 'Horarios em campo ' + C.br(R.de).replace(/\//g, '-') + ' a ' + C.br(R.ate).replace(/\//g, '-');
    } else if (R.tipo === 'historico') {
      linhas = dadosHistorico().map(h => ({ 'Registrado em': dataHora(h.em), Por: h.por || '', 'Série': serieStr(h.c), Obra: nomeObra(h.c), CP: h.cp, 'Idade (d)': h.idade, 'Ação': h.acao, Carga: h.carga ?? '', Unidade: h.un || '', 'fc (MPa)': h.mpa ?? '', Tipo: h.tipo || '', 'Data do ensaio': h.dt ? C.br(h.dt) : '', Obs: h.obs || '', 'Valor anterior': antesTxt(h), Origem: h.original ? 'registro anterior ao histórico' : '' }));
      aba = 'Histórico'; nome = 'Historico de rupturas ' + ((S.obras.get(R.obra) || {}).nome || '');
    } else {
      linhas = dadosLaudos().map(x => { const e = (x.L.envios || []).slice(-1)[0]; return { 'Nº do laudo': x.L.certStr || '', 'Revisão': x.L.rev || 0, 'Série': serieStr(x.c), Obra: nomeObra(x.c), Cliente: C.codCliente(clienteDe(x.c)), 'Idade (d)': x.idade, Moldagem: C.br(x.c.data), 'Emitido em': dataHora(x.L.em), Por: x.L.por || '', 'PDF guardado': x.L.arq ? 'sim' : 'não', 'Último envio': e ? dataHora(e.em) : '', 'Enviado para': e ? (e.para || []).join(', ') : '' }; });
      aba = 'Laudos'; nome = 'Laudos emitidos' + (R.obra ? ' ' + ((S.obras.get(R.obra) || {}).nome || '') : '');
    }
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(linhas.length ? linhas : [{ Aviso: 'Sem dados' }]), aba);
    await salvarArquivo(nomeArq(nome) + '.xlsx', new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })]));
  }

  // ---------- Cobrança ----------
  function iniciaCob() { const D = C.hoje(); const de = D.slice(0, 8) + '01'; const fim = C.addDays(C.addDays(de, 32).slice(0, 8) + '01', -1); S.cob = { de, ate: fim, cli: '', dados: null, carregando: false }; carregaCob(); }
  async function carregaCob() {
    if (!S.db || !S.cob) return;
    S.cob.carregando = true; S.cob.dados = null; if (S.view === 'cobranca') render(true);
    try {
      const ini = C.addDays(S.cob.de, -100);
      let s;
      try { s = await S.db.collection('concretagens').where('data', '>=', ini).where('data', '<=', S.cob.ate).get(); }
      catch (e) { if (e && e.code === 'invalid_argument') s = await S.db.collection('concretagens').where('data', '>=', ini).get(); else throw e; }
      S.cob.dados = s.docs.map(d => ({ ...d.data(), id: d.id })).filter(c => c.data <= S.cob.ate);
    } catch (e) { toast(erroDb(e)); S.cob.dados = []; }
    S.cob.carregando = false; if (S.view === 'cobranca') render(true);
  }
  function calcCob() {
    const { de, ate, cli, dados } = S.cob;
    const visitas = [], cps = new Map();
    for (const c of dados || []) {
      const cl = clienteDe(c), clid = cl ? cl.id : '';
      if (cli && clid !== cli) continue;
      const R = C.regraCob(S.cfg, cl);
      if (c.data >= de && c.data <= ate) visitas.push({ c, cl, R, v: C.cobrancaVisita(c, R) });
      for (const x of c.cps || []) {
        const r = C.resultado(c, x.id);
        if (r && r.st === 'ok' && r.dt >= de && r.dt <= ate) {
          const k = clid + '|' + c.obraId; if (!cps.has(k)) cps.set(k, { cl, c, n: 0, valor: C.num(R.cp) || 0 }); cps.get(k).n++;
        }
      }
    }
    visitas.sort((a, b) => String(a.c.data).localeCompare(String(b.c.data)) || a.c.serie - b.c.serie);
    const cpl = [...cps.values()];
    const totV = visitas.reduce((s, x) => s + (x.v.ok ? x.v.total : 0), 0), totC = cpl.reduce((s, x) => s + x.n * x.valor, 0);
    return { visitas, cpl, totV, totC };
  }
  V.cobranca = () => {
    const S2 = S.cob; if (!S2) return carregando();
    const cls = [...S.clientes.values()].sort((a, b) => a.nome.localeCompare(b.nome));
    const R = S.cfg.cob;
    const regra = R.modo === 'hora' ? `hora técnica ${brl(C.num(R.horaTec) || 0)}/h, mínimo de ${R.minimoH} h` : `diária ${brl(C.num(R.diaria) || 0)} com franquia de ${R.franquiaH} h + ${brl(C.num(R.horaExc) || 0)}/h excedente`;
    const res = S2.dados ? calcCob() : null;
    return `
    <div class="head"><div><h1>Cobrança</h1><div class="sub">Regra padrão: ${esc(regra)}${R.descontaAlmoco ? `; almoço descontado (${esc(R.almocoMin)} min se não informado na ficha)` : '; almoço não descontado'}${C.num(R.fds) ? `; +${esc(R.fds)}% em sábado/domingo` : ''}. Clientes com regra própria usam a deles.</div></div></div>
    <div class="card"><div class="row">
      <label class="f" style="flex:1 1 140px"><span>Mês</span><input type="month" id="cob-mes" data-cob="mes" value="${esc(S2.de.slice(0, 7))}"></label>
      <label class="f" style="flex:1 1 150px"><span>De</span><input type="date" id="cob-de" data-cob="de" value="${esc(S2.de)}"></label>
      <label class="f" style="flex:1 1 150px"><span>Até</span><input type="date" id="cob-ate" data-cob="ate" value="${esc(S2.ate)}"></label>
      <label class="f" style="flex:2 1 220px"><span>Cliente</span><select data-cob="cli"><option value="">Todos</option>${cls.map(c => `<option value="${esc(c.id)}" ${c.id === S2.cli ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
      <button class="btn pri" data-a="cob-pdf" style="align-self:flex-end" ${res ? '' : 'disabled'}>${S2.cli ? 'Fechamento do cliente (PDF)' : 'Fechamento por cliente (PDF)'}</button>
      <button class="btn" data-a="cob-xlsx" style="align-self:flex-end" ${res ? '' : 'disabled'}>Exportar Excel</button></div>
      <p class="small muted" style="margin:8px 0 0">Fechamento: um bloco por cliente com as concretagens (chegada, saída, descarga, horas, caminhões, volume, CPs moldados) e os CPs ensaiados no período. Sem valores cadastrados, sai só com quantidades e horas.</p></div><div class="gap"></div>
    ${!res ? '<div class="empty">Carregando o período…</div>' : `
    <div class="grid g4"><div class="kpi"><b>${brl(res.totV + res.totC)}</b><span>total do período</span></div><div class="kpi"><b>${res.visitas.length}</b><span>visitas (concretagens)</span></div><div class="kpi"><b>${C.fmtDur(res.visitas.reduce((s, x) => s + (x.v.ok ? x.v.liqMin : 0), 0))}</b><span>horas líquidas em obra</span></div><div class="kpi"><b>${res.cpl.reduce((s, x) => s + x.n, 0)}</b><span>CPs ensaiados no período</span></div></div><div class="gap"></div>
    ${(() => { const F = fechCob(); return F.length ? `<div class="card"><h2>Resumo por cliente</h2><div class="scroll"><table><thead><tr><th>Cliente</th><th class="num">Concretagens</th><th class="num">Horas líquidas</th><th class="num">Caminhões</th><th class="num">Volume (m³)</th><th class="num">CPs moldados</th><th class="num">CPs ensaiados</th><th class="num">Total</th></tr></thead><tbody>${F.map(g => `<tr><td>${esc(g.cl ? g.cl.nome : 'Sem cliente')}${g.tot.semHorario ? ` <span class="tag warn">${g.tot.semHorario} sem horário</span>` : ''}</td><td class="num">${g.tot.visitas}</td><td class="num">${C.fmtDur(g.tot.liq) || '0h00'}</td><td class="num">${g.tot.cam}</td><td class="num">${C.fmtN(g.tot.vol, 1)}</td><td class="num">${g.tot.cpsMold}</td><td class="num">${g.tot.cpsEns}</td><td class="num">${g.temValor ? '<b>' + brl(g.tot.total) + '</b>' : '<span class="muted">a definir</span>'}</td></tr>`).join('')}</tbody></table></div></div><div class="gap"></div>` : ''; })()}
    <div class="card"><h2>Visitas</h2>${res.visitas.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Data</th><th>Série</th><th>Obra / cliente</th><th>Chegada</th><th>Saída</th><th class="num">Almoço</th><th class="num">Horas líquidas</th><th>Regra</th><th class="num">Diária / horas</th><th class="num">Excedente</th><th class="num">Acréscimo</th><th class="num">Total</th></tr></thead><tbody>
      ${res.visitas.map(({ c, cl, v }) => v.ok ? `<tr class="click" data-ficha="${esc(c.id)}"><td class="nw">${C.br(c.data)}${C.dow(c.data) === 0 || C.dow(c.data) === 6 ? ' <span class="tag">' + C.DIAS[C.dow(c.data)] + '</span>' : ''}</td><td>${serieStr(c)}</td><td>${esc(nomeObra(c))}<div class="small muted">${esc(cl ? cl.nome : '')}</div></td><td>${esc(c.chegada)}</td><td>${esc(c.saida)}</td><td class="num">${v.alm} min</td><td class="num">${C.fmtDur(v.liqMin)}</td><td>${v.modo === 'hora' ? 'hora técnica' : 'diária'}</td><td class="num">${v.modo === 'hora' ? C.fmtDur(v.cobMin) + ' × ' + brl(v.horaTec) : brl(v.diaria)}</td><td class="num">${v.modo === 'hora' ? '' : C.fmtDur(v.excMin) + ' · ' + brl(v.valExc)}</td><td class="num">${v.acresc ? brl(v.acresc) : ''}</td><td class="num"><b>${brl(v.total)}</b></td></tr>` : `<tr class="click" data-ficha="${esc(c.id)}"><td>${C.br(c.data)}</td><td>${serieStr(c)}</td><td>${esc(nomeObra(c))}</td><td colspan="9" class="sit-warn">Sem horário de chegada/saída: complete a ficha para cobrar</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Nenhuma concretagem no período.</div>'}</div>
    <div class="gap"></div><div class="card"><h2>Corpos de prova ensaiados no período</h2>${res.cpl.length ? `<table><thead><tr><th>Cliente</th><th>Obra</th><th class="num">CPs</th><th class="num">Valor unitário</th><th class="num">Total</th></tr></thead><tbody>${res.cpl.map(x => `<tr><td>${esc(x.cl ? x.cl.nome : '—')}</td><td>${esc(nomeObra(x.c))}</td><td class="num">${x.n}</td><td class="num">${brl(x.valor)}</td><td class="num">${brl(x.n * x.valor)}</td></tr>`).join('')}</tbody></table>${res.totC ? '' : '<p class="small muted">Valor por CP ensaiado está zerado (cobrança só por visita). Ajuste em Configurações se cobrar por CP.</p>'}` : '<div class="empty">Nenhum CP ensaiado no período.</div>'}</div>`}`;
  };
  const fechCob = () => S.cob && S.cob.dados ? C.fechamento(S.cob.dados, S.cob.de, S.cob.ate, S.cfg, clienteDe, obraDe, S.cob.cli || undefined) : [];
  const periodoCob = () => { const { de, ate } = S.cob; return de.slice(8) === '01' && C.addDays(ate, 1).slice(8) === '01' && de.slice(0, 7) === ate.slice(0, 7) ? de.slice(0, 7) : C.br(de).replace(/\//g, '-') + ' a ' + C.br(ate).replace(/\//g, '-'); };
  async function cobPdf() {
    if (!S.cob || !S.cob.dados) return;
    const jsPDF = await jsPDFReady();
    const F = fechCob();
    const buf = PDF.fechamento(jsPDF, { Calc: C, cfg: S.cfg, logo: logo(), F, de: S.cob.de, ate: S.cob.ate, emitido: C.hoje() });
    const cl = S.cob.cli ? S.clientes.get(S.cob.cli) : null;
    await salvarArquivo(nomeArq('Fechamento ' + (cl ? cl.nome : 'clientes') + ' ' + periodoCob()) + '.pdf', buf);
  }
  async function cobXlsx() {
    const res = calcCob(); if (!res) return;
    await lib('xlsx'); const X = window.XLSX;
    const vis = res.visitas.map(({ c, cl, v }) => ({ Data: C.br(c.data), 'Série': serieStr(c), Cliente: cl ? cl.nome : '', Obra: nomeObra(c), 'Peça': c.peca || '', fck: c.fck, Chegada: c.chegada || '', 'Saída': c.saida || '', 'Caminhões': (c.cam || []).length, 'Volume (m³)': C.volTotal(c), 'CPs moldados': (c.cps || []).length, 'Almoço (min)': v.ok ? v.alm : '', 'Horas líquidas': v.ok ? +(v.liqMin / 60).toFixed(2) : '', Regra: v.ok ? (v.modo === 'hora' ? 'hora técnica' : 'diária') : 'sem horário', 'Diária (R$)': v.ok ? v.diaria : '', 'Horas cobradas': v.ok && v.modo === 'hora' ? +(v.cobMin / 60).toFixed(2) : '', 'Excedente (h)': v.ok && v.modo !== 'hora' ? +(v.excMin / 60).toFixed(2) : '', 'Valor excedente (R$)': v.ok ? v.valExc : '', 'Acréscimo FDS (R$)': v.ok ? v.acresc : '', 'Total (R$)': v.ok ? v.total : 0 }));
    const cps = res.cpl.map(x => ({ Cliente: x.cl ? x.cl.nome : '', Obra: nomeObra(x.c), 'CPs ensaiados': x.n, 'Valor unitário (R$)': x.valor, 'Total (R$)': +(x.n * x.valor).toFixed(2) }));
    const wb = X.utils.book_new();
    const resumo = fechCob().map(g => ({ Cliente: g.cl ? g.cl.nome : 'Sem cliente', Concretagens: g.tot.visitas, 'Sem horário': g.tot.semHorario, 'Permanência (h)': +(g.tot.perm / 60).toFixed(2), 'Almoço (h)': +(g.tot.alm / 60).toFixed(2), 'Horas líquidas (h)': +(g.tot.liq / 60).toFixed(2), Caminhões: g.tot.cam, 'Volume (m³)': +g.tot.vol.toFixed(2), 'CPs moldados': g.tot.cpsMold, 'CPs ensaiados': g.tot.cpsEns, 'CPs inutilizados': g.tot.perdidos, 'Ensaiados por idade': Object.entries(g.tot.porIdade).map(([k, n]) => n + ' aos ' + k + ' d').join('; '), 'Visitas (R$)': g.temValor ? g.tot.valV : '', 'CPs (R$)': g.temValor ? g.tot.valC : '', 'Total (R$)': g.temValor ? g.tot.total : 'a definir' }));
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(resumo.length ? resumo : [{ Aviso: 'Sem movimento no período' }]), 'Resumo por cliente');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(vis.length ? vis : [{ Aviso: 'Sem visitas no período' }]), 'Visitas');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(cps.length ? cps : [{ Aviso: 'Sem CPs no período' }]), 'CPs ensaiados');
    const buf = X.write(wb, { type: 'array', bookType: 'xlsx' });
    await salvarArquivo(nomeArq('Cobranca ' + C.br(S.cob.de).replace(/\//g, '-') + ' a ' + C.br(S.cob.ate).replace(/\//g, '-')) + '.xlsx', new Blob([buf]));
  }

  // ---------- Cadastros ----------
  V.cadastros = () => {
    const cls = [...S.clientes.values()].sort((a, b) => (a.num || 1e9) - (b.num || 1e9) || a.nome.localeCompare(b.nome));
    const obs = [...S.obras.values()].sort((a, b) => a.nome.localeCompare(b.nome));
    return `
    <div class="head"><div><h1>Cadastros</h1><div class="sub">Clientes (interessados) e obras. Cada cliente novo recebe um número automático, que nunca se repete. O nº do laudo sai como ${esc(C.numeroLaudo({ serie: 1 }, 28, { nome: 'CLIENTE', num: 1 }, null, S.cfg))} (sigla do cliente, série e idade).</div></div></div>
    <div class="grid g2">
      <div class="card"><div class="row"><h2>Clientes</h2><span class="sp"></span><button class="btn sm" data-a="cli-novo">+ Cliente</button></div>
        ${cls.length ? `<table><thead><tr><th class="num">Nº</th><th>Nome</th><th>E-mails para laudo</th><th>Cobrança</th></tr></thead><tbody>${cls.map(c => `<tr class="click" data-cli="${esc(c.id)}"><td class="num"><b>${c.num ? C.pad(c.num, 4) : '—'}</b></td><td>${esc(c.nome)}<div class="small muted">sigla ${esc(C.siglaCliente(c))}${c.cnpj ? ' · ' + esc(c.cnpj) : ''}</div></td><td class="small">${esc(c.emails || '—')}</td><td>${c.cobOn ? '<span class="tag acc">própria</span>' : '<span class="tag">padrão</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhum cliente.</div>'}</div>
      <div class="card"><div class="row"><h2>Obras</h2><span class="sp"></span><button class="btn sm" data-a="obra-nova">+ Obra</button></div>
        ${obs.length ? `<table><thead><tr><th>Obra</th><th>Cliente</th><th>Código</th></tr></thead><tbody>${obs.map(o => `<tr class="click" data-obra="${esc(o.id)}"><td>${esc(o.nome)}${o.ativa === false ? ' <span class="tag">inativa</span>' : ''}<div class="small muted">${esc(o.cidade || '')}</div></td><td>${esc(C.codCliente(S.clientes.get(o.clienteId)) || '—')}</td><td>${esc(o.codigo || '—')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhuma obra.</div>'}</div>
    </div>`;
  };
  function formCliente(id, preset) {
    const c = id ? S.clientes.get(id) : Object.assign({ nome: '', cnpj: '', contato: '', emails: '', cobOn: false, cob: {} }, preset || {});
    const cb = Object.assign({}, S.cfg.cob, c.cob || {});
    const b = modal(`<h2>${id ? 'Editar cliente' : 'Novo cliente'}</h2><form id="fcli"><div class="fg">
      <div class="f w3"><span>Nº do cliente</span><b style="font-size:16px">${id ? esc(C.codCliente(c)) : 'gerado automaticamente ao salvar (próximo número livre)'}</b></div>
      <label class="f w2"><span>Nome / razão social *</span><input name="nome" value="${esc(c.nome)}" required></label>
      <label class="f"><span>Sigla no nº do laudo</span><input name="sigla" value="${esc(c.sigla || '')}" placeholder="${esc(C.siglaPadrao(c.nome) || 'ex.: HAUX')}" style="text-transform:uppercase"></label>
      <label class="f"><span>CNPJ</span><input name="cnpj" value="${esc(c.cnpj)}"></label><label class="f"><span>Contato</span><input name="contato" value="${esc(c.contato)}"></label>
      <label class="f w3"><span>E-mails para envio de laudo (separe por vírgula)</span><input name="emails" value="${esc(c.emails)}"></label>
      <label class="chk w3"><input type="checkbox" name="cobOn" ${c.cobOn ? 'checked' : ''}> Cobrança diferente do padrão</label>
      ${formCob(cb, 'cob.')}
      </div><div class="gap"></div><div class="row"><span class="sp"></span><button type="button" class="btn" data-m="x">Cancelar</button><button class="btn pri">Salvar</button></div></form>`);
    b.querySelector('[data-m="x"]').onclick = fecharModal;
    b.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      const o = { nome: String(f.get('nome')).trim(), sigla: String(f.get('sigla') || '').trim().toUpperCase(), cnpj: String(f.get('cnpj')).trim(), contato: String(f.get('contato')).trim(), emails: C.listaEmails(f.get('emails')).join(', '), cobOn: !!f.get('cobOn'), cob: leCob(f, 'cob.') };
      if (!o.nome) return;
      const nid = id || rid('cl');
      if (await grava(S.db.doc('clientes/' + nid).set(o))) { const sv = S.clientes.get(nid); toast('Cliente salvo: ' + C.codCliente(sv || o) + '.'); fecharModal(); if (preset && preset._depois) preset._depois(nid); }
    };
  }
  const formCob = (cb, p) => `
    <label class="f"><span>Modo</span><select name="${p}modo"><option value="diaria" ${cb.modo !== 'hora' ? 'selected' : ''}>Diária + hora excedente</option><option value="hora" ${cb.modo === 'hora' ? 'selected' : ''}>Hora técnica</option></select></label>
    <label class="f"><span>Diária / visita (R$)</span><input name="${p}diaria" inputmode="decimal" value="${esc(cb.diaria)}"></label>
    <label class="f"><span>Horas incluídas na diária</span><input name="${p}franquiaH" inputmode="decimal" value="${esc(cb.franquiaH)}"></label>
    <label class="f"><span>Hora excedente (R$)</span><input name="${p}horaExc" inputmode="decimal" value="${esc(cb.horaExc)}"></label>
    <label class="f"><span>Hora técnica (R$)</span><input name="${p}horaTec" inputmode="decimal" value="${esc(cb.horaTec)}"></label>
    <label class="f"><span>Mínimo de horas (hora técnica)</span><input name="${p}minimoH" inputmode="decimal" value="${esc(cb.minimoH)}"></label>
    <label class="f"><span>Almoço padrão (min)</span><input name="${p}almocoMin" inputmode="numeric" value="${esc(cb.almocoMin)}"></label>
    <label class="f"><span>Arredondamento</span><select name="${p}arred">${[['exato', 'Minuto exato'], ['meia', 'Frações de 30 min'], ['hora', 'Hora cheia']].map(([v, l]) => `<option value="${v}" ${cb.arred === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f"><span>Acréscimo sáb./dom. (%)</span><input name="${p}fds" inputmode="decimal" value="${esc(cb.fds)}"></label>
    <label class="f"><span>Valor por CP ensaiado (R$)</span><input name="${p}cp" inputmode="decimal" value="${esc(cb.cp)}"></label>
    <label class="chk"><input type="checkbox" name="${p}descontaAlmoco" ${cb.descontaAlmoco ? 'checked' : ''}> Descontar almoço</label>`;
  const leCob = (f, p) => ({ modo: f.get(p + 'modo') === 'hora' ? 'hora' : 'diaria', diaria: C.num(f.get(p + 'diaria')) || 0, franquiaH: C.num(f.get(p + 'franquiaH')) || 0, horaExc: C.num(f.get(p + 'horaExc')) || 0, horaTec: C.num(f.get(p + 'horaTec')) || 0, minimoH: C.num(f.get(p + 'minimoH')) || 0, almocoMin: C.num(f.get(p + 'almocoMin')) || 0, arred: String(f.get(p + 'arred') || 'exato'), fds: C.num(f.get(p + 'fds')) || 0, cp: C.num(f.get(p + 'cp')) || 0, descontaAlmoco: !!f.get(p + 'descontaAlmoco') });
  function formObra(id, preset, depois) {
    const o = id ? S.obras.get(id) : Object.assign({ nome: '', clienteId: '', cidade: '', codigo: '', proxCert: 1, central: '', ativa: true }, preset || {});
    const cls = [...S.clientes.values()].sort((a, b) => a.nome.localeCompare(b.nome));
    const b = modal(`<h2>${id ? 'Editar obra' : 'Nova obra'}</h2><form id="fobra"><div class="fg">
      <label class="f w2"><span>Nome da obra *</span><input name="nome" value="${esc(o.nome)}" required></label>
      <label class="f"><span>Cidade / UF</span><input name="cidade" value="${esc(o.cidade)}"></label>
      <label class="f w2"><span>Cliente (interessado) *</span><select name="clienteId"><option value="">Selecione…</option>${cls.map(c => `<option value="${esc(c.id)}" ${c.id === o.clienteId ? 'selected' : ''}>${esc(C.codCliente(c) || c.nome)}</option>`).join('')}<option value="__novo">+ Novo cliente${preset && preset._cliNome ? ': ' + esc(preset._cliNome) : ''}</option></select></label>
      <label class="f"><span>Central de concreto padrão</span><input name="central" value="${esc(o.central)}"></label>
      <label class="f"><span>Código da obra (opcional)</span><input name="codigo" value="${esc(o.codigo)}" placeholder="ex.: 1001"></label>
      <label class="chk"><input type="checkbox" name="ativa" ${o.ativa !== false ? 'checked' : ''}> Obra ativa</label>
      </div><div class="gap"></div><div class="row"><span class="sp"></span><button type="button" class="btn" data-m="x">Cancelar</button><button class="btn pri">Salvar</button></div></form>`);
    b.querySelector('[data-m="x"]').onclick = fecharModal;
    b.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      const dados = { nome: String(f.get('nome')).trim(), cidade: String(f.get('cidade')).trim(), central: String(f.get('central')).trim(), codigo: String(f.get('codigo')).trim(), ativa: !!f.get('ativa') };
      let cli = String(f.get('clienteId'));
      if (!dados.nome) return;
      const salvar = async clienteId => { const nid = id || rid('ob'); const body = { ...(id ? S.obras.get(id) : {}), ...dados, clienteId }; delete body.id; if (await grava(S.db.doc('obras/' + nid).set(body), 'Obra salva.')) { fecharModal(); if (depois) depois(nid); } };
      if (cli === '__novo') { fecharModal(); formCliente(null, { nome: (preset && preset._cliNome) || '', _depois: async nc => { await sleep(300); dados.clienteId = nc; const nid = id || rid('ob'); if (await grava(S.db.doc('obras/' + nid).set({ ...dados, clienteId: nc }), 'Obra salva.')) { if (depois) depois(nid); } } }); return; }
      if (!cli) { toast('Selecione o cliente.'); return; }
      await salvar(cli);
    };
  }

  // ---------- Configurações ----------
  V.config = () => {
    const g = S.cfgDraft || C.clone(S.cfg);
    const ro = !S.isAdmin ? 'disabled' : '';
    const fi = (lab, p, t = 's', extra = '', cls = '') => `<label class="f ${cls}"><span>${lab}</span><input data-c="${p}" data-t="${t}" value="${esc(getP(g, p) ?? '')}" ${t === 'n' ? 'inputmode="decimal"' : ''} ${extra} ${ro}></label>`;
    return `
    <div class="head"><div><h1>Configurações</h1><div class="sub">${S.isAdmin ? 'Dados que saem no laudo, critérios técnicos e regra padrão de cobrança.' : 'Somente editores podem alterar as configurações.'}</div></div><span class="sp"></span>${S.isAdmin ? '<button class="btn pri" data-a="cfg-salvar">Salvar configurações</button>' : ''}</div>
    ${cardAcesso()}
    <div class="card"><h2>Empresa</h2><div class="fg">${fi('Nome no laudo', 'empresa.nome', 's', '', 'w2')}${fi('Razão social', 'empresa.razao', 's', '', 'w2')}${fi('CNPJ', 'empresa.cnpj')}${fi('Endereço', 'empresa.endereco', 's', '', 'w2')}${fi('Cidade / UF', 'empresa.cidade')}${fi('Telefone', 'empresa.telefone')}${fi('E-mail', 'empresa.email')}${fi('Site', 'empresa.site')}</div>
      <div class="gap" style="height:12px"></div><div class="row"><div class="fotos">${logo() ? `<img alt="Logotipo usado no laudo" src="${esc(logo().dataUrl)}" style="height:56px;background:#fff;padding:6px">${S.logo && S.logo.dataUrl ? '' : '<span class="muted small">Logotipo padrão MASTRATEC</span>'}` : '<span class="muted small">Sem logotipo: o laudo sai só com o nome.</span>'}</div>${S.isAdmin ? '<label class="btn sm" for="logofile">Enviar logotipo (PNG/JPG)</label><input type="file" id="logofile" accept="image/png,image/jpeg,image/webp" hidden>' : ''}</div></div>
    <div class="card"><h2>Responsável técnico</h2><div class="fg">${fi('Nome', 'rt.nome', 's', '', 'w2')}${fi('Título', 'rt.titulo')}${fi('CREA', 'rt.crea')}${fi('Cidade de emissão do laudo', 'laudo.cidade')}${fi('Formato do nº do laudo', 'laudo.formato', 's', '', 'w2')}</div>
      <p class="small muted" style="margin:6px 0 0">Campos do formato: {sigla} do cliente, {numcli} nº do cliente, {cliente} nome, {obra} código da obra, {serie} nº da série, {idade} final pela idade (7 d = 01, 14 d = 02, 28 d = 03, 63 d = 04). Exemplo atual: <b>${esc(C.numeroLaudo({ serie: 1 }, 7, [...S.clientes.values()][0] || { nome: 'CLIENTE', num: 1 }, null, g))}</b>. Laudos já emitidos mantêm o número com que saíram.</p></div>
    <div class="card"><h2>Prensa e ensaio</h2><div class="fg">
      <label class="f"><span>Leitura da prensa</span><select data-c="ensaio.un" data-t="s" ${ro}>${[['kN', 'kN'], ['tf', 'tf (×9,80665)'], ['kgf', 'kgf'], ['MPa', 'MPa direto']].map(([v, l]) => `<option value="${v}" ${g.ensaio.un === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${fi('Diâmetro do CP (mm)', 'ensaio.diam', 'n')}${fi('Altura do CP (mm)', 'ensaio.alt', 'n')}${fi('Preparo das bases', 'ensaio.preparo', 's', '', 'w2')}${fi('Casas decimais (MPa)', 'ensaio.dec', 'n')}
      ${fi('Fabricante', 'prensa.marca')}${fi('Modelo', 'prensa.modelo')}${fi('Nº de série', 'prensa.serie')}${fi('Capacidade', 'prensa.capacidade')}${fi('Classe (NBR ISO 7500-1)', 'prensa.classe')}${fi('Faixa calibrada: mínimo (' + esc(g.ensaio.un) + ')', 'prensa.faixaMin', 'n')}${fi('Faixa calibrada: máximo (' + esc(g.ensaio.un) + ')', 'prensa.faixaMax', 'n')}
      ${fi('Certificado de calibração', 'prensa.calibCert')}${fi('Data da calibração', 'prensa.calibData', 'd', 'type="date"')}${fi('Validade (meses)', 'prensa.validadeMeses', 'n')}${fi('Laboratório calibrador', 'prensa.calibLab', 's', '', 'w2')}${fi('Rastreabilidade do padrão (sai no laudo)', 'prensa.rastreab', 's', '', 'w3')}</div>
      ${(() => { const cv = C.calibVence(g.prensa); return cv ? `<p class="small ${cv.dias < 0 ? 'sit-bad' : cv.dias <= 30 ? 'sit-warn' : 'muted'}">Calibração válida até ${C.br(cv.vence)}${cv.dias < 0 ? ' (vencida)' : ' (' + cv.dias + ' dias)'}.</p>` : ''; })()}</div>
    <div class="card"><h2>Critérios técnicos</h2><div class="fg">
      ${fi('Mínimo aos 7 dias (% do fck)', 'ensaio.alertaIni', 'n')}${fi('Mínimo aos 14 dias (% do fck)', 'ensaio.alerta14', 'n')}${fi('Idade de controle (dias)', 'ensaio.idadeControle', 'n')}${fi('CP adiado vai para (dias)', 'ensaio.adiarIni', 'n')}${fi('Contraprova aos (dias)', 'ensaio.contraprova', 'n')}
      <label class="f w2"><span>Numeração dos CPs de cada caminhão</span><select data-c="ensaio.ordem" data-t="s" ${ro}>${[['alternada', 'Ímpar 7 d, par 28 d (1 e 3 aos 7 d; 2 e 4 aos 28 d)'], ['sequencial', 'Em sequência (1 e 2 aos 7 d; 3 e 4 aos 28 d)']].map(([v, l]) => `<option value="${v}" ${(g.ensaio.ordem || 'alternada') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${fi('Transporte máx. (min, NBR 7212)', 'lim.transp', 'n')}${fi('Mistura → fim da descarga máx. (min)', 'lim.total', 'n')}${fi('Temperatura mín. (°C)', 'lim.tempMin', 'n')}${fi('Temperatura máx. (°C)', 'lim.tempMax', 'n')}${fi('Moldagem após fim da descarga (min)', 'lim.moldTol', 'n')}</div>
      <h3 style="margin-top:14px">Plano padrão de CPs por caminhão</h3><div class="fg" style="margin-top:6px">${(g.plano || []).map((p, i) => `${fi('Idade ' + (i + 1) + ' (dias)', 'plano.' + i + '.idade', 'n')}${fi('Quantidade', 'plano.' + i + '.qtd', 'n')}`).join('')}</div>
      ${S.isAdmin ? '<div class="row" style="margin-top:8px"><button class="btn sm" data-a="cfg-plano-add">+ Idade</button><button class="btn sm" data-a="cfg-plano-del">− Última idade</button></div>' : ''}
      <label class="f" style="margin-top:12px"><span>Observação fixa em todos os laudos</span><textarea data-c="laudo.obs" data-t="s" ${ro}>${esc(g.laudo.obs)}</textarea></label></div>
    <div class="card"><h2>Cobrança padrão</h2><form id="fcobcfg"><div class="fg">${formCob(g.cob, '')}</div></form></div>
    <div class="card"><h2>Exportar dados</h2><p class="muted">Cópia completa de fichas, caminhões e CPs em Excel, para arquivo ou análise.</p><button class="btn" data-a="exp-base">Baixar base em Excel</button></div>`;
  };
  async function salvarCfg() {
    const g = S.cfgDraft;
    const f = $('#fcobcfg'); if (f) g.cob = leCob(new FormData(f), '');
    g.plano = (g.plano || []).filter(p => C.num(p.idade) > 0 && C.num(p.qtd) > 0);
    if (await grava(S.db.doc('config/geral').set(g), 'Configurações salvas.')) { S.cfg = C.cfgFrom(g); S.cfgDraft = C.clone(S.cfg); render(true); }
  }
  async function enviarLogo(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const r = Math.min(1, 600 / img.width, 240 / img.height), w = Math.round(img.width * r), h = Math.round(img.height * r);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = cv.toDataURL('image/png');
      if (dataUrl.length > 240000) { toast('Logotipo grande demais: use uma imagem mais simples.'); return; }
      await grava(S.db.doc('config/logo').set({ dataUrl, w, h, fmt: 'PNG' }), 'Logotipo salvo.');
    } catch (e) { toast('Não foi possível ler a imagem.'); } finally { URL.revokeObjectURL(url); }
  }
  async function exportarBase() {
    toast('Preparando a exportação…');
    try {
      const s = await S.db.collection('concretagens').get();
      await lib('xlsx'); const X = window.XLSX;
      const fichas = [], cams = [], cps = [];
      for (const d of s.docs) {
        const c = { ...d.data(), id: d.id }, o = obraDe(c), cl = clienteDe(c);
        fichas.push({ 'Série': c.serie, Ficha: c.ficha, Data: c.data, Cliente: cl ? cl.nome : '', Obra: o ? o.nome : '', Local: c.local, Central: c.central, 'Peça': c.peca, fck: c.fck, 'Abatimento (mm)': c.slumpNom, 'Tolerância (mm)': c.slumpTol, 'Volume previsto': c.volPrev, 'Volume lançado': C.volTotal(c), 'Cargas previstas': c.cargasPrev, Caminhões: (c.cam || []).length, Chegada: c.chegada, 'Saída': c.saida, 'Almoço (min)': c.almocoMin, Fiscal: c.fiscal, 'Lançamento': c.lanc, Cimento: c.dos && c.dos.cimento, Areia: c.dos && c.dos.areia, P1: c.dos && c.dos.p1, P2: c.dos && c.dos.p2, 'Água': c.dos && c.dos.agua, Aditivo: c.dos && c.dos.aditivo, Laudos: Object.entries(c.laudos || {}).map(([i, L]) => i + 'd ' + (L.certStr || '') + ' R' + C.pad(L.rev || 0)).join('; ') });
        (c.cam || []).forEach((t, i) => cams.push({ 'Série': c.serie, Caminhão: i + 1, NF: t.nf, BT: t.bt, 'Início mistura': t.hMis, 'Chegada obra': t.hCheg, 'Início descarga': t.hIni, 'Término descarga': t.hFim, 'Temp (°C)': t.temp, 'Volume (m³)': t.vol, 'Água central (L)': t.agC, 'Água obra (L)': t.agO, 'Abat. central': t.slC, 'Abat. chegada': t.slCh, 'Abat. após água': t.slAp, Moldagem: t.hMold, 'Qtd CPs': t.qcp, 'CPs (nº/idade)': (c.cps || []).filter(x => x.cam === t.uid).map(x => C.pad(x.n) + '/' + (x.idade || '?') + 'd').join(' '), Obs: t.obs }));
        for (const x of c.cps || []) { const r = C.resultado(c, x.id) || {}; const i = (c.cam || []).findIndex(t => t.uid === x.cam); cps.push({ 'Série': c.serie, CP: x.n, Caminhão: i + 1, Idade: x.idade, 'Data prevista': x.prev, Status: r.st || 'pendente', 'Data ensaio': r.dt || '', Carga: r.carga ?? '', Unidade: r.un || '', 'fc (MPa)': r.mpa != null ? +(+r.mpa).toFixed(2) : '', Tipo: r.tipo || '', Obs: r.obs || '' }); }
      }
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(fichas.length ? fichas : [{ Aviso: 'vazio' }]), 'Concretagens');
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(cams.length ? cams : [{ Aviso: 'vazio' }]), 'Caminhões');
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(cps.length ? cps : [{ Aviso: 'vazio' }]), 'CPs');
      await salvarArquivo('MASTRATEC base ' + C.br(C.hoje()).replace(/\//g, '-') + '.xlsx', new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })]));
    } catch (e) { toast(e && e.code ? erroDb(e) : 'Falha ao exportar.'); }
  }

  // ================= EVENTOS =================
  document.addEventListener('click', async e => {
    const go = e.target.closest('[data-go]'); if (go) { vai(go.dataset.go); return; }
    const fc = e.target.closest('[data-ficha]'); if (fc && !e.target.closest('button,a,input,select')) { abrirFicha(fc.dataset.ficha); return; }
    const lc = e.target.closest('[data-laudo]'); if (lc) { S.laudoSel = lc.dataset.laudo; if (S.view !== 'laudos') vai('laudos'); else render(true); return; }
    const cl = e.target.closest('[data-cli]'); if (cl) { formCliente(cl.dataset.cli); return; }
    const ob = e.target.closest('[data-obra]'); if (ob) { formObra(ob.dataset.obra); return; }
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a, d = S.draft;
    switch (a) {
      case 'sair': if (await ask('Sair deste aparelho?', 'O código de acesso será apagado deste navegador.', 'Sair')) { S.dirty = false; S.draft = null; $('#who').textContent = ''; bloqueia(''); } break;
      case 'nova': abrirFicha(null); break;
      case 'nova-foto': abrirFicha(null, true); break;
      case 'busca-serie': {
        const n = C.num($('#serieBusca').value); if (!n) return;
        try { const s = await S.db.collection('concretagens').where('serie', '==', n).limit(1).get(); if (s.empty) { toast('Série não encontrada.'); return; } const doc = s.docs[0]; S.hist.set(doc.id, { ...doc.data(), id: doc.id }); abrirFicha(doc.id); } catch (er) { toast(erroDb(er)); }
        break;
      }
      case 'salvar-ficha': salvarFicha(); break;
      case 'cancelar-ficha': if (S.dirty && !await ask('Descartar alterações?', 'A ficha tem alterações não salvas.', 'Descartar', true)) return; S.dirty = false; S.draft = null; vai('fichas'); break;
      case 'excluir-ficha': if (await ask('Excluir ficha?', 'A série ' + serieStr(d) + ' e seus CPs serão apagados. Não dá para desfazer.', 'Excluir', true)) { if (await grava(S.db.doc('concretagens/' + S.draftId).delete(), 'Ficha excluída.')) { S.recent.delete(S.draftId); S.open.delete(S.draftId); S.hist.delete(S.draftId); S.dirty = false; S.draft = null; vai('fichas'); } } break;
      case 'cam-add': d.cam.push(novoCam()); S.dirty = true; render(true); { const i = d.cam.length - 1; const el = document.getElementById('c-' + i + '-nf'); if (el) el.focus(); } break;
      case 'cam-del': { const i = +b.dataset.i; const t = d.cam[i]; if (C.camTravado(d, t.uid)) return; if ((t.nf || t.hMis) && !await ask('Remover caminhão?', 'Remover o ' + (i + 1) + 'º caminhão (NF ' + (t.nf || '—') + ')?', 'Remover', true)) return; d.cam.splice(i, 1); S.dirty = true; S.ai.flags = new Set(); render(true); break; }
      case 'plano-add': d.plano.push({ idade: 63, qtd: 1 }); S.dirty = true; render(true); break;
      case 'plano-del': d.plano.splice(+b.dataset.i, 1); S.dirty = true; render(true); break;
      case 'clima': { const v = b.value; d.clima = d.clima || []; if (b.checked) { if (!d.clima.includes(v)) d.clima.push(v); } else d.clima = d.clima.filter(x => x !== v); S.dirty = true; break; }
      case 'nova-obra': formObra(null, null, nid => { if (S.draft) { S.draft.obraId = nid; S.dirty = true; setTimeout(() => render(true), 400); } }); break;
      case 'nova-obra-ia': {
        const cli = [...S.clientes.values()].find(c => c.nome.toLowerCase() === S.ai.interessado.toLowerCase());
        formObra(null, { nome: S.ai.obraTxt, cidade: d.local || '', central: d.central || '', clienteId: cli ? cli.id : '', _cliNome: S.ai.interessado }, nid => { if (S.draft) { S.draft.obraId = nid; S.dirty = true; setTimeout(() => render(true), 400); } });
        break;
      }
      case 'ai-ler': lerIA(); break;
      case 'ai-escolher': { const fi = $('#aifile'); if (fi) fi.click(); break; }
      case 'ai-parar': if (S.ai.ctl) S.ai.ctl.abort(); break;
      case 'dia': { const n = +b.dataset.d; S.rupDate = n === 0 ? C.hoje() : C.addDays(S.rupDate, n); render(true); break; }
      case 'lista-pdf': {
        try { const jsPDF = await jsPDFReady(); const L = C.listaRuptura(concs(), S.rupDate); const buf = PDF.lista(jsPDF, { Calc: C, cfg: S.cfg, logo: logo(), D: S.rupDate, L, obras: S.obras, clientes: S.clientes }); await salvarArquivo('Lista de ruptura ' + C.br(S.rupDate).replace(/\//g, '-') + '.pdf', buf); }
        catch (er) { toast('Não foi possível gerar o PDF: ' + er.message); }
        break;
      }
      case 'rup-perdido': {
        const key = b.dataset.k;
        if (S.rupDate > C.hoje()) { toast('Não é possível lançar resultado com data futura (' + C.br(S.rupDate) + ').'); break; }
        const m = modal(`<h2>CP inutilizado</h2><p class="muted">O CP sai do cálculo do exemplar e o motivo aparece no laudo.</p><form><label class="f"><span>Motivo</span><input name="m" placeholder="ex.: quebrado no transporte" required></label><div class="gap"></div><div class="row"><span class="sp"></span><button type="button" class="btn" data-m="x">Cancelar</button><button class="btn pri">Registrar</button></div></form>`);
        m.querySelector('[data-m="x"]').onclick = fecharModal;
        m.querySelector('form').onsubmit = async ev => { ev.preventDefault(); const mot = String(new FormData(ev.target).get('m')).trim(); fecharModal(); if (await gravaRes(key, { st: 'perdido', obs: mot, dt: S.rupDate, por: S.me, em: nowISO() })) aposRes(key.split('|')[0]); };
        break;
      }
      case 'rup-mover': { const [cid, xid] = b.dataset.k.split('|'); await mudaIdade(cid, xid, +b.dataset.i); break; }
      case 'rup-voltar': { const [cid, xid] = b.dataset.k.split('|'); if (await ask('Voltar para a idade original?', 'O CP volta para a data de ruptura original.', 'Voltar')) await mudaIdade(cid, xid, null); break; }
      case 'rup-desfaz': { const key = b.dataset.k; if (await ask('Desfazer?', 'O CP volta para pendente.', 'Desfazer', true)) { if (await gravaRes(key, null)) aposRes(key.split('|')[0]); } break; }
      case 'laudo-baixar': {
        const [cid, idS] = b.dataset.k.split('|'); const c = getC(cid); if (!c) return;
        try { const f = await pdfGuardado(c, idS); await salvarArquivo(f.nome, f.blob); } catch (er) { toast('Não foi possível baixar: ' + er.message); }
        break;
      }
      case 'laudo-previa': {
        const [cid, idS] = b.dataset.k.split('|'); const c = getC(cid); if (!c) return;
        const L = a === 'laudo-baixar' ? c.laudos[idS] : null;
        try { const buf = await pdfLaudo(c, +idS, L, L ? L.obs : (S.laudoObs[b.dataset.k] ?? '')); await salvarArquivo(arqLaudo(c, +idS, L), buf); } catch (er) { toast('Não foi possível gerar o PDF: ' + er.message); }
        break;
      }
      case 'laudo-emitir': emitir(b.dataset.k, false); break;
      case 'rel-tipo': { if (!S.rel) iniciaRel(); S.rel.tipo = b.dataset.t; render(true); carregaRel(); break; }
      case 'rel-ir': { if (!S.rel) iniciaRel(); S.rel.tipo = b.dataset.t || 'laudos'; S.rel.obra = S.laudoObra || ''; break; }
      case 'rel-atualiza': carregaRel(true); break;
      case 'rel-pdf': relPdf().catch(er => toast('Não foi possível gerar o PDF: ' + er.message)); break;
      case 'rel-xlsx': relXlsx().catch(er => toast('Não foi possível gerar o Excel: ' + er.message)); break;
      case 'laudo-rev': emitir(b.dataset.k, true); break;
      case 'laudo-email': { const [cid0, idS0] = b.dataset.k.split('|'); const c0 = getC(cid0); if (c0) modalEmail(c0, idS0); break; }
      case 'laudo-email-copia': {
        const [cid, idS] = b.dataset.k.split('|'); const c = getC(cid); const t = textoEmail(c, +idS, c.laudos[idS]);
        try { await navigator.clipboard.writeText(t.tudo); toast('E-mail copiado: cole no seu programa de e-mail e anexe o PDF.'); }
        catch (er) { modal(`<h2>Texto do e-mail</h2><textarea style="min-height:260px">${esc(t.tudo)}</textarea><div class="gap"></div><div class="row"><span class="sp"></span><button class="btn" data-m="x">Fechar</button></div>`).querySelector('[data-m="x"]').onclick = fecharModal; }
        break;
      }
      case 'cob-xlsx': cobXlsx().catch(er => toast('Falha ao exportar: ' + er.message)); break;
      case 'cob-pdf': cobPdf().catch(er => toast('Não foi possível gerar o PDF: ' + er.message)); break;
      case 'instalar': instalar(); break;
      case 'copiar-link': try { await navigator.clipboard.writeText(linkAcesso()); toast('Link copiado.'); } catch (er) { toast('Não foi possível copiar: ' + linkAcesso()); } break;
      case 'baixar-qr': baixarQR().catch(er => toast('Não foi possível gerar o QR code: ' + er.message)); break;
      case 'cli-novo': formCliente(null); break;
      case 'obra-nova': formObra(null); break;
      case 'cfg-salvar': salvarCfg(); break;
      case 'cfg-plano-add': S.cfgDraft.plano.push({ idade: 63, qtd: 1 }); render(true); break;
      case 'cfg-plano-del': S.cfgDraft.plano.pop(); render(true); break;
      case 'exp-base': exportarBase(); break;
    }
  });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'facesso') return;
    e.preventDefault();
    const cod = $('#ac-codigo').value.trim(), nome = $('#ac-nome').value.trim();
    if (!cod) return;
    S.codigo = cod; S.me = nome || null; S.nomeTmp = nome; S.msgAcesso = '';
    const bt = e.target.querySelector('button'); bt.disabled = true; bt.textContent = 'Entrando…';
    try { S.bloqueado = false; await carregarTudo(); LS.set('mt_codigo', cod); LS.set('mt_nome', nome); S.convite = null; $('#nav').hidden = false; atualizaQuem(); render('top'); }
    catch (er) { if (er.code !== 'codigo') { S.bloqueado = true; S.msgAcesso = er.message; render(true); } }
  });
  document.addEventListener('change', async e => {
    const el = e.target;
    if (el.id === 'qr-codigo') { S.qrComCodigo = el.checked; render(true); return; }
    if (el.dataset.f && S.view === 'ficha') { campoFicha(el); return; }
    if (el.dataset.a === 'clima') return;
    if (el.id === 'aifile') {
      const lim = 4; const fs = [...el.files].slice(0, lim);
      S.ai.files.forEach(f => URL.revokeObjectURL(f.url));
      S.ai.files = fs.map(f => ({ file: f, url: URL.createObjectURL(f) })); S.ai.msg = fs.length ? fs.length + ' foto(s) pronta(s). Clique em “Ler com IA”.' : ''; render(true); return;
    }
    if (el.id === 'logofile' && el.files[0]) { enviarLogo(el.files[0]); return; }
    if (el.dataset.rup) { await salvarCarga(el); aposRes(el.dataset.rup.split('|')[0]); return; }
    if (el.dataset.tipo) {
      const key = el.dataset.tipo, [cid, xid] = key.split('|'), r = C.resultado(getC(cid) || {}, xid);
      if (r && r.st === 'ok') await gravaRes(key, { tipo: el.value }); else tipoTmp[key] = el.value;
      return;
    }
    if (el.id === 'rupdate') { if (C.isoDate(el.value)) { S.rupDate = el.value; render(true); } return; }
    if (el.dataset.v) { S[el.dataset.v] = el.value; if (el.dataset.v === 'laudoFiltro' || el.dataset.v === 'laudoObra') S.laudoSel = null; render(true); return; }
    if (el.dataset.rel) {
      const R = S.rel, k = el.dataset.rel;
      if (k === 'mes') { if (/^\d{4}-\d{2}$/.test(el.value)) { R.de = el.value + '-01'; R.ate = fimMes(R.de); } }
      else if ((k === 'de' || k === 'ate') && C.isoDate(el.value)) R[k] = el.value;
      else if (k === 'cli') { R.cli = el.value; const o = S.obras.get(R.obra); if (o && R.cli && o.clienteId !== R.cli) R.obra = ''; }
      else if (k === 'obra') R.obra = el.value;
      if (R.de > R.ate) R.ate = R.de;
      render(true); carregaRel(); return;
    }
    if (el.dataset.cob === 'mes') { if (/^\d{4}-\d{2}$/.test(el.value)) { S.cob.de = el.value + '-01'; S.cob.ate = C.addDays(C.addDays(S.cob.de, 32).slice(0, 8) + '01', -1); carregaCob(); } return; }
    if (el.dataset.cob) { S.cob[el.dataset.cob] = el.value; if (el.dataset.cob === 'cli') render(true); else if (C.isoDate(S.cob.de) && C.isoDate(S.cob.ate)) carregaCob(); return; }
    if (el.dataset.c && S.cfgDraft) {
      const t = el.dataset.t; setP(S.cfgDraft, el.dataset.c, t === 'n' ? C.num(el.value) : el.value.trim()); return;
    }
  });
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.v === 'fq') { S.fq = el.value; clearTimeout(S.fqT); S.fqT = setTimeout(() => render(true), 250); return; }
    if (el.dataset.lobs) { S.laudoObs[el.dataset.lobs] = el.value; return; }
    if (el.dataset.c && S.cfgDraft && el.tagName === 'TEXTAREA') { setP(S.cfgDraft, el.dataset.c, el.value); return; }
    if (el.dataset.rup) {
      const [cid, xid] = el.dataset.rup.split('|'), c = getC(cid); if (!c) return;
      const mpa = C.toMPa(el.value, S.cfg.ensaio.un, S.cfg.ensaio.diam);
      const mp = document.getElementById('mp-' + cid + '-' + xid), pc = document.getElementById('pc-' + cid + '-' + xid);
      if (mp) mp.textContent = mpa !== null ? C.fmtN(mpa, dec()) : '';
      if (pc) pc.textContent = mpa !== null && c.fck ? C.fmtN(mpa / c.fck * 100, 0) + '%' : '';
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#modal').classList.contains('on')) fecharModal();
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.rup) {
      e.preventDefault();
      const all = $$('input[data-rup]'); const i = all.indexOf(e.target);
      if (all[i + 1]) all[i + 1].focus(); else e.target.blur();
    }
  });

  // ================= INICIALIZAÇÃO =================
  function atualizaQuem() { const w = $('#who'); w.innerHTML = `${esc(S.me || '')} <button class="btn sm" data-a="sair" style="margin-left:6px;min-height:30px;background:transparent;color:inherit;border-color:#ffffff40">Sair</button>`; }
  async function verificaVersao() {
    if (S.bloqueado || document.hidden) return;
    try {
      const v = await API('versao');
      if (v !== S.versao) await carregarTudo();
    } catch (e) { /* tenta na próxima */ }
  }
  (async () => {
    S.db = DB;
    carregaLogoPadrao();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js').catch(() => null);
    const conv = /^#entrar=(.+)$/.exec(location.hash);
    if (conv) { try { S.convite = decodeURIComponent(conv[1]); } catch (e) { S.convite = null; } history.replaceState(null, '', location.pathname + location.search + '#inicio'); }
    S.codigo = LS.get('mt_codigo'); S.me = LS.get('mt_nome') || null;
    if (S.convite && S.convite === S.codigo) S.convite = null;
    if (!S.codigo || S.convite) { bloqueia(''); return; }
    S.bloqueado = false; atualizaQuem(); menuVisivel();
    rota();
    try { await carregarTudo(); }
    catch (e) { if (e.code !== 'codigo') { S.err = e.message || 'Falha ao carregar os dados.'; render(true); } }
    setInterval(verificaVersao, 45000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) verificaVersao(); });
  })();
}
