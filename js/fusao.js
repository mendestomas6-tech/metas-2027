/* Regras da junção entre aparelhos. Funções puras: não gravam nem usam a rede.
   Cada campo tem um relógio (ms). Por campo, ganha o relógio maior. */
const Fusao = (function () {
  "use strict";

  const LISTAS = ["metas", "itens", "emEspera", "tempos", "meses", "rotinas", "registosRotina"];
  // Da lista "geral" só isto vai para a conta. Perfil, cópia, contagem e conselho ficam no aparelho.
  const GERAIS = ["definicoes", "horasPlaneadas", "trimestres", "semanaMa"];
  const AREAS = ["pessoal", "trabalho", "saude", "relacionamentos", "financas", "sonhos"];
  const REVISAO = ["bem", "ajustar", "foco"];
  const LINHAS = 5;
  const APAGADO = "_apagado";

  const sincroniza = (lista, id) => LISTAS.includes(lista) || (lista === "geral" && GERAIS.includes(id));
  const chaveDe = (lista, id) => lista + "/" + id;

  // O Postgres devolve as chaves por outra ordem, por isso a comparação ignora-a.
  const ordenado = (x) => Array.isArray(x) ? x.map(ordenado)
    : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ordenado(x[k])])) : x;
  const igual = (a, b) => a === b || JSON.stringify(ordenado(a)) === JSON.stringify(ordenado(b));

  // Registo da app -> campos que se juntam um a um.
  function separar(lista, registo) {
    if (lista === "geral" && Array.isArray(registo)) return { linhas: registo };
    const campos = {};
    for (const [k, v] of Object.entries(registo)) {
      if (k === "id" || v === undefined) continue;
      if (lista === "meses" && k === "blocos")
        for (const [area, linhas] of Object.entries(v)) linhas.forEach((l, n) => { campos[`blocos.${area}.${n}`] = l; });
      else if (lista === "meses" && k === "revisao")
        for (const [p, t] of Object.entries(v)) campos["revisao." + p] = t;
      else campos[k] = v;
    }
    return campos;
  }

  // Campos -> registo da app. Um mês volta sempre com todas as linhas, mesmo que só tenha chegado uma.
  function montar(lista, id, campos) {
    if (lista === "geral") return "linhas" in campos ? campos.linhas : Object.assign({}, campos);
    const r = { id };
    if (lista === "meses") {
      r.blocos = Object.fromEntries(AREAS.map((a) => [a, Array.from({ length: LINHAS }, () => ({ texto: "", feito: false }))]));
      r.revisao = Object.fromEntries(REVISAO.map((p) => [p, ""]));
    }
    for (const [k, v] of Object.entries(campos)) {
      const p = lista === "meses" ? k.split(".") : [k];
      if (p[0] === "blocos" && p.length === 3) { if (r.blocos[p[1]] && Number(p[2]) < LINHAS) r.blocos[p[1]][Number(p[2])] = v; }
      else if (p[0] === "revisao" && p.length === 2) r.revisao[p[1]] = v;
      else r[k] = v;
    }
    return r;
  }

  const vazio = (v) => v === null || v === "" || (Array.isArray(v) && !v.length) ||
    (typeof v === "object" && "texto" in v && !v.texto && !v.feito);

  /* Campos que a pessoa mudou, comparando com o que estava no ecrã ("visto") e não com o que entretanto chegou.
     Sem isto, gravar um registo inteiro desfazia o que outro aparelho mudou noutro campo. */
  function mudados(lista, novo, visto) {
    const nomes = new Set([...Object.keys(novo), ...Object.keys(visto || {})]);
    const r = [...nomes].filter((k) => visto ? (k in novo) !== (k in visto) || !igual(novo[k], visto[k])
      : !(lista === "meses" && vazio(novo[k])));
    // "feito" e a sua data andam sempre juntos.
    if (r.includes("feito") !== r.includes("feitoEm") && (r.includes("feito") || r.includes("feitoEm")))
      for (const k of ["feito", "feitoEm"]) if (!r.includes(k) && nomes.has(k)) r.push(k);
    return r;
  }

  // Ficha de sincronização: { chave, lista, id, dados, relogios, apagado, pendentes }.
  const fichaNova = (lista, id) => ({ chave: chaveDe(lista, id), lista, id, dados: {}, relogios: {}, apagado: false, pendentes: [], rev: 0 });

  function escrever(ficha, nomes, campos, t) {
    for (const k of nomes) {
      if (k in campos) ficha.dados[k] = campos[k]; else delete ficha.dados[k];
      ficha.relogios[k] = t;
    }
    ficha.apagado = false;
    ficha.relogios[APAGADO] = t;
    ficha.pendentes = [...new Set([...ficha.pendentes, ...nomes, APAGADO])];
    delete ficha.recusado;
  }

  function apagar(ficha, t) {
    ficha.apagado = true;
    ficha.relogios[APAGADO] = t;
    ficha.pendentes = [...new Set([...ficha.pendentes, APAGADO])];
    delete ficha.recusado;
  }

  // Junta o que veio do servidor. Em empate fica o do servidor, que é igual para todos os aparelhos.
  function juntar(ficha, vindo) {
    let mudou = false;
    for (const [k, t] of Object.entries(vindo.relogios)) {
      if (k in ficha.relogios && t < ficha.relogios[k]) continue;
      if (k === APAGADO) { mudou = mudou || ficha.apagado !== vindo.apagado; ficha.apagado = vindo.apagado; }
      else if (k in vindo.dados) { mudou = mudou || !igual(ficha.dados[k], vindo.dados[k]); ficha.dados[k] = vindo.dados[k]; }
      else { mudou = mudou || k in ficha.dados; delete ficha.dados[k]; }
      ficha.relogios[k] = t;
    }
    ficha.rev = vindo.rev;
    return mudou;
  }

  const paraEnviar = (f) => ({
    lista: f.lista, id: f.id, apagado: f.apagado,
    dados: Object.fromEntries(f.pendentes.filter((k) => k in f.dados).map((k) => [k, f.dados[k]])),
    relogios: Object.fromEntries(f.pendentes.map((k) => [k, f.relogios[k]])),
  });

  // Primeira subida: relógios 0, 1 e 2 perdem com qualquer edição real; entre si, feito > preenchido > vazio.
  function fichaInicial(lista, id, registo) {
    const f = fichaNova(lista, id);
    f.dados = separar(lista, registo);
    for (const [k, v] of Object.entries(f.dados)) f.relogios[k] = v && v.feito === true ? 2 : vazio(v) ? 0 : 1;
    if (f.dados.feito === true) f.relogios.feito = f.relogios.feitoEm = 2;
    else if ("feito" in f.dados) f.relogios.feito = f.relogios.feitoEm = 1;
    f.relogios[APAGADO] = 1;
    f.pendentes = Object.keys(f.relogios);
    return f;
  }

  return { LISTAS, GERAIS, APAGADO, sincroniza, chaveDe, igual, separar, montar, mudados, fichaNova, escrever, apagar, juntar, paraEnviar, fichaInicial };
})();
if (typeof module !== "undefined") module.exports = Fusao;
