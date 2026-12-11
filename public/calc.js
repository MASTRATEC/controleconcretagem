/* MASTRATEC · Controle de Concretagem — regras e cálculos (sem interface).
   Normas de referência: ABNT NBR 7212 (concreto dosado em central — tempos),
   NBR 5738 (moldagem e cura), NBR 5739 (ensaio de compressão, tolerância de idade),
   NBR 12655 (controle: exemplar = maior valor dos CPs da mesma betonada). */
const Calc = (() => {
  'use strict';
  const G = 9.80665; // 1 kgf = 9,80665 N

  const DEF_CFG = {
    empresa: { nome: 'MASTRATEC Controle Tecnológico', razao: '', cnpj: '', endereco: '', cidade: '', telefone: '', email: '', site: '' },
    rt: { nome: '', titulo: 'Engenheiro(a) Civil', crea: '' },
    prensa: { marca: '', modelo: '', serie: '', capacidade: '', classe: '1', faixaMin: null, faixaMax: null, calibCert: '', calibData: '', calibLab: '', rastreab: '', validadeMeses: 12 },
    ensaio: { un: 'kN', diam: 100, alt: 200, preparo: 'Retificação das bases', dec: 1, alertaIni: 70, alerta14: 70, idadeControle: 28, adiarIni: 14, contraprova: 63, ordem: 'alternada', sufixos: { 7: '01', 14: '02', 28: '03', 63: '04' } },
    lim: { transp: 90, total: 150, tempMin: 10, tempMax: 35, moldTol: 15 },
    plano: [{ idade: 7, qtd: 2 }, { idade: 28, qtd: 2 }],
    cob: { modo: 'diaria', diaria: 0, franquiaH: 8, horaExc: 0, horaTec: 0, minimoH: 4, descontaAlmoco: true, almocoMin: 60, arred: 'exato', fds: 0, cp: 0 },
    laudo: { obs: '', cidade: '', formato: '{sigla} - {serie}-{idade}' }
  };

  // ---------- utilidades ----------
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const num = v => {
    if (v === null || v === undefined || v === '') return null;
    let s = typeof v === 'number' ? null : String(v).trim().replace(/\s/g, '');
    if (s !== null && s.includes('.') && s.includes(',')) s = s.replace(/\./g, '');
    const n = s === null ? v : Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const clone = o => JSON.parse(JSON.stringify(o));
  function merge(base, over) {
    const out = clone(base);
    if (!over || typeof over !== 'object') return out;
    for (const k of Object.keys(over)) {
      const v = over[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = merge(out[k], v);
      else if (v !== undefined) out[k] = clone(v);
    }
    return out;
  }
  const cfgFrom = stored => merge(DEF_CFG, stored || {});

  // ---------- horas ----------
  /** Normaliza o que foi digitado ("1412", "14.12", "14h12", "9:5") para "HH:MM"; '' se vazio; null se inválido. */
  function normHora(raw) {
    if (raw === null || raw === undefined) return '';
    const s = String(raw).trim();
    if (!s || s === '-') return '';
    let h, m;
    let mt = /^(\d{1,2})\s*[:.hH]\s*(\d{1,2})$/.exec(s);
    if (mt) { h = +mt[1]; m = +mt[2]; }
    else if (/^\d{3,4}$/.test(s)) { h = +s.slice(0, s.length - 2); m = +s.slice(-2); }
    else if (/^\d{1,2}$/.test(s)) { h = +s; m = 0; }
    else return null;
    if (h > 23 || m > 59) return null;
    return pad(h) + ':' + pad(m);
  }
  const tmin = s => { const n = normHora(s); if (!n) return null; return +n.slice(0, 2) * 60 + +n.slice(3); };
  /** b − a em minutos; atravessa a meia-noite só quando a diferença negativa passa de 12 h. */
  function dmin(a, b) {
    const x = typeof a === 'number' ? a : tmin(a), y = typeof b === 'number' ? b : tmin(b);
    if (x === null || y === null) return null;
    let d = y - x;
    if (d < -720) d += 1440;
    return d;
  }
  const fmtDur = m => (m === null || m === undefined) ? '' : (m < 0 ? '−' : '') + Math.floor(Math.abs(m) / 60) + 'h' + pad(Math.abs(m) % 60);

  // ---------- datas (somente data, fuso local) ----------
  const parseD = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const isoUTC = t => { const d = new Date(t); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
  const addDays = (s, n) => isoUTC(parseD(s) + n * 86400000);
  const diffDays = (a, b) => Math.round((parseD(b) - parseD(a)) / 86400000);
  const hoje = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const br = s => s ? String(s).split('-').reverse().join('/') : '';
  const dow = s => new Date(parseD(s)).getUTCDay(); // 0 = domingo
  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const isoDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

  // ---------- ensaio ----------
  const area = diam => Math.PI * diam * diam / 4; // mm²
  /** Tensão em MPa a partir da leitura da prensa. tf e kgf usam g = 9,80665 (não 10). */
  function toMPa(carga, un, diam) {
    const v = num(carga);
    if (v === null || v <= 0) return null;
    const A = area(num(diam) || 100);
    switch (un) {
      case 'kN': return v * 1000 / A;
      case 'tf': return v * 1000 * G / A;
      case 'kgf': return v * G / A;
      case 'MPa': return v;
      default: return null;
    }
  }
  const toKN = (carga, un, diam) => { const mpa = toMPa(carga, un, diam); return mpa === null ? null : mpa * area(num(diam) || 100) / 1000; };
  /** Carga na unidade pedida (tf, kN ou kgf) a partir da leitura gravada. */
  function cargaEm(carga, un, alvo, diam) {
    if (un === alvo) return num(carga);
    const kn = toKN(carga, un, diam); if (kn === null) return null;
    return alvo === 'tf' ? kn / G : alvo === 'kgf' ? kn * 1000 / G : kn;
  }
  /** Tolerância de idade de ensaio (NBR 5739, tabela 1), em horas. */
  const TOL_H = { 1: 0.5, 3: 2, 7: 6, 28: 24, 63: 36, 91: 48 };
  function tolHoras(idade) {
    if (TOL_H[idade] !== undefined) return TOL_H[idade];
    if (idade < 3) return 0.5; if (idade < 7) return 2; if (idade < 28) return 6; if (idade < 63) return 24; if (idade < 91) return 36; return 48;
  }
  const tolDias = idade => Math.floor(tolHoras(idade) / 24);
  const TIPOS_RUPTURA = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  /** Validade da calibração da prensa: {vence, dias} (dias < 0 = vencida). */
  function calibVence(prensa, ref) {
    if (!isoDate(prensa.calibData)) return null;
    const m = num(prensa.validadeMeses) || 12;
    const [y, mo, d] = prensa.calibData.split('-').map(Number);
    const t = new Date(Date.UTC(y, mo - 1 + m, d));
    const vence = isoUTC(t.getTime());
    return { vence, dias: diffDays(ref || hoje(), vence) };
  }
  /** Leitura dentro da faixa calibrada da prensa? (na unidade da prensa) */
  function naFaixa(carga, prensa) {
    const v = num(carga), a = num(prensa.faixaMin), b = num(prensa.faixaMax);
    if (v === null) return true;
    return !((a !== null && v < a) || (b !== null && v > b));
  }

  // ---------- plano de CPs ----------
  function expandPlano(plano) {
    const out = [];
    for (const p of plano || []) { const q = Math.max(0, Math.floor(num(p.qtd) || 0)); const i = num(p.idade); for (let k = 0; k < q; k++) out.push(i && i > 0 ? i : null); }
    return out;
  }
  const descPlano = plano => (plano || []).filter(p => num(p.qtd) > 0).map(p => num(p.qtd) + '×' + num(p.idade) + 'd').join(' + ');
  const resultado = (c, id) => (c.res && c.res[id]) || null;
  const temResultado = (c, id) => { const r = resultado(c, id); return !!(r && (r.st === 'ok' || r.st === 'perdido')); };

  /** Idades de um caminhão na ordem dos CPs. "alternada" (padrão MASTRATEC): 7, 28, 7, 28 — ímpares aos 7 dias, pares aos 28.
      "sequencial": 7, 7, 28, 28. */
  function idadesCaminhao(plano, ordem) {
    if (ordem !== 'alternada') return expandPlano(plano);
    const fila = (plano || []).map(p => ({ i: num(p.idade) > 0 ? num(p.idade) : null, q: Math.max(0, Math.floor(num(p.qtd) || 0)) })).filter(p => p.q > 0);
    const out = [];
    while (fila.some(p => p.q > 0)) for (const p of fila) if (p.q > 0) { out.push(p.i); p.q--; }
    return out;
  }
  /** Plano de duas idades com a mesma quantidade: a idade segue a paridade do nº do CP (ímpar = 1ª idade). */
  function paridade(plano) {
    const ps = (plano || []).filter(p => num(p.qtd) > 0);
    return ps.length === 2 && num(ps[0].qtd) === num(ps[1].qtd) ? [num(ps[0].idade), num(ps[1].idade)] : null;
  }
  /** Gera a lista de CPs a partir dos caminhões e do plano. Numeração contínua na série, com o 1º CP de cada caminhão
      editável (t.cpIni); os seguintes continuam a contagem. Depois de haver resultado ou laudo, números e idades
      dos CPs existentes ficam travados (CPs novos recebem os próximos números). */
  function gerarCps(c) {
    const ordem = c.ordemCps || 'sequencial';
    const prev = new Map((c.cps || []).map(x => [x.id, x]));
    const congelado = (c.cps || []).some(x => temResultado(c, x.id)) || Object.keys(c.laudos || {}).length > 0;
    const par = ordem === 'alternada' ? paridade(c.plano) : null;
    const base = idadesCaminhao(c.plano, ordem);
    let mx = 0;
    if (congelado) for (const x of prev.values()) mx = Math.max(mx, x.n || 0);
    let cont = 1;
    const out = [];
    (c.cam || []).forEach(t => {
      const qRaw = num(t.qcp);
      const q = qRaw === null ? base.length : Math.max(0, Math.min(12, Math.floor(qRaw)));
      const ini = num(t.cpIni) !== null && num(t.cpIni) >= 1 ? Math.floor(num(t.cpIni)) : null;
      let inicio = ini !== null ? ini : cont;
      if (congelado) { const novos = [...Array(q).keys()].every(j => !prev.has(t.uid + '-' + j)); if (novos && ini === null) inicio = mx + 1; }
      for (let j = 0; j < q; j++) {
        const id = t.uid + '-' + j;
        const old = prev.get(id);
        let n = inicio + j;
        if (congelado) { if (old && old.n) n = old.n; else if (ini === null && !(old && old.n)) n = Math.max(mx + 1, n); }
        let idade = par ? (n % 2 === 1 ? par[0] : par[1]) : (base[j] !== undefined ? base[j] : null);
        let man = false;
        if (old && (congelado || old.man || temResultado(c, id))) { idade = old.idade; man = !!old.man; }
        const o = { id, cam: t.uid, j, idade, man, n };
        if (old && old.de && man) o.de = old.de;
        out.push(o);
        mx = Math.max(mx, n);
      }
      cont = inicio + q;
    });
    out.forEach(x => { x.prev = (x.idade && isoDate(c.data)) ? addDays(c.data, x.idade) : null; });
    out.sort((a, b) => a.n - b.n);
    return { cps: out, congelado };
  }
  /** Números de CP repetidos na série: [{n, cams:[1,2]}] (cams = posição dos caminhões). */
  function cpsRepetidos(c) {
    const { cps } = gerarCps(c), m = new Map();
    for (const x of cps) { if (!m.has(x.n)) m.set(x.n, []); m.get(x.n).push((c.cam || []).findIndex(t => t.uid === x.cam) + 1); }
    return [...m].filter(([, l]) => l.length > 1).map(([n, l]) => ({ n, cams: [...new Set(l)] }));
  }

  /** Lista compacta de números de CP: "01–04", "01–35 (ímpares)", "02, 07". */
  function faixaNs(ns) {
    const v = [...new Set(ns)].filter(n => Number.isFinite(n)).sort((x, y) => x - y), out = [];
    let i = 0;
    while (i < v.length) {
      let j = i;
      if (i + 1 < v.length && v[i + 1] - v[i] === 1) { while (j + 1 < v.length && v[j + 1] - v[j] === 1) j++; out.push(pad(v[i]) + '–' + pad(v[j])); }
      else if (i + 2 < v.length && v[i + 1] - v[i] === 2 && v[i + 2] - v[i + 1] === 2) { while (j + 1 < v.length && v[j + 1] - v[j] === 2) j++; out.push(pad(v[i]) + '–' + pad(v[j]) + (v[i] % 2 ? ' ímpares' : ' pares')); }
      else out.push(pad(v[i]));
      i = j + 1;
    }
    return out.join(', ');
  }
  /** Outras séries da mesma obra e data com CP de mesmo número (etiquetas iguais no laboratório). */
  function conflitosCps(c, outras, id) {
    const meus = new Set(gerarCps(c).cps.map(x => x.n));
    const out = [];
    for (const o of outras || []) {
      if (!o || (id && o.id === id) || o.data !== c.data || !c.obraId || o.obraId !== c.obraId) continue;
      const todos = (o.cps || []).map(x => x.n), ns = todos.filter(n => meus.has(n));
      if (ns.length) out.push({ serie: o.serie, fck: o.fck, ns, max: Math.max(...todos) });
    }
    if (!out.length) return null;
    const mx = Math.max(...out.map(x => x.max));
    return { lista: out, sugestao: (Math.floor(mx / 100) + 1) * 100 + 1 };
  }

  /** Caminhões que não podem ser excluídos (têm CP com resultado). */
  const camTravado = (c, uid) => (c.cps || []).some(x => x.cam === uid && temResultado(c, x.id));

  // ---------- validação da ficha ----------
  function validarCam(t, c, cfg) {
    const L = cfg.lim, out = [];
    const add = (nivel, campo, msg) => out.push({ nivel, campo, msg });
    const H = { hMis: ['Início da mistura', 'do início da mistura'], hCheg: ['Chegada à obra', 'da chegada à obra'], hIni: ['Início da descarga', 'do início da descarga'], hFim: ['Término da descarga', 'do término da descarga'] };
    for (const k of ['hMis', 'hCheg', 'hIni', 'hFim', 'hMold']) if (t[k] && normHora(t[k]) === null) add('erro', k, 'Hora inválida: "' + t[k] + '"');
    const seq = ['hMis', 'hCheg', 'hIni', 'hFim'];
    for (let i = 0; i < seq.length - 1; i++) {
      const a = seq[i], b = seq[i + 1];
      const d = dmin(t[a], t[b]);
      if (d !== null && d < 0) add('erro', b, H[b][0] + ' (' + normHora(t[b]) + ') antes ' + H[a][1] + ' (' + normHora(t[a]) + ')');
    }
    const tr = dmin(t.hMis, t.hCheg);
    if (tr !== null && tr > L.transp) add('alerta', 'hCheg', 'Transporte de ' + fmtDur(tr) + ' (limite ' + fmtDur(L.transp) + ', NBR 7212)');
    const tot = dmin(t.hMis, t.hFim);
    if (tot !== null && tot > L.total) add('alerta', 'hFim', fmtDur(tot) + ' entre início da mistura e fim da descarga (limite ' + fmtDur(L.total) + ', NBR 7212): exige autorização no termo da ficha');
    if (t.hMold) {
      const a = dmin(t.hIni, t.hMold), b = dmin(t.hFim, t.hMold);
      if (a !== null && a < 0) add('alerta', 'hMold', 'Moldagem (' + normHora(t.hMold) + ') antes do início da descarga');
      if (b !== null && b > L.moldTol) add('alerta', 'hMold', 'Moldagem ' + b + ' min depois do fim da descarga');
    }
    const nom = num(c.slumpNom), tol = num(c.slumpTol);
    const fin = num(t.slAp) !== null ? num(t.slAp) : num(t.slCh);
    if (nom !== null && tol !== null && fin !== null && (fin < nom - tol || fin > nom + tol))
      add('alerta', num(t.slAp) !== null ? 'slAp' : 'slCh', 'Abatimento ' + fin + ' mm fora de ' + nom + ' ± ' + tol + ' mm');
    const agO = num(t.agO) || 0, vol = num(t.vol);
    if (agO > 0) {
      if (num(t.slCh) !== null && num(t.slAp) !== null && num(t.slAp) <= num(t.slCh)) add('alerta', 'slAp', agO + ' L de água na obra sem aumento do abatimento (' + num(t.slCh) + ' → ' + num(t.slAp) + ' mm)');
      add('info', 'agO', 'Água adicionada na obra: ' + agO + ' L' + (vol ? ' (' + (agO / vol).toFixed(1).replace('.', ',') + ' L/m³)' : '') + ': registrar no termo de responsabilidade');
    }
    const temp = num(t.temp);
    if (temp !== null && (temp < L.tempMin || temp > L.tempMax)) add('alerta', 'temp', 'Temperatura do concreto ' + temp + ' °C fora de ' + L.tempMin + '–' + L.tempMax + ' °C');
    if (!String(t.nf || '').trim()) add('info', 'nf', 'Sem nota fiscal');
    return out;
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  function validarFicha(c, cfg) {
    const geral = [];
    const add = (nivel, msg) => geral.push({ nivel, msg });
    if (!c.obraId) add('erro', 'Selecione a obra');
    if (!isoDate(c.data)) add('erro', 'Informe a data da concretagem');
    if (!(num(c.fck) > 0)) add('erro', 'Informe o fck');
    if (!(c.cam || []).length) add('erro', 'Inclua ao menos um caminhão');
    if (!c.chegada || !c.saida) add('alerta', 'Sem horário de chegada/saída da equipe: a visita não entra na cobrança');
    for (const k of ['chegada', 'saida']) if (c[k] && normHora(c[k]) === null) add('erro', 'Hora inválida em ' + (k === 'saida' ? 'saída' : 'chegada') + ': "' + c[k] + '"');
    const fims = (c.cam || []).map(t => tmin(t.hFim)).filter(x => x !== null);
    if (c.saida && fims.length) { const ult = fims[fims.length - 1]; const d = dmin(ult, c.saida); if (d !== null && d < 0) add('alerta', 'Saída da equipe (' + normHora(c.saida) + ') antes do fim da última descarga'); }
    const vt = volTotal(c), vp = num(c.volPrev);
    if (vp && vt && Math.abs(vt - vp) > 0.01) add('info', 'Volume lançado ' + fmtN(vt, 1) + ' m³ de ' + fmtN(vp, 1) + ' m³ previstos');
    const cp = num(c.cargasPrev);
    if (cp && (c.cam || []).length !== cp) add('info', (c.cam || []).length + ' caminhões de ' + cp + ' cargas previstas');
    const rep = new Map();
    for (const r of cpsRepetidos(c)) { const k = r.cams.map(i => i + 'º').join(' e '); rep.set(k, (rep.get(k) || []).concat(r.n)); }
    for (const [k, ns] of rep) add('erro', (ns.length > 1 ? 'CPs nº ' + ns.join(', ') + ' repetidos' : 'CP nº ' + ns[0] + ' repetido') + ' (' + k + ' caminhão). Ajuste o “1º CP” dos caminhões.');
    const porCam = (c.cam || []).map((t, i) => ({ i, msgs: validarCam(t, c, cfg) }));
    const n = { erro: 0, alerta: 0, info: 0 };
    geral.forEach(x => n[x.nivel]++); porCam.forEach(p => p.msgs.forEach(x => n[x.nivel]++));
    return { geral, porCam, n };
  }
  const volTotal = c => (c.cam || []).reduce((s, t) => s + (num(t.vol) || 0), 0);
  const fmtN = (v, d) => v === null || v === undefined || !Number.isFinite(v) ? '' : v.toFixed(d).replace('.', ',');

  // ---------- avaliação dos resultados ----------
  /** % do fck exigido em cada idade. Regra MASTRATEC: 70% aos 7 dias; 100% na idade de controle (28 d) e depois. */
  function limiar(idade, cfg) {
    const E = cfg.ensaio;
    if (idade >= (num(E.idadeControle) || 28)) return 100;
    if (idade >= 14 && num(E.alerta14) !== null) return num(E.alerta14);
    return num(E.alertaIni) ?? 70;
  }
  const idadeAdiar = cfg => num(cfg.ensaio.adiarIni) || 14;
  const idadeContraprova = cfg => num(cfg.ensaio.contraprova) || 63;
  function avaliar(c, idade, cfg) {
    const fck = num(c.fck) || 0, ctl = num(cfg.ensaio.idadeControle) || 28;
    const controle = idade >= ctl;
    const pmin = limiar(idade, cfg), lim = fck * pmin / 100;
    const cps = (c.cps || []).filter(x => x.idade === idade);
    const linhas = [];
    let resolvidos = 0;
    (c.cam || []).forEach((t, i) => {
      const mine = cps.filter(x => x.cam === t.uid);
      if (!mine.length) return;
      const saiu = (c.cps || []).filter(x => x.cam === t.uid && x.de === idade && x.idade !== idade);
      const veio = mine.filter(x => x.de && x.de !== idade);
      const itens = mine.map(x => {
        const r = resultado(c, x.id) || {};
        if (r.st === 'ok' || r.st === 'perdido') resolvidos++;
        const mpa = r.st === 'ok' && num(r.mpa) !== null ? num(r.mpa) : null;
        const pct = mpa !== null && fck ? mpa / fck * 100 : null;
        return { cp: x, r, mpa, pct, baixo: pct !== null && pct < pmin - 1e-9 };
      });
      const vals = itens.map(x => x.mpa).filter(v => v !== null);
      const ex = vals.length ? Math.max(...vals) : null;
      const pend = itens.some(x => !(x.r.st === 'ok' || x.r.st === 'perdido'));
      const baixo = itens.some(x => x.baixo);
      let sit;
      if (pend) sit = baixo ? 'Alerta' : 'Pendente';
      else if (ex === null) sit = 'Sem resultado';
      else if (controle) sit = ex >= fck - 1e-9 ? 'Conforme' : (saiu.length ? 'Alerta' : 'Não conforme');
      else sit = baixo ? 'Alerta' : 'OK';
      const notas = [];
      for (const x of saiu) notas.push('CP ' + pad(x.n) + (x.idade >= ctl && idade >= ctl ? ' para contraprova aos ' : ' adiado para ') + x.idade + ' dias');
      for (const x of veio) notas.push('CP ' + pad(x.n) + ' transferido dos ' + x.de + ' dias');
      if (controle && sit === 'Conforme' && baixo) notas.push(itens.filter(x => x.baixo).map(x => 'CP ' + pad(x.cp.n)).join(', ') + ' abaixo do fck; vale o maior valor');
      linhas.push({ t, seq: i + 1, itens, ex, pct: ex !== null && fck ? ex / fck * 100 : null, sit, pend, baixo, saiu, veio, notas });
    });
    const exs = linhas.map(l => l.ex).filter(v => v !== null);
    const n = exs.length;
    const media = n ? exs.reduce((a, b) => a + b, 0) / n : null;
    const sd = n > 1 ? Math.sqrt(exs.reduce((a, b) => a + (b - media) ** 2, 0) / (n - 1)) : null;
    const fora = linhas.filter(l => l.sit === 'Não conforme' || l.sit === 'Alerta');
    return {
      idade, controle, fck, pmin, lim, linhas, total: cps.length, resolvidos, completo: cps.length > 0 && resolvidos === cps.length,
      n, media, sd, min: n ? Math.min(...exs) : null, max: n ? Math.max(...exs) : null, fora
    };
  }
  /** Texto curto da situação de um caminhão (tela e laudo). */
  function sitTexto(l, av) {
    if (l.sit === 'Alerta') return 'Alerta: abaixo de ' + (av.controle ? 'fck' : av.pmin + '% do fck');
    return l.sit;
  }
  const idadesDe = c => [...new Set((c.cps || []).map(x => x.idade).filter(Boolean))].sort((a, b) => a - b);
  function conclusao(av, cfg) {
    if (!av.linhas.length) return '';
    const ctl = num(cfg.ensaio.idadeControle) || 28;
    const lista = arr => arr.map(l => l.seq + 'º' + (l.saiu.length ? ' (' + l.saiu.map(x => 'CP ' + pad(x.n) + ' → ' + x.idade + ' dias').join(', ') + ')' : '')).join(', ');
    if (av.controle) {
      const nc = av.fora.filter(l => l.sit === 'Não conforme'), al = av.fora.filter(l => l.sit === 'Alerta');
      if (!av.fora.length) return 'Todos os exemplares atingiram o fck especificado (' + av.fck + ' MPa) aos ' + av.idade + ' dias. Critério: valor do exemplar = maior resultado dos CPs da mesma betonada (ABNT NBR 12655, amostragem total).';
      const partes = [];
      if (al.length) partes.push(al.length + ' caminhão(ões) com resultado abaixo do fck (' + av.fck + ' MPa) aos ' + av.idade + ' dias e CP reservado para contraprova: ' + lista(al) + '. A conformidade desses caminhões será confirmada na contraprova.');
      if (nc.length) partes.push(nc.length + ' exemplar(es) abaixo do fck especificado (' + av.fck + ' MPa) aos ' + av.idade + ' dias: caminhão(ões) ' + lista(nc) + '. Recomenda-se avaliação pelo projetista estrutural e, se necessário, extração de testemunhos (ABNT NBR 7680-1).');
      return partes.join(' ');
    }
    if (!av.fora.length) return 'Todos os corpos de prova atingiram ' + av.pmin + '% do fck (' + fmtN(av.lim, 1) + ' MPa) aos ' + av.idade + ' dias. Resultado informativo; a conformidade é verificada aos ' + ctl + ' dias.';
    return av.fora.length + ' caminhão(ões) com corpo de prova abaixo de ' + av.pmin + '% do fck (' + fmtN(av.lim, 1) + ' MPa) aos ' + av.idade + ' dias: ' + lista(av.fora) + '. Resultado informativo; acompanhar a ruptura aos ' + ctl + ' dias.';
  }
  /** CPs pendentes cujo "irmão" (mesmo caminhão e idade) deu abaixo do mínimo: pedem decisão antes da ruptura. */
  function alertas(c, cfg) {
    const out = new Map(), fck = num(c.fck) || 0, ctl = num(cfg.ensaio.idadeControle) || 28;
    if (!fck) return out;
    for (const t of c.cam || []) {
      const grupos = new Map();
      for (const x of c.cps || []) if (x.cam === t.uid && x.idade) { if (!grupos.has(x.idade)) grupos.set(x.idade, []); grupos.get(x.idade).push(x); }
      for (const [idade, arr] of grupos) {
        const pmin = limiar(idade, cfg);
        const baixos = arr.filter(x => { const r = resultado(c, x.id); return r && r.st === 'ok' && num(r.mpa) !== null && num(r.mpa) / fck * 100 < pmin - 1e-9; });
        if (!baixos.length) continue;
        const b = baixos[0], pct = num(resultado(c, b.id).mpa) / fck * 100;
        const contra = idade >= ctl;
        const destino = contra ? idadeContraprova(cfg) : idadeAdiar(cfg);
        for (const x of arr) if (!temResultado(c, x.id)) out.set(x.id, { idade, alvo: destino > idade ? destino : null, acao: contra ? 'contraprova' : 'adiar', origem: b.n, pct, pmin });
      }
    }
    return out;
  }
  /** Nova lista de CPs com um CP mudado de idade (nova = null desfaz a mudança). */
  function moverCp(c, xid, nova) {
    return (c.cps || []).map(x => {
      if (x.id !== xid) return x;
      const y = Object.assign({}, x);
      if (nova === null) { if (!y.de) return x; y.idade = y.de; delete y.de; y.man = false; }
      else { if (!y.de) y.de = y.idade; y.idade = nova; y.man = true; if (y.de === nova) { delete y.de; y.man = false; } }
      y.prev = y.idade && isoDate(c.data) ? addDays(c.data, y.idade) : null;
      return y;
    });
  }
  /** Assinatura dos resultados de uma idade, para saber se mudaram depois da emissão do laudo. */
  function assinatura(c, idade) {
    return (c.cps || []).filter(x => x.idade === idade).map(x => { const r = resultado(c, x.id) || {}; return x.n + ':' + (r.st || '') + ':' + (r.carga ?? '') + ':' + (r.un || '') + ':' + (r.dt || '') + ':' + (r.tipo || ''); }).join('|');
  }
  /** A série continua "aberta" enquanto houver CP pendente ou idade sem laudo emitido. */
  function aberta(c) {
    if (!(c.cps || []).length) return true;
    if ((c.cps || []).some(x => !temResultado(c, x.id))) return true;
    return idadesDe(c).some(i => !(c.laudos && c.laudos[String(i)]));
  }

  // ---------- lista de ruptura ----------
  /** CPs a romper na data D: pendentes cuja janela de tolerância inclui D; atrasados: janela já passou. */
  function listaRuptura(concs, D) {
    const doDia = [], atrasados = [], feitos = [];
    for (const c of concs) {
      for (const x of c.cps || []) {
        const r = resultado(c, x.id);
        if (r && (r.st === 'ok' || r.st === 'perdido')) { if (r.dt === D) feitos.push({ c, x, r }); continue; }
        if (!x.prev || !x.idade) continue;
        const tol = tolDias(x.idade), d = diffDays(x.prev, D);
        if (d >= -tol && d <= tol) doDia.push({ c, x, r, desloc: d });
        else if (d > tol) atrasados.push({ c, x, r, atraso: d - tol });
      }
    }
    const ord = (a, b) => (a.c.serie - b.c.serie) || (a.x.n - b.x.n);
    return { doDia: doDia.sort(ord), atrasados: atrasados.sort(ord), feitos: feitos.sort(ord) };
  }

  // ---------- cobrança ----------
  function regraCob(cfg, cliente) {
    const base = cfg.cob;
    if (cliente && cliente.cobOn && cliente.cob) return Object.assign({}, base, cliente.cob);
    return base;
  }
  /** Arredonda minutos cobráveis: exato, frações de 30 min ou hora cheia (sempre para cima). */
  function arredMin(m, modo) {
    if (modo === 'meia') return Math.ceil(m / 30 - 1e-9) * 30;
    if (modo === 'hora') return Math.ceil(m / 60 - 1e-9) * 60;
    return Math.round(m);
  }
  const money = v => Math.round(v * 100) / 100;
  function cobrancaVisita(c, R) {
    const perm = dmin(c.chegada, c.saida);
    if (perm === null) return { ok: false, motivo: 'Sem chegada/saída' };
    const alm = R.descontaAlmoco ? (num(c.almocoMin) !== null ? num(c.almocoMin) : num(R.almocoMin) || 0) : 0;
    const liqMin = Math.max(0, perm - alm);
    let base = 0, excMin = 0, valExc = 0, cobMin = 0;
    if (R.modo === 'hora') { cobMin = Math.max(arredMin(liqMin, R.arred), (num(R.minimoH) || 0) * 60); base = money(cobMin / 60 * (num(R.horaTec) || 0)); }
    else { excMin = arredMin(Math.max(0, liqMin - (num(R.franquiaH) || 0) * 60), R.arred); valExc = money(excMin / 60 * (num(R.horaExc) || 0)); base = money((num(R.diaria) || 0) + valExc); }
    const fdsPct = (isoDate(c.data) && (dow(c.data) === 0 || dow(c.data) === 6)) ? (num(R.fds) || 0) : 0;
    const acresc = money(base * fdsPct / 100);
    return { ok: true, perm, alm, liqMin, modo: R.modo === 'hora' ? 'hora' : 'diaria', diaria: R.modo === 'hora' ? 0 : (num(R.diaria) || 0), excMin, valExc, cobMin, horaTec: num(R.horaTec) || 0, horaExc: num(R.horaExc) || 0, fdsPct, acresc, total: money(base + acresc) };
  }

  // ---------- Clientes e número do laudo ----------
  /** Sigla do cliente para o nº do laudo: a cadastrada ou a 1ª palavra do nome, em maiúsculas e sem acento. */
  function siglaPadrao(nome) {
    const w = String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().split(/\s+/)[0] || '';
    return w.toUpperCase().replace(/[^A-Z0-9&]/g, '');
  }
  const siglaCliente = cl => (cl ? (String(cl.sigla || '').trim().toUpperCase() || siglaPadrao(cl.nome)) : '');
  /** "NOME DO CLIENTE - 0001" (nº automático e único do cadastro). */
  const codCliente = cl => (cl ? String(cl.nome || '').toUpperCase() + (Number(cl.num) > 0 ? ' - ' + pad(cl.num, 4) : '') : '');
  /** Final do nº do laudo pela idade: 7 d = 01, 14 d = 02, 28 d = 03, 63 d = 04 (outras idades: dias + D). */
  function sufixoIdade(idade, cfg) {
    const m = (cfg && cfg.ensaio && cfg.ensaio.sufixos) || {};
    return m[idade] || m[String(idade)] || pad(idade, 2) + 'D';
  }
  /** Nº do laudo pelo formato configurado. Campos: {sigla} {cliente} {numcli} {obra} {serie} {idade}. */
  function numeroLaudo(c, idade, cl, obra, cfg) {
    const fmt = String((cfg && cfg.laudo && cfg.laudo.formato) || '{sigla} - {serie}-{idade}');
    const v = { sigla: siglaCliente(cl) || 'SEM CLIENTE', cliente: cl ? String(cl.nome || '').toUpperCase() : '', numcli: cl && Number(cl.num) > 0 ? pad(cl.num, 4) : '0000', obra: (obra && obra.codigo) || '', serie: pad(c.serie, 4), idade: sufixoIdade(idade, cfg) };
    return fmt.replace(/\{(\w+)\}/g, (m0, k) => (k in v ? v[k] : m0)).replace(/\s+/g, ' ').trim();
  }
  /** Lista de e-mails a partir de texto livre (vírgula, ponto e vírgula, espaço ou quebra de linha). */
  function listaEmails(txt) {
    const out = [];
    for (const p of String(txt || '').split(/[\s,;]+/)) { const e = p.trim().replace(/^<|>$/g, ''); if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !out.some(x => x.toLowerCase() === e.toLowerCase())) out.push(e); }
    return out;
  }
  /** Histórico de lançamentos de ruptura de uma série: registros gravados + resultados antigos (antes do histórico existir). */
  function historicoSerie(c) {
    const out = [], comHist = new Set();
    for (const [id, h] of Object.entries(c.hist || {})) { if (h && h.cpId) { out.push({ id, c, ...h }); comHist.add(h.cpId); } }
    for (const x of c.cps || []) {
      const r = c.res && c.res[x.id];
      if (r && !comHist.has(x.id)) out.push({ id: 'orig-' + x.id, c, cpId: x.id, cp: x.n, idade: x.idade, acao: r.st === 'perdido' ? 'inutilizado' : 'lançado', carga: r.carga ?? null, un: r.un || '', mpa: r.mpa ?? null, tipo: r.tipo || '', dt: r.dt || '', obs: r.obs || '', por: r.por || '', em: r.em || '', antes: null, original: true });
    }
    out.sort((a, b) => String(b.em || '').localeCompare(String(a.em || '')));
    return out;
  }
  /** Registro de histórico para uma gravação de resultado (antes → depois). */
  function registroHist(x, antes, depois, por, em) {
    const okA = antes && (antes.st === 'ok' || antes.st === 'perdido'), okD = depois && (depois.st === 'ok' || depois.st === 'perdido');
    let acao;
    if (!okD) acao = 'apagado';
    else if (depois.st === 'perdido') acao = 'inutilizado';
    else if (!okA) acao = 'lançado';
    else if (antes.st === 'ok' && num(antes.carga) === num(depois.carga) && antes.un === depois.un && (antes.tipo || '') !== (depois.tipo || '')) acao = 'tipo alterado';
    else acao = 'corrigido';
    const d = okD ? depois : {};
    return { cpId: x.id, cp: x.n, idade: x.idade, acao, carga: d.carga ?? null, un: d.un || '', mpa: d.mpa ?? null, tipo: d.tipo || '', dt: d.dt || '', obs: d.obs || '',
      antes: okA ? { st: antes.st, carga: antes.carga ?? null, un: antes.un || '', mpa: antes.mpa ?? null, tipo: antes.tipo || '', dt: antes.dt || '' } : null, por: por || '', em };
  }

  /** Fechamento do período por cliente: visitas (horários, horas, caminhões, volume, CPs moldados) e CPs ensaiados
      (data de ruptura dentro do período). clienteDe(c) e obraDe(c) resolvem os cadastros. */
  function fechamento(dados, de, ate, cfg, clienteDe, obraDe, cliId) {
    const porCli = new Map();
    const grupo = cl => {
      const k = cl ? cl.id : '';
      if (!porCli.has(k)) {
        const R = regraCob(cfg, cl);
        porCli.set(k, { cl: cl || null, R, visitas: [], ensaios: [], temValor: ['diaria', 'horaTec', 'horaExc', 'cp'].some(x => (num(R[x]) || 0) > 0) });
      }
      return porCli.get(k);
    };
    for (const c of dados || []) {
      const cl = clienteDe(c) || null;
      if (cliId !== undefined && cliId !== null && cliId !== '' && (cl ? cl.id : '') !== cliId) continue;
      const o = obraDe(c) || null;
      if (isoDate(c.data) && c.data >= de && c.data <= ate) {
        const g = grupo(cl), v = cobrancaVisita(c, g.R), cam = c.cam || [];
        const ini = cam.map(t => normHora(t.hIni)).find(Boolean) || null;
        const fim = cam.map(t => normHora(t.hFim)).filter(Boolean).pop() || null;
        g.visitas.push({ c, o, v, cam: cam.length, vol: volTotal(c), cpsMold: (c.cps || []).length, descIni: ini, descFim: fim });
      }
      const ens = new Map();
      for (const x of c.cps || []) {
        const r = resultado(c, x.id);
        if (!r || !r.dt || r.dt < de || r.dt > ate || (r.st !== 'ok' && r.st !== 'perdido')) continue;
        const k = x.idade;
        if (!ens.has(k)) ens.set(k, { c, o, idade: x.idade, n: 0, perdidos: 0, datas: new Set(), cps: [], cert: (c.laudos && c.laudos[x.idade] && c.laudos[x.idade].certStr) || '' });
        const e = ens.get(k);
        if (r.st === 'ok') { e.n++; e.cps.push(x.n); } else e.perdidos++;
        e.datas.add(r.dt);
      }
      if (ens.size) { const g = grupo(cl); for (const e of ens.values()) g.ensaios.push(Object.assign(e, { datas: [...e.datas].sort() })); }
    }
    const out = [...porCli.values()];
    for (const g of out) {
      g.visitas.sort((a, b) => String(a.c.data).localeCompare(String(b.c.data)) || (num(a.c.serie) || 0) - (num(b.c.serie) || 0));
      g.ensaios.sort((a, b) => a.datas[0].localeCompare(b.datas[0]) || (num(a.c.serie) || 0) - (num(b.c.serie) || 0) || a.idade - b.idade);
      const ok = g.visitas.filter(x => x.v.ok);
      const soma = (arr, f) => arr.reduce((s2, x) => s2 + (f(x) || 0), 0);
      const porIdade = {};
      for (const e of g.ensaios) porIdade[e.idade] = (porIdade[e.idade] || 0) + e.n;
      const vcp = num(g.R.cp) || 0;
      g.tot = {
        visitas: g.visitas.length, obras: new Set(g.visitas.map(x => x.c.obraId).concat(g.ensaios.map(e => e.c.obraId))).size,
        cam: soma(g.visitas, x => x.cam), vol: soma(g.visitas, x => x.vol), cpsMold: soma(g.visitas, x => x.cpsMold),
        cpsEns: soma(g.ensaios, e => e.n), perdidos: soma(g.ensaios, e => e.perdidos), porIdade,
        perm: soma(ok, x => x.v.perm), alm: soma(ok, x => x.v.alm), liq: soma(ok, x => x.v.liqMin),
        cobMin: soma(ok, x => x.v.cobMin), excMin: soma(ok, x => x.v.excMin), semHorario: g.visitas.length - ok.length,
        valV: money(soma(ok, x => x.v.total)), vcp, valC: money(soma(g.ensaios, e => e.n) * vcp)
      };
      g.tot.total = money(g.tot.valV + g.tot.valC);
    }
    out.sort((a, b) => (a.cl ? a.cl.nome : '~').localeCompare(b.cl ? b.cl.nome : '~'));
    return out;
  }
  /** Descrição da regra de cobrança em uma linha. */
  function descRegra(R) {
    const brl = v => 'R$ ' + money(num(v) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const p = [R.modo === 'hora' ? 'hora técnica ' + brl(R.horaTec) + '/h, mínimo ' + (num(R.minimoH) || 0) + ' h' : 'diária ' + brl(R.diaria) + ' com ' + (num(R.franquiaH) || 0) + ' h + ' + brl(R.horaExc) + '/h excedente'];
    p.push(R.descontaAlmoco ? 'almoço descontado (' + (num(R.almocoMin) || 0) + ' min se não informado)' : 'almoço não descontado');
    if (num(R.fds)) p.push('+' + num(R.fds) + '% sáb./dom.');
    p.push('CP ensaiado ' + brl(R.cp));
    return p.join(' · ');
  }

  return {
    G, DEF_CFG, cfgFrom, merge, clone, num, pad, fmtN, normHora, tmin, dmin, fmtDur, addDays, diffDays, hoje, br, dow, DIAS, isoDate,
    area, toMPa, toKN, cargaEm, tolHoras, tolDias, TIPOS_RUPTURA, calibVence, naFaixa, expandPlano, idadesCaminhao, paridade, cpsRepetidos, faixaNs, conflitosCps, descPlano, resultado, temResultado, gerarCps, camTravado,
    validarCam, validarFicha, volTotal, limiar, idadeAdiar, idadeContraprova, avaliar, sitTexto, idadesDe, conclusao, alertas, moverCp, assinatura, aberta, listaRuptura, regraCob, cobrancaVisita, arredMin, money, fechamento, descRegra,
    siglaPadrao, siglaCliente, codCliente, sufixoIdade, numeroLaudo, listaEmails, historicoSerie, registroHist
  };
})();
if (typeof module !== 'undefined') module.exports = Calc;
