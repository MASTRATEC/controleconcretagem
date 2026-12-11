/* MASTRATEC · geração de PDF (laudo de ruptura e lista de ruptura do dia).
   Recebe o construtor jsPDF já com o plugin autoTable carregado. */
const PDF = (() => {
  'use strict';
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const INK = [21, 23, 26], MUTED = [92, 98, 106], LINE = [196, 200, 205], BAND = [4, 32, 56], OK = [29, 122, 70], BAD = [179, 38, 30], WARN = [168, 98, 0];
  // Fontes padrão do PDF usam WinAnsi: troca símbolos que não existem nela.
  const T = s => String(s ?? '').replace(/→/g, '->').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/−/g, '-').replace(/π/g, 'pi').replace(/²/g, '2').replace(/³/g, '3').replace(/[“”]/g, '"').replace(/[  ]/g, ' ');
  const extenso = iso => { const [y, m, d] = iso.split('-').map(Number); return d + ' de ' + MESES[m - 1] + ' de ' + y; };

  function cabecalho(doc, ctx, titulo, direita) {
    const { cfg, logo } = ctx, E = cfg.empresa, W = doc.internal.pageSize.getWidth(), M = 12;
    let x = M, comLogo = false;
    if (logo && logo.dataUrl) {
      try {
        const r = Math.min(52 / logo.w, 14 / logo.h);
        doc.addImage(logo.dataUrl, logo.fmt || 'PNG', M, 9, logo.w * r, logo.h * r);
        x = M + logo.w * r + 6; comLogo = true;
      } catch (e) { /* logo inválido: segue só com texto */ }
    }
    let y = 17;
    if (!comLogo) doc.setTextColor(...INK).setFont('helvetica', 'bold').setFontSize(12).text(T(E.nome || 'MASTRATEC'), x, 13);
    else y = 12.5;
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED);
    const l1 = [E.razao, E.cnpj ? 'CNPJ ' + E.cnpj : ''].filter(Boolean).join(' · ');
    const l2 = [E.endereco, E.cidade].filter(Boolean).join(' · ');
    const l3 = [E.telefone, E.email, E.site].filter(Boolean).join(' · ');
    for (const l of [l1, l2, l3]) if (l) { doc.text(T(l), x, y, { maxWidth: W - x - 64 }); y += 3.6; }
    if (direita) {
      const bw = 56, bx = W - M - bw;
      doc.setDrawColor(...LINE).setLineWidth(0.3).rect(bx, 8, bw, 19);
      doc.setTextColor(...MUTED).setFontSize(7).text(T(direita[0]), bx + 3, 12.5);
      doc.setTextColor(...INK).setFont('helvetica', 'bold').setFontSize(12).text(T(direita[1]), bx + 3, 18.5);
      doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED).text(T(direita[2] || ''), bx + 3, 23.5);
    }
    doc.setDrawColor(...INK).setLineWidth(0.5).line(M, 29, W - M, 29);
    doc.setFillColor(...BAND).rect(M, 31, W - 2 * M, titulo[1] ? 11 : 7, 'F');
    doc.setTextColor(255, 255, 255).setFont('helvetica', 'bold').setFontSize(9.5).text(T(titulo[0]), W / 2, 35.6, { align: 'center' });
    if (titulo[1]) doc.setFont('helvetica', 'normal').setFontSize(7).text(T(titulo[1]), W / 2, 39.8, { align: 'center' });
    return titulo[1] ? 45 : 41;
  }

  function rodapes(doc, esquerda, nota) {
    const n = doc.getNumberOfPages(), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(...LINE).setLineWidth(0.3).line(12, H - 12, W - 12, H - 12);
      doc.setFont('helvetica', 'normal').setFontSize(6.8).setTextColor(...MUTED);
      if (nota) doc.text(T(nota), W / 2, H - 14, { align: 'center' });
      doc.text(T(esquerda), 12, H - 8);
      doc.text('Página ' + i + ' de ' + n, W - 12, H - 8, { align: 'right' });
    }
  }

  function marcaDagua(doc, texto, tam) {
    const n = doc.getNumberOfPages(), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setTextColor(225, 120, 110).setFont('helvetica', 'bold').setFontSize(tam || 44);
      doc.text(T(texto), W / 2, H / 2, { align: 'center', angle: 35 });
    }
  }

  const gridStyles = { theme: 'grid', styles: { font: 'helvetica', fontSize: 7.8, cellPadding: 1.05, textColor: INK, lineColor: LINE, lineWidth: 0.2, valign: 'middle' } };
  const lab = t => ({ content: T(t), styles: { fillColor: [240, 241, 243], textColor: MUTED, fontSize: 7.2 } });
  const val = (t, extra) => Object.assign({ content: T(t) }, extra || {});

  /** Laudo de resistência à compressão.
      ctx: {Calc, cfg, logo, c (concretagem), obra, cliente, idade, laudo:{cert,rev,em}|null, certStr, obs} */
  function laudo(jsPDF, ctx) {
    const { Calc: C, cfg, c, obra, cliente, idade } = ctx;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), M = 12;
    const av = C.avaliar(c, idade, cfg);
    const E = cfg.ensaio, dec = Math.max(0, Math.min(2, C.num(E.dec) ?? 1));
    const emitido = !!(ctx.laudo && (ctx.laudo.cert || ctx.laudo.certStr) && ctx.laudo.em);
    const certStr = emitido ? ctx.certStr : 'PRÉVIA';
    const rev = emitido ? 'Revisão ' + C.pad(ctx.laudo.rev || 0) + ' · emitido em ' + C.br(ctx.laudo.em.slice(0, 10)) : 'Documento não emitido';
    let y = cabecalho(doc, ctx, ['RESISTÊNCIA À COMPRESSÃO DE CORPOS DE PROVA CILÍNDRICOS DE CONCRETO', 'Ensaio: ABNT NBR 5739 · Moldagem e cura: ABNT NBR 5738 · Controle: ABNT NBR 12655'], ['RELATÓRIO DE ENSAIO Nº', certStr, rev]);

    const datas = [...new Set(av.linhas.flatMap(l => l.itens.map(i => i.r.dt)).filter(Boolean))].sort();
    const dataEnsaio = datas.length === 1 ? C.br(datas[0]) : datas.length ? datas.map(C.br).join(', ') : '—';
    const lanc = { bombeado: 'Bombeado', convencional: 'Convencional', submerso: 'Submerso' }[c.lanc] || '—';
    const ncam = (c.cam || []).length;
    doc.autoTable(Object.assign({}, gridStyles, {
      startY: y, margin: { left: M, right: M },
      columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 63 }, 2: { cellWidth: 32 } },
      body: [
        [lab('Interessado'), val(cliente ? cliente.nome : '—'), lab('Série / Ficha de campo'), val(C.pad(c.serie, 4) + ' / ' + (c.ficha || '—'))],
        [lab('Obra'), val(obra ? obra.nome : '—'), lab('Central de concreto'), val(c.central || '—')],
        [lab('Local'), val(c.local || (obra && obra.cidade) || '—'), lab('Lançamento'), val(lanc)],
        [lab('Peça concretada'), val(c.peca || '—', { colSpan: 3 })]
      ]
    }));
    y = doc.lastAutoTable.finalY + 2;
    doc.autoTable(Object.assign({}, gridStyles, {
      startY: y, margin: { left: M, right: M },
      columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 63 }, 2: { cellWidth: 32 } },
      body: [
        [lab('fck especificado'), val(C.fmtN(C.num(c.fck), 0) + ' MPa'), lab('Abatimento especificado'), val(C.num(c.slumpNom) !== null ? C.num(c.slumpNom) + ' ± ' + (C.num(c.slumpTol) ?? 0) + ' mm' : '—')],
        [lab('Data de moldagem'), val(C.br(c.data)), lab('Idade de ensaio'), val(idade + ' dias')],
        [lab('Data do ensaio'), val(dataEnsaio), lab('Corpo de prova'), val('Cilíndrico Ø ' + E.diam + ' × ' + E.alt + ' mm (área ' + C.fmtN(C.area(E.diam), 0).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' mm²)')],
        [lab('Preparo das bases'), val(E.preparo || '—'), lab('Volume concretado'), val(C.fmtN(C.volTotal(c), 1) + ' m³ em ' + ncam + ' caminhão(ões)')]
      ]
    }));
    y = doc.lastAutoTable.finalY + 3;

    const unC = E.un === 'MPa' ? 'kN' : (E.un || 'kN'), decC = unC === 'tf' ? 2 : unC === 'kgf' ? 0 : 1;
    const head = [['Cam.', 'Nota fiscal', 'BT', 'Abat. (mm)', 'Moldagem', 'CP', 'Carga (' + unC + ')', 'fc (MPa)', '% fck', 'Tipo de ruptura', 'Exemplar (MPa)', 'Situação']];
    const body = [];
    const sitCor = s => s === 'Conforme' || s === 'OK' ? OK : s === 'Não conforme' ? BAD : s === 'Alerta' ? WARN : INK;
    for (const l of av.linhas) {
      const t = l.t, n = l.itens.length;
      const ab = C.num(t.slAp) !== null ? C.num(t.slAp) : C.num(t.slCh);
      l.itens.forEach((it, k) => {
        const row = [];
        if (k === 0) {
          row.push({ content: l.seq + 'º', rowSpan: n }, { content: T(t.nf || '—'), rowSpan: n }, { content: T(t.bt || '—'), rowSpan: n }, { content: ab !== null ? String(ab) : '—', rowSpan: n }, { content: C.normHora(t.hMold) || '—', rowSpan: n });
        }
        const r = it.r;
        const kn = r.st === 'ok' ? C.cargaEm(r.carga, r.un, unC, E.diam) : null;
        row.push(C.pad(it.cp.n));
        if (r.st === 'perdido') row.push({ content: 'CP inutilizado', colSpan: 3, styles: { textColor: MUTED, fontStyle: 'italic' } });
        else {
          row.push(kn !== null ? C.fmtN(kn, decC) : '—');
          row.push(it.mpa !== null ? C.fmtN(it.mpa, dec) : '—');
          row.push(it.pct !== null ? { content: C.fmtN(it.pct, 1) + '%', styles: it.baixo ? { textColor: BAD, fontStyle: 'bold' } : {} } : '—');
        }
        row.push(r.st === 'ok' ? (r.tipo || '—') : '—');
        if (k === 0) {
          row.push({ content: l.ex !== null ? C.fmtN(l.ex, dec) : '—', rowSpan: n, styles: { fontStyle: 'bold' } });
          const sit = C.sitTexto(l, av) + (l.notas.length ? '\n' + l.notas.join('; ') : '');
          row.push({ content: T(sit), rowSpan: n, styles: { textColor: sitCor(l.sit), fontStyle: 'bold', fontSize: l.notas.length ? 6.6 : 7.6 } });
        }
        body.push(row);
      });
    }
    doc.autoTable({
      startY: y, margin: { left: M, right: M, bottom: 20 }, head, body, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.6, cellPadding: 0.85, halign: 'center', valign: 'middle', textColor: INK, lineColor: LINE, lineWidth: 0.2 },
      headStyles: { fillColor: [232, 234, 237], textColor: INK, fontStyle: 'bold', fontSize: 7 },
      columnStyles: { 0: { cellWidth: 9 }, 1: { cellWidth: 17 }, 2: { cellWidth: 9 }, 3: { cellWidth: 12 }, 4: { cellWidth: 14 }, 5: { cellWidth: 9 }, 6: { cellWidth: 15 }, 7: { cellWidth: 14 }, 8: { cellWidth: 13 }, 9: { cellWidth: 13 }, 10: { cellWidth: 16 } },
      rowPageBreak: 'avoid'
    });
    y = doc.lastAutoTable.finalY + 4;

    const H = doc.internal.pageSize.getHeight();
    const precisa = h => { if (y + h > H - 22) { doc.addPage(); y = 16; } };
    if (av.n) {
      precisa(8);
      const res = 'Exemplares: ' + av.n + '   ·   mínimo ' + C.fmtN(av.min, dec) + ' MPa   ·   média ' + C.fmtN(av.media, dec) + ' MPa   ·   máximo ' + C.fmtN(av.max, dec) + ' MPa' + (av.sd !== null ? '   ·   desvio-padrão ' + C.fmtN(av.sd, 2) + ' MPa' : '');
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...INK).text(T(res), M, y); y += 5;
    }
    const concl = C.conclusao(av, cfg);
    if (concl) {
      const linhas = doc.setFontSize(8.2).splitTextToSize(T(concl), W - 2 * M - 8);
      const h = linhas.length * 3.7 + 6; precisa(h);
      const cor = av.fora.length ? (av.controle ? BAD : WARN) : OK;
      doc.setDrawColor(...cor).setLineWidth(0.8).line(M, y, M, y + h - 2);
      doc.setFont('helvetica', 'bold').setTextColor(...cor).text('Resultado', M + 4, y + 3);
      doc.setFont('helvetica', 'normal').setTextColor(...INK).text(linhas, M + 4, y + 7);
      y += h + 2;
    }
    const obs = [];
    (c.cam || []).forEach((t, i) => { if (String(t.obs || '').trim()) obs.push(i + 1 + 'º caminhão: ' + t.obs.trim()); });
    for (const l of av.linhas) for (const it of l.itens) {
      if (it.r.st === 'perdido') obs.push('CP ' + C.pad(it.cp.n) + ' inutilizado' + (it.r.obs ? ': ' + it.r.obs : '') + '.');
      else if (it.r.obs) obs.push('CP ' + C.pad(it.cp.n) + ': ' + it.r.obs);
      if (it.r.st === 'ok' && it.r.dt && it.cp.prev && Math.abs(C.diffDays(it.cp.prev, it.r.dt)) > C.tolDias(idade))
        obs.push('CP ' + C.pad(it.cp.n) + ' ensaiado em ' + C.br(it.r.dt) + ', fora da tolerância de idade da ABNT NBR 5739 (± ' + C.tolHoras(idade) + ' h para ' + idade + ' dias).');
    }
    for (const l of av.linhas) {
      for (const x of l.saiu) obs.push('CP ' + C.pad(x.n) + (x.idade >= (C.num(cfg.ensaio.idadeControle) || 28) && idade >= (C.num(cfg.ensaio.idadeControle) || 28) ? ' reservado para contraprova aos ' : ' adiado para ruptura aos ') + x.idade + ' dias (outro CP do ' + l.seq + 'º caminhão abaixo de ' + (av.controle ? 'fck' : av.pmin + '% do fck') + ').');
      for (const x of l.veio) obs.push('CP ' + C.pad(x.n) + ' transferido da idade de ' + x.de + ' dias para ' + idade + ' dias (outro CP do ' + l.seq + 'º caminhão ficou abaixo do mínimo aos ' + x.de + ' dias).');
    }
    if (String(ctx.obs || '').trim()) obs.push(ctx.obs.trim());
    if (String(cfg.laudo.obs || '').trim()) obs.push(cfg.laudo.obs.trim());
    const P = cfg.prensa;
    const fx = (C.num(P.faixaMin) !== null && C.num(P.faixaMax) !== null) ? ' na faixa de ' + C.fmtN(C.num(P.faixaMin), 2) + ' a ' + C.fmtN(C.num(P.faixaMax), 2) + ' ' + (E.un === 'MPa' ? 'kN' : E.un) : '';
    const maquina = 'Máquina de ensaio' + (P.marca ? ' ' + P.marca : '') + (P.modelo ? ' ' + P.modelo : '') + (P.serie ? ', nº de série ' + P.serie : '') + (P.capacidade ? ', capacidade ' + P.capacidade : '') + ', classe ' + (P.classe || '1') + ' conforme ABNT NBR ISO 7500-1' + fx + (P.calibCert ? '; certificado de calibração nº ' + P.calibCert : '') + (P.calibData ? ' de ' + C.br(P.calibData) : '') + (P.calibLab ? ' (' + P.calibLab + ')' : '') + (P.rastreab ? '; ' + P.rastreab : '') + '.';
    const notas = [
      'Corpos de prova moldados em obra e curados conforme ABNT NBR 5738; cura úmida em laboratório até a data do ensaio.',
      'Resistência à compressão fc = F / A, com A = π × D × D / 4 e D = ' + E.diam + ' mm, conforme ABNT NBR 5739.',
      maquina,
      'Valor do exemplar: maior resultado entre os CPs da mesma betonada (ABNT NBR 12655). Tipos de ruptura conforme Anexo A da ABNT NBR 5739.',
      av.controle ? 'Critério MASTRATEC: corpo de prova abaixo do fck na idade de controle reserva o outro CP do mesmo caminhão para contraprova.' : 'Critério MASTRATEC: mínimo de ' + av.pmin + '% do fck aos ' + idade + ' dias para cada corpo de prova; resultado informativo.'
    ];
    const bloco = (titulo, itens, numerar) => {
      if (!itens.length) return;
      doc.setFontSize(7.6);
      const linhas = itens.map((t, i) => doc.splitTextToSize(T((numerar ? (i + 1) + '. ' : '') + t), W - 2 * M));
      const h = 4 + linhas.reduce((s, l) => s + l.length * 3.3, 0);
      precisa(h);
      doc.setFont('helvetica', 'bold').setTextColor(...INK).setFontSize(8).text(titulo, M, y); y += 4;
      doc.setFont('helvetica', 'normal').setFontSize(7.6).setTextColor(...INK);
      for (const l of linhas) { doc.text(l, M, y); y += l.length * 3.3; }
      y += 2;
    };
    bloco('Observações', obs, false);
    bloco('Notas', notas, true);

    precisa(20);
    y += 4;
    const dataEm = emitido ? ctx.laudo.em.slice(0, 10) : C.hoje();
    doc.setFont('helvetica', 'normal').setFontSize(8.2).setTextColor(...INK).text(T(((cfg.laudo.cidade || cfg.empresa.cidade) ? (cfg.laudo.cidade || cfg.empresa.cidade) + ', ' : '') + extenso(dataEm) + '.'), M, y);
    const sx = W - M - 80;
    doc.setDrawColor(...INK).setLineWidth(0.3).line(sx, y + 8, W - M, y + 8);
    doc.setFont('helvetica', 'bold').text(T(cfg.rt.nome || 'Responsável técnico'), sx + 40, y + 11.5, { align: 'center' });
    doc.setFont('helvetica', 'normal').setFontSize(7.4).setTextColor(...MUTED).text(T([cfg.rt.titulo, cfg.rt.crea ? 'CREA ' + cfg.rt.crea : ''].filter(Boolean).join(' · ')), sx + 40, y + 14.8, { align: 'center' });

    if (!emitido) marcaDagua(doc, 'PRÉVIA · NÃO EMITIDO');
    if (ctx.marca) marcaDagua(doc, ctx.marca, 30);
    rodapes(doc, (cfg.empresa.nome || 'MASTRATEC') + ' · Relatório ' + certStr + (emitido ? ' · Rev. ' + C.pad(ctx.laudo.rev || 0) : ''), 'Os resultados referem-se exclusivamente às amostras ensaiadas. Este relatório só pode ser reproduzido por completo.');
    return doc.output('arraybuffer');
  }

  const NOMES_TIPO = { A: 'Cônica', B: 'Cônica e bipartida', C: 'Colunar com cones', D: 'Cônica e cisalhada', E: 'Cisalhada', F: 'Fratura nas extremidades', G: 'Fratura próxima ao topo' };
  /** Desenho esquemático do tipo de ruptura (ABNT NBR 5739, Anexo A) num retângulo w × h. */
  function desenhaTipo(doc, tipo, x, y, w, h) {
    doc.setDrawColor(110, 116, 124).setLineWidth(0.25).setLineDashPattern([], 0).rect(x, y, w, h);
    doc.setDrawColor(190, 60, 50).setLineWidth(0.3).setLineDashPattern([0.7, 0.45], 0);
    const L = (a, b, c2, d) => doc.line(x + a * w, y + b * h, x + c2 * w, y + d * h);
    switch (tipo) {
      case 'A': L(0, 0, 1, 1); L(1, 0, 0, 1); break;
      case 'B': L(0.5, 0, 0.5, 0.45); L(0.5, 0.45, 0, 1); L(0.5, 0.45, 1, 1); break;
      case 'C': L(0.22, 0, 0.22, 0.8); L(0.5, 0, 0.44, 0.8); L(0.78, 0, 0.78, 0.8); L(0.22, 0.8, 0.02, 1); L(0.44, 0.8, 0.5, 1); L(0.78, 0.8, 0.98, 1); break;
      case 'D': L(1, 0, 0, 1); L(0.5, 0.5, 1, 1); break;
      case 'E': L(1, 0.02, 0, 0.98); break;
      case 'F': L(0, 0.26, 0.28, 0); L(0.72, 1, 1, 0.74); break;
      case 'G': L(0, 0.16, 0.5, 0.06); L(0.5, 0.06, 1, 0.16); break;
    }
    doc.setLineDashPattern([], 0).setDrawColor(...LINE);
  }

  /** Lista de ruptura do dia, para a bancada (paisagem): carga e um quadradinho por tipo de ruptura para marcar X. */
  function lista(jsPDF, ctx) {
    const { Calc: C, cfg, D, L, obras, clientes } = ctx;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    const M = 12, TIPOS = C.TIPOS_RUPTURA, COL0 = 6;
    const al = new Map();
    let y = cabecalho(doc, ctx, ['LISTA DE RUPTURA · ' + C.br(D) + ' (' + C.DIAS[C.dow(D)] + ')', 'Leitura da prensa em ' + cfg.ensaio.un + ' · CP Ø ' + cfg.ensaio.diam + ' × ' + cfg.ensaio.alt + ' mm · marque com X o tipo de ruptura (ABNT NBR 5739, Anexo A)'], null);
    const secao = (titulo, itens) => {
      if (!itens.length) return;
      const grupos = new Map();
      for (const it of itens) { const k = it.c.id + '|' + it.x.idade; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(it); }
      const body = [];
      for (const arr of grupos.values()) {
        const c = arr[0].c, o = obras.get(c.obraId), cl = o && clientes.get(o.clienteId);
        if (!al.has(c.id)) al.set(c.id, C.alertas(c, cfg));
        body.push([{ content: T('Série ' + C.pad(c.serie, 4) + ' · ' + (o ? o.nome : '—') + (cl ? ' (' + cl.nome + ')' : '') + ' · ' + (c.peca || 'peça não informada') + ' · fck ' + c.fck + ' MPa · moldado ' + C.br(c.data) + ' · ' + arr[0].x.idade + ' dias'), colSpan: COL0 + TIPOS.length + 1, styles: { fillColor: [236, 238, 241], fontStyle: 'bold', halign: 'left', minCellHeight: 6 } }]);
        for (const it of arr.sort((a, b) => a.x.n - b.x.n)) {
          const idx = (c.cam || []).findIndex(t => t.uid === it.x.cam), t = c.cam[idx] || {};
          const notas = [];
          const a = al.get(c.id).get(it.x.id);
          if (a) notas.push('ATENÇÃO: CP ' + C.pad(a.origem) + ' deu ' + C.fmtN(a.pct, 0) + '% do fck. ' + (a.acao === 'contraprova' ? 'Reservar p/ contraprova (' + (a.alvo || '') + ' d).' : 'Consultar cliente: romper ou adiar p/ ' + (a.alvo || '') + ' d.'));
          if (it.x.de) notas.push('Adiado de ' + it.x.de + ' d.');
          if (it.atraso) notas.push('Atrasado ' + it.atraso + ' d.');
          else if (it.desloc) notas.push((it.desloc < 0 ? 'Adiantado ' : 'Após ') + Math.abs(it.desloc) + ' d (na tolerância).');
          const row = [C.pad(it.x.n), (idx + 1) + 'º', T(t.bt || '—'), T(t.nf || '—'), it.x.idade + ' d', ''];
          for (let k = 0; k < TIPOS.length; k++) row.push('');
          row.push({ content: T(notas.join(' ')), styles: { halign: 'left', fontSize: 6.6, textColor: a ? BAD : MUTED, fontStyle: a ? 'bold' : 'normal' } });
          body.push(row);
        }
      }
      doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...INK).text(T(titulo), M, y + 2);
      const cs = { 0: { cellWidth: 11 }, 1: { cellWidth: 15 }, 2: { cellWidth: 11 }, 3: { cellWidth: 19 }, 4: { cellWidth: 12 }, 5: { cellWidth: 26 } };
      for (let k = 0; k < TIPOS.length; k++) cs[COL0 + k] = { cellWidth: 15 };
      doc.autoTable({
        startY: y + 4, margin: { left: M, right: M, bottom: 18 }, theme: 'grid',
        head: [['CP', 'Caminhão', 'BT', 'Nota fiscal', 'Idade', 'Carga (' + cfg.ensaio.un + ')', ...TIPOS.map(() => ''), 'Observação']],
        body, styles: { font: 'helvetica', fontSize: 8.4, cellPadding: 1.2, halign: 'center', valign: 'middle', textColor: INK, lineColor: LINE, lineWidth: 0.2, minCellHeight: 9 },
        headStyles: { fillColor: [232, 234, 237], textColor: INK, fontStyle: 'bold', fontSize: 7.4, minCellHeight: 29, valign: 'bottom' },
        columnStyles: cs,
        didDrawCell: d => {
          const k = d.column.index - COL0;
          if (k < 0 || k >= TIPOS.length) return;
          const cx = d.cell.x + d.cell.width / 2;
          if (d.section === 'head') {
            const tp = TIPOS[k];
            doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...INK).text(tp, cx, d.cell.y + 3.8, { align: 'center' });
            desenhaTipo(doc, tp, cx - 4, d.cell.y + 5.2, 8, 13);
            doc.setFont('helvetica', 'normal').setFontSize(5.6).setTextColor(...MUTED).text(doc.splitTextToSize(T(NOMES_TIPO[tp]), d.cell.width - 1.5), cx, d.cell.y + 21.8, { align: 'center' });
          } else if (d.section === 'body' && d.row.raw && d.row.raw.length > 1) {
            doc.setDrawColor(...INK).setLineWidth(0.35).rect(cx - 2.4, d.cell.y + d.cell.height / 2 - 2.4, 4.8, 4.8);
          }
        }
      });
      y = doc.lastAutoTable.finalY + 6;
    };
    secao('Romper hoje (' + L.doDia.length + ' CPs)', L.doDia);
    secao('Atrasados (' + L.atrasados.length + ' CPs)', L.atrasados);
    if (!L.doDia.length && !L.atrasados.length) doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...MUTED).text('Nenhum CP para romper nesta data.', M, y + 6);
    rodapes(doc, (cfg.empresa.nome || 'MASTRATEC') + ' · Lista de ruptura de ' + C.br(D) + ' · Rompido por: ____________________', '');
    return doc.output('arraybuffer');
  }

  /** Fechamento do período por cliente (um cliente por página inicial).
      ctx: {Calc, cfg, logo, F (Calc.fechamento), de, ate, emitido} */
  function fechamento(jsPDF, ctx) {
    const { Calc: C, cfg, F, de, ate } = ctx;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    const M = 12, W = doc.internal.pageSize.getWidth();
    const brl = v => 'R$ ' + C.money(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const m3 = v => C.fmtN(v || 0, 1);
    const mesCheio = de.slice(8) === '01' && C.addDays(ate, 1).slice(8) === '01' && de.slice(0, 7) === ate.slice(0, 7);
    const periodo = mesCheio ? MESES[+de.slice(5, 7) - 1] + '/' + de.slice(0, 4) : C.br(de) + ' a ' + C.br(ate);
    const idadesTxt = pi => Object.keys(pi).map(Number).sort((a, b) => a - b).map(k => pi[k] + ' aos ' + k + ' d').join(' · ') || '—';
    const head = { fillColor: [232, 234, 237], textColor: INK, fontStyle: 'bold', fontSize: 7.2, halign: 'center', valign: 'middle' };
    const foot = { fillColor: [240, 241, 243], textColor: INK, fontStyle: 'bold', fontSize: 7.6 };
    const tabela = (y, titulo, opts) => {
      doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...INK).text(T(titulo), M, y + 2);
      doc.autoTable(Object.assign({ startY: y + 4, margin: { left: M, right: M, bottom: 18, top: 14 }, theme: 'grid', headStyles: head, footStyles: foot, showFoot: 'lastPage',
        styles: { font: 'helvetica', fontSize: 7.6, cellPadding: 1.1, textColor: INK, lineColor: LINE, lineWidth: 0.2, valign: 'middle', halign: 'center' } }, opts));
      return doc.lastAutoTable.finalY + 6;
    };
    if (!F.length) {
      let y = cabecalho(doc, ctx, ['FECHAMENTO DO PERÍODO', 'Período: ' + periodo], ['Fechamento', periodo, '']);
      doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...MUTED).text('Nenhuma concretagem nem CP ensaiado no período.', M, y + 8);
    }
    F.forEach((g, gi) => {
      if (gi) doc.addPage();
      const cl = g.cl || {}, t = g.tot, comValor = g.temValor;
      let y = cabecalho(doc, ctx, ['FECHAMENTO DO PERÍODO · CONTROLE TECNOLÓGICO DO CONCRETO', 'Período: ' + C.br(de) + ' a ' + C.br(ate) + ' · visitas pela data da concretagem; CPs pela data da ruptura'], ['Fechamento', periodo, 'emitido em ' + C.br(ctx.emitido || C.hoje())]);
      doc.autoTable({ startY: y, margin: { left: M, right: M }, ...gridStyles,
        body: [[lab('Cliente'), val(cl.nome || 'Sem cliente cadastrado', { styles: { fontStyle: 'bold' } }), lab('CNPJ'), val(cl.cnpj || '—'), lab('Contato'), val(cl.contato || '—')],
          [lab('Regra de cobrança'), { content: T(comValor ? C.descRegra(g.R) + (cl.cobOn ? ' (regra própria do cliente)' : ' (regra padrão)') : 'Valores a definir'), colSpan: 5 }]],
        columnStyles: { 0: { cellWidth: 30 }, 2: { cellWidth: 16 }, 4: { cellWidth: 18 } } });
      y = doc.lastAutoTable.finalY + 4;
      // resumo
      const kp = [['Concretagens', String(t.visitas)], ['Obras', String(t.obras)], ['Caminhões', String(t.cam)], ['Volume', m3(t.vol) + ' m³'], ['CPs moldados', String(t.cpsMold)], ['CPs ensaiados', String(t.cpsEns)], ['Permanência', C.fmtDur(t.perm) || '0h00'], ['Horas líquidas', C.fmtDur(t.liq) || '0h00']];
      if (comValor) kp.push(['Total', brl(t.total)]);
      doc.autoTable({ startY: y, margin: { left: M, right: M }, theme: 'grid',
        head: [kp.map(k => T(k[0]))], body: [kp.map(k => T(k[1]))],
        headStyles: Object.assign({}, head, { fontSize: 7 }), styles: { font: 'helvetica', fontSize: 11, fontStyle: 'bold', halign: 'center', textColor: INK, lineColor: LINE, lineWidth: 0.2, cellPadding: 1.6 } });
      y = doc.lastAutoTable.finalY + 2;
      doc.setFont('helvetica', 'normal').setFontSize(7.2).setTextColor(...MUTED);
      const notas = ['CPs ensaiados por idade: ' + idadesTxt(t.porIdade) + (t.perdidos ? ' · ' + t.perdidos + ' CP(s) inutilizado(s), não cobrados' : '') + ' · almoço descontado no total: ' + (C.fmtDur(t.alm) || '0h00')];
      if (t.semHorario) notas.push(t.semHorario + ' concretagem(ns) sem horário de chegada/saída: completar a ficha para entrar nas horas.');
      if (!comValor) notas.push('Valores ainda não cadastrados: o relatório mostra só quantidades e horas. Defina a regra de cobrança em Configurações ou no cadastro do cliente.');
      for (const n of notas) { doc.text(T(n), M, y + 3, { maxWidth: W - 2 * M }); y += 3.8; }
      y += 3;
      // concretagens
      const hv = ['Data', 'Dia', 'Série', 'Obra', 'Peça', 'fck', 'Chegada', 'Saída', 'Descarga (1ª–última)', 'Perman.', 'Almoço', 'Horas líq.', 'Cam.', 'Vol. (m³)', 'CPs'];
      if (comValor) hv.push(g.R.modo === 'hora' ? 'Horas cobradas' : 'Excedente', 'Valor');
      const bv = g.visitas.map(x => {
        const c = x.c, v = x.v, r = [C.br(c.data), C.DIAS[C.dow(c.data)].slice(0, 3), C.pad(c.serie, 4), { content: T(x.o ? x.o.nome : '—'), styles: { halign: 'left' } }, { content: T(c.peca || '—'), styles: { halign: 'left' } }, c.fck ? String(c.fck) : '—',
          c.chegada || '—', c.saida || '—', x.descIni || x.descFim ? (x.descIni || '?') + '–' + (x.descFim || '?') : '—',
          v.ok ? C.fmtDur(v.perm) : { content: 'sem horário', styles: { textColor: WARN } }, v.ok ? v.alm + ' min' : '—', v.ok ? C.fmtDur(v.liqMin) : '—', String(x.cam), m3(x.vol), String(x.cpsMold)];
        if (comValor) r.push(v.ok ? (v.modo === 'hora' ? C.fmtDur(v.cobMin) : (v.excMin ? C.fmtDur(v.excMin) : '—')) : '—', v.ok ? brl(v.total) : '—');
        return r;
      });
      const fv = ['Total', '', String(t.visitas), '', '', '', '', '', '', C.fmtDur(t.perm) || '0h00', (C.fmtDur(t.alm) || '0h00'), C.fmtDur(t.liq) || '0h00', String(t.cam), m3(t.vol), String(t.cpsMold)];
      if (comValor) fv.push(g.R.modo === 'hora' ? C.fmtDur(t.cobMin) : (t.excMin ? C.fmtDur(t.excMin) : '—'), brl(t.valV));
      const csV = { 0: { cellWidth: 17 }, 1: { cellWidth: 9 }, 2: { cellWidth: 11 }, 5: { cellWidth: 9 }, 6: { cellWidth: 13 }, 7: { cellWidth: 13 }, 8: { cellWidth: 21 }, 9: { cellWidth: 14 }, 10: { cellWidth: 13 }, 11: { cellWidth: 14 }, 12: { cellWidth: 9 }, 13: { cellWidth: 13 }, 14: { cellWidth: 9 } };
      if (comValor) { csV[15] = { cellWidth: 16 }; csV[16] = { cellWidth: 20, halign: 'right' }; }
      y = g.visitas.length ? tabela(y, 'Concretagens acompanhadas (' + g.visitas.length + ')', { head: [hv.map(T)], body: bv, foot: [fv], columnStyles: csV })
        : (doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...MUTED).text('Nenhuma concretagem acompanhada no período.', M, y + 2), y + 8);
      // CPs ensaiados
      const he = ['Ruptura', 'Série', 'Obra', 'Moldagem', 'fck', 'Idade', 'CPs nº', 'Ensaiados', 'Inutil.', 'Relatório nº'];
      if (comValor) he.push('Valor unit.', 'Valor');
      const be = g.ensaios.map(e => {
        const r = [e.datas.map(d => C.br(d)).join(', '), C.pad(e.c.serie, 4), { content: T(e.o ? e.o.nome : '—'), styles: { halign: 'left' } }, C.br(e.c.data), e.c.fck ? String(e.c.fck) : '—', e.idade + ' d',
          T(C.faixaNs(e.cps) || '—'), String(e.n), e.perdidos ? String(e.perdidos) : '—', e.cert || 'não emitido'];
        if (comValor) r.push(brl(t.vcp), brl(e.n * t.vcp));
        return r;
      });
      const fe = ['Total', '', '', '', '', '', '', String(t.cpsEns), t.perdidos ? String(t.perdidos) : '—', ''];
      if (comValor) fe.push('', brl(t.valC));
      const csE = { 0: { cellWidth: 30 }, 1: { cellWidth: 12 }, 3: { cellWidth: 17 }, 4: { cellWidth: 9 }, 5: { cellWidth: 11 }, 6: { cellWidth: 34 }, 7: { cellWidth: 16 }, 8: { cellWidth: 12 }, 9: { cellWidth: 22 } };
      if (comValor) { csE[10] = { cellWidth: 18, halign: 'right' }; csE[11] = { cellWidth: 20, halign: 'right' }; }
      if (y > doc.internal.pageSize.getHeight() - 40) { doc.addPage(); y = 16; }
      y = g.ensaios.length ? tabela(y, 'Corpos de prova ensaiados no período (' + t.cpsEns + ')', { head: [he.map(T)], body: be, foot: [fe], columnStyles: csE })
        : (doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...MUTED).text('Nenhum CP ensaiado no período.', M, y + 2), y + 8);
      // totais e assinaturas (mesma faixa: total à direita, assinaturas à esquerda)
      const H = doc.internal.pageSize.getHeight();
      if (y > H - 18 - (comValor ? 26 : 20)) { doc.addPage(); y = 16; }
      let ass = y;
      if (comValor) {
        doc.autoTable({ startY: y, margin: { left: W - M - 95, right: M }, ...gridStyles,
          body: [[lab('Visitas (diárias / horas)'), val2(brl(t.valV))], [lab('CPs ensaiados (' + t.cpsEns + ' × ' + brl(t.vcp) + ')'), val2(brl(t.valC))],
            [{ content: 'TOTAL DO PERÍODO', styles: { fontStyle: 'bold', fillColor: [232, 234, 237] } }, val2(brl(t.total), { fontStyle: 'bold', fontSize: 10 })]],
          columnStyles: { 0: { cellWidth: 60 }, 1: { halign: 'right' } } });
        ass = y + 4;
      }
      const lw = 75;
      doc.setDrawColor(...INK).setLineWidth(0.3).line(M, ass + 12, M + lw, ass + 12).line(M + lw + 10, ass + 12, M + 2 * lw + 10, ass + 12);
      doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED).text(T('Conferido por ' + (cfg.empresa.nome || 'MASTRATEC')), M, ass + 16).text(T('De acordo: ' + (cl.nome || 'cliente')), M + lw + 10, ass + 16);
    });
    rodapes(doc, (cfg.empresa.nome || 'MASTRATEC') + ' · Fechamento ' + periodo, 'Documento de conferência de serviços. Horas e quantidades conforme fichas de campo e registros de ruptura.');
    return doc.output('arraybuffer');
  }
  const val2 = (t, st) => ({ content: T(t), styles: Object.assign({ halign: 'right' }, st || {}) });
  /** Relatório em tabela (horários em campo, histórico de rupturas...).
      ctx: {Calc, cfg, logo, titulo, linha2, direita:[3 linhas], cab:[...], linhas:[[...]], pe:[...]|null, colunas:{i:{cellWidth,halign}}, notas:[...], rodape} */
  function tabela(jsPDF, ctx) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    const M = 12, W = doc.internal.pageSize.getWidth();
    let y = cabecalho(doc, ctx, [ctx.titulo, ctx.linha2 || ''], ctx.direita || ['', '', '']);
    for (const n of ctx.notas || []) { doc.setFont('helvetica', 'normal').setFontSize(7.6).setTextColor(...MUTED).text(T(n), M, y + 2, { maxWidth: W - 2 * M }); y += 4.2; }
    const cell = v => (v && typeof v === 'object' && 'content' in v ? Object.assign({}, v, { content: T(v.content) }) : T(v === null || v === undefined ? '' : String(v)));
    if (!ctx.linhas.length) doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...MUTED).text(T(ctx.vazio || 'Nada no período.'), M, y + 8);
    else doc.autoTable({ startY: y + 2, margin: { left: M, right: M, bottom: 18, top: 14 }, theme: 'grid', showFoot: 'lastPage',
      head: [ctx.cab.map(T)], body: ctx.linhas.map(l => l.map(cell)), foot: ctx.pe ? [ctx.pe.map(cell)] : undefined,
      headStyles: { fillColor: [232, 234, 237], textColor: INK, fontStyle: 'bold', fontSize: 7, halign: 'center', valign: 'middle' },
      footStyles: { fillColor: [240, 241, 243], textColor: INK, fontStyle: 'bold', fontSize: 7.4 },
      styles: { font: 'helvetica', fontSize: 7.4, cellPadding: 1.1, textColor: INK, lineColor: LINE, lineWidth: 0.2, valign: 'middle', halign: 'center' },
      columnStyles: ctx.colunas || {} });
    rodapes(doc, (ctx.cfg.empresa.nome || 'MASTRATEC') + ' · ' + (ctx.rodape || ctx.titulo), 'Emitido pelo sistema MASTRATEC em ' + ctx.Calc.br(ctx.Calc.hoje()) + '.');
    return doc.output('arraybuffer');
  }

  return { laudo, lista, fechamento, tabela, extenso, desenhaTipo, NOMES_TIPO };
})();
if (typeof module !== 'undefined') module.exports = PDF;
