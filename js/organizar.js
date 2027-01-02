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
  // O que se repete guarda-se como uma rotina, tal como no formulário "Preencher à mão".
  function paraGuardar(tarefas, itens, novoId, rotinas = []) {
    const chave = (i) => `${i.metaId}|${i.prazo}|${simples(i.texto).trim()}`;
    const existentes = new Set(itens.map(chave));
    const novos = [], novasRotinas = [];
    let repetidas = 0;
    const mesma = (x, t) => x.metaId === t.metaId && simples(x.texto).trim() === simples(t.texto).trim();
    const mesmosDias = (a, b) => !!a && a.length === b.length && b.every((n) => a.includes(n));
    for (const t of tarefas) {
      if (t.dias.length) {
        if (!L.datasDaSerie(t.prazo, t.ate, t.dias).length) continue;
        // Conta também uma repetição antiga, das que ficaram guardadas como tarefas soltas.
        if ([...rotinas, ...novasRotinas].some((r) => mesma(r, t) && mesmosDias(r.dias, t.dias) && r.fim >= t.prazo) ||
          itens.some((i) => i.serieId && !i.feito && i.prazo >= t.prazo && mesma(i, t))) { repetidas++; continue; }
        novasRotinas.push({ id: novoId(), metaId: t.metaId, texto: t.texto, inicio: t.prazo, fim: t.ate, dias: [...t.dias],
          minutos: null, hora: null, bloco: false, contaNoLimite: false, acumula: false, pontos: L.PONTOS_DA_SERIE });
        continue;
      }
      const i = { id: novoId(), metaId: t.metaId, texto: t.texto, tipo: t.tipo, prazo: t.prazo, feito: false, feitoEm: null, pontos: L.TIPOS[t.tipo].pontos };
      if (existentes.has(chave(i))) { repetidas++; continue; }
      existentes.add(chave(i));
      novos.push(i);
    }
    return { novos, rotinas: novasRotinas, repetidas };
  }

  /* ---------- Ida e volta ao Claude ----------
     Cada tarefa e cada meta tem um código curto, tirado do seu identificador, como "k7f".
     É por ele que uma alteração encontra a tarefa certa, sem adivinhar pelo nome. */

  function codigoLongo(id) {
    let a = 2166136261, b = 5381;
    for (const c of String(id)) { a = Math.imul(a ^ c.codePointAt(0), 16777619) >>> 0; b = (Math.imul(b, 33) + c.codePointAt(0)) >>> 0; }
    const letras = "abcdefghjkmnpqrstuvwxyz";
    let s = "";
    for (let n = 0; n < 9; n++) { const v = n < 5 ? a : b; s += n % 2 ? String(2 + (v >>> (n * 3)) % 8) : letras[(v >>> (n * 3)) % letras.length]; }
    return s;
  }
  // Três caracteres chegam quase sempre; se dois códigos começarem igual, ficam mais compridos.
  function darCodigos(ids) {
    const longos = ids.map((id) => [id, codigoLongo(id)]);
    return new Map(longos.map(([id, c]) => {
      let n = 3;
      while (n < 9 && longos.some(([outro, o]) => outro !== id && o.startsWith(c.slice(0, n)))) n++;
      return [id, c.slice(0, n)];
    }));
  }
  const acharCodigo = (codigo, ids) => {
    const certos = ids.filter((id) => codigoLongo(id).startsWith(codigo));
    return certos.length === 1 ? certos[0] : null;
  };

  // O que está por fazer. Uma série conta como uma só linha, menos o que já passou do dia.
  function porFazer(itens, hoje) {
    const series = new Map(), linhas = [];
    for (const i of L.ordenarItens(itens.filter((x) => !x.feito && !L.falhou(x, hoje)))) {
      if (!i.serieId || i.prazo < hoje) { linhas.push({ id: i.id, itens: [i] }); continue; }
      if (series.has(i.serieId)) { series.get(i.serieId).itens.push(i); continue; }
      const linha = { id: i.serieId, itens: [i], serie: true };
      series.set(i.serieId, linha);
      linhas.push(linha);
    }
    return linhas;
  }

  const nomeCurto = (nome) => nome.replace(/\s*\([^)]*\)/g, "").trim() || nome;
  const FORMATO = ["+ meta | tarefa | AAAA-MM-DD", "feito código", "data código AAAA-MM-DD", "nome código novo nome", "apagar código"].join("\n");
  const PEDIDO = "Responde só com um bloco de código, uma alteração por linha, nestes formatos:";
  const REPETIR = 'Para repetir, junta "| seg,qua até AAAA-MM-DD".';
  const linhaDaLista = (l, codigos, metas, hoje) => {
    const i = l.itens[0];
    return `${codigos.get(l.id)} ${i.texto} (${metas.get(i.metaId)}, ${i.prazo}${l.serie ? `, repete ${l.itens.length} vezes` : ""}${i.prazo < hoje ? ", atrasada" : ""})`;
  };

  // Só leva a lista quando o pedido parece mexer no que já existe.
  const MEXE = /\b(ja|fiz|feit[oa]s?|acabei|conclui|terminei|mud[ae]r?|alter[ae]r?|adi[ae]r?|pass[ae]r?|troc[ae]r?|apag[ae]r?|remov[ea]r?|elimin[ae]r?|tir[ae]r?|cancel[ae]r?|reorganiz[ae]r?|distribui[r]?|antecip[ae]r?|atrasad[oa]s?|atras[ao]|lista|tarefas|prioridades?|nome|tudo|todas)\b/;
  const mexeNaLista = (texto) => MEXE.test(simples(texto));

  function pedidoDeAlteracoes(texto, { metas, itens = [], hoje }, comLista) {
    const codigosMetas = darCodigos(metas.map((m) => m.id));
    const linhas = comLista ? porFazer(itens, hoje) : [];
    const codigos = darCodigos(linhas.map((l) => l.id));
    return [texto.trim(), "", PEDIDO, comLista ? FORMATO : FORMATO.split("\n")[0], REPETIR, "",
      `Hoje: ${hoje}`, "Metas (código e nome): " + metas.map((m) => `${codigosMetas.get(m.id)} ${nomeCurto(m.nome)}`).join("; "),
      ...(linhas.length ? ["Lista (código, tarefa, meta, data):", ...linhas.slice(0, MAXIMO).map((l) => linhaDaLista(l, codigos, codigosMetas, hoje))] : [])].join("\n");
  }

  // Uma linha com as vezes em falta de cada rotina. Não têm código: marcam-se na app.
  function rotinasEmAtraso(d, hoje) {
    const conta = new Map();
    for (const a of L.atrasos(d, hoje)) if (a.tipo === "rotina") conta.set(a.texto, (conta.get(a.texto) || 0) + 1);
    return conta.size ? [`Rotinas em atraso: ${[...conta].map(([texto, n]) => `${texto} (${n})`).join("; ")}`] : [];
  }

  function pedidoDeAnalise(d, hoje, pergunta = "Como estou e o que faço esta semana?") {
    const codigosMetas = darCodigos(d.metas.map((m) => m.id));
    const linhas = porFazer(d.itens, hoje), codigos = darCodigos(linhas.map((l) => l.id));
    const semana = L.tempoDaSemana(d.tempos, hoje);
    const metas = L.ordenarMetas(d.metas, d.itens, hoje).map((m) => {
      const itens = L.contas(d).filter((i) => i.metaId === m.id);
      return `${codigosMetas.get(m.id)} ${nomeCurto(m.nome)}: ${L.percentagem(L.progressoMeta(itens))}% de ${L.percentagem(L.progressoPrevisto(itens, hoje))}% previstos, ${L.formatarMinutos(semana.porMeta[m.id] || 0)} esta semana`;
    });
    // De cada meta, só o que está atrasado e o que vem a seguir.
    const escolhidas = d.metas.flatMap((m) => {
      const suas = linhas.filter((l) => l.itens[0].metaId === m.id);
      const atrasadas = suas.filter((l) => l.itens[0].prazo < hoje).slice(0, 3);
      return [...atrasadas, ...suas.filter((l) => l.itens[0].prazo >= hoje).slice(0, 2)];
    });
    return [`Pergunta: ${pergunta}`, "", "Responde só com um bloco de código, para eu copiar tudo de uma vez:",
      "conselho frase curta e concreta (2 a 4 linhas destas)",
      "Só se fizer sentido mudar algo, junta uma alteração por linha, nestes formatos:", FORMATO, "",
      `Hoje: ${hoje}. Limite: ${L.formatarMinutos(d.definicoes.limiteSemanal)} por semana.`, ...metas, ...rotinasEmAtraso(d, hoje), "Lista (código, tarefa, meta, data):",
      ...escolhidas.map((l) => linhaDaLista(l, codigos, codigosMetas, hoje))].join("\n");
  }

  /* Lê a resposta. Devolve null se não houver lá nenhuma alteração.
     novas: tarefas a criar; alteracoes: sobre as que existem; duvidas: linhas que não deu para aplicar. */
  const CONSELHO = /^conselhos?\s*[:.-]?\s+(.{3,})$/i;
  function lerResposta(texto, { metas, itens = [], hoje, fim }) {
    const t = String(texto).slice(0, 60000).replace(/\u00a0/g, " ").replace(/\r/g, "");
    const blocos = [...t.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((m) => m[1]);
    const cercado = blocos.length > 0;
    const linhas = (cercado ? blocos.join("\n") : t).split("\n")
      .map((l) => l.replace(/^\s*(?:[-*•]\s+(?=\+|\S+\s)|\d{1,2}[.)]\s+)?/, "").replace(/[`*]/g, "").trim()).filter(Boolean);
    const novas = [], alteracoes = [], duvidas = [];
    const abertas = porFazer(itens, hoje);
    // Aceita também o código de uma tarefa dentro de uma série.
    const procurar = (codigo) => {
      const id = acharCodigo(codigo, [...new Set([...abertas.map((l) => l.id), ...itens.map((i) => i.id)])]);
      return id && (abertas.find((l) => l.id === id) || { id, itens: itens.filter((i) => i.id === id) });
    };

    for (const linha of linhas.slice(0, 200)) {
      if (novas.length + alteracoes.length >= MAXIMO) { duvidas.push({ linha, razao: "passou o máximo de " + MAXIMO }); continue; }
      if (CONSELHO.test(linha)) continue; // lido em lerConselhos
      const nova = linha.match(/^(?:\+|(?:nova|novo|criar)\s*:?(?=\s[^|]*\|))\s*(.+)$/i);
      if (nova) {
        const partes = nova[1].split("|").map((p) => p.trim());
        if (partes.length < 2 || !arrumar(partes[1])) { duvidas.push({ linha, razao: "falta a tarefa" }); continue; }
        const [onde] = partes[0].split(/\s/), nome = simples(partes[0]);
        const id = acharCodigo(onde.toLowerCase(), /^[a-z]\d[a-z]/i.test(onde) ? metas.map((m) => m.id) : []);
        const meta = metas.find((m) => m.id === id) || metas.find((m) => simples(m.nome) === nome || simples(nomeCurto(m.nome)) === nome);
        const iso = (partes[2] || "").match(/\d{4}-\d{2}-\d{2}/);
        const extra = partes.slice(3).join(" ");
        const dias = [...new Set((simples(extra).replace(/\d{4}-\d{2}-\d{2}/g, "").match(/\b(?:dom|seg|ter|qua|qui|sex|sab)/g) || []).map((x) => ["dom", "seg", "ter", "qua", "qui", "sex", "sab"].indexOf(x)))];
        const ate = extra.match(/\d{4}-\d{2}-\d{2}/), tipo = simples(extra).match(/\b(semanal|mensal|marco)\b/);
        const dita = iso ? { prazo: iso[0] } : lerData(partes[2] || "", hoje);
        novas.push(completar({ texto: arrumar(partes[1]), metaId: meta ? meta.id : null, tipo: tipo ? tipo[1] : dita.tipo,
          prazo: dita.prazo && L.dataValida(dita.prazo) ? dita.prazo : undefined, dias: dias.length ? dias : dita.dias, ate: ate && L.dataValida(ate[0]) ? ate[0] : dita.ate }, { metas, hoje, fim }));
        continue;
      }
      const m = linha.match(/^(feit[oa]|conclu[ií]d[oa]|data|adiar|mover|nome|renomear|apagar|eliminar|remover)\s*:?\s+\(?([a-z]\d[a-z](?:\d[a-z]?)*\d?)\)?(?:\s*[|:→>-]*\s+(.*))?$/i);
      if (!m) {
        // Fora de um bloco, o que não é um comando é só conversa.
        if (cercado) duvidas.push({ linha, razao: "não percebi" });
        continue;
      }
      const verbo = simples(m[1]), alvo = procurar(m[2].toLowerCase()), resto = (m[3] || "").trim();
      const accao = /^(feit|conclu)/.test(verbo) ? "feito" : /^(data|adiar|mover)/.test(verbo) ? "data" : /^(nome|renomear)/.test(verbo) ? "nome" : "apagar";
      if (!alvo || !alvo.itens.length) { duvidas.push({ linha, razao: "não existe tarefa com esse código" }); continue; }
      const i = alvo.itens[0];
      const base = { accao, chave: alvo.id, ids: alvo.itens.map((x) => x.id), texto: i.texto, metaId: i.metaId, vezes: alvo.itens.length };
      if (alteracoes.some((a) => a.chave === base.chave && a.accao === accao)) { duvidas.push({ linha, razao: "repetida" }); continue; }
      if (accao === "feito") {
        if (i.feito) duvidas.push({ linha, razao: "já estava feita" });
        else alteracoes.push(Object.assign(base, { ids: [i.id], prazo: i.prazo, vezes: 1 }));
      } else if (accao === "data") {
        const iso = resto.match(/\d{4}-\d{2}-\d{2}/), prazo = iso ? iso[0] : lerData(resto, hoje).prazo;
        if (alvo.serie) duvidas.push({ linha, razao: "é uma repetição, muda-se à mão" });
        else if (!prazo || !L.dataValida(prazo) || prazo < hoje || prazo > fim) duvidas.push({ linha, razao: "a data não serve" });
        else if (L.ajustarPrazo(i.tipo, prazo, fim) === i.prazo) duvidas.push({ linha, razao: "já tinha essa data" });
        else alteracoes.push(Object.assign(base, { de: i.prazo, para: L.ajustarPrazo(i.tipo, prazo, fim) }));
      } else if (accao === "nome") {
        const novo = arrumar(resto.replace(/^["“”|]+|["“”]+$/g, ""));
        if (!novo || novo === i.texto) duvidas.push({ linha, razao: "falta o novo nome" });
        else alteracoes.push(Object.assign(base, { para: novo }));
      } else alteracoes.push(base);
    }
    return novas.length || alteracoes.length || duvidas.length ? { novas, alteracoes, duvidas } : null;
  }

  // As frases do Claude. Se ele não usar o formato pedido, ficam as frases fora do bloco.
  function lerConselhos(texto) {
    const t = String(texto).slice(0, 60000).replace(/\u00a0/g, " ").replace(/\r/g, "");
    const limpar = (lista) => lista.map((l) => l.replace(/^\s*(?:#+|[-*•>]|\d{1,2}[.)])\s+/, "").replace(/[`*_]{1,3}/g, "").trim()).filter(Boolean);
    const cortar = (l) => (l.length > 280 ? l.slice(0, 279).trimEnd() + "…" : l);
    const ditos = limpar(t.split("\n")).map((l) => l.match(CONSELHO)).filter(Boolean).map((m) => m[1]);
    const soltas = () => limpar(t.replace(/```[\s\S]*?(?:```|$)/g, "").split("\n")).filter((l) => l.length >= 25);
    return (ditos.length ? ditos : soltas()).slice(0, 6).map((l) => cortar(l[0].toUpperCase() + l.slice(1)));
  }

  // Junta o que foi confirmado num só passo: o que gravar, o que apagar e como voltar atrás.
  function prepararAlteracoes(alteracoes, novos, itens, hoje, rotinas = []) {
    const actuais = new Map(itens.map((i) => [i.id, i])), mudados = new Map(), apagar = new Set();
    for (const a of alteracoes) for (const id of a.ids) {
      const i = mudados.get(id) || actuais.get(id);
      if (!i) continue;
      if (a.accao === "apagar") apagar.add(id);
      else mudados.set(id, Object.assign({}, i, a.accao === "feito" ? { feito: true, feitoEm: hoje } : a.accao === "data" ? { prazo: a.para } : { texto: a.para }));
    }
    for (const id of apagar) mudados.delete(id);
    const gravar = [...mudados.values(), ...novos];
    return { gravar, apagar: [...apagar], anterior: [...mudados.keys(), ...apagar].map((id) => actuais.get(id)), novos: novos.map((i) => i.id), rotinas };
  }

  // Desfaz só o que ainda está como ficou; o que entretanto mudou à mão não é tocado.
  // Uma rotina já marcada como feita também fica.
  function anular(feito, itens, rotinas = [], registos = []) {
    const agora = new Map(itens.map((i) => [i.id, i]));
    const igual = (id) => JSON.stringify(agora.get(id)) === JSON.stringify(feito.gravar.find((i) => i.id === id));
    const intacta = (r) => rotinas.some((x) => x.id === r.id && Object.keys(x).length === Object.keys(r).length && Object.keys(r).every((k) => JSON.stringify(x[k]) === JSON.stringify(r[k]))) &&
      !registos.some((x) => x.rotinaId === r.id && x.feito);
    const semRotinas = (feito.rotinas || []).filter(intacta).map((r) => r.id);
    return {
      rotinas: semRotinas, registos: registos.filter((x) => semRotinas.includes(x.rotinaId)).map((x) => x.id),
      gravar: feito.anterior.filter((i) => (feito.apagar.includes(i.id) ? !agora.has(i.id) : agora.has(i.id) && igual(i.id))),
      apagar: feito.novos.filter((id) => agora.has(id) && igual(id)),
    };
  }

  /* ---------- Análises por regras fixas ---------- */

  const vezes = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;
  const duracao = (dias) => (dias < 14 ? vezes(dias, "dia", "dias") : vezes(Math.floor(dias / 7), "semana", "semanas"));

  // Do mais urgente para o menos. "tom" escolhe a cor: mau, aviso ou bom.
  function analisar(d, hoje, quantas = 4) {
    const { inicio, limiteSemanal } = d.definicoes;
    const frases = [];
    const junta = (ordem, tom, meta, texto, itemId = null) => frases.push({ ordem, tom, metaId: meta ? meta.id : null, texto, itemId });
    const semana = L.periodo("semana", hoje), tempo = L.tempoDaSemana(d.tempos, hoje), plano = L.minutosPlaneados(d.horasPlaneadas, hoje);
    const diaN = L.diasEntre(semana.de < inicio ? inicio : semana.de, hoje);

    for (const m of d.metas) {
      const itens = d.itens.filter((i) => i.metaId === m.id);
      const porFazer = itens.filter((i) => !i.feito && !L.falhou(i, hoje));
      const atrasados = L.atrasos(d, hoje, m.id);
      if (!porFazer.length && !atrasados.length) continue;
      if (atrasados.length) {
        const dias = atrasados[0].dias;
        junta(1000 + dias, "mau", m, `${m.nome}: ${vezes(atrasados.length, "coisa", "coisas")} em atraso, a mais antiga há ${duracao(dias)}.`, atrasados.length === 1 && atrasados[0].tipo === "tarefa" ? atrasados[0].id : null);
      }
      const marco = porFazer.filter((i) => i.tipo === "marco" && i.prazo >= hoje).sort((a, b) => (a.prazo < b.prazo ? -1 : 1))[0];
      const falta = marco && L.diasEntre(hoje, marco.prazo);
      if (marco && falta <= 14) junta(700 - falta, "aviso", m, falta === 0 ? `Termina hoje: ${marco.texto}.` : `${falta === 1 ? "Falta" : "Faltam"} ${vezes(falta, "dia", "dias")} para: ${marco.texto}.`, marco.id);
      if (diaN >= 3 && plano[m.id] > 0) {
        const feito = tempo.porMeta[m.id] || 0;
        if (feito < plano[m.id] / 2) junta(500 + plano[m.id] - feito, "aviso", m, `${m.nome}: ${L.formatarMinutos(feito)} esta semana, para um plano de ${L.formatarMinutos(plano[m.id])}.`);
      }
      const datas = [...L.movimento(d).filter((i) => i.metaId === m.id && i.feitoEm).map((i) => i.feitoEm), ...d.tempos.filter((t) => t.metaId === m.id).map((t) => t.data), inicio].filter((x) => x <= hoje).sort();
      const parada = datas.length ? L.diasEntre(datas[datas.length - 1], hoje) : 0;
      if (parada >= 14 && !atrasados.length) junta(400 + parada, "aviso", m, `${m.nome}: sem movimento há ${duracao(parada)}.`);
    }
    if (tempo.total > limiteSemanal) junta(900, "mau", null, `Passaste o limite da semana em ${L.formatarMinutos(tempo.total - limiteSemanal)}.`);

    const feitas = (de, ate) => L.movimento(d).filter((i) => i.feito && i.feitoEm >= de && i.feitoEm <= ate).length;
    const agora = feitas(semana.de, hoje), antes = feitas(L.somarDias(semana.de, -7), L.somarDias(hoje, -7));
    if (agora > 0) junta(300, "bom", null, `${vezes(agora, "coisa feita", "coisas feitas")} esta semana` + (agora > antes && antes > 0 ? `, mais ${agora - antes} do que na anterior pela mesma altura.` : "."));
    const aFrente = L.diferencaDoPrevisto(d, hoje);
    if (aFrente > 0) junta(310, "bom", null, `Vais ${vezes(aFrente, "ponto", "pontos")} à frente do previsto.`);
    if (!frases.some((f) => f.tom !== "bom")) junta(200, "bom", null, "Nada em atraso.");
    const doPlano = Object.values(plano).reduce((s, m) => s + m, 0);
    if (doPlano > tempo.total) junta(250, "tempo", null, tempo.total ? `Esta semana: ${L.formatarMinutos(tempo.total)} de ${L.formatarMinutos(doPlano)} planeados.` : `Esta semana pede ${L.formatarMinutos(doPlano)} de trabalho.`);
    const mes = objectivoDoMes(d, hoje);
    if (mes.quantos) junta(240, "alvo", null, `Até ao fim de ${mes.nome}: ${vezes(mes.quantos, "marco", "marcos")} por fazer, para chegares aos ${mes.alvo}%.`);
    return frases.sort((a, b) => b.ordem - a.ordem).slice(0, quantas).map(({ tom, metaId, texto, itemId }) => ({ tom, metaId, texto, itemId }));
  }

  // Onde o ano fica se cumprires tudo o que vence até ao fim deste mês.
  function objectivoDoMes(d, hoje) {
    const fim = L.fimDoMes(hoje);
    return { nome: L.MESES_COMPLETOS[Number(hoje.slice(5, 7)) - 1], quantos: d.itens.filter((i) => i.tipo === "marco" && !i.feito && i.prazo <= fim).length,
      alvo: L.percentagem(L.progressoGlobal(d.metas, L.contas(d).map((i) => Object.assign({}, i, i.rotina ? { feito: i.prazo <= fim, valor: undefined } : { feito: i.feito || i.prazo <= fim })))) };
  }

  // A resposta curta a "como estou?" e a próxima coisa a fazer.
  function balanco(d, hoje) {
    const porFazerJa = L.ordenarItens(d.itens.filter((i) => !i.feito && !L.falhou(i, hoje))), atrasados = L.atrasos(d, hoje);
    const real = L.percentagem(L.progressoGlobal(d.metas, L.contas(d))), previsto = L.percentagem(L.previstoGlobal(d.metas, L.contas(d), hoje));
    const seguinte = porFazerJa[0] || null;
    // As rotinas contam-se pelos últimos 7 dias; mostram-se pela semana, que é como se pensa nelas.
    const sete = L.rotinasRecentes(d, hoje), semana = L.rotinasDaSemana(d, hoje), ha = (d.rotinas || []).length > 0;
    const [contadas, quando] = semana.vezes ? [semana, "esta semana"] : [sete, "em 7 dias"];
    const rotinas = contadas.vezes ? `Rotinas: ${contadas.feitas} de ${contadas.vezes} ${quando}` : null;
    const diferenca = L.diferencaDoPrevisto(d, hoje);
    const base = { real, previsto, seguinte, rotinas, aviso: "", atrasos: atrasados.length, dias: seguinte ? L.diasEntre(hoje, seguinte.prazo) : null };
    const diz = (tom, titulo, texto) => Object.assign(base, { tom, titulo, texto });
    if (!d.itens.length && !ha) return diz("inicio", "Sem tarefas", "Junta a primeira no botão +.");
    if (!seguinte && (!ha || real >= 100)) return diz("bom", "Tudo feito", "Cumpriste todas as metas do ano.");
    if (atrasados.length) return diz("mau", vezes(atrasados.length, "coisa em atraso", "coisas em atraso"), atrasados.length === 1 ? "Resolve-a e voltas a estar em dia." : "Começa pela mais antiga.");
    if (!d.tempos.length && !L.movimento(d).some((i) => i.feito)) {
      const marcos = d.itens.filter((i) => i.tipo === "marco").length;
      return diz("inicio", "Pronto para começar", `${vezes(marcos, "marco", "marcos")} em ${vezes(d.metas.length, "meta", "metas")}, até Dezembro.`);
    }
    if (diferenca > 0) return diz("bom", "Vais à frente", `${vezes(diferenca, "ponto", "pontos")} acima do previsto para hoje.`);
    if (diferenca < 0) return diz("aviso", `${vezes(-diferenca, "ponto", "pontos")} atrás`, "Nada em atraso, mas abaixo do previsto para hoje.");
    return diz("bom", "Estás em dia", "Nada em atraso. Continua assim.");
  }

  return { atrasos: L.atrasos, organizar, paraGuardar, mexeNaLista, pedidoDeAlteracoes, pedidoDeAnalise, lerResposta, lerConselhos, prepararAlteracoes, anular, analisar, objectivoDoMes, balanco, sugerirMeta };
});
