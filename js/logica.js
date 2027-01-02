/* Regras da app: datas, progresso, estados e validação.
   Não toca no ecrã nem na base de dados, por isso pode ser testado sozinho. */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Logica = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FORMATO = "metas-2027";
  const VERSAO = 2; // 2: rotinas, registos das rotinas e plano. Os ficheiros da 1 continuam a abrir.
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

  // O que não se faz no dia fica em atraso até ser feito. O que se repete só conta desde o início do plano.
  const ATRASOS_DESDE = "2027-01-01";
  const falhou = (item, hoje) => !item.feito && item.prazo < hoje && !!(item.serieId || item.rotina) && item.prazo < ATRASOS_DESDE;
  const estaAtrasado = (item, hoje) => !item.feito && item.prazo < hoje && !falhou(item, hoje);

  // Fracção de 0 a 1: pontos feitos / total de pontos.
  function progressoMeta(itens) {
    const total = itens.reduce((s, i) => s + i.pontos, 0);
    if (total === 0) return 0;
    return itens.reduce((s, i) => s + (i.feito ? (i.valor === undefined ? i.pontos : i.valor) : 0), 0) / total;
  }

  // Média das metas, cada uma com o seu peso.
  function progressoGlobal(metas, itens) {
    const total = metas.reduce((s, m) => s + m.peso, 0);
    if (total === 0) return 0;
    const porMeta = new Map(metas.map((m) => [m.id, []]));
    for (const i of itens) if (porMeta.has(i.metaId)) porMeta.get(i.metaId).push(i);
    return metas.reduce((s, m) => s + m.peso * progressoMeta(porMeta.get(m.id)), 0) / total;
  }

  // Arredonda para baixo: 100% só aparece quando está mesmo tudo feito.
  // O ano com uma casa decimal, para se ver a andar. Arredonda para baixo, como percentagem().
  const umaCasa = (fraccao) => String(Math.floor(fraccao * 1000 + 1e-6) / 10).replace(".", ",");

  function percentagem(fraccao) {
    return Math.floor(fraccao * 100 + 1e-9);
  }

  function estadoMeta(itens, hoje, temTempo) {
    // Uma rotina está cumprida com 80% das vezes feitas, por isso vale a percentagem e não a lista.
    if (itens.length > 0 && itens.every((i) => i.feito || i.rotina) && progressoMeta(itens) > 1 - 1e-9) return "Concluída";
    if (itens.some((i) => estaAtrasado(i, hoje))) return "Atrasada";
    if (temTempo || itens.some((i) => i.feito)) return "Em curso";
    return "Por iniciar";
  }

  function ordenarItens(itens) {
    return itens.slice().sort((a, b) =>
      a.prazo < b.prazo ? -1 : a.prazo > b.prazo ? 1 : b.pontos - a.pontos);
  }

  function proximaAccao(itens, hoje) {
    return ordenarItens(itens.filter((i) => !i.feito && !(hoje && falhou(i, hoje))))[0] || null;
  }

  // As mais urgentes primeiro; as que não têm nada por fazer ficam no fim.
  function ordenarMetas(metas, itens, hoje) {
    const proximo = new Map(metas.map((m) => {
      const p = proximaAccao(itens.filter((i) => i.metaId === m.id), hoje);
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
    const ate = (d, cumprido, real) => progressoGlobal(metas,
      itens.map((i) => ({ metaId: i.metaId, pontos: i.pontos, valor: real ? i.valor : undefined, feito: cumprido(i, d) })));
    return datas.map((data) => ({
      data,
      planeado: ate(data, (i, d) => i.prazo <= d),
      real: data <= hoje ? ate(data, (i, d) => i.feito && (i.feitoEm || inicio) <= d, true) : null,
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

  /* ---------- Rotinas ---------- */

  /* Uma rotina tem dias certos ("dias", 0 = domingo, ou "cadaDias", a contar do início) ou só "vezesPorSemana".
     O que foi feito está nos registos: { id, rotinaId, data, feito, feitoEm }. "data" é o dia pedido e "feitoEm" o dia em que foi feita. */
  const BASTA = 0.8; // com 80% das vezes, a rotina vale os pontos todos
  const temDias = (r) => Boolean(r.dias || r.cadaDias);
  const naRotina = (r, d) => d >= r.inicio && d <= r.fim;
  const calha = (r, d) => naRotina(r, d) && (r.cadaDias ? diasEntre(r.inicio, d) % r.cadaDias === 0 : r.dias.includes(diaDaSemana(d)));
  const idDoRegisto = (r, d) => `${r.id}-${d}`;
  const horaDaRotina = (r, d) => (r.horas && r.horas[diaDaSemana(d)]) || r.hora || null;
  // Os registos antigos só têm "data".
  const feitoEm = (registo) => registo.feitoEm || registo.data;
  const registoDaRotina = (r, data, feito, hoje) => ({ id: idDoRegisto(r, data), rotinaId: r.id, data, feito, feitoEm: feito ? hoje : null, quando: Date.now() });
  const segundaDe = (d) => somarDias(fimDaSemana(d), -6);

  // As vezes que o plano pede, por ordem. Por semana, contam as semanas que começam dentro da rotina.
  const vezesGuardadas = new WeakMap();
  function vezesDaRotina(r) {
    if (vezesGuardadas.has(r)) return vezesGuardadas.get(r);
    const vezes = [];
    for (let d = r.inicio; d <= r.fim; d = somarDias(d, 1)) {
      if (temDias(r)) { if (calha(r, d)) vezes.push({ de: d, ate: d }); }
      else if (diaDaSemana(d) === 1) { const ate = somarDias(d, 6); for (let n = 0; n < r.vezesPorSemana; n++) vezes.push({ de: d, ate: ate < r.fim ? ate : r.fim }); }
    }
    vezesGuardadas.set(r, vezes);
    return vezes;
  }

  // Por rotina: dia pedido -> dia em que foi feita.
  function diasFeitos(registos) {
    const feitos = new Map();
    for (const x of registos) if (x.feito) { if (!feitos.has(x.rotinaId)) feitos.set(x.rotinaId, new Map()); feitos.get(x.rotinaId).set(x.data, feitoEm(x)); }
    return feitos;
  }

  /* As rotinas contadas como itens, para os mesmos cálculos servirem para tudo.
     "pontos" é a parte prevista de cada vez; "valor" é o que essa vez já deu, até ao total da rotina. */
  function itensDasRotinas(rotinas, registos) {
    const feitos = diasFeitos(registos), todos = [];
    for (const r of rotinas) {
      const vezes = vezesDaRotina(r), dias = feitos.get(r.id) || new Map();
      const porUsar = [...dias.keys()].sort();
      const itens = vezes.map((v, n) => {
        const k = porUsar.findIndex((d) => d >= v.de && d <= v.ate), quando = k < 0 ? null : dias.get(porUsar.splice(k, 1)[0]);
        return { id: `${r.id}#${n}`, metaId: r.metaId, texto: r.texto, tipo: "rotina", rotina: true, prazo: v.ate, pontos: r.pontos / vezes.length, feito: !!quando, feitoEm: quando };
      });
      let resta = r.pontos;
      for (const i of itens.filter((x) => x.feito).sort((a, b) => (a.feitoEm < b.feitoEm ? -1 : 1))) {
        i.valor = Math.min(resta, r.pontos / (BASTA * vezes.length));
        resta -= i.valor;
      }
      todos.push(...itens);
    }
    return todos;
  }

  // Tudo o que conta para a percentagem. Só se refaz quando os dados mudam.
  let ultimasContas = {};
  function contas(d) {
    const u = ultimasContas;
    if (u.itens === d.itens && u.rotinas === d.rotinas && u.registos === d.registosRotina) return u.contas;
    const resultado = d.rotinas && d.rotinas.length ? d.itens.concat(itensDasRotinas(d.rotinas, d.registosRotina || [])) : d.itens;
    ultimasContas = { itens: d.itens, rotinas: d.rotinas, registos: d.registosRotina, contas: resultado };
    return resultado;
  }
  // As tarefas e cada vez que uma rotina foi feita, para saber em que dias houve movimento.
  const movimento = (d) => d.itens.concat((d.registosRotina || []).filter((x) => x.feito).map((x) => {
    const r = d.rotinas.find((y) => y.id === x.rotinaId);
    return { metaId: r && r.metaId, prazo: x.data, pontos: 0, feito: true, feitoEm: feitoEm(x) };
  }));

  // O que cada vez pede, quando a rotina muda de texto de vez para vez.
  function textoDaVez(r, data) {
    if (!r.textos) return "";
    const n = vezesDaRotina(r).findIndex((v) => data >= v.de && data <= v.ate);
    return r.textos[n] || "";
  }

  // As de dias certos, por hora, e as que só têm um número por semana.
  function rotinasDoDia(d, data) {
    const feitos = diasFeitos(d.registosRotina || []), certas = [], livres = [], semana = segundaDe(data);
    for (const r of d.rotinas || []) {
      const dias = feitos.get(r.id) || new Map();
      const v = { rotina: r, data, feito: dias.has(data), hora: horaDaRotina(r, data), texto: textoDaVez(r, data) };
      if (temDias(r)) { if (calha(r, data)) certas.push(v); }
      else if (naRotina(r, data)) livres.push(Object.assign(v, { feitas: [...dias.keys()].filter((x) => x >= semana && x <= somarDias(semana, 6)).length, vezes: r.vezesPorSemana }));
    }
    const ordem = (v) => v.hora || "99";
    return { certas: certas.sort((a, b) => (ordem(a) < ordem(b) ? -1 : ordem(a) > ordem(b) ? 1 : 0)), livres };
  }

  // As rotinas de outros dias que foram feitas neste.
  const recuperadas = (d, dia) => (d.registosRotina || []).filter((x) => x.feito && x.data < dia && feitoEm(x) === dia).flatMap((x) => {
    const r = (d.rotinas || []).find((y) => y.id === x.rotinaId);
    return r ? [{ rotina: r, data: x.data, feito: true, hora: horaDaRotina(r, x.data), texto: textoDaVez(r, x.data) }] : [];
  }).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

  // Um bloco sem pontos a que se chamou "Margem…" é uma folga, não uma tarefa: por usar, não fica em atraso nem conta como falhado.
  const ehFolga = (r) => !r.pontos && /^margem\b/i.test(r.texto.trim());

  // As vezes por fazer de uma rotina em dias que já passaram. Sem dia certo, só depois de a semana acabar e em dias ainda livres.
  function diasEmAtraso(r, feitos, hoje) {
    const dias = [], semanas = new Map();
    if (ehFolga(r)) return dias;
    vezesDaRotina(r).forEach((v, n) => {
      if (v.ate >= hoje || v.de < ATRASOS_DESDE) return;
      if (!temDias(r)) semanas.set(v.de, v);
      else if (!feitos.has(v.de)) dias.push({ data: v.de, detalhe: (r.textos && r.textos[n]) || "" });
    });
    for (const v of semanas.values()) {
      const livres = [];
      let faltam = r.vezesPorSemana;
      for (let d = v.de; d <= v.ate; d = somarDias(d, 1)) if (feitos.has(d)) faltam--; else livres.push(d);
      if (faltam > 0) for (const data of livres.slice(-faltam)) dias.push({ data, detalhe: textoDaVez(r, data) });
    }
    return dias;
  }

  /* Tudo o que ficou por fazer em dias que já passaram, do mais antigo para o mais recente: tarefas e vezes de rotinas.
     Numa rotina, "id" é o da rotina e "data" o dia a marcar. */
  let ultimosAtrasos = {};
  function atrasos(d, hoje, metaId) {
    const u = ultimosAtrasos;
    if (u.itens !== d.itens || u.rotinas !== d.rotinas || u.registos !== d.registosRotina || u.hoje !== hoje) {
      const feitos = diasFeitos(d.registosRotina || []);
      const lista = d.itens.filter((i) => estaAtrasado(i, hoje)).map((i) => ({ tipo: "tarefa", id: i.id, data: i.prazo, texto: i.texto, metaId: i.metaId,
        dias: diasEntre(i.prazo, hoje), detalhe: null, hora: null, minutos: null, registoId: null, rotina: null }));
      for (const r of d.rotinas || []) for (const { data, detalhe } of diasEmAtraso(r, feitos.get(r.id) || new Map(), hoje))
        lista.push({ tipo: "rotina", id: r.id, data, texto: r.texto, metaId: r.metaId, dias: diasEntre(data, hoje), detalhe, hora: horaDaRotina(r, data), minutos: r.minutos || null, registoId: idDoRegisto(r, data), rotina: r });
      const ordem = (a) => `${a.data} ${a.tipo === "tarefa" ? "" : a.hora || "99"}`;
      lista.sort((a, b) => (ordem(a) < ordem(b) ? -1 : ordem(a) > ordem(b) ? 1 : 0));
      ultimosAtrasos = { itens: d.itens, rotinas: d.rotinas, registos: d.registosRotina, hoje, lista };
    }
    return ultimosAtrasos.lista.filter((a) => !metaId || a.metaId === metaId);
  }

  /* O que falta esta semana numa rotina sem dia certo. "urgente": já só cabe se for feita em todos os dias que restam.
     Uma semana que começou antes da rotina não é pedida pelo plano, por isso não falta nada. */
  function faltaNaSemana(v) {
    const semana = v.vezes && vezesDaRotina(v.rotina).find((x) => v.data >= x.de && v.data <= x.ate);
    if (!semana) return { faltam: 0, urgente: false };
    const faltam = Math.max(0, v.vezes - v.feitas), restam = diasEntre(v.data, semana.ate) + 1;
    return { faltam, urgente: !v.feito && faltam > 0 && faltam >= restam };
  }

  // Num período maior: vezes feitas e pedidas. Rotinas seguidas com o mesmo texto aparecem juntas.
  function rotinasDoPeriodo(d, de, ate) {
    const feitos = diasFeitos(d.registosRotina || []), juntas = new Map();
    for (const r of d.rotinas || []) {
      const vezes = vezesDaRotina(r).filter((v) => v.ate >= de && v.ate <= ate), porUsar = [...(feitos.get(r.id) || new Map()).keys()];
      if (!vezes.length) continue;
      let n = 0;
      for (const v of vezes) { const k = porUsar.findIndex((x) => x >= v.de && x <= v.ate); if (k >= 0) { porUsar.splice(k, 1); n++; } }
      const j = juntas.get(r.texto) || { rotina: r, feitas: 0, vezes: 0 };
      j.feitas += n; j.vezes += vezes.length;
      juntas.set(r.texto, j);
    }
    return [...juntas.values()];
  }

  const somarVezes = (lista) => lista.filter((x) => !ehFolga(x.rotina)).reduce((s, x) => ({ feitas: s.feitas + x.feitas, vezes: s.vezes + x.vezes }), { feitas: 0, vezes: 0 });
  const daMeta = (d, metaId) => (metaId ? Object.assign({}, d, { rotinas: (d.rotinas || []).filter((r) => r.metaId === metaId) }) : d);
  // As vezes que já deviam estar feitas nos 7 dias antes de hoje. O dia de hoje e a semana a meio ainda não contam.
  const rotinasRecentes = (d, hoje, metaId) => somarVezes(rotinasDoPeriodo(daMeta(d, metaId), somarDias(hoje, -7), somarDias(hoje, -1)));
  // Nesta semana: as que já deviam estar feitas, mais as que já foram feitas antes do prazo.
  function rotinasDaSemana(d, hoje) {
    const de = segundaDe(hoje), passadas = de < hoje ? somarVezes(rotinasDoPeriodo(d, de, somarDias(hoje, -1))) : { feitas: 0, vezes: 0 };
    const adiantadas = somarVezes(rotinasDoPeriodo(d, hoje, somarDias(de, 6))).feitas;
    return { feitas: passadas.feitas + adiantadas, vezes: passadas.vezes + adiantadas };
  }
  // Minutos contados para um bloco. Feito tarde, o tempo fica no dia em que foi feito e "dia" diz a que bloco pertence. "fora" é uma sessão a deixar de parte.
  const minutosDoBloco = (tempos, r, data, fora) => tempos.reduce((s, t) => s + (t.rotinaId === r.id && (t.dia || t.data) === data && t.id !== fora ? t.minutos : 0), 0);
  // Um bloco de estudo fica feito com 80% dos minutos.
  const blocoFeito = (r, minutos) => minutos >= BASTA * r.minutos - 1e-9;
  // Uma meta está em dia sem nada em atraso, rotinas incluídas, e sem estar abaixo do previsto.
  function metaEmDia(d, metaId, hoje) {
    const itens = contas(d).filter((i) => i.metaId === metaId);
    return !atrasos(d, hoje, metaId).length && percentagem(progressoMeta(itens)) >= percentagem(progressoPrevisto(itens, hoje));
  }
  // Pontos acima (ou abaixo) do previsto, com o mesmo arredondamento do gráfico "O meu ano".
  const diferencaDoPrevisto = (d, hoje) => Math.round((progressoGlobal(d.metas, contas(d)) - previstoGlobal(d.metas, contas(d), hoje)) * 100);

  // Os dias que já passaram sem nada marcado. Só nas rotinas com dias certos.
  function falhasPorRegistar(rotinas, registos, hoje) {
    const ha = new Set(registos.map((x) => x.id)), falhas = [];
    for (const r of rotinas) if (temDias(r)) for (const v of vezesDaRotina(r)) {
      if (v.de >= hoje) break;
      if (!ha.has(idDoRegisto(r, v.de))) falhas.push({ id: idDoRegisto(r, v.de), rotinaId: r.id, data: v.de, feito: false });
    }
    return falhas;
  }

  function descreverVezes(r) {
    if (r.cadaDias) return r.cadaDias === 2 ? "Dia sim, dia não" : `De ${r.cadaDias} em ${r.cadaDias} dias`;
    if (r.vezesPorSemana) return r.vezesPorSemana === 1 ? "1 vez por semana" : `${r.vezesPorSemana} vezes por semana`;
    if (r.dias.length === 7) return "Todos os dias";
    const nomes = r.dias.slice().sort((a, b) => (a || 7) - (b || 7)).map((n) => DIAS[n].replace("-feira", "").toLowerCase());
    const texto = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}` : nomes[0];
    return texto[0].toUpperCase() + texto.slice(1);
  }

  /* Muda os dias de uma rotina a partir de uma data. O que já passou fica como estava:
     a rotina antiga acaba na véspera e nasce outra, com os textos que faltam e a sua parte dos pontos. */
  function mudarDias(antiga, nova, desde, id) {
    if (desde <= antiga.inicio) return [nova];
    const fechada = Object.assign({}, antiga, { fim: somarDias(desde, -1), editada: true });
    const seguinte = Object.assign({}, nova, { id, inicio: desde });
    const a = vezesDaRotina(fechada).length, b = vezesDaRotina(seguinte).length;
    if (!a) return [nova.inicio === desde ? nova : Object.assign({}, nova, { inicio: desde })];
    if (antiga.textos) { fechada.textos = antiga.textos.slice(0, a); seguinte.textos = antiga.textos.slice(a); }
    fechada.pontos = nova.pontos * a / (a + b);
    seguinte.pontos = nova.pontos * b / (a + b);
    return [fechada, seguinte];
  }

  /* ---------- Juntar um plano ---------- */

  /* Um ficheiro com "modo": "juntar" acrescenta e actualiza, sem apagar o que já foi feito.
     Juntar duas vezes o mesmo plano não muda nada. Devolve os dados e o que entra, muda, sai e fica. */
  function juntarPlano(app, plano) {
    const retirar = Object.assign({ metas: [], itens: [] }, plano.retirar);
    const r = { entram: { metas: [], itens: [], rotinas: [] }, mudam: { metas: [], itens: [], rotinas: [] }, saem: { metas: [], itens: [] }, ficam: [] };
    const igual = (a, b) => Object.keys(b).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
    const doPlano = new Map(plano.itens.map((i) => [i.id, i]));
    // Uma meta retirada só sai sem nada feito, sem tempo registado e sem tarefas ou rotinas criadas à mão.
    const mexida = (id) => app.itens.some((i) => i.metaId === id && (i.feito || (!retirar.itens.includes(i.id) && !doPlano.has(i.id)))) ||
      app.tempos.some((t) => t.metaId === id) || app.rotinas.some((x) => x.metaId === id);
    const sai = (m) => retirar.metas.includes(m.id) && !plano.metas.some((x) => x.id === m.id) && !mexida(m.id);

    const juntarLista = (nome, actuais, novos, protegido) => {
      const porId = new Map(novos.map((x) => [x.id, x]));
      const lista = actuais.map((x) => {
        const novo = porId.get(x.id);
        porId.delete(x.id);
        if (!novo || protegido(x) || igual(x, novo)) return x;
        r.mudam[nome].push(novo);
        return Object.assign({}, x, novo);
      });
      r.entram[nome].push(...porId.values());
      return [...lista, ...porId.values()];
    };
    for (const m of app.metas) if (sai(m)) r.saem.metas.push(m); else if (retirar.metas.includes(m.id)) r.ficam.push(m);
    const metas = juntarLista("metas", app.metas.filter((m) => !r.saem.metas.includes(m)), plano.metas, () => false);
    const ficaram = new Set(r.ficam.map((m) => m.id));
    const itens = juntarLista("itens", app.itens.filter((i) => {
      const fora = !i.feito && !doPlano.has(i.id) && retirar.itens.includes(i.id) && !ficaram.has(i.metaId);
      if (fora) r.saem.itens.push(i);
      return !fora;
    }), plano.itens, (i) => i.feito || i.editada); // o que está feito nunca muda
    const rotinas = juntarLista("rotinas", app.rotinas, plano.rotinas, (x) => x.editada);
    const emEspera = [...app.emEspera, ...plano.emEspera.filter((e) => !app.emEspera.some((x) => x.id === e.id) && !ficaram.has(e.id.replace("espera-", "")))];
    return Object.assign(r, { dados: Object.assign({}, app, { metas, itens, rotinas, emEspera,
      definicoes: app.definicoes || plano.definicoes,
      horasPlaneadas: plano.horasPlaneadas && plano.horasPlaneadas.length ? plano.horasPlaneadas : app.horasPlaneadas,
      plano: plano.trimestres || plano.semanaMa ? { trimestres: plano.trimestres || [], semanaMa: plano.semanaMa || null } : app.plano }) });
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
    const r = { acumuladas: [], porFazer: [], feitas: [], falhadas: [], aSeguir: [] };
    for (const i of ordenarItens(itens)) {
      if (i.feito) { if (dentro(i.prazo) || dentro(i.feitoEm)) r.feitas.push(i); }
      else if (falhou(i, hoje)) { if (dentro(i.prazo)) r.falhadas.push(i); }
      else if (i.prazo < hoje) { if (actual || dentro(i.prazo)) r.acumuladas.push(i); }
      else if (dentro(i.prazo)) r.porFazer.push(i);
      else if (actual) r.aSeguir.push(i);
    }
    r.aSeguir = r.aSeguir.slice(0, 3);
    r.total = r.acumuladas.length + r.porFazer.length + r.feitas.length + r.falhadas.length;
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
      rotinas: d.rotinas || [], registosRotina: d.registosRotina || [],
    }, d.plano ? { plano: d.plano } : {}, d.perfil ? { perfil: d.perfil } : {});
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

  function calendario(metas, itens, agora, rotinas = [], hoje = "", alarmeNasRotinas = true) {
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
    // Rotinas com hora: um só evento que se repete, no fuso do aparelho. Horas diferentes dão eventos diferentes.
    for (const r of rotinas) {
      const porHora = new Map();
      for (const v of temDias(r) ? vezesDaRotina(r) : []) {
        const hora = v.de >= hoje && horaDaRotina(r, v.de);
        if (hora && !porHora.has(hora)) porHora.set(hora, { primeira: v.de, dias: new Set() });
        if (hora) porHora.get(hora).dias.add(["SU", "MO", "TU", "WE", "TH", "FR", "SA"][diaDaSemana(v.de)]);
      }
      for (const [hora, { primeira, dias }] of porHora) {
        const regra = r.cadaDias ? `FREQ=DAILY;INTERVAL=${r.cadaDias}` : `FREQ=WEEKLY;BYDAY=${[...dias].join(",")}`;
        linhas.push("BEGIN:VEVENT", `UID:${texto(r.id)}-${hora.replace(":", "")}@metas-2027`,
          `DTSTAMP:${agora.toISOString().replace(/[-:]|\.\d+/g, "")}`,
          `DTSTART:${dia(primeira)}T${hora.replace(":", "")}00`, `DURATION:PT${r.minutos || 15}M`, `RRULE:${regra};UNTIL=${dia(r.fim)}T235959`,
          `SUMMARY:${texto(r.texto)}`, `DESCRIPTION:${texto(nomes.get(r.metaId) || "")}`,
          ...(alarmeNasRotinas ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${texto(r.texto)}`, "TRIGGER:PT0M", "END:VALARM"] : []), "END:VEVENT");
      }
    }
    linhas.push("END:VCALENDAR");
    return linhas.map(dobrar).join("\r\n") + "\r\n";
  }

  /* ---------- Limpar testes ---------- */

  // Tira as confirmações e os tempos, mantém tudo o que foi escrito.
  function limparTestes(dados) {
    return Object.assign({}, dados, {
      itens: dados.itens.map((i) => Object.assign({}, i, { feito: false, feitoEm: null })),
      tempos: [], registosRotina: [],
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
    if (d.versao !== 1 && d.versao !== VERSAO) erro("O ficheiro é de uma versão que esta app não conhece.");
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
        if (!idsMetas.has(t.metaId) || !dataValida(t.data) || !positivo(t.minutos) || (t.dia !== undefined && !dataValida(t.dia)) || ["resultado", "feito", "proximo"].some((k) => t[k] !== undefined && typeof t[k] !== "string")) erro("Há um registo de tempo errado.");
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

    const hora = (x) => x == null || (typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x));
    const textos = (x) => x === undefined || (Array.isArray(x) && x.every((t) => typeof t === "string"));
    const inteiro = (x, de, ate) => Number.isInteger(x) && x >= de && x <= ate;
    const { rotinas = [], registosRotina = [], retirar, plano } = d;
    if (!Array.isArray(rotinas) || !Array.isArray(registosRotina)) erro("As rotinas estão erradas.");
    const idsRotinas = ids(rotinas, "rotinas");
    for (const r of rotinas) {
      if (!texto(r.texto)) erro("Há uma rotina sem texto.");
      const quando = [r.dias !== undefined && Array.isArray(r.dias) && r.dias.length > 0 && r.dias.every((n) => inteiro(n, 0, 6)),
        r.vezesPorSemana !== undefined && inteiro(r.vezesPorSemana, 1, 7), r.cadaDias !== undefined && inteiro(r.cadaDias, 2, 60)];
      const certa = idsMetas.has(r.metaId) && dataValida(r.inicio) && dataValida(r.fim) && r.inicio <= r.fim && diasEntre(r.inicio, r.fim) < 1100 &&
        quando.filter(Boolean).length === 1 && ["dias", "vezesPorSemana", "cadaDias"].filter((k) => r[k] !== undefined).length === 1 &&
        typeof r.pontos === "number" && isFinite(r.pontos) && r.pontos >= 0 && (r.minutos == null || positivo(r.minutos)) &&
        hora(r.hora) && (r.horas === undefined || (objecto(r.horas) && Object.values(r.horas).every(hora))) && textos(r.textos) && textos(r.passos) &&
        (r.versaoCurta == null || (objecto(r.versaoCurta) && texto(r.versaoCurta.texto)));
      if (!certa) erro(`A rotina "${r.texto}" está errada.`);
    }
    ids(registosRotina, "registosRotina");
    for (const x of registosRotina) if (!idsRotinas.has(x.rotinaId) || !dataValida(x.data) || typeof x.feito !== "boolean" || (x.feitoEm != null && !dataValida(x.feitoEm))) erro("Há um registo de rotina errado.");
    if (plano !== undefined && !objecto(plano)) erro("O plano está errado.");
    if (retirar !== undefined && !(objecto(retirar) && ["metas", "itens"].every((k) => textos(retirar[k])))) erro("A lista do que sai está errada.");
    if (d.modo !== undefined && d.modo !== "juntar") erro("O ficheiro pede uma importação que esta app não conhece.");
    return Object.assign({}, d, { versao: VERSAO, rotinas, registosRotina });
  }

  return {
    FORMATO, VERSAO, AREAS, TIPOS, MESES,
    dataValida, hojeEmLuanda, somarDias, diasEntre, fimDaSemana, fimDoMes, ajustarPrazo,
    formatarData, descreverPrazo,
    estaAtrasado, progressoMeta, progressoGlobal, percentagem, umaCasa, estadoMeta, ordenarItens, proximaAccao, ordenarMetas,
    evolucao, itensPorMes, diasActivos, minutosPorMeta, progressoPrevisto, previstoGlobal, tempoPorSemana,
    VISTAS, MESES_COMPLETOS, periodo, itensDoPeriodo, tempoDaSemana, minutosPlaneados, formatarMinutos, ultimaSessao, restaDaContagem, minutosContados, relogioDaContagem, diasComMovimento,
    mesVazio, copiarPorFazer, dadosParaExportar, precisaDeCopia,
    PONTOS_DA_SERIE, datasDaSerie, formatarPontos, calendario,
    limparTestes, validarDados,
    ATRASOS_DESDE, atrasos, recuperadas, feitoEm, registoDaRotina, minutosDoBloco,
    contas, movimento, falhou, ehFolga, temDias, calha, idDoRegisto, horaDaRotina, vezesDaRotina, textoDaVez, rotinasDoDia, faltaNaSemana, rotinasDoPeriodo, rotinasRecentes, rotinasDaSemana, blocoFeito, metaEmDia, diferencaDoPrevisto, falhasPorRegistar, descreverVezes, mudarDias, juntarPlano,
  };
});
