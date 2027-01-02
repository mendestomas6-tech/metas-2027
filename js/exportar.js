/* Cria os ficheiros CSV, Excel e PowerPoint dos gráficos, no próprio aparelho.
   Excel e PowerPoint são pastas zip com XML: escrevem-se aqui, sem bibliotecas nem internet.
   Só calcula e devolve bytes; quem partilha é o app.js. */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./logica.js"), require("./organizar.js"));
  else raiz.Exportar = fabrica(Logica, Organizar);
})(typeof self !== "undefined" ? self : this, function (L, Organizar) {
  "use strict";

  // As cores do tema claro de css/estilo.css, porque os ficheiros têm sempre fundo branco.
  const CORES = ["8E8E93", "2F74CC", "DD6C36", "15A288", "D99A1C", "D96F9B", "2B8440", "6A55C4", "CF4A4A"];
  const AZUL = CORES[1], AZUL_CLARO = "A3CBF7", VERMELHO = CORES[8], CINZA = "B8BCC4";
  const CABECALHO = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  // Também tira os caracteres de controlo, que não são permitidos em XML.
  const xml = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Surrogate}]/gu, "")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const plural = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;

  /* ---------- Os números dos gráficos ---------- */

  function recolher(d, hoje) {
    const { inicio, fim, limiteSemanal } = d.definicoes;
    const doAno = d.metas.reduce((s, m) => s + m.peso, 0);
    const minutos = L.minutosPorMeta(d.tempos);
    const metas = L.ordenarMetas(d.metas, d.itens, hoje).map((m) => {
      const itens = d.itens.filter((i) => i.metaId === m.id), contas = L.contas(d).filter((i) => i.metaId === m.id);
      return { id: m.id, nome: m.nome, curto: m.nome.replace(/\s*\(.+\)$/, ""), peso: m.peso, parte: doAno ? m.peso / doAno : 0,
        cor: CORES[m.ordem >= 1 && m.ordem <= 8 ? m.ordem : 0], pontos: contas.reduce((s, i) => s + i.pontos, 0),
        total: itens.length, feitas: itens.filter((i) => i.feito).length, atrasadas: itens.filter((i) => L.estaAtrasado(i, hoje)).length,
        feito: L.progressoMeta(contas), previsto: L.progressoPrevisto(contas, hoje), minutos: minutos[m.id] || 0, rotinas7: L.rotinasRecentes(d, hoje, m.id), rotinasEmAtraso: L.atrasos(d, hoje, m.id).filter((a) => a.tipo === "rotina").length };
    });
    // Rotinas mês a mês: quantas vezes cabem, quantas foram feitas e quantas já deviam estar.
    const contasDoAno = L.contas(d), doMes = (x, n) => Number(x.slice(5, 7)) === n + 1;
    const rotinas = (d.rotinas || []).filter((x) => x.pontos > 0).flatMap((x) => {
      const vezes = contasDoAno.filter((i) => i.rotina && i.id.slice(0, i.id.lastIndexOf("#")) === x.id);
      return L.MESES.map((_, n) => ({ id: x.id, metaId: x.metaId, texto: x.texto, pontos: x.pontos, doAno: vezes.length, mes: n,
        vezes: vezes.filter((i) => doMes(i.prazo, n)).length, ateHoje: vezes.filter((i) => doMes(i.prazo, n) && i.prazo < hoje).length,
        feitas: vezes.filter((i) => i.feito && doMes(i.feitoEm, n)).length })).filter((l) => l.vezes || l.feitas);
    });
    const ate = (cumprido, real) => L.progressoGlobal(d.metas, L.contas(d).map((i) => ({ metaId: i.metaId, pontos: i.pontos, valor: real ? i.valor : undefined, feito: cumprido(i) })));
    const movimento = L.movimento(d);
    const prazos = L.itensPorMes(d.itens, Number(inicio.slice(0, 4)), hoje);
    const meses = L.MESES.map((nome, n) => {
      const de = `${inicio.slice(0, 4)}-${String(n + 1).padStart(2, "0")}-01`, ultimo = L.fimDoMes(de);
      return { nome, de, ate: ultimo, previsto: ate((i) => i.prazo <= ultimo),
        feito: de > hoje ? null : ate((i) => i.feito && (!i.feitoEm || i.feitoEm <= ultimo), true),
        feitas: prazos[n].feitos, porFazer: prazos[n].porFazer, atrasadas: prazos[n].atrasados,
        activos: new Set(movimento.filter((i) => i.feito && i.feitoEm >= de && i.feitoEm <= ultimo).map((i) => i.feitoEm)).size };
    });
    // As mesmas oito semanas do ecrã.
    const oitava = L.somarDias(inicio, 49);
    const semanas = L.tempoPorSemana(d.tempos, hoje < oitava ? oitava : hoje, 8);
    const passadas = semanas.filter((s) => s.ate >= inicio && s.de <= hoje);
    return { hoje, inicio, fim, limite: limiteSemanal, rotinas, temRotinas: (d.rotinas || []).length > 0, diasDeRotina: [...new Set((d.registosRotina || []).filter((x) => x.feito).map(L.feitoEm))].sort(), metas, meses, semanas,
      feito: L.progressoGlobal(d.metas, L.contas(d)), previsto: L.previstoGlobal(d.metas, L.contas(d), hoje),
      emDia: metas.filter((m) => L.metaEmDia(d, m.id, hoje)).length, total: d.itens.length,
      feitas: d.itens.filter((i) => i.feito).length, atrasadas: d.itens.filter((i) => L.estaAtrasado(i, hoje)).length,
      minutos: d.tempos.reduce((s, t) => s + t.minutos, 0),
      media: passadas.length ? passadas.reduce((s, x) => s + x.minutos, 0) / passadas.length : 0 };
  }

  /* ---------- CSV: uma linha por valor, para poder filtrar por gráfico ---------- */

  function csv(d, hoje) {
    const r = recolher(d, hoje), pct = (v) => L.percentagem(v), linhas = [["Gráfico", "Item", "Medida", "Valor"]];
    const junta = (grafico, item, medidas) => { for (const [medida, valor] of medidas) if (valor !== null) linhas.push([grafico, item, medida, valor]); };
    for (const m of r.meses) junta("O meu ano", m.nome, [["Feito (%)", m.feito === null ? null : pct(m.feito)], ["Previsto (%)", pct(m.previsto)]]);
    for (const m of r.metas) junta("Metas", m.nome, [["Feito (%)", pct(m.feito)], ["Previsto (%)", pct(m.previsto)], ["Peso no ano (%)", Math.round(m.parte * 100)]]);
    for (const m of r.meses) junta("Prazos por mês", m.nome, [["Feitos", m.feitas], ["Por fazer", m.porFazer], ["Atrasados", m.atrasadas]]);
    if (r.minutos) {
      for (const s of r.semanas) junta("Tempo por semana", s.de, [["Minutos", s.minutos]]);
      for (const m of r.metas) junta("Tempo por meta", m.nome, [["Minutos", m.minutos]]);
    }
    if (r.feitas) for (const m of r.meses) junta("Dias activos", m.nome, [["Dias", m.activos]]);
    // Um texto começado por = + - @ seria lido pelo Excel como fórmula.
    const celula = (v) => {
      const t = typeof v === "string" && /^[=+\-@\t]/.test(v) ? "'" + v : String(v);
      return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    // Ponto e vírgula e BOM: é assim que o Excel em português abre com colunas e acentos certos.
    return new TextEncoder().encode("\ufeff" + linhas.map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n");
  }

  /* ---------- Zip sem compressão ---------- */

  const TABELA = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = TABELA[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  // ficheiros: { "caminho/no/zip.xml": texto ou bytes }
  function zip(ficheiros) {
    const partes = [], indice = [];
    let posicao = 0;
    const cabeca = (assinatura, campos) => {
      const v = new DataView(new ArrayBuffer(4 + campos.reduce((s, [t]) => s + t, 0)));
      v.setUint32(0, assinatura, true);
      let p = 4;
      for (const [t, valor] of campos) { if (t === 2) v.setUint16(p, valor, true); else v.setUint32(p, valor, true); p += t; }
      return new Uint8Array(v.buffer);
    };
    const DATA = (2027 - 1980) << 9 | 1 << 5 | 1;
    for (const [nome, conteudo] of Object.entries(ficheiros)) {
      const n = new TextEncoder().encode(nome), b = typeof conteudo === "string" ? new TextEncoder().encode(conteudo) : conteudo;
      const comuns = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, DATA], [4, crc32(b)], [4, b.length], [4, b.length], [2, n.length], [2, 0]];
      indice.push(cabeca(0x02014b50, [[2, 20], ...comuns, [2, 0], [2, 0], [2, 0], [4, 0], [4, posicao]]), n);
      const local = cabeca(0x04034b50, comuns);
      partes.push(local, n, b);
      posicao += local.length + n.length + b.length;
    }
    const tamanho = indice.reduce((s, x) => s + x.length, 0), quantos = indice.length / 2;
    partes.push(...indice, cabeca(0x06054b50, [[2, 0], [2, 0], [2, quantos], [2, quantos], [4, tamanho], [4, posicao], [2, 0]]));
    const tudo = new Uint8Array(partes.reduce((s, x) => s + x.length, 0));
    let p = 0;
    for (const x of partes) { tudo.set(x, p); p += x.length; }
    return tudo;
  }

  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const TIPO = "application/vnd.openxmlformats-officedocument.";
  const relacoes = (lista) => `${CABECALHO}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${lista.map(([tipo, alvo], n) =>
    `<Relationship Id="rId${n + 1}" Type="${tipo.includes(":") ? tipo : REL + "/" + tipo}" Target="${alvo}"/>`).join("")}</Relationships>`;
  const tipos = (partes) => `${CABECALHO}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="xlsx" ContentType="${TIPO}spreadsheetml.sheet"/>${partes.map(([parte, tipo]) =>
    `<Override PartName="/${parte}" ContentType="${TIPO}${tipo}+xml"/>`).join("")}</Types>`;

  /* ---------- Gráficos nativos, iguais no Excel e no PowerPoint ---------- */

  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
  const R = `xmlns:r="${REL}"`;
  const cheio = (cor) => `<a:solidFill><a:srgbClr val="${cor}"/></a:solidFill>`;
  const letra = (n) => String.fromCharCode(65 + n);

  /* g: { tipo: "colunas" | "barras" | "roda", empilhado, formato, maximo, categorias: { ref, valores },
          series: [{ nome, nomeRef, ref, valores, cor, cores, linha, rotulos }] } */
  function grafico(g, corpo, comDados) {
    const letras = (cor, tamanho, negrito) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${tamanho}" b="${negrito ? 1 : 0}">${cheio(cor)}</a:defRPr></a:pPr><a:endParaRPr lang="pt-PT"/></a:p></c:txPr>`;
    const textos = ({ ref, valores }) => `<c:strRef><c:f>${ref}</c:f><c:strCache><c:ptCount val="${valores.length}"/>${valores.map((v, i) => `<c:pt idx="${i}"><c:v>${xml(v)}</c:v></c:pt>`).join("")}</c:strCache></c:strRef>`;
    const numeros = ({ ref, valores }) => `<c:numRef><c:f>${ref}</c:f><c:numCache><c:formatCode>${xml(g.formato)}</c:formatCode><c:ptCount val="${valores.length}"/>${valores.map((v, i) => (v === null ? "" : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join("")}</c:numCache></c:numRef>`;
    const categorias = !g.categorias.datas ? textos(g.categorias)
      : `<c:numRef><c:f>${g.categorias.ref}</c:f><c:numCache><c:formatCode>d mmm</c:formatCode><c:ptCount val="${g.categorias.datas.length}"/>${g.categorias.datas.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("")}</c:numCache></c:numRef>`;
    const mostra = (sim) => `<c:showLegendKey val="0"/><c:showVal val="${sim ? 1 : 0}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;
    const serie = (s, n) => {
      const barra = !s.linha && g.tipo !== "roda";
      const aspecto = s.linha ? `<c:spPr><a:ln w="28575" cap="rnd">${cheio(s.cor)}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr>${cheio("FFFFFF")}<a:ln w="22225">${cheio(s.cor)}</a:ln></c:spPr></c:marker>`
        : `<c:spPr>${cheio(s.cor)}</c:spPr>${barra ? '<c:invertIfNegative val="0"/>' : ""}`;
      const pontos = (s.cores || []).map((cor, i) => `<c:dPt><c:idx val="${i}"/>${barra ? '<c:invertIfNegative val="0"/>' : ""}<c:bubble3D val="0"/><c:spPr>${cheio(cor)}${g.tipo === "roda" ? `<a:ln w="25400">${cheio("FFFFFF")}</a:ln>` : ""}</c:spPr></c:dPt>`).join("");
      const formato = s.rotulos === true ? g.formato : s.rotulos;
      const rotulos = s.rotulos && `<c:dLbls><c:numFmt formatCode="${xml(formato)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${letras(g.tipo === "roda" || g.empilhado ? "1C1C1E" : "3A3A3C", corpo, true)}${g.tipo === "roda" || g.empilhado ? "" : '<c:dLblPos val="outEnd"/>'}${mostra(true)}</c:dLbls>`;
      return `<c:ser><c:idx val="${n}"/><c:order val="${n}"/><c:tx>${textos({ ref: s.nomeRef, valores: [s.nome] })}</c:tx>${aspecto}${pontos}${rotulos || ""}<c:cat>${categorias}</c:cat><c:val>${numeros(s)}</c:val>${s.linha ? '<c:smooth val="0"/>' : ""}</c:ser>`;
    };
    const eixos = '<c:axId val="111"/><c:axId val="222"/>', deitado = g.tipo === "barras";
    const todas = g.series.map((s, n) => [s, serie(s, n)]);
    const barras = todas.filter(([s]) => !s.linha).map(([, x]) => x).join(""), linhas = todas.filter(([s]) => s.linha).map(([, x]) => x).join("");
    const desenho = g.tipo === "roda"
      ? `<c:doughnutChart><c:varyColors val="1"/>${barras}<c:firstSliceAng val="0"/><c:holeSize val="62"/></c:doughnutChart>`
      : `<c:barChart><c:barDir val="${deitado ? "bar" : "col"}"/><c:grouping val="${g.empilhado ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${barras}<c:gapWidth val="${g.empilhado || g.series.length === 1 ? 55 : 70}"/>${g.empilhado ? '<c:overlap val="100"/>' : ""}${eixos}</c:barChart>` +
        (linhas ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${linhas}<c:marker val="1"/>${eixos}</c:lineChart>` : "") +
        `<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="${deitado ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${deitado ? "l" : "b"}"/><c:numFmt formatCode="${g.categorias.datas ? "d mmm" : "General"}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525">${cheio("C7C7CC")}</a:ln></c:spPr>${letras("3A3A3C", corpo)}<c:crossAx val="222"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="1"/></c:catAx>` +
        `<c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/>${g.maximo ? `<c:max val="${g.maximo}"/>` : ""}<c:min val="0"/></c:scaling><c:delete val="0"/><c:axPos val="${deitado ? "t" : "l"}"/>${deitado ? "" : `<c:majorGridlines><c:spPr><a:ln w="6350">${cheio("E5E5EA")}</a:ln></c:spPr></c:majorGridlines>`}<c:numFmt formatCode="${xml(g.formatoEixo || g.formato)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="${deitado ? "none" : "nextTo"}"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${letras("8E8E93", corpo)}<c:crossAx val="111"/><c:crosses val="autoZero"/><c:crossBetween val="between"/>${g.passo ? `<c:majorUnit val="${g.passo}"/>` : ""}</c:valAx>`;
    const comLegenda = g.series.length > 1 || g.tipo === "roda";
    return `${CABECALHO}<c:chartSpace ${C} ${A} ${R}><c:roundedCorners val="0"/><c:chart>` +
      (g.titulo ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1">${cheio("1C1C1E")}</a:defRPr></a:pPr><a:r><a:rPr lang="pt-PT" sz="1300" b="1">${cheio("1C1C1E")}</a:rPr><a:t>${xml(g.titulo)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : "") +
      `<c:autoTitleDeleted val="${g.titulo ? 0 : 1}"/><c:plotArea><c:layout/>${desenho}</c:plotArea>` +
      (comLegenda ? `<c:legend><c:legendPos val="${g.tipo === "roda" ? "r" : "b"}"/><c:overlay val="0"/>${letras("3A3A3C", corpo)}</c:legend>` : "") +
      `<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${cheio("FFFFFF")}<a:ln><a:noFill/></a:ln></c:spPr>${letras("3A3A3C", corpo)}${comDados ? '<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>' : ""}</c:chartSpace>`;
  }

  /* ---------- Excel ---------- */

  const HORAS = '[h]"h"mm';
  // Divisões de horas certas no eixo, no máximo seis.
  const passoDeHoras = (minutos) => Math.max(1, Math.ceil(Math.max(...minutos) / 360)) / 24;
  // Cada estilo: [tipo de letra, fundo, formato, alinhamento, com linha por baixo]
  const LETRAS = [["1C1C1E", 11, 0], ["1C1C1E", 18, 1], ["6D6D72", 10, 0], ["FFFFFF", 11, 1], ["1C1C1E", 11, 1], ["0000FF", 11, 0], ["1C1C1E", 14, 1]];
  const FUNDOS = ["", AZUL, "FFF8DC"];
  const FORMATOS = ["General", "0", "0.0%", "d mmm yyyy", HORAS];
  const ESTILOS = {
    texto: [0, 0, 0, ""], titulo: [1, 0, 0, ""], nota: [2, 0, 0, ""], cabeca: [3, 1, 0, "right"], cabecaCentro: [3, 1, 0, "center"], cabecaEsq: [3, 1, 0, "left"],
    rotulo: [0, 0, 0, "left", 1], linha: [0, 0, 0, "left", 1], inteiro: [0, 0, 1, "right", 1], percentagem: [0, 0, 2, "right", 1], data: [0, 0, 3, "right", 1], horas: [0, 0, 4, "right", 1],
    // Azul: valores para mudar à mão. O resto calcula-se sozinho.
    mudaData: [5, 2, 3, "right", 1], mudaInteiro: [5, 0, 1, "right", 1], mudaPrazo: [5, 0, 3, "right", 1], mudaDia: [5, 0, 3, "left", 1], mudaTexto: [5, 0, 0, "left", 1], mudaSim: [5, 0, 0, "center", 1], mudaHoras: [5, 2, 4, "right", 1],
    grandePct: [6, 0, 2, "right", 1], grandeInteiro: [6, 0, 1, "right", 1], grandeHoras: [6, 0, 4, "right", 1], estado: [0, 0, 0, "center", 1],
  };
  const NOMES_ESTILO = ["", ...Object.keys(ESTILOS)];
  const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const estilos = () => `${CABECALHO}<styleSheet xmlns="${S}"><numFmts count="${FORMATOS.length}">${FORMATOS.map((f, n) => `<numFmt numFmtId="${170 + n}" formatCode="${xml(f)}"/>`).join("")}</numFmts>` +
    `<fonts count="${LETRAS.length}">${LETRAS.map(([cor, tamanho, negrito]) => `<font>${negrito ? "<b/>" : ""}<sz val="${tamanho}"/><color rgb="FF${cor}"/><name val="Calibri"/><family val="2"/></font>`).join("")}</fonts>` +
    `<fills count="${FUNDOS.length + 1}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${FUNDOS.slice(1).map((cor) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${cor}"/><bgColor indexed="64"/></patternFill></fill>`).join("")}</fills>` +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE5E5EA"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${NOMES_ESTILO.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${Object.values(ESTILOS).map(([l, f, n, alinha, linha]) =>
      `<xf numFmtId="${n ? 170 + n : 0}" fontId="${l}" fillId="${f ? f + 1 : 0}" borderId="${linha ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${alinha ? ` horizontal="${alinha}"` : ""} vertical="center"/></xf>`).join("")}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '<dxfs count="2"><dxf><font><color rgb="FFB3261E"/></font><fill><patternFill><bgColor rgb="FFFDE7E4"/></patternFill></fill></dxf><dxf><font><color rgb="FF1E7B45"/></font><fill><patternFill><bgColor rgb="FFE3F5EA"/></patternFill></fill></dxf></dxfs></styleSheet>';

  // O Excel conta os dias desde 30 de Dezembro de 1899.
  const diaExcel = (data) => L.diasEntre("1899-12-30", data);

  /* folha: { nome, larguras, linhas: [[célula…]], fixas, graficos: [{ de: [col, linha], ate: [col, linha], g }], tabela: { nome, ref, colunas }, regras, escolhas }
     célula: null, ou [valor, estilo, fórmula]. Com fórmula, o valor é o resultado já calculado, para as pré-visualizações que não calculam. */
  function livro(folhas) {
    const f = {}, partes = [["xl/workbook.xml", "spreadsheetml.sheet.main"], ["xl/styles.xml", "spreadsheetml.styles"], ["xl/sharedStrings.xml", "spreadsheetml.sharedStrings"]];
    const textos = new Map(), doTexto = (t) => { if (!textos.has(t)) textos.set(t, textos.size); return textos.get(t); };
    let nGrafico = 0, nTabela = 0, nDesenho = 0;
    folhas.forEach((folha, n) => {
      const celula = (c, col, lin) => {
        if (!c) return "";
        const [valor, estilo, formula] = c, onde = `r="${letra(col)}${lin}" s="${Math.max(0, NOMES_ESTILO.indexOf(estilo || ""))}"`;
        const calc = formula ? `<f>${xml(formula)}</f>` : "";
        if (typeof valor === "number") return `<c ${onde}>${calc}<v>${valor}</v></c>`;
        if (formula) return `<c ${onde} t="str">${calc}<v>${xml(valor || "")}</v></c>`;
        return valor === null || valor === "" ? `<c ${onde}/>` : `<c ${onde} t="s"><v>${doTexto(valor)}</v></c>`;
      };
      const rels = [], extras = [];
      if (folha.graficos && folha.graficos.length) {
        nDesenho += 1;
        const doDesenho = folha.graficos.map(({ g }) => {
          nGrafico += 1;
          f[`xl/charts/chart${nGrafico}.xml`] = grafico(g, 1000);
          partes.push([`xl/charts/chart${nGrafico}.xml`, "drawingml.chart"]);
          return ["chart", `../charts/chart${nGrafico}.xml`];
        });
        const ponto = ([col, lin]) => `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${lin}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
        f[`xl/drawings/drawing${nDesenho}.xml`] = `${CABECALHO}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ${A}>${folha.graficos.map(({ de, ate, g }, i) =>
          `<xdr:twoCellAnchor><xdr:from>${ponto(de)}</xdr:from><xdr:to>${ponto(ate)}</xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Gráfico ${i + 1}" descr="${xml(g.titulo || "")}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart ${C} ${R} r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join("")}</xdr:wsDr>`;
        f[`xl/drawings/_rels/drawing${nDesenho}.xml.rels`] = relacoes(doDesenho);
        partes.push([`xl/drawings/drawing${nDesenho}.xml`, "drawing"]);
        rels.push(["drawing", `../drawings/drawing${nDesenho}.xml`]);
        extras.push(`<drawing r:id="rId${rels.length}"/>`);
      }
      if (folha.tabela) {
        nTabela += 1;
        const { nome, ref, colunas } = folha.tabela;
        f[`xl/tables/table${nTabela}.xml`] = `${CABECALHO}<table xmlns="${S}" id="${nTabela}" name="${nome}" displayName="${nome}" ref="${ref}" totalsRowShown="0"><autoFilter ref="${ref}"/><tableColumns count="${colunas.length}">${colunas.map((c, i) => `<tableColumn id="${i + 1}" name="${xml(c)}"/>`).join("")}</tableColumns><tableStyleInfo showFirstColumn="0" showLastColumn="0" showRowStripes="0" showColumnStripes="0"/></table>`;
        partes.push([`xl/tables/table${nTabela}.xml`, "spreadsheetml.table"]);
        rels.push(["table", `../tables/table${nTabela}.xml`]);
        extras.push(`<tableParts count="1"><tablePart r:id="rId${rels.length}"/></tableParts>`);
      }
      f[`xl/worksheets/sheet${n + 1}.xml`] = `${CABECALHO}<worksheet xmlns="${S}" ${R}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"${n ? "" : ' tabSelected="1"'}>${folha.fixas ? `<pane ySplit="${folha.fixas}" topLeftCell="A${folha.fixas + 1}" activePane="bottomLeft" state="frozen"/>` : ""}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/>` +
        `<cols>${folha.larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
        `<sheetData>${folha.linhas.map((l, i) => (l.length ? `<row r="${i + 1}"${i ? "" : ' ht="28" customHeight="1"'}>${l.map((c, col) => celula(c, col, i + 1)).join("")}</row>` : "")).join("")}</sheetData>` +
        (folha.regras || "") + (folha.escolhas || "") + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape"' + (folha.regras ? ' fitToHeight="0"' : "") + "/>" + extras.join("") + "</worksheet>";
      if (rels.length) f[`xl/worksheets/_rels/sheet${n + 1}.xml.rels`] = relacoes(rels);
      partes.push([`xl/worksheets/sheet${n + 1}.xml`, "spreadsheetml.worksheet"]);
    });
    f["xl/workbook.xml"] = `${CABECALHO}<workbook xmlns="${S}" ${R}><sheets>${folhas.map((x, n) => `<sheet name="${xml(x.nome)}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
    f["xl/_rels/workbook.xml.rels"] = relacoes([...folhas.map((x, n) => ["worksheet", `worksheets/sheet${n + 1}.xml`]), ["styles", "styles.xml"], ["sharedStrings", "sharedStrings.xml"]]);
    f["xl/styles.xml"] = estilos();
    f["xl/sharedStrings.xml"] = `${CABECALHO}<sst xmlns="${S}" uniqueCount="${textos.size}">${[...textos.keys()].map((t) => `<si><t xml:space="preserve">${xml(t)}</t></si>`).join("")}</sst>`;
    return zip(Object.assign({ "[Content_Types].xml": tipos(partes), "_rels/.rels": relacoes([["officeDocument", "xl/workbook.xml"]]) }, f));
  }

  function excel(d, hoje) {
    const r = recolher(d, hoje), P = 4; // os cabeçalhos das tabelas ficam na linha 4
    const topo = (titulo, nota) => [[[titulo, "titulo"]], [[nota, "nota"]], []];
    const cabecas = (nomes) => nomes.map((n) => [n, /^(Meta|Tarefa|Tipo|Mês|Data)$/.test(n) ? "cabecaEsq" : /^(Feita|Estado)$/.test(n) ? "cabecaCentro" : "cabeca"]);
    // Duas metas com o mesmo nome somavam-se uma à outra nas fórmulas.
    const nomes = new Map(), usados = new Set();
    for (const m of r.metas) { let n = m.nome, k = 2; while (usados.has(n.toLowerCase())) n = `${m.nome} (${k++})`; usados.add(n.toLowerCase()); nomes.set(m.id, n); }

    const itens = L.ordenarItens(d.itens), pontosDa = new Map(r.metas.map((m) => [m.id, m]));
    const tempos = d.tempos.slice().sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
    const uM = P + Math.max(1, r.metas.length), uT = P + Math.max(1, itens.length), uH = P + Math.max(1, tempos.length);
    const col = (folha, c, ultima) => `${folha}!$${c}$${P + 1}:$${c}$${ultima}`;
    // Sem rotinas, a folha não existe e as fórmulas ficam mais simples.
    const ha = r.rotinas.length > 0, uR = P + r.rotinas.length, uD = P + Math.max(1, r.diasDeRotina.length);
    const Ro = (c) => col("Rotinas", c, uR), mais = (formula) => (ha ? "+" + formula : ""), diasR = `Rotinas!$M$${P + 1}:$M$${uD}`;
    const T = (c) => col("Tarefas", c, uT), M = (c) => col("Metas", c, uM), H = (c) => col("Tempo", c, uH), HOJE = "Resumo!$B$4";

    const tarefas = itens.map((i, n) => {
      const l = P + 1 + n, m = pontosDa.get(i.metaId), valor = m.pontos ? i.pontos / m.pontos * m.parte : 0;
      return [[nomes.get(i.metaId), "mudaTexto"], [i.texto, "mudaTexto"], [L.TIPOS[i.tipo] ? L.TIPOS[i.tipo].nome : "Marco", "mudaTexto"], [diaExcel(i.prazo), "mudaPrazo"], [i.feito ? "Sim" : "Não", "mudaSim"],
        i.feito && i.feitoEm ? [diaExcel(i.feitoEm), "mudaPrazo"] : ["", "mudaPrazo"], [i.pontos, "mudaInteiro"],
        [i.feito ? "Feita" : i.prazo < hoje ? "Em atraso" : "Por fazer", "estado", `IF(D${l}="","",IF(E${l}="Sim","Feita",IF(D${l}<${HOJE},"Em atraso","Por fazer")))`],
        [valor, "percentagem", `IFERROR(G${l}/SUMIF(${M("A")},A${l},${M("J")})*SUMIF(${M("A")},A${l},${M("B")})/SUM(${M("B")}),0)`]];
    });
    const colunasT = ["Meta", "Tarefa", "Tipo", "Prazo", "Feita", "Feita em", "Pontos", "Estado", "Vale no ano"];

    const metas = r.metas.map((m, n) => {
      const l = P + 1 + n, soma = (resto, daRotina) => `IFERROR((SUMIFS(${T("G")},${T("A")},A${l},${resto})${mais(`SUMIF(${Ro("A")},A${l},${Ro(daRotina)})`)})/J${l},0)`;
      return [[nomes.get(m.id), "linha"], [m.peso, "mudaInteiro"], [m.parte, "percentagem", `IFERROR(B${l}/SUM(${M("B")}),0)`],
        [m.total, "inteiro", `COUNTIF(${T("A")},A${l})`], [m.feitas, "inteiro", `COUNTIFS(${T("A")},A${l},${T("E")},"Sim")`], [m.atrasadas, "inteiro", `COUNTIFS(${T("A")},A${l},${T("H")},"Em atraso")`],
        [m.feito, "percentagem", soma(`${T("E")},"Sim"`, "I")], [m.previsto, "percentagem", soma(`${T("D")},"<"&${HOJE}`, "J")],
        [m.minutos / 1440, "horas", `SUMIF(${H("B")},A${l},${H("C")})/1440`],
        [m.pontos, "inteiro", `SUMIF(${T("A")},A${l},${T("G")})${mais(`SUMIF(${Ro("A")},A${l},${Ro("H")})`)}`],
        ...(r.temRotinas ? [[m.rotinas7.vezes ? m.rotinas7.feitas / m.rotinas7.vezes : 1, "percentagem"], [m.rotinasEmAtraso, "inteiro"]] : [])];
    });

    const DIAS = Array.from({ length: 31 }, (_, n) => n).join(",");
    const meses = r.meses.map((m, n) => {
      const l = P + 1 + n, noMes = `${T("D")},">="&B${l},${T("D")},"<="&C${l},${T("H")}`;
      return [[m.nome, "linha"], [diaExcel(m.de), "data"], [diaExcel(m.ate), "data", `EOMONTH(B${l},0)`],
        [m.previsto, "percentagem", `SUMIFS(${T("I")},${T("D")},"<="&C${l})${mais(`SUMIFS(${Ro("K")},${Ro("C")},"<="&C${l})`)}`],
        [m.feito === null ? "" : m.feito, "percentagem", `IF(B${l}>${HOJE},"",SUMIFS(${T("I")},${T("E")},"Sim",${T("F")},"<="&C${l})+SUMIFS(${T("I")},${T("E")},"Sim",${T("F")},"=")${mais(`SUMIFS(${Ro("L")},${Ro("C")},"<="&C${l})`)})`],
        [m.feitas, "inteiro", `COUNTIFS(${noMes},"Feita")`], [m.porFazer, "inteiro", `COUNTIFS(${noMes},"Por fazer")`], [m.atrasadas, "inteiro", `COUNTIFS(${noMes},"Em atraso")`],
        [m.activos, "inteiro", `SUMPRODUCT(--(COUNTIFS(${T("F")},B${l}+{${DIAS}},${T("F")},"<="&C${l},${T("E")},"Sim")${mais(`COUNTIFS(${diasR},B${l}+{${DIAS}},${diasR},"<="&C${l})`)}>0))`]];
    });

    /* Uma linha por rotina e por mês. Com 80% das vezes feitas, a rotina vale os pontos todos:
       por isso os pontos de cada mês são o que falta até ao tecto, e não uma conta directa. */
    const nomesR = new Map(), usadosR = new Set();
    for (const x of r.rotinas) if (!nomesR.has(x.id)) { let n = x.texto, k = 2; while (usadosR.has(n.toLowerCase())) n = `${x.texto} (${k++})`; usadosR.add(n.toLowerCase()); nomesR.set(x.id, n); }
    const ateAoTecto = (x, n) => Math.min(x.pontos, n * x.pontos / (0.8 * x.doAno));
    const valeDaMeta = (x) => { const m = pontosDa.get(x.metaId); return m.pontos ? m.parte / m.pontos : 0; };
    const linhasR = r.rotinas.map((x, n) => {
      const l = P + 1 + n, antes = r.rotinas.filter((y) => y.id === x.id && y.mes < x.mes).reduce((s, y) => s + y.feitas, 0);
      const feitos = ateAoTecto(x, antes + x.feitas) - ateAoTecto(x, antes), total = x.pontos * x.vezes / x.doAno, devia = x.pontos * x.ateHoje / x.doAno;
      const acumulado = (sinal) => `MIN(G${l},SUMIFS(${Ro("E")},${Ro("B")},B${l},${Ro("C")},"${sinal}"&C${l})*G${l}/(0.8*SUMIF(${Ro("B")},B${l},${Ro("D")})))`;
      const valeUm = `SUMIF(${M("A")},A${l},${M("C")})/SUMIF(${M("A")},A${l},${M("J")})`;
      return [[nomes.get(x.metaId), "linha"], [nomesR.get(x.id), "linha"], [diaExcel(r.meses[x.mes].ate), "data"], [x.vezes, "inteiro"], [x.feitas, "mudaInteiro"], [x.ateHoje, "mudaInteiro"], [x.pontos, "inteiro"],
        [total, "inteiro", `G${l}*D${l}/SUMIF(${Ro("B")},B${l},${Ro("D")})`], [feitos, "inteiro", `${acumulado("<=")}-${acumulado("<")}`], [devia, "inteiro", `G${l}*F${l}/SUMIF(${Ro("B")},B${l},${Ro("D")})`],
        [total * valeDaMeta(x), "percentagem", `IFERROR(H${l}*${valeUm},0)`], [feitos * valeDaMeta(x), "percentagem", `IFERROR(I${l}*${valeUm},0)`]];
    });
    for (let n = 0; n < Math.max(1, r.diasDeRotina.length); n++) { linhasR[n] = linhasR[n] || Array(12).fill(null); linhasR[n].push(r.diasDeRotina[n] ? [diaExcel(r.diasDeRotina[n]), "data"] : ["", "data"]); }

    const registos = tempos.map((t) => [[diaExcel(t.data), "mudaDia"], [nomes.get(t.metaId) || "", "mudaTexto"], [t.minutos, "mudaInteiro"]]);
    if (!registos.length) registos.push([["", "mudaDia"], ["", "mudaTexto"], ["", "mudaInteiro"]]);
    if (!tarefas.length) tarefas.push(colunasT.map((c, i) => ["", i === 3 || i === 5 ? "mudaPrazo" : "mudaTexto"]));
    const semanas = r.semanas.map((s, n) => {
      const l = P + 1 + n;
      return [n ? [diaExcel(s.de), "data", `E${l - 1}+7`] : [diaExcel(s.de), "mudaPrazo"], [s.minutos / 1440, "horas", `SUMIFS(${H("C")},${H("A")},">="&E${l},${H("A")},"<"&E${l}+7)/1440`], [r.limite / 1440, "horas", "Resumo!$B$5"]];
    });
    const linhasTempo = Array.from({ length: Math.max(registos.length, semanas.length) }, (_, n) => [...(registos[n] || [null, null, null]), null, ...(semanas[n] || [])]);

    const S1 = (nome, valor, estilo, formula) => [[nome, "rotulo"], [valor, estilo, formula]];
    const resumo = [[["Metas 2027", "titulo"]], [["Muda os valores a azul em qualquer folha. O resto calcula-se sozinho.", "nota"]], [],
      S1("Data de referência", diaExcel(hoje), "mudaData"), S1("Limite por semana", r.limite / 1440, "mudaHoras"), [],
      S1("Feito", r.feito, "grandePct", `SUMIFS(${T("I")},${T("E")},"Sim")${mais(`SUM(${Ro("L")})`)}`),
      S1("Previsto até à data", r.previsto, "grandePct", `SUMIFS(${T("I")},${T("D")},"<"&${HOJE})${mais(`SUMPRODUCT(${Ro("J")}*SUMIF(${M("A")},${Ro("A")},${M("C")})/SUMIF(${M("A")},${Ro("A")},${M("J")}))`)}`),
      S1("Metas em dia", r.emDia, "grandeInteiro", `SUMPRODUCT((${M("F")}=0)*(INT(${M("G")}*100+0.000001)>=INT(${M("H")}*100+0.000001))${r.temRotinas ? `*(${M("L")}=0)` : ""})`),
      S1("Tarefas feitas", r.feitas, "grandeInteiro", `COUNTIF(${T("E")},"Sim")`),
      S1("Tarefas por fazer", r.total - r.feitas, "grandeInteiro", `COUNTIF(${T("E")},"Não")`),
      S1("Em atraso", r.atrasadas + r.metas.reduce((s, m) => s + m.rotinasEmAtraso, 0), "grandeInteiro", `COUNTIF(${T("H")},"Em atraso")${r.temRotinas ? `+SUM(${M("L")})` : ""}`),
      S1("Tempo total", r.minutos / 1440, "grandeHoras", `SUM(${H("C")})/1440`)];

    const serie = (folha, c, nome, valores, cor, extra) => Object.assign({ nome, nomeRef: `${folha}!$${c}$${P}`, ref: `${folha}!$${c}$${P + 1}:$${c}$${P + valores.length}`, valores, cor }, extra);
    const doMes = { ref: `Meses!$A$${P + 1}:$A$${P + 12}`, valores: L.MESES }, daMeta = { ref: M("A"), valores: r.metas.map((m) => nomes.get(m.id)) };
    const gAno = { titulo: "O meu ano", tipo: "colunas", formato: "0%", maximo: 1, passo: 0.25, categorias: doMes, series: [serie("Meses", "E", "Feito", r.meses.map((m) => m.feito), AZUL), serie("Meses", "D", "Previsto", r.meses.map((m) => m.previsto), CINZA, { linha: true })] };
    const gMetas = { titulo: "Progresso por meta", tipo: "barras", formato: "0%", maximo: 1, categorias: daMeta, series: [serie("Metas", "G", "Feito", r.metas.map((m) => m.feito), AZUL, { rotulos: true }), serie("Metas", "H", "Previsto", r.metas.map((m) => m.previsto), CINZA, { rotulos: true })] };
    const gPeso = { titulo: "Quanto vale cada meta", tipo: "roda", formato: "0%", categorias: daMeta, series: [serie("Metas", "C", "Vale no ano", r.metas.map((m) => m.parte), AZUL, { cores: r.metas.map((m) => m.cor), rotulos: true })] };
    const gPrazos = { titulo: "Prazos por mês", tipo: "colunas", empilhado: true, formato: "0;;", formatoEixo: "0", categorias: doMes, series: [["F", "Feitas", "feitas", AZUL], ["G", "Por fazer", "porFazer", AZUL_CLARO], ["H", "Em atraso", "atrasadas", VERMELHO]].map(([c, nome, k, cor]) => serie("Meses", c, nome, r.meses.map((m) => m[k]), cor, { rotulos: true })) };
    const gTempo = { titulo: "Tempo por semana", tipo: "colunas", formato: HORAS, passo: passoDeHoras([r.limite, ...r.semanas.map((s) => s.minutos)]), categorias: { datas: r.semanas.map((s) => diaExcel(s.de)), ref: `Tempo!$E$${P + 1}:$E$${P + 8}`, valores: r.semanas.map((s) => L.formatarData(s.de)) }, series: [serie("Tempo", "F", "Tempo", r.semanas.map((s) => s.minutos / 1440), CORES[2]), serie("Tempo", "G", "Limite", r.semanas.map(() => r.limite / 1440), CINZA, { linha: true })] };
    const escolha = (onde, formula) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${onde}"><formula1>${formula}</formula1></dataValidation>`;
    const nMetas = uM + 1;
    return livro([
      { nome: "Resumo", larguras: [24, 16, 3, 12, 12, 12, 12, 12, 12], linhas: resumo, graficos: [{ de: [3, 2], ate: [10, 21], g: gAno }] },
      { nome: "Metas", larguras: [44, 9, 12, 10, 10, 11, 10, 10, 10, 9, 15, 18], fixas: P, linhas: [...topo("Metas", "O peso diz quanto cada meta conta no ano."), cabecas(["Meta", "Peso", "Vale no ano", "Tarefas", "Feitas", "Em atraso", "Feito", "Previsto", "Tempo", "Pontos", ...(r.temRotinas ? ["Rotinas, 7 dias", "Rotinas em atraso"] : [])]), ...metas],
        graficos: [{ de: [0, nMetas], ate: [3, nMetas + 18], g: gMetas }, { de: [3, nMetas], ate: [9, nMetas + 18], g: gPeso }] },
      { nome: "Tarefas", larguras: [40, 48, 13, 14, 9, 14, 10, 13, 13], fixas: P, linhas: [...topo("Tarefas", "Muda Feita para Sim e escreve a data: os gráficos acompanham."), cabecas(colunasT), ...tarefas],
        tabela: { nome: "tblTarefas", ref: `A${P}:I${uT}`, colunas: colunasT },
        regras: `<conditionalFormatting sqref="H${P + 1}:H${uT}"><cfRule type="cellIs" dxfId="0" priority="1" operator="equal"><formula>"Em atraso"</formula></cfRule><cfRule type="cellIs" dxfId="1" priority="2" operator="equal"><formula>"Feita"</formula></cfRule></conditionalFormatting>`,
        escolhas: `<dataValidations count="2">${escolha(`E${P + 1}:E${uT}`, '"Sim,Não"')}${escolha(`A${P + 1}:A${uT}`, M("A"))}</dataValidations>` },
      ...(ha ? [{ nome: "Rotinas", larguras: [36, 48, 13, 8, 8, 12, 9, 11, 9, 10, 12, 12, 14], fixas: P, linhas: [...topo("Rotinas", "Uma linha por mês. Com 80% das vezes feitas, a rotina conta por inteiro."),
        cabecas(["Meta", "Rotina", "Mês", "Vezes", "Feitas", "Até à data", "Pontos", "Pontos do mês", "Feitos", "Previstos", "Vale no ano", "Feito no ano", "Dias com rotinas"]), ...linhasR] }] : []),
      { nome: "Meses", larguras: [9, 13, 13, 11, 11, 10, 11, 11, 13], fixas: P, linhas: [...topo("Meses", "Feito e previsto são acumulados até ao fim de cada mês."), cabecas(["Mês", "De", "Até", "Previsto", "Feito", "Feitas", "Por fazer", "Em atraso", "Dias activos"]), ...meses],
        graficos: [{ de: [0, P + 13], ate: [9, P + 31], g: gPrazos }] },
      { nome: "Tempo", larguras: [14, 40, 10, 3, 14, 10, 10], fixas: P, linhas: [...topo("Tempo", "À esquerda os registos, à direita a soma de cada semana."), [...cabecas(["Data", "Meta", "Minutos"]), null, ...cabecas(["Semana de", "Tempo", "Limite"])], ...linhasTempo],
        tabela: { nome: "tblTempo", ref: `A${P}:C${uH}`, colunas: ["Data", "Meta", "Minutos"] },
        graficos: r.minutos ? [{ de: [8, 3], ate: [17, 21], g: gTempo }] : [] },
    ]);
  }

  /* ---------- PowerPoint ---------- */

  const PX = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const cm = (v) => Math.round(v * 360000);
  const LARGO = 33.867, ALTO = 19.05; // 16:9

  const paragrafo = (texto, { tamanho = 18, cor = "1C1C1E", negrito, alinha = "l" } = {}) =>
    `<a:p><a:pPr algn="${alinha}"/><a:r><a:rPr lang="pt-PT" sz="${tamanho * 100}" b="${negrito ? 1 : 0}">${cheio(cor)}</a:rPr><a:t>${xml(texto)}</a:t></a:r></a:p>`;
  const lugar = (x, y, w, h) => `<a:off x="${cm(x)}" y="${cm(y)}"/><a:ext cx="${cm(w)}" cy="${cm(h)}"/>`;
  function caixa(id, nome, [x, y, w, h], paragrafos, { titulo, fundo, ancora = "t" } = {}) {
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${nome}"/><p:cNvSpPr/><p:nvPr>${titulo ? '<p:ph type="title"/>' : ""}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm>${lugar(x, y, w, h)}</a:xfrm>` +
      `<a:prstGeom prst="${fundo ? "roundRect" : "rect"}"><a:avLst>${fundo ? `<a:gd name="adj" fmla="val ${Math.round(1.1 / Math.min(w, h) * 100000)}"/>` : ""}</a:avLst></a:prstGeom>${fundo ? cheio(fundo) : "<a:noFill/>"}<a:ln><a:noFill/></a:ln></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="square" lIns="${fundo ? 252000 : 0}" tIns="${fundo ? 180000 : 0}" rIns="${fundo ? 252000 : 0}" bIns="${fundo ? 180000 : 0}" anchor="${ancora}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragrafos.join("") || '<a:p><a:endParaRPr lang="pt-PT"/></a:p>'}</p:txBody></p:sp>`;
  }
  const ARVORE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

  function tema() {
    const cor = (nome, valor) => `<a:${nome}><a:srgbClr val="${valor}"/></a:${nome}>`;
    const letras = (nome) => `<a:${nome}><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:${nome}>`;
    const linha = (w) => `<a:ln w="${w}"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>`;
    const fundo = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', efeito = "<a:effectStyle><a:effectLst/></a:effectStyle>";
    return `${CABECALHO}<a:theme ${A} name="Metas 2027"><a:themeElements><a:clrScheme name="Metas 2027">${cor("dk1", "1C1C1E")}${cor("lt1", "FFFFFF")}${cor("dk2", "3A3A3C")}${cor("lt2", "F2F2F7")}${[1, 2, 3, 4, 5, 6].map((n) => cor("accent" + n, CORES[n])).join("")}${cor("hlink", "1668E3")}${cor("folHlink", "6A55C4")}</a:clrScheme>` +
      `<a:fontScheme name="Metas 2027">${letras("majorFont")}${letras("minorFont")}</a:fontScheme><a:fmtScheme name="Metas 2027"><a:fillStyleLst>${fundo.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${linha(6350)}${linha(12700)}${linha(19050)}</a:lnStyleLst><a:effectStyleLst>${efeito.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fundo.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  }

  // Cada gráfico leva a sua folha de Excel, para poder ser editado no PowerPoint.
  function comFolha(g) {
    const n = g.categorias.length, estilo = g.formato === HORAS ? "horas" : g.formato.includes("%") ? "percentagem" : "inteiro";
    const linhas = [[["", "cabeca"], ...g.series.map((s) => [s.nome, "cabeca"])], ...g.categorias.map((c, i) => [[c, "linha"], ...g.series.map((s) => (s.valores[i] === null ? null : [s.valores[i], estilo]))])];
    const completo = Object.assign({}, g, { categorias: { ref: `Dados!$A$2:$A$${n + 1}`, valores: g.categorias },
      series: g.series.map((s, i) => Object.assign({}, s, { nomeRef: `Dados!$${letra(i + 1)}$1`, ref: `Dados!$${letra(i + 1)}$2:$${letra(i + 1)}$${n + 1}` })) });
    return { xml: grafico(completo, 1400, true), folha: livro([{ nome: "Dados", larguras: [40, ...g.series.map(() => 14)], linhas }]) };
  }

  function powerpoint(d, hoje) {
    const r = recolher(d, hoje), b = Organizar.balanco(d, hoje), pct = (v) => L.percentagem(v), nomes = r.metas.map((m) => m.curto), cores = r.metas.map((m) => m.cor);
    const slides = [];
    // Percentagens arredondadas para baixo, como no ecrã.
    const inteiras = (lista) => lista.map((v) => (v === null ? null : pct(v) / 100));
    slides.push({ capa: true });
    slides.push({ titulo: `O meu ano: ${pct(r.feito)}% feito`, nota: `Previsto até hoje: ${pct(r.previsto)}%. Valores acumulados até ao fim de cada mês.`,
      graficos: [{ tipo: "colunas", formato: "0%", maximo: 1, passo: 0.25, categorias: L.MESES, series: [{ nome: "Feito", valores: inteiras(r.meses.map((m) => m.feito)), cor: AZUL }, { nome: "Previsto", valores: inteiras(r.meses.map((m) => m.previsto)), cor: CINZA, linha: true }] }] });
    slides.push({ titulo: `${r.emDia} de ${plural(r.metas.length, "meta", "metas")} em dia`, nota: "Progresso de cada meta e o que estava previsto até hoje.",
      graficos: [{ tipo: "barras", formato: "0%", maximo: 1, categorias: nomes, series: [{ nome: "Feito", valores: inteiras(r.metas.map((m) => m.feito)), cor: AZUL, rotulos: true }, { nome: "Previsto", valores: inteiras(r.metas.map((m) => m.previsto)), cor: CINZA, rotulos: true }] }] });
    slides.push({ titulo: `${plural(r.total - r.feitas, "tarefa", "tarefas")} por fazer`, nota: r.atrasadas ? `${plural(r.atrasadas, "está", "estão")} em atraso.` : "Nada em atraso.",
      graficos: [{ tipo: "colunas", empilhado: true, formato: "0;;", formatoEixo: "0", categorias: L.MESES, series: [["Feitas", "feitas", AZUL], ["Por fazer", "porFazer", AZUL_CLARO], ["Em atraso", "atrasadas", VERMELHO]].map(([nome, k, cor]) => ({ nome, valores: r.meses.map((m) => m[k]), cor, rotulos: true })) }] });
    if (r.minutos) {
      const comTempo = r.metas.filter((m) => m.minutos).sort((x, y) => y.minutos - x.minutos);
      slides.push({ titulo: `${L.formatarMinutos(Math.round(r.media))} por semana, em média`, nota: `Limite semanal: ${L.formatarMinutos(r.limite)}. Total registado: ${L.formatarMinutos(r.minutos)}.`,
        graficos: [{ tipo: "colunas", formato: HORAS, passo: passoDeHoras([r.limite, ...r.semanas.map((s) => s.minutos)]), categorias: r.semanas.map((s) => L.formatarData(s.de)), series: [{ nome: "Tempo", valores: r.semanas.map((s) => s.minutos / 1440), cor: CORES[2] }, { nome: "Limite", valores: r.semanas.map(() => r.limite / 1440), cor: CINZA, linha: true }] },
          { tipo: "barras", formato: HORAS, categorias: comTempo.map((m) => m.curto), series: [{ nome: "Tempo", valores: comTempo.map((m) => m.minutos / 1440), cor: AZUL, cores: comTempo.map((m) => m.cor), rotulos: true }] }] });
    }
    const activos = r.meses.reduce((s, m) => s + m.activos, 0);
    if (activos) slides.push({ titulo: `${plural(activos, "dia activo", "dias activos")} este ano`, nota: "Dias com pelo menos uma tarefa concluída.",
      graficos: [{ tipo: "colunas", formato: "0;;", formatoEixo: "0", categorias: L.MESES, series: [{ nome: "Dias activos", valores: r.meses.map((m) => m.activos), cor: AZUL, rotulos: true }] }] });
    slides.push({ titulo: "Quanto vale cada meta", nota: "Peso de cada meta no total do ano.",
      graficos: [{ tipo: "roda", formato: "0%", categorias: nomes, series: [{ nome: "Vale no ano", valores: r.metas.map((m) => m.parte), cor: AZUL, cores, rotulos: true }] }] });

    const f = {}, partes = [["ppt/presentation.xml", "presentationml.presentation.main"], ["ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster"], ["ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout"], ["ppt/theme/theme1.xml", "theme"]];
    let nGrafico = 0;
    const margem = 1.6, util = LARGO - 2 * margem;
    slides.forEach((s, n) => {
      const rels = [["slideLayout", "../slideLayouts/slideLayout1.xml"]];
      let corpo;
      if (s.capa) {
        const cartoes = [[`${pct(r.feito)}%`, "feito"], [`${pct(r.previsto)}%`, "previsto até hoje"], [`${r.emDia} de ${r.metas.length}`, "metas em dia"], [`${r.feitas} de ${r.total}`, "tarefas feitas"]];
        const folga = 0.8, w = (util - folga * 3) / 4;
        corpo = caixa(2, "Título", [margem, 3.2, util, 2.6], [paragrafo("Metas 2027", { tamanho: 54, negrito: true })], { titulo: true, ancora: "b" }) +
          caixa(3, "Situação", [margem, 6.1, util, 2.4], [paragrafo(b.titulo, { tamanho: 24, cor: "1668E3", negrito: true }), paragrafo(`Situação em ${L.formatarData(hoje)}${/ \d{4}$/.test(L.formatarData(hoje)) ? "" : " " + hoje.slice(0, 4)}`, { tamanho: 18, cor: "6D6D72" })]) +
          cartoes.map(([valor, nome], i) => caixa(4 + i, `Cartão ${i + 1}`, [margem + i * (w + folga), 10, w, 5], [paragrafo(valor, { tamanho: 40, negrito: true }), paragrafo(nome, { tamanho: 16, cor: "6D6D72" })], { fundo: "FFFFFF", ancora: "ctr" })).join("");
      } else {
        const folga = 0.8, w = (util - folga * (s.graficos.length - 1)) / s.graficos.length, y = 4.6, h = ALTO - y - 1.4;
        corpo = caixa(2, "Título", [margem, 1.1, util, 1.7], [paragrafo(s.titulo, { tamanho: 32, negrito: true })], { titulo: true, ancora: "ctr" }) +
          caixa(3, "Nota", [margem, 2.85, util, 1.1], [paragrafo(s.nota, { tamanho: 16, cor: "6D6D72" })]) +
          s.graficos.map((g, i) => {
            nGrafico += 1;
            const feito = comFolha(g), x = margem + i * (w + folga);
            f[`ppt/charts/chart${nGrafico}.xml`] = feito.xml;
            f[`ppt/charts/_rels/chart${nGrafico}.xml.rels`] = relacoes([["package", `../embeddings/dados${nGrafico}.xlsx`]]);
            f[`ppt/embeddings/dados${nGrafico}.xlsx`] = feito.folha;
            partes.push([`ppt/charts/chart${nGrafico}.xml`, "drawingml.chart"]);
            rels.push(["chart", `../charts/chart${nGrafico}.xml`]);
            return caixa(10 + i * 2, `Fundo ${i + 1}`, [x, y, w, h], [], { fundo: "FFFFFF" }) +
              `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${11 + i * 2}" name="Gráfico ${i + 1}" descr="${xml(s.titulo)}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm>${lugar(x + 0.6, y + 0.6, w - 1.2, h - 1.2)}</p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart ${C} r:id="rId${rels.length}"/></a:graphicData></a:graphic></p:graphicFrame>`;
          }).join("");
      }
      f[`ppt/slides/slide${n + 1}.xml`] = `${CABECALHO}<p:sld ${A} ${R} ${PX}><p:cSld><p:spTree>${ARVORE}${corpo}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
      f[`ppt/slides/_rels/slide${n + 1}.xml.rels`] = relacoes(rels);
      partes.push([`ppt/slides/slide${n + 1}.xml`, "presentationml.slide"]);
    });

    const nivel = (nome, tamanho) => `<a:${nome} algn="l"><a:defRPr sz="${tamanho}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:${nome}>`;
    const lugarTitulo = caixa(2, "Título", [margem, 1.1, util, 1.7], [paragrafo("Título", { tamanho: 32, negrito: true })], { titulo: true, ancora: "ctr" });
    f["ppt/slideMasters/slideMaster1.xml"] = `${CABECALHO}<p:sldMaster ${A} ${R} ${PX}><p:cSld><p:bg><p:bgPr>${cheio("F2F2F7")}<a:effectLst/></p:bgPr></p:bg><p:spTree>${ARVORE}${lugarTitulo}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${nivel("lvl1pPr", 3200)}</p:titleStyle><p:bodyStyle>${nivel("lvl1pPr", 1800)}</p:bodyStyle><p:otherStyle>${nivel("lvl1pPr", 1800)}</p:otherStyle></p:txStyles></p:sldMaster>`;
    f["ppt/slideMasters/_rels/slideMaster1.xml.rels"] = relacoes([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]]);
    f["ppt/slideLayouts/slideLayout1.xml"] = `${CABECALHO}<p:sldLayout ${A} ${R} ${PX} type="titleOnly" preserve="1"><p:cSld name="Só título"><p:spTree>${ARVORE}${lugarTitulo}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
    f["ppt/slideLayouts/_rels/slideLayout1.xml.rels"] = relacoes([["slideMaster", "../slideMasters/slideMaster1.xml"]]);
    f["ppt/theme/theme1.xml"] = tema();
    f["ppt/presentation.xml"] = `${CABECALHO}<p:presentation ${A} ${R} ${PX}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((s, n) => `<p:sldId id="${256 + n}" r:id="rId${n + 3}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
    f["ppt/_rels/presentation.xml.rels"] = relacoes([["slideMaster", "slideMasters/slideMaster1.xml"], ["theme", "theme/theme1.xml"], ...slides.map((s, n) => ["slide", `slides/slide${n + 1}.xml`])]);
    return zip(Object.assign({ "[Content_Types].xml": tipos(partes), "_rels/.rels": relacoes([["officeDocument", "ppt/presentation.xml"]]) }, f));
  }

  const FORMATOS_DE_SAIDA = {
    csv: { criar: csv, tipo: "text/csv" },
    xlsx: { criar: excel, tipo: TIPO + "spreadsheetml.sheet" },
    pptx: { criar: powerpoint, tipo: TIPO + "presentationml.presentation" },
  };

  return { recolher, csv, excel, powerpoint, zip, FORMATOS: FORMATOS_DE_SAIDA };
});
