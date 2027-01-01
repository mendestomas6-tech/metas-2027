/* Regras da app: datas, progresso, estados e validação.
   Não toca no ecrã nem na base de dados, por isso pode ser testado sozinho. */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Logica = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FORMATO = "metas-2027";
  const VERSAO = 1;
  const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const AREAS = {
    pessoal: "Pessoal",
    trabalho: "Trabalho",
    saude: "Saúde",
    relacionamentos: "Relacionamentos",
    financas: "Finanças",
    sonhos: "Sonhos",
  };
  // Pontos sugeridos para cada tipo de item (o utilizador pode mudar).
  const TIPOS = {
    marco: { nome: "Marco", pontos: 20 },
    diaria: { nome: "Diária", pontos: 1 },
    semanal: { nome: "Semanal", pontos: 3 },
    mensal: { nome: "Mensal", pontos: 10 },
  };

  /* ---------- Datas: sempre texto AAAA-MM-DD ---------- */

  function dataValida(texto) {
    if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
    const d = new Date(texto + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === texto;
  }

  // O dia de hoje em Luanda, seja qual for o fuso do aparelho.
  function hojeEmLuanda(agora) {
    const partes = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Luanda", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(agora || new Date()).forEach((p) => { partes[p.type] = p.value; });
    return `${partes.year}-${partes.month}-${partes.day}`;
  }

  function somarDias(data, dias) {
    const d = new Date(data + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
  }

  function diasEntre(de, ate) {
    return Math.round((Date.parse(ate + "T00:00:00Z") - Date.parse(de + "T00:00:00Z")) / 86400000);
  }

  // A semana começa à segunda-feira e acaba ao domingo.
  function fimDaSemana(data) {
    const dia = new Date(data + "T00:00:00Z").getUTCDay();
    return somarDias(data, dia === 0 ? 0 : 7 - dia);
  }

  function fimDoMes(data) {
    const [ano, mes] = data.split("-").map(Number);
    return new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
  }

  // Uma actividade semanal acaba no domingo e uma mensal no último dia do mês.
  function ajustarPrazo(tipo, data, fim) {
    let prazo = data;
    if (tipo === "semanal") prazo = fimDaSemana(data);
    if (tipo === "mensal") prazo = fimDoMes(data);
    return fim && data <= fim && prazo > fim ? fim : prazo;
  }

  function formatarData(data) {
    const [ano, mes, dia] = data.split("-").map(Number);
    return `${dia} ${MESES[mes - 1]}${ano === 2027 ? "" : " " + ano}`;
  }

  function descreverPrazo(prazo, hoje) {
    const dias = diasEntre(hoje, prazo);
    if (dias === 0) return "é hoje";
    if (dias === 1) return "é amanhã";
    if (dias > 1) return `faltam ${dias} dias`;
    return dias === -1 ? "1 dia de atraso" : `${-dias} dias de atraso`;
  }

  /* ---------- Progresso e estados ---------- */

  function estaAtrasado(item, hoje) {
    return !item.feito && item.prazo < hoje;
  }

  // Fracção de 0 a 1: pontos feitos / total de pontos.
  function progressoMeta(itens) {
    const total = itens.reduce((s, i) => s + i.pontos, 0);
    if (total === 0) return 0;
    return itens.reduce((s, i) => s + (i.feito ? i.pontos : 0), 0) / total;
  }

  // Média das metas, cada uma com o seu peso.
  function progressoGlobal(metas, itens) {
    const total = metas.reduce((s, m) => s + m.peso, 0);
    if (total === 0) return 0;
    return metas.reduce(
      (s, m) => s + m.peso * progressoMeta(itens.filter((i) => i.metaId === m.id)), 0) / total;
  }

  // Arredonda para baixo: 100% só aparece quando está mesmo tudo feito.
  function percentagem(fraccao) {
    return Math.floor(fraccao * 100 + 1e-9);
  }

  function estadoMeta(itens, hoje, temTempo) {
    if (itens.length > 0 && itens.every((i) => i.feito)) return "Concluída";
    if (itens.some((i) => estaAtrasado(i, hoje))) return "Atrasada";
    if (temTempo || itens.some((i) => i.feito)) return "Em curso";
    return "Por iniciar";
  }

  function ordenarItens(itens) {
    return itens.slice().sort((a, b) =>
      a.prazo < b.prazo ? -1 : a.prazo > b.prazo ? 1 : b.pontos - a.pontos);
  }

  function proximaAccao(itens) {
    return ordenarItens(itens.filter((i) => !i.feito))[0] || null;
  }

  // As mais urgentes primeiro; as que não têm nada por fazer ficam no fim.
  function ordenarMetas(metas, itens) {
    const proximo = new Map(metas.map((m) => {
      const p = proximaAccao(itens.filter((i) => i.metaId === m.id));
      return [m.id, p ? p.prazo : "9999-12-31"];
    }));
    return metas.slice().sort((a, b) => {
      const x = proximo.get(a.id), y = proximo.get(b.id);
      return x < y ? -1 : x > y ? 1 : b.peso - a.peso;
    });
  }

  /* ---------- Dados para os gráficos ---------- */

  // Progresso global semana a semana: o planeado (pelos prazos) e o real
  // (pelas datas em que foi marcado). O real pára no dia de hoje.
  function evolucao(metas, itens, inicio, fim, hoje) {
    const datas = [inicio];
    for (let d = fimDaSemana(inicio); d < fim; d = somarDias(d, 7)) if (d > inicio) datas.push(d);
    datas.push(fim);
    if (hoje > inicio && hoje < fim && !datas.includes(hoje)) datas.push(hoje);
    datas.sort();
    const ate = (d, cumprido) => progressoGlobal(metas,
      itens.map((i) => ({ metaId: i.metaId, pontos: i.pontos, feito: cumprido(i, d) })));
    return datas.map((data) => ({
      data,
      planeado: ate(data, (i, d) => i.prazo <= d),
      real: data <= hoje ? ate(data, (i, d) => i.feito && (i.feitoEm || inicio) <= d) : null,
    }));
  }

  // Para cada mês do ano: quantos itens com prazo nesse mês, por situação.
  function itensPorMes(itens, ano, hoje) {
    return MESES.map((nome, n) => {
      const mes = `${ano}-${String(n + 1).padStart(2, "0")}`;
      const lista = itens.filter((i) => i.prazo.startsWith(mes));
      const feitos = lista.filter((i) => i.feito).length;
      const atrasados = lista.filter((i) => estaAtrasado(i, hoje)).length;
      return { nome, feitos, atrasados, porFazer: lista.length - feitos - atrasados };
    });
  }

  // As semanas do trimestre de uma data, com as confirmações de cada dia.
  function diasActivos(itens, data) {
    const [ano, mes] = data.split("-").map(Number);
    const primeiro = Math.floor((mes - 1) / 3) * 3 + 1;
    const inicio = `${ano}-${String(primeiro).padStart(2, "0")}-01`;
    const fim = fimDoMes(`${ano}-${String(primeiro + 2).padStart(2, "0")}-01`);
    const conta = {};
    for (const i of itens) if (i.feito && i.feitoEm) conta[i.feitoEm] = (conta[i.feitoEm] || 0) + 1;
    const dias = [];
    for (let d = inicio; d <= fim; d = somarDias(d, 1)) dias.push({ data: d, total: conta[d] || 0 });
    return { inicio, fim, dias };
  }

  // Fracção de cada conjunto de itens que já devia estar feita. O que acaba hoje ainda não conta.
  function progressoPrevisto(itens, hoje) {
    return progressoMeta(itens.map((i) => ({ pontos: i.pontos, feito: i.prazo < hoje })));
  }
  // O mesmo para o ano inteiro, com o peso de cada meta.
  const previstoGlobal = (metas, itens, hoje) =>
    progressoGlobal(metas, itens.map((i) => ({ metaId: i.metaId, pontos: i.pontos, feito: i.prazo < hoje })));

  // Minutos das últimas semanas (segunda a domingo), da mais antiga para a actual.
  function tempoPorSemana(tempos, hoje, quantas) {
    return Array.from({ length: quantas }, (_, n) => {
      const { de, ate } = periodo("semana", somarDias(hoje, (n - quantas + 1) * 7));
      return { de, ate, minutos: tempos.reduce((s, t) => s + (t.data >= de && t.data <= ate ? t.minutos : 0), 0) };
    });
  }

  // Minutos registados em cada meta desde o início do ano.
  const ultimaSessao = (tempos, metaId) => tempos.filter((t) => t.metaId === metaId && t.registadoEm).sort((a, b) => b.registadoEm - a.registadoEm)[0] || null;
  function minutosPorMeta(tempos) {
    const soma = {};
    for (const t of tempos) soma[t.metaId] = (soma[t.metaId] || 0) + t.minutos;
    return soma;
  }

  /* ---------- Ecrã Hoje ---------- */

  const VISTAS = { dia: "Dia", semana: "Semana", mes: "Mês", trimestre: "Trimestre", semestre: "Semestre", ano: "Ano" };
  const MESES_COMPLETOS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const DIAS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
  const diaDaSemana = (data) => new Date(data + "T00:00:00Z").getUTCDay();

  // Primeiro e último dia do período que contém a data.
  function periodo(vista, data) {
    const [ano, mes, dia] = data.split("-").map(Number);
    if (vista === "dia") return { de: data, ate: data, titulo: `${DIAS[diaDaSemana(data)]}, ${dia} de ${MESES_COMPLETOS[mes - 1]}` };
    if (vista === "semana") {
      const ate = fimDaSemana(data), de = somarDias(ate, -6);
      return { de, ate, titulo: `${formatarData(de)} a ${formatarData(ate)}` };
    }
    const duracao = { mes: 1, trimestre: 3, semestre: 6, ano: 12 }[vista];
    const n = Math.floor((mes - 1) / duracao);
    const primeiro = n * duracao + 1;
    const texto = (m) => `${ano}-${String(m).padStart(2, "0")}-01`;
    return {
      de: texto(primeiro),
      ate: fimDoMes(texto(primeiro + duracao - 1)),
      titulo: { mes: `${MESES_COMPLETOS[mes - 1]} de ${ano}`, trimestre: `${n + 1}.º trimestre`, semestre: `${n + 1}.º semestre`, ano: String(ano) }[vista],
    };
  }

  // Reparte os itens de um período. O que ficou por fazer nunca desaparece:
  // no período actual, as acumuladas vêm de qualquer data anterior.
  function itensDoPeriodo(itens, de, ate, hoje) {
    const actual = de <= hoje && hoje <= ate;
    const dentro = (d) => !!d && d >= de && d <= ate;
    const r = { acumuladas: [], porFazer: [], feitas: [], aSeguir: [] };
    for (const i of ordenarItens(itens)) {
      if (i.feito) { if (dentro(i.prazo) || dentro(i.feitoEm)) r.feitas.push(i); }
      else if (i.prazo < hoje) { if (actual || dentro(i.prazo)) r.acumuladas.push(i); }
      else if (dentro(i.prazo)) r.porFazer.push(i);
      else if (actual) r.aSeguir.push(i);
    }
    r.aSeguir = r.aSeguir.slice(0, 3);
    r.total = r.acumuladas.length + r.porFazer.length + r.feitas.length;
    return r;
  }

  // Minutos usados na semana (segunda a domingo), no total e por meta.
  function tempoDaSemana(tempos, data) {
    const { de, ate } = periodo("semana", data);
    const lista = tempos.filter((t) => t.data >= de && t.data <= ate);
    return { total: lista.reduce((s, t) => s + t.minutos, 0), porMeta: minutosPorMeta(lista), lista };
  }

  function minutosPlaneados(horasPlaneadas, data) {
    const linha = horasPlaneadas.find((h) => h.meses.includes(Number(data.slice(5, 7))));
    return linha ? linha.minutos : {};
  }

  /* Contagem decrescente: { id, metaId, minutos, data, fim, resta }.
     A correr, vale a hora a que acaba (fim); em pausa, o que falta (resta). Assim continua certa com a app fechada. */
  function restaDaContagem(c, agora) {
    return Math.max(0, Math.min(c.minutos * 60000, c.fim ? c.fim - agora : c.resta));
  }
  const minutosContados = (c, agora) => Math.floor((c.minutos * 60000 - restaDaContagem(c, agora)) / 60000);
  function relogioDaContagem(ms) {
    const s = Math.ceil(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function formatarMinutos(m) {
    const h = Math.floor(m / 60), r = m % 60;
    if (!h) return `${r} min`;
    return r ? `${h}h${String(r).padStart(2, "0")}` : `${h}h`;
  }

  // Os dias em que houve uma confirmação ou tempo registado.
  function diasComMovimento(itens, tempos, de, ate) {
    const dias = new Set([...itens.filter((i) => i.feito).map((i) => i.feitoEm), ...tempos.map((t) => t.data)]);
    return [...dias].filter((d) => d && d >= de && d <= ate).sort();
  }

  /* ---------- Ecrã Mês ---------- */

  const LINHAS_POR_BLOCO = 5;

  // Um mês em branco: seis blocos de cinco linhas e a revisão por escrever.
  function mesVazio(id) {
    const blocos = {};
    for (const area of Object.keys(AREAS)) blocos[area] = Array.from({ length: LINHAS_POR_BLOCO }, () => ({ texto: "", feito: false }));
    return { id, blocos, revisao: { bem: "", ajustar: "", foco: "" } };
  }

  // Copia o que ficou por fazer para as linhas livres do mês seguinte.
  // Não repete o que já lá está e diz quantas não couberam.
  function copiarPorFazer(origem, destino) {
    const novo = structuredClone(destino);
    let copiadas = 0, semEspaco = 0;
    for (const area of Object.keys(AREAS)) {
      const linhas = novo.blocos[area];
      for (const l of origem.blocos[area]) {
        const texto = l.texto.trim();
        if (!texto || l.feito || linhas.some((x) => x.texto.trim() === texto)) continue;
        const livre = linhas.find((x) => !x.texto.trim());
        if (!livre) { semEspaco++; continue; }
        livre.texto = texto;
        livre.feito = false;
        copiadas++;
      }
    }
    return { mes: novo, copiadas, semEspaco };
  }

  /* ---------- Cópia de segurança ---------- */

  function dadosParaExportar(d) {
    return Object.assign({
      formato: FORMATO, versao: VERSAO,
      definicoes: d.definicoes, metas: d.metas, itens: d.itens, emEspera: d.emEspera,
      horasPlaneadas: d.horasPlaneadas, tempos: d.tempos, meses: d.meses,
    }, d.perfil ? { perfil: d.perfil } : {});
  }

  const precisaDeCopia = (ultima, hoje) => !!ultima && diasEntre(ultima, hoje) > 30;

  /* ---------- Actividades repetidas ---------- */

  const PONTOS_DA_SERIE = 10;

  // Datas entre "de" e "ate" nos dias da semana escolhidos (0 = domingo).
  function datasDaSerie(de, ate, dias) {
    const datas = [];
    if (dias.length) for (let d = de; d <= ate; d = somarDias(d, 1)) if (dias.includes(diaDaSemana(d))) datas.push(d);
    return datas;
  }

  function formatarPontos(p) {
    const n = Math.round(p * 10) / 10;
    if (n < 0.1) return "menos de 0,1 pontos";
    return `${String(n).replace(".", ",")} ${n === 1 ? "ponto" : "pontos"}`;
  }

  /* ---------- Calendário do iPhone (formato iCalendar) ---------- */

  function calendario(metas, itens, agora) {
    const texto = (t) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    const dia = (d) => d.replace(/-/g, "");
    // Cada linha tem no máximo 75 bytes; as maiores continuam na seguinte.
    const dobrar = (linha) => {
      const partes = [""];
      let bytes = 0;
      for (const c of linha) {
        const n = new TextEncoder().encode(c).length;
        if (bytes + n > 74) { partes.push(""); bytes = 0; }
        partes[partes.length - 1] += c;
        bytes += n;
      }
      return partes.join("\r\n ");
    };
    const nomes = new Map(metas.map((m) => [m.id, m.nome]));
    const linhas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Metas 2027//PT", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Metas 2027"];
    for (const i of ordenarItens(itens.filter((x) => !x.feito))) {
      linhas.push("BEGIN:VEVENT", `UID:${texto(i.id)}@metas-2027`,
        `DTSTAMP:${agora.toISOString().replace(/[-:]|\.\d+/g, "")}`,
        `DTSTART;VALUE=DATE:${dia(i.prazo)}`, `DTEND;VALUE=DATE:${dia(somarDias(i.prazo, 1))}`,
        `SUMMARY:${texto(i.texto)}`, `DESCRIPTION:${texto(nomes.get(i.metaId) || "")}`, "TRANSP:TRANSPARENT");
      // Aviso às 9h do próprio dia e, nos marcos, também às 9h da véspera.
      for (const quando of i.tipo === "marco" ? ["-PT15H", "PT9H"] : ["PT9H"])
        linhas.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${texto(i.texto)}`, `TRIGGER:${quando}`, "END:VALARM");
      linhas.push("END:VEVENT");
    }
    linhas.push("END:VCALENDAR");
    return linhas.map(dobrar).join("\r\n") + "\r\n";
  }

  /* ---------- Limpar testes ---------- */

  // Tira as confirmações e os tempos, mantém tudo o que foi escrito.
  function limparTestes(dados) {
    return Object.assign({}, dados, {
      itens: dados.itens.map((i) => Object.assign({}, i, { feito: false, feitoEm: null })),
      tempos: [],
      meses: (dados.meses || []).map((m) => Object.assign({}, m, {
        blocos: Object.fromEntries(Object.entries(m.blocos).map(([a, linhas]) => [a, linhas.map((l) => ({ texto: l.texto, feito: false }))])),
      })),
    });
  }

  /* ---------- Validação do ficheiro importado ---------- */

  function validarDados(d) {
    const erro = (m) => { throw new Error(m); };
    const objecto = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
    const texto = (x) => typeof x === "string" && x.trim() !== "";
    const positivo = (x) => typeof x === "number" && isFinite(x) && x > 0;

    if (!objecto(d) || d.formato !== FORMATO) erro("Este ficheiro não é da app Metas 2027.");
    if (d.versao > VERSAO) erro("O ficheiro é de uma versão mais recente da app. Actualiza a app e tenta outra vez.");
    if (d.versao !== VERSAO) erro("O ficheiro é de uma versão que esta app não conhece.");
    for (const lista of ["metas", "itens", "emEspera"])
      if (!Array.isArray(d[lista])) erro(`Falta a lista "${lista}" no ficheiro.`);

    const def = d.definicoes;
    if (!objecto(def) || !dataValida(def.inicio) || !dataValida(def.fim) || def.inicio > def.fim)
      erro("As datas de início e fim estão em falta ou erradas.");
    if (!positivo(def.limiteSemanal)) erro("O limite semanal está em falta ou errado.");

    const ids = (lista, nome) => {
      const vistos = new Set();
      for (const x of lista) {
        if (!objecto(x) || !texto(x.id)) erro(`Há um registo sem identificador em "${nome}".`);
        if (vistos.has(x.id)) erro(`Identificador repetido em "${nome}": ${x.id}`);
        vistos.add(x.id);
      }
      return vistos;
    };

    const idsMetas = ids(d.metas, "metas");
    for (const m of d.metas) {
      if (!texto(m.nome)) erro("Há uma meta sem nome.");
      if (!dataValida(m.prazo)) erro(`Prazo errado na meta "${m.nome}".`);
      if (!positivo(m.peso)) erro(`Peso errado na meta "${m.nome}".`);
      if (!Object.hasOwn(AREAS, m.area)) erro(`Área errada na meta "${m.nome}".`);
    }
    ids(d.itens, "itens");
    for (const i of d.itens) {
      if (!texto(i.texto)) erro("Há um marco ou actividade sem texto.");
      if (!idsMetas.has(i.metaId)) erro(`"${i.texto}" pertence a uma meta que não existe.`);
      if (!Object.hasOwn(TIPOS, i.tipo)) erro(`Tipo errado em "${i.texto}".`);
      if (!dataValida(i.prazo)) erro(`Prazo errado em "${i.texto}".`);
      if (!positivo(i.pontos)) erro(`Pontos errados em "${i.texto}".`);
      if (typeof i.feito !== "boolean") erro(`Falta saber se "${i.texto}" está feito.`);
      if (i.feitoEm != null && !dataValida(i.feitoEm)) erro(`Data de conclusão errada em "${i.texto}".`);
    }
    ids(d.emEspera, "emEspera");
    for (const e of d.emEspera) if (!texto(e.nome)) erro('Há um registo sem nome em "Em espera".');
    if (d.tempos !== undefined) {
      if (!Array.isArray(d.tempos)) erro('A lista "tempos" está errada.');
      ids(d.tempos, "tempos");
      for (const t of d.tempos)
        if (!idsMetas.has(t.metaId) || !dataValida(t.data) || !positivo(t.minutos) || ["resultado", "feito", "proximo"].some((k) => t[k] !== undefined && typeof t[k] !== "string")) erro("Há um registo de tempo errado.");
    }
    if (d.meses !== undefined) {
      if (!Array.isArray(d.meses)) erro('A lista "meses" está errada.');
      ids(d.meses, "meses");
      for (const m of d.meses) {
        const certo = dataValida(m.id + "-01") && objecto(m.blocos) && objecto(m.revisao) &&
          Object.keys(AREAS).every((a) => Array.isArray(m.blocos[a]) && m.blocos[a].length === LINHAS_POR_BLOCO &&
            m.blocos[a].every((l) => objecto(l) && typeof l.texto === "string" && typeof l.feito === "boolean")) &&
          ["bem", "ajustar", "foco"].every((k) => typeof m.revisao[k] === "string");
        if (!certo) erro(`A página do mês ${m.id} está errada.`);
      }
    }
    if (d.perfil !== undefined && !(objecto(d.perfil) && typeof d.perfil.nome === "string" && d.perfil.nome.length <= 40 &&
        (d.perfil.foto === null || (typeof d.perfil.foto === "string" && d.perfil.foto.length < 500000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.perfil.foto)))))
      erro("O perfil está errado.");
    if (d.horasPlaneadas !== undefined && !(Array.isArray(d.horasPlaneadas) &&
        d.horasPlaneadas.every((h) => objecto(h) && Array.isArray(h.meses) && objecto(h.minutos))))
      erro("A tabela de horas por semana está errada.");
    return d;
  }

  return {
    FORMATO, VERSAO, AREAS, TIPOS, MESES,
    dataValida, hojeEmLuanda, somarDias, diasEntre, fimDaSemana, fimDoMes, ajustarPrazo,
    formatarData, descreverPrazo,
    estaAtrasado, progressoMeta, progressoGlobal, percentagem, estadoMeta, ordenarItens, proximaAccao, ordenarMetas,
    evolucao, itensPorMes, diasActivos, minutosPorMeta, progressoPrevisto, previstoGlobal, tempoPorSemana,
    VISTAS, MESES_COMPLETOS, periodo, itensDoPeriodo, tempoDaSemana, minutosPlaneados, formatarMinutos, ultimaSessao, restaDaContagem, minutosContados, relogioDaContagem, diasComMovimento,
    mesVazio, copiarPorFazer, dadosParaExportar, precisaDeCopia,
    PONTOS_DA_SERIE, datasDaSerie, formatarPontos, calendario,
    limparTestes, validarDados,
  };
});
