/* Peças usadas em todos os ecrãs: elementos, ícones e anéis de progresso. */
const Elementos = (function () {
  "use strict";

  // O texto entra sempre como texto, nunca como HTML.
  function el(marca, props, ...filhos) {
    const n = document.createElement(marca);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k === "classe") n.className = v;
      else if (k === "valor") n.value = v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
    return n;
  }

  function svg(marca, props, ...filhos) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", marca);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    n.append(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
    return n;
  }

  const TRACOS = {
    hoje: "M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4M9.5 15l2 2 3.5-4",
    metas: "M6 21V4M6 5c4-2 7 2 12 0v9c-5 2-8-2-12 0",
    mes: "M7 4h12v16H7zM7 8H5M7 12H5M7 16H5M10.5 9H16M10.5 12.5H16M10.5 16H14",
    graficos: "M4 20h16M7 20v-6M12 20V5M17 20v-9",
    alerta: "M12 4.5 20.5 19h-17zM12 10v4M12 16.6v.1",
    sino: "M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500h4",
    certo: "M5.5 12.5l4 4 9-9.5",
    definicoes: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4M9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
    voltar: "M14.5 5.5 8 12l6.5 6.5",
    editar: "M5 19l1-4L16.5 4.5l3 3L9 18zM14.5 6.5l3 3",
    pessoa: "M12 12.200a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.500 20c.6-3.700 3.500-5.500 7.500-5.500s6.900 1.800 7.500 5.500",
    sol: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1.100 1.100M17.300 17.300l1.100 1.100M18.400 5.600l-1.100 1.100M6.700 17.300l-1.100 1.100",
    lua: "M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z",
    exportar: "M12 15V4M8 8l4-4 4 4M5 13v6.500h14V13",
    importar: "M12 4v11M8 11l4 4 4-4M5 13v6.500h14V13",
    limpar: "M19 12a7 7 0 1 1-2.200-5.100M19 4v4h-4",
    lixo: "M5 7h14M9.500 7V4.500h5V7M7 7l.8 12.500h8.400L17 7M10.500 10.500v5.500M13.500 10.500v5.500",
    diapositivo: "M3.500 4.500h17M5 4.500v10.500h14V4.500M12 15v2.500M8.500 20.500 12 17.500l3.500 3M9 12V9.500M12 12V7.500M15 12v-3",
    aparelho: "M8 3.500h8a1.500 1.500 0 0 1 1.500 1.500v14a1.500 1.500 0 0 1-1.500 1.500H8A1.500 1.500 0 0 1 6.500 19V5A1.500 1.500 0 0 1 8 3.500M11 17.700h2",
    microfone: "M12 3.500a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3M9 21h6",
    colar: "M9 5H6v15h12V5h-3M9 3.500h6v3.500H9zM9 12h6M9 15.500h4",
    enviar: "M20 4 3.500 10.500l6.500 3 3 6.500zM10 13.500 20 4",
    fechar: "M7 7l10 10M17 7 7 17",
    comecar: "M8 5.500v13L18.500 12Z",
    pausa: "M9 6v12M15 6v12",
    mais: "M12 5v14M5 12h14",
    // Símbolos das metas
    livro: "M12 7c-2-1.6-4.6-2-8-2v13c3.4 0 6 .5 8 2 2-1.5 4.6-2 8-2V5c-3.4 0-6 .4-8 2zM12 7v13",
    curso: "M2.5 9.5 12 5l9.5 4.500L12 14zM6.5 11.800V16c1.5 1.5 3.3 2.2 5.5 2.200s4-.7 5.5-2.200v-4.200M21.5 9.500V15",
    conversa: "M4 5.500h16v11h-8.500L7 20v-3.500H4zM8 9.500h8M8 12.700h5",
    pasta: "M3.5 8h17v11h-17zM9 8V5.500h6V8M3.5 13h17M12 12v2.2",
    moeda: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M14.8 9.300c-.6-.9-1.6-1.3-2.8-1.3-1.6 0-2.7.8-2.7 2 0 2.9 5.6 1.2 5.6 4 0 1.2-1.2 2-2.9 2-1.3 0-2.4-.5-3-1.400M12 6.500V8M12 16v1.5",
    coracao: "M12 19.500C5.5 15 4 12 4 9.3 4 7 5.7 5.4 7.9 5.400c1.7 0 3.2.9 4.1 2.5.9-1.6 2.4-2.5 4.1-2.5 2.2 0 3.9 1.6 3.9 3.9 0 2.7-1.5 5.7-8 10.200z",
    nota: "M9 17.500V5.500l10-2v12M9 17.500a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M19 15.500a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
    folha: "M5 19C4 10 9 5 20 4.5 20.5 15 15 19.5 7.5 17M5 19.500c2-4.5 5-7.5 9-9.5",
    estrela: "M12 4l2.4 5.2 5.6.7-4.1 3.9 1 5.700L12 16.700l-4.9 2.8 1-5.700L4 9.900l5.6-.7z",
    pessoas: "M9 11a3.2 3.2 0 1 0 0-6.400A3.2 3.2 0 0 0 9 11M3 19c.3-3.5 2.6-5.5 6-5.500s5.7 2 6 5.500M16 5a3 3 0 0 1 0 5.800M17.5 13.800c2 .7 3.2 2.5 3.5 5.2",
    nuvem: "M7.500 18.500a4 4 0 0 1-.600-7.950 5.600 5.600 0 0 1 10.800-.900 4.450 4.450 0 0 1-.200 8.850z",
    relogio: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 7.500V12l3 2",
  };
  const icone = (nome) =>
    svg("svg", { viewBox: "0 0 24 24", class: "icone", "aria-hidden": "true" }, svg("path", { d: TRACOS[nome] }));

  // Cada meta fica sempre com a mesma cor, seja qual for a posição na lista.
  const corDaMeta = (meta) => "cor-" + (meta.ordem >= 1 && meta.ordem <= 9 ? meta.ordem : 0);

  // O símbolo vem das palavras do nome; se nenhuma servir, vem da área.
  const PALAVRAS = [
    [/ingl[eê]s|idioma|l[ií]ngua|franc[eê]s/i, "conversa"],
    [/gradua|curso|universidade|mestrado/i, "curso"],
    [/emprego|trabalho|carreira/i, "pasta"],
    [/renda|dinheiro|poupa|neg[oó]cio/i, "moeda"],
    [/defend|tese|livro|escrever|\bler\b/i, "livro"],
    [/guitarra|m[uú]sica|piano/i, "nota"],
    [/horta|jardim|planta/i, "folha"],
    [/corr|gin[aá]sio|sa[uú]de|treino/i, "coracao"],
  ];
  const DA_AREA = { pessoal: "estrela", trabalho: "pasta", saude: "coracao", relacionamentos: "pessoas", financas: "moeda", sonhos: "estrela" };
  function simboloDaMeta(meta) {
    const achado = PALAVRAS.find(([padrao]) => padrao.test(meta.nome));
    return achado ? achado[1] : DA_AREA[meta.area] || "estrela";
  }

  /* Anéis concêntricos. Cada um parte do valor que tinha da última vez,
     para se ver a encher. */
  const ultimos = new Map();
  function aneis(lista, { tamanho, grossura, intervalo = 3, nome }) {
    const meio = tamanho / 2;
    const desenho = svg("svg", { viewBox: `0 0 ${tamanho} ${tamanho}`, class: "aneis", ...(nome ? { role: "img", "aria-label": nome } : { "aria-hidden": "true" }) });
    lista.forEach(({ chave, fraccao, cor }, n) => {
      const r = meio - grossura / 2 - n * (grossura + intervalo);
      const volta = 2 * Math.PI * r;
      const alvo = Math.max(0, Math.min(1, fraccao));
      const antes = ultimos.get(chave) || 0;
      ultimos.set(chave, alvo);
      const arco = svg("circle", { cx: meio, cy: meio, r, fill: "none", stroke: cor, "stroke-width": grossura,
        "stroke-linecap": "round", transform: `rotate(-90 ${meio} ${meio})`, class: "arco" });
      const encher = (f) => {
        arco.style.strokeDasharray = `${volta * f} ${volta}`;
        arco.style.opacity = f > 0 ? 1 : 0;
      };
      encher(antes);
      if (antes !== alvo) requestAnimationFrame(() => requestAnimationFrame(() => encher(alvo)));
      desenho.append(svg("circle", { cx: meio, cy: meio, r, fill: "none", stroke: cor, "stroke-width": grossura, class: "calha" }), arco);
    });
    return desenho;
  }

  return { el, svg, icone, aneis, corDaMeta, simboloDaMeta };
})();
