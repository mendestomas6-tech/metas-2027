/* Transforma o que foi dito ou colado em tarefas, e faz as análises.
   São regras fixas, feitas no aparelho. Não guarda nem envia nada. */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./logica.js"));
  else raiz.Organizar = fabrica(raiz.Logica || Logica);
})(typeof self !== "undefined" ? self : this, function (L) {
  "use strict";
  const MAXIMO = 40;
  const simples = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  /* ---------- Separar em tarefas ---------- */

  // Palavras que acabam como um verbo mas não são.
  const NAO_VERBOS = new Set("jantar lugar mulher colher qualquer celular escolar militar popular particular exterior interior melhor maior menor valor favor computador professor telemovel andar par mar bar ar ser ter haver estar dever amor motor sector setor autor gestor director diretor orientador familiar regular auxiliar similar solar dolar pilar titular".split(" "));
  const infinitivo = (p) => {
    const s = simples(p || "").replace(/-(me|te|se|lhe|lhes|nos|vos|o|a|os|as|lo|la|los|las)$/, (x) => (/^-l/.test(x) ? "r" : ""));
    return /^[a-z]{1,}(ar|er|ir|por)$/.test(s) && s.length > 2 && !NAO_VERBOS.has(s);
  };
  const INICIOS = /^(?:(?:ol[áa]|boas|ok|okay|pronto|ent[ãa]o|bem|olha|tipo|e|depois|tamb[ée]m|a seguir|por favor|eu|agora|ainda|n[ãa]o me posso esquecer de|n[ãa]o esquecer de|lembra-me de|lembrar de|tenho de|tenho que|temos de|preciso de|preciso|queria|quero|gostava de|vou ter de|vou|devo|(?:coloca|adiciona|cria|p[õo]e|marca)r?(?: a[íi])?(?: uma| a)?(?: nova)? (?:tarefa|actividade|atividade)(?: para| de)?)(?=[\s,:]|$)[\s,:]*)+/i;

  // Uma frase dita de seguida, "ligar ao João e enviar o orçamento", são duas tarefas.
  function partirFrase(frase) {
    const partes = [];
    let actual = "";
    for (const pedaco of frase.split(/(\s*,\s*(?:e\s+)?(?:depois\s+|tamb[ée]m\s+)?|\s+e\s+(?:depois\s+|tamb[ée]m\s+)?|\s+depois\s+|\s+a seguir\s+)/i)) {
      const anterior = actual.replace(INICIOS, "").trim();
      const separador = /^(\s*,|\s+e\s|\s+depois|\s+a seguir)/i.test(pedaco) && pedaco.trim().length < 14 && !/\S{6,}/.test(pedaco.replace(/depois|também|seguir/gi, ""));
      if (separador) { actual += "\u0000" + pedaco; continue; }
      const limpo = pedaco.replace(INICIOS, "");
      const corte = actual.lastIndexOf("\u0000");
      if (corte >= 0) {
        const antes = actual.slice(0, corte).replace(INICIOS, "").trim();
        if (infinitivo(limpo.split(/\s/)[0]) && antes.split(/\s+/).length > 1) { partes.push(actual.slice(0, corte)); actual = pedaco; }
        else actual = actual.replace("\u0000", "") + pedaco;
      } else actual = anterior ? actual + pedaco : pedaco;
    }
    partes.push(actual.replace(/\u0000/g, ""));
    return partes;
  }

  /* ---------- Datas em português ---------- */

  const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30 };
  const SEMANA = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
  const MESES = L.MESES_COMPLETOS.map(simples);
  const dois = (n) => String(n).padStart(2, "0");
  const DIA = "(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)s?(?:[- ]feiras?)?";
  const MES = `(${MESES.join("|")})`;
  const NUM = `(\\d{1,3}|${Object.keys(NUMEROS).join("|")})`;
  const ANTES = "(?:(?:ate|para|por|em|n[oa]s?|a[os]?|ja|logo|de)\\s+)*(?:(?:o|a|ao|as|aos)\\s+)?";
  const numero = (t) => NUMEROS[t] || Number(t);
  const dia = (t) => SEMANA[Object.keys(SEMANA).find((k) => t.startsWith(k))];
  const diaDaSemana = (data) => new Date(data + "T00:00:00Z").getUTCDay();
  const proximo = (n, hoje) => L.somarDias(hoje, ((n - diaDaSemana(hoje) + 6) % 7) + 1);

  function comDia(d, m, a, hoje) {
    if (a) return `${a < 100 ? 2000 + a : a}-${dois(m)}-${dois(d)}`;
    const este = `${hoje.slice(0, 4)}-${dois(m)}-${dois(d)}`;
    return este >= hoje ? este : `${Number(hoje.slice(0, 4)) + 1}-${dois(m)}-${dois(d)}`;
  }

  // Cada regra devolve o que reconheceu, ou null se afinal não era uma data.
  const REGRAS = [
    [`(?:todos os dias|diariamente|cada dia)`, () => ({ dias: [0, 1, 2, 3, 4, 5, 6] })],
    [`(?:n?os dias uteis|todos os dias uteis|de segunda(?:-feira)? a sexta(?:-feira)?)`, () => ({ dias: [1, 2, 3, 4, 5] })],
    [`(?:tod[ao]s (?:as|os)|cada|as|aos)\\s+(${DIA}(?:(?:\\s*,\\s*|\\s+e\\s+)(?:as\\s+|aos\\s+|a\\s+)?${DIA})*)`, (m) =>
      (/^(as|aos)\s/.test(m[0]) && !/^(as|aos)\s+\S*s\b/.test(m[0]) ? null : { dias: [...new Set(m[1].match(new RegExp(DIA, "g")).map(dia))] })],
    [`${ANTES}depois de amanha`, (m, h) => ({ prazo: L.somarDias(h, 2) })],
    [`${ANTES}amanha`, (m, h) => ({ prazo: L.somarDias(h, 1) })],
    [`${ANTES}hoje`, (m, h) => ({ prazo: h })],
    [`(?:daqui a|dentro de)\\s+${NUM}\\s+(dias?|semanas?|mes(?:es)?)`, (m, h) => ({ prazo: L.somarDias(h, numero(m[1]) * (m[2][0] === "d" ? 1 : m[2][0] === "s" ? 7 : 30)) })],
    [`${ANTES}(?:dia\\s+)?(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{4}|\\d{2}))?(?![\\d/])`, (m, h) => ({ prazo: comDia(Number(m[1]), Number(m[2]), Number(m[3]) || 0, h) })],
    [`${ANTES}(?:dia\\s+)?(\\d{1,2}|um|primeiro)\\s+de\\s+${MES}(?:\\s+de\\s+(\\d{4}))?`, (m, h) => ({ prazo: comDia(m[1] === "primeiro" ? 1 : numero(m[1]), MESES.indexOf(m[2]) + 1, Number(m[3]) || 0, h) })],
    [`${ANTES}dia\\s+${NUM}(?!\\s+(?:de|vezes))`, (m, h) => {
      const d = numero(m[1]);
      let mes = h.slice(0, 7);
      if (d < Number(h.slice(8))) mes = L.somarDias(L.fimDoMes(h), 1).slice(0, 7);
      return { prazo: `${mes}-${dois(d)}` };
    }],
    [`${ANTES}(?:este |proximo )?fim de semana`, (m, h) => ({ prazo: diaDaSemana(h) === 6 ? h : proximo(6, h) })],
    [`${ANTES}(?:para a semana|proxima semana|semana que vem)`, (m, h) => ({ tipo: "semanal", prazo: L.somarDias(h, 7) })],
    [`${ANTES}(?:esta semana|fim da semana|final da semana)`, (m, h) => ({ tipo: "semanal", prazo: h })],
    [`${ANTES}(?:proximo mes|mes que vem)`, (m, h) => ({ tipo: "mensal", prazo: L.somarDias(L.fimDoMes(h), 1) })],
    [`${ANTES}(?:este mes|fim do mes|final do mes)`, (m, h) => ({ tipo: "mensal", prazo: h })],
    [`(?:(?:ate|para|em|durante)\\s+)(?:(?:o|ao)\\s+)?(?:(?:fim|final) de\\s+)?${MES}`, (m, h) => {
      const n = MESES.indexOf(m[1]) + 1;
      return { tipo: "mensal", prazo: n === Number(h.slice(5, 7)) ? h : comDia(1, n, 0, h) };
    }],
    [`${ANTES}(?:(?:proxim[ao]|est[ae])\\s+)?(${DIA})(?:\\s+que vem)?(?!\\s+(?:vez|parte|fase|edicao|versao))`, (m, h) => ({ prazo: proximo(dia(m[1]), h) })],
  ].map(([p, f]) => [new RegExp(`(?<![a-z0-9])${p}(?![a-z0-9])`, "g"), f]);

  // Encontra datas no texto e devolve-o sem elas.
  function lerData(texto, hoje) {
    const achado = {};
    // Letra a letra, para as posições baterem certo com o original.
    let s = [...texto].map((c) => simples(c)[0] || " ").join("");
    let t = [...texto].join("");
    for (const [regra, ler] of REGRAS) {
      if (achado.prazo && achado.dias) break;
      regra.lastIndex = 0;
      const m = regra.exec(s);
      const r = m && ler(m, hoje);
      if (!r || (r.prazo && (achado.prazo || !L.dataValida(r.prazo)))) continue;
      if (r.dias && achado.dias) continue;
      // Com uma repetição, "até Junho" é o fim da série e não o prazo.
      if (r.prazo && achado.dias) achado.ate = r.tipo ? L.ajustarPrazo(r.tipo, r.prazo, "9999-12-31") : r.prazo;
      Object.assign(achado, achado.dias && r.prazo ? { prazo: hoje } : r);
      s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
      t = t.slice(0, m.index) + " " + t.slice(m.index + m[0].length);
    }
    return Object.assign(achado, { texto: t });
  }

  const arrumar = (t) => {
    let x = t;
    for (let antes = null; antes !== x;) { antes = x; x = x.trim().replace(INICIOS, "").replace(/^[\s,:;.–-]+/, ""); }
    x = x.replace(/\s+([,.;:!?])/g, "$1").replace(/\s{2,}/g, " ").replace(/[\s,;:.–-]+$/, "").replace(/\s+(?:e|at[ée]|para|no|na|em|de|a|o|às|aos)$/i, "").trim().slice(0, 160);
    return x && x[0].toUpperCase() + x.slice(1);
  };

  /* ---------- Sugerir a meta ---------- */

  const COMUNS = new Set("para com como pela pelo pelos pelas entre sobre fazer feita feito mais menos cada quando onde esta este isso numa num uma uns umas meta mes meses semana semanas dia dias primeira primeiro final inicial minutos hora horas falar dita ditas prontos pronta aceitavel numeros resultados depende nova novo novas novos meus minha minhas".split(" "));
  // Palavras que costumam andar juntas, para "actualizar o currículo" ir ter com um emprego.
  const FAMILIAS = [
    "emprego trabalho cv curriculo vaga entrevista linkedin candidatura recrutador recrutadora carreira",
    "tese dissertacao capitulo orientador orientadora defesa bibliografia ensaio apresentacao instituto",
    "ingles frances espanhol vocabulario conversacao gramatica pronuncia listening speaking",
    "renda rendimento extra poupar poupanca cliente vender venda negocio orcamento fatura dinheiro proposta",
    "mestrado curso cursos graduacao inscricao universidade propina",
    "saude treino treinar correr corrida ginasio dieta medico dentista",
  ].map((f) => new Set(f.split(" ").map((p) => p.slice(0, 6))));
  const raizes = (t) => new Set((simples(t).match(/[a-z]{2,}/g) || []).filter((p) => (p.length > 3 || p === "cv") && !COMUNS.has(p)).map((p) => p.slice(0, 6)));

  function sugerirMeta(texto, metas, itens) {
    const palavras = raizes(texto);
    let melhor = null, maximo = 0;
    for (const m of metas) {
      const nome = raizes(m.nome), resto = new Set();
      for (const i of itens) if (i.metaId === m.id) for (const p of raizes(i.texto)) resto.add(p);
      let pontos = 0;
      for (const p of palavras) pontos += nome.has(p) ? 4 : resto.has(p) ? 1.5 : 0;
      for (const f of FAMILIAS) if ([...palavras].some((p) => f.has(p))) pontos += [...nome].some((p) => f.has(p)) ? 3 : 0;
      if (pontos > maximo) { maximo = pontos; melhor = m.id; }
    }
    return melhor;
  }

  /* ---------- Do texto às tarefas ---------- */

  function organizar(texto, { metas, itens = [], hoje, fim }) {
    const tarefas = [];
    const frases = String(texto).slice(0, 8000)
      .replace(/([^\s\d])[.!?;]+(\s|$)/g, "$1\n").replace(/;/g, "\n").replace(/[•·▪●]/g, "\n")
      .split(/\n+/).map((f) => f.replace(/^\s*(?:[-*–]|\d{1,2}[.)])\s+/, "").replace(/^\s*\[[ x]?\]\s*/i, "")).filter((f) => f.trim());
    for (const frase of frases) {
      const partes = partirFrase(frase).map((p) => lerData(p, hoje)).map((p) => Object.assign(p, { texto: arrumar(p.texto) })).filter((p) => p.texto);
      // Uma só data na frase vale para tudo o que lá foi dito.
      const datados = partes.filter((p) => p.prazo || p.dias);
      for (const p of partes) {
        const data = p.prazo || p.dias ? p : datados.length === 1 ? datados[0] : {};
        tarefas.push(completar({ texto: p.texto, metaId: sugerirMeta(p.texto, metas, itens), tipo: data.tipo, prazo: data.prazo, dias: data.dias, ate: data.ate }, { metas, hoje, fim }));
      }
    }
    return tarefas.slice(0, MAXIMO);
  }

  // Põe os valores que faltam e mantém as datas dentro do plano.
  function completar(t, { metas, hoje, fim }) {
    const tipo = t.dias && t.dias.length ? "diaria" : t.tipo || "diaria";
    const semData = !t.prazo && !(t.dias && t.dias.length);
    const pedido = t.prazo || hoje;
    const prazo = pedido < hoje ? hoje : pedido > fim ? fim : pedido;
    const meta = metas.find((m) => m.id === t.metaId);
    const limite = [t.ate || (meta ? meta.prazo : fim), fim].sort()[0];
    return { texto: t.texto, metaId: meta ? meta.id : null, tipo, prazo: L.ajustarPrazo(tipo, prazo, fim),
      dias: tipo === "diaria" ? t.dias || [] : [], ate: limite < prazo ? prazo : limite,
      semData, dataMudada: !semData && prazo !== pedido };
  }

  // Tarefas confirmadas na pré-visualização, prontas a guardar. O que já existe não se repete.
  function paraGuardar(tarefas, itens, novoId) {
    const chave = (i) => `${i.metaId}|${i.prazo}|${simples(i.texto).trim()}`;
    const existentes = new Set(itens.map(chave));
    const novos = [];
    let repetidas = 0;
    for (const t of tarefas) {
      const serie = t.dias.length > 0;
      const datas = serie ? L.datasDaSerie(t.prazo, t.ate, t.dias) : [t.prazo];
      const serieId = serie ? novoId() : null;
      for (const prazo of datas) {
        const i = Object.assign({ id: novoId(), metaId: t.metaId, texto: t.texto, tipo: t.tipo, prazo, feito: false, feitoEm: null,
          pontos: serie ? L.PONTOS_DA_SERIE / datas.length : L.TIPOS[t.tipo].pontos }, serieId ? { serieId } : {});
        if (existentes.has(chave(i))) { repetidas++; continue; }
        existentes.add(chave(i));
        novos.push(i);
      }
    }
    return { novos, repetidas };
  }

  /* ---------- Ida e volta ao Claude ---------- */

  const FORMATO = "metas-2027-tarefas";
  const MODELO = `{"formato":"${FORMATO}","tarefas":[{"texto":"…","meta":"nome exacto da meta","tipo":"diaria","prazo":"AAAA-MM-DD","dias":[],"ate":null}]}`;
  const regras = (hoje, fim, metas) => [
    `Hoje é ${hoje}. As minhas metas são:`, ...metas.map((m) => `- ${m.nome}`), "",
    "Regras do bloco de código:", "- um só bloco, em JSON, com este formato:", MODELO,
    '- "texto": curto, começa por um verbo no infinitivo', '- "meta": uma das metas acima, escrita igual',
    '- "tipo": "diaria", "semanal", "mensal" ou "marco"', `- "prazo": entre ${hoje} e ${fim}`,
    '- "dias": só se repetir, 0 é domingo e 6 é sábado; nesse caso "ate" é a última data', `- no máximo ${MAXIMO} tarefas`];

  const pedidoParaOrganizar = (texto, { metas, hoje, fim }) => [
    "Organiza o que escrevi em tarefas curtas e claras, em português de Portugal. Junta o que for repetido e separa o que forem coisas diferentes. Não inventes tarefas.",
    "Responde com um resumo em tópicos e, no fim, um bloco de código para eu copiar para a minha app.", "",
    ...regras(hoje, fim, metas), "", "O que escrevi:", '"""', texto.trim(), '"""'].join("\n");

  function pedidoParaAnalisar(d, hoje) {
    const { inicio, fim, limiteSemanal } = d.definicoes;
    const minutos = L.minutosPorMeta(d.tempos), plano = L.minutosPlaneados(d.horasPlaneadas, hoje);
    const semana = L.tempoDaSemana(d.tempos, hoje);
    const linhas = L.ordenarMetas(d.metas, d.itens).flatMap((m) => {
      const itens = d.itens.filter((i) => i.metaId === m.id);
      const atrasados = itens.filter((i) => L.estaAtrasado(i, hoje));
      const seguintes = L.ordenarItens(itens.filter((i) => !i.feito && !L.estaAtrasado(i, hoje))).slice(0, 3);
      return [`- ${m.nome} (peso ${m.peso}, prazo ${m.prazo}): feito ${L.percentagem(L.progressoMeta(itens))}%, previsto ${L.percentagem(L.progressoPrevisto(itens, hoje))}%, tempo total ${L.formatarMinutos(minutos[m.id] || 0)}, esta semana ${L.formatarMinutos(semana.porMeta[m.id] || 0)}${plano[m.id] ? ` de ${L.formatarMinutos(plano[m.id])}` : ""}`,
        ...atrasados.slice(0, 5).map((i) => `  - em atraso desde ${i.prazo}: ${i.texto}`), ...seguintes.map((i) => `  - a seguir, ${i.prazo}: ${i.texto}`)];
    });
    return ["Analisa o meu progresso, em português de Portugal, de forma curta e directa. Diz-me: 1) o que está bem, 2) o que está em risco e porquê, 3) as três coisas a fazer esta semana. Não inventes dados.",
      "Se propuseres tarefas novas, põe-nas no fim num bloco de código, para eu copiar para a minha app.", "",
      `Período: ${inicio} a ${fim}. Limite: ${L.formatarMinutos(limiteSemanal)} por semana.`,
      `Total: feito ${L.percentagem(L.progressoGlobal(d.metas, d.itens))}%, previsto ${L.percentagem(L.previstoGlobal(d.metas, d.itens, hoje))}%.`, ...linhas, "",
      ...regras(hoje, fim, d.metas)].join("\n");
  }

  // Procura no texto o objecto com a lista "tarefas". Tudo o resto é ignorado.
  function acharObjecto(texto) {
    for (let i = texto.indexOf("{"); i >= 0; i = texto.indexOf("{", i + 1)) {
      let fundo = 0, dentro = false;
      for (let j = i; j < texto.length; j++) {
        const c = texto[j];
        if (dentro) { if (c === "\\") j++; else if (c === '"') dentro = false; continue; }
        if (c === '"') dentro = true;
        else if (c === "{") fundo++;
        else if (c === "}" && --fundo === 0) {
          try { const o = JSON.parse(texto.slice(i, j + 1)); if (o && Array.isArray(o.tarefas)) return o; } catch { /* continua a procurar */ }
          break;
        }
      }
    }
    return null;
  }

  // Devolve null se não houver lá uma resposta. O que vier mal escrito fica de fora e é contado.
  function lerResposta(texto, { metas, itens = [], hoje, fim }) {
    const t = String(texto).slice(0, 100000);
    const o = acharObjecto(t) || acharObjecto(t.replace(/[\u201c\u201d\u201e]/g, '"').replace(/\u00a0/g, " "));
    if (!o) return null;
    const tarefas = [];
    for (const x of o.tarefas.slice(0, MAXIMO)) {
      if (!x || typeof x !== "object" || typeof x.texto !== "string" || !arrumar(x.texto)) continue;
      const nome = typeof x.meta === "string" ? simples(x.meta).trim() : "";
      const meta = metas.find((m) => simples(m.nome).trim() === nome);
      const data = (v) => (typeof v === "string" && L.dataValida(v) ? v : undefined);
      tarefas.push(completar({ texto: arrumar(x.texto), metaId: meta ? meta.id : sugerirMeta(x.texto, metas, itens),
        tipo: Object.hasOwn(L.TIPOS, x.tipo) ? x.tipo : "diaria", prazo: data(x.prazo), ate: data(x.ate),
        dias: x.tipo === "marco" || !Array.isArray(x.dias) ? [] : [...new Set(x.dias)].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6) }, { metas, hoje, fim }));
    }
    return { tarefas, ignoradas: o.tarefas.length - tarefas.length };
  }

  /* ---------- Análises por regras fixas ---------- */

  const vezes = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;
  const duracao = (dias) => (dias < 14 ? vezes(dias, "dia", "dias") : vezes(Math.floor(dias / 7), "semana", "semanas"));

  // Do mais urgente para o menos. "tom" escolhe a cor: mau, aviso ou bom.
  function analisar(d, hoje, quantas = 4) {
    const { inicio, limiteSemanal } = d.definicoes;
    const frases = [];
    const junta = (ordem, tom, meta, texto) => frases.push({ ordem, tom, metaId: meta ? meta.id : null, texto });
    const semana = L.periodo("semana", hoje), tempo = L.tempoDaSemana(d.tempos, hoje), plano = L.minutosPlaneados(d.horasPlaneadas, hoje);
    const diaN = L.diasEntre(semana.de < inicio ? inicio : semana.de, hoje);

    for (const m of d.metas) {
      const itens = d.itens.filter((i) => i.metaId === m.id);
      const porFazer = itens.filter((i) => !i.feito);
      if (!porFazer.length) continue;
      const atrasados = porFazer.filter((i) => L.estaAtrasado(i, hoje)).sort((a, b) => (a.prazo < b.prazo ? -1 : 1));
      if (atrasados.length) {
        const dias = L.diasEntre(atrasados[0].prazo, hoje);
        junta(1000 + dias, "mau", m, `${m.nome}: ${vezes(atrasados.length, "coisa", "coisas")} em atraso, a mais antiga há ${duracao(dias)}.`);
      }
      const marco = porFazer.filter((i) => i.tipo === "marco" && i.prazo >= hoje).sort((a, b) => (a.prazo < b.prazo ? -1 : 1))[0];
      const falta = marco && L.diasEntre(hoje, marco.prazo);
      if (marco && falta <= 14) junta(700 - falta, "aviso", m, falta === 0 ? `Termina hoje: ${marco.texto}.` : `${falta === 1 ? "Falta" : "Faltam"} ${vezes(falta, "dia", "dias")} para: ${marco.texto}.`);
      if (diaN >= 3 && plano[m.id] > 0) {
        const feito = tempo.porMeta[m.id] || 0;
        if (feito < plano[m.id] / 2) junta(500 + plano[m.id] - feito, "aviso", m, `${m.nome}: ${L.formatarMinutos(feito)} esta semana, para um plano de ${L.formatarMinutos(plano[m.id])}.`);
      }
      const datas = [...itens.filter((i) => i.feitoEm).map((i) => i.feitoEm), ...d.tempos.filter((t) => t.metaId === m.id).map((t) => t.data), inicio].filter((x) => x <= hoje).sort();
      const parada = datas.length ? L.diasEntre(datas[datas.length - 1], hoje) : 0;
      if (parada >= 14 && !atrasados.length) junta(400 + parada, "aviso", m, `${m.nome}: sem movimento há ${duracao(parada)}.`);
    }
    if (tempo.total > limiteSemanal) junta(900, "mau", null, `Passaste o limite da semana em ${L.formatarMinutos(tempo.total - limiteSemanal)}.`);

    const feitas = (de, ate) => d.itens.filter((i) => i.feito && i.feitoEm >= de && i.feitoEm <= ate).length;
    const agora = feitas(semana.de, hoje), antes = feitas(L.somarDias(semana.de, -7), L.somarDias(hoje, -7));
    if (agora > 0) junta(300, "bom", null, `${vezes(agora, "coisa feita", "coisas feitas")} esta semana` + (agora > antes && antes > 0 ? `, mais ${agora - antes} do que na anterior pela mesma altura.` : "."));
    const real = L.percentagem(L.progressoGlobal(d.metas, d.itens)), previsto = L.percentagem(L.previstoGlobal(d.metas, d.itens, hoje));
    if (real > previsto) junta(310, "bom", null, `Vais ${vezes(real - previsto, "ponto", "pontos")} à frente do previsto.`);
    if (!frases.some((f) => f.tom !== "bom")) junta(200, "bom", null, "Nada em atraso.");
    return frases.sort((a, b) => b.ordem - a.ordem).slice(0, quantas).map(({ tom, metaId, texto }) => ({ tom, metaId, texto }));
  }

  return { organizar, lerResposta, paraGuardar, pedidoParaOrganizar, pedidoParaAnalisar, analisar, sugerirMeta };
});
