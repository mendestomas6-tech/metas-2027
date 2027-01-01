/* Ecrã Gráficos. Recebe os dados e desenha; não guarda nada. */
const Graficos = (function () {
  "use strict";
  const L = Logica;
  const { el, svg, corDaMeta } = Elementos;
  const pct = (f) => L.percentagem(f) + "%";

  /* ---------- Caixa que aparece ao tocar num gráfico ---------- */

  function mostrarDica(x, y, titulo, linhas) {
    const d = document.getElementById("dica");
    d.replaceChildren(el("strong", {}, titulo), ...linhas.map((t) => el("div", {}, t)));
    d.hidden = false;
    const c = d.getBoundingClientRect();
    d.style.left = Math.max(8, Math.min(x - c.width / 2, window.innerWidth - c.width - 8)) + "px";
    d.style.top = (y - c.height - 14 < 8 ? y + 18 : y - c.height - 14) + "px";
  }
  const esconderDica = () => { document.getElementById("dica").hidden = true; };

  // A parte tocada cresce e as outras do mesmo gráfico esbatem-se.
  let tocado = null;
  function destacar(no) {
    if (no === tocado) return;
    if (tocado) { tocado.classList.remove("tocado"); tocado.parentNode && tocado.parentNode.classList.remove("com-toque"); }
    tocado = no;
    if (no) { no.classList.add("tocado"); no.parentNode.classList.add("com-toque"); }
  }

  function comDica(no, titulo, linhas) {
    const mostrar = (e) => { mostrarDica(e.clientX, e.clientY, titulo, linhas); destacar(no); };
    no.addEventListener("pointermove", mostrar);
    no.addEventListener("pointerdown", mostrar);
    no.addEventListener("pointerleave", () => { esconderDica(); destacar(null); });
    return no;
  }
  window.addEventListener("scroll", esconderDica, { passive: true });

  /* ---------- Peças comuns ---------- */

  // Título pequeno, o número que interessa em grande, uma frase curta e o desenho.
  function cartao({ titulo, valor, minutos, unidade, etiqueta, nota }, desenho, cabecas, linhas) {
    const c = el("section", { classe: "widget grafico" },
      el("div", { classe: "w-topo" }, el("h2", {}, titulo), etiqueta && el("span", { classe: "estado " + etiqueta[1] }, etiqueta[0])),
      valor !== undefined && el("strong", { classe: "valor-grande", "data-valor": minutos === undefined ? valor : minutos, "data-unidade": minutos === undefined ? null : "min" }, String(valor), unidade && el("small", {}, unidade)),
      nota && el("p", {}, nota), desenho,
      cabecas && el("details", {}, el("summary", {}, "Ver em tabela"),
        el("table", {}, el("thead", {}, el("tr", {}, cabecas.map((c) => el("th", { scope: "col" }, c)))),
          el("tbody", {}, linhas.map(([nome, ...resto]) =>
            el("tr", {}, el("th", { scope: "row" }, nome), resto.map((v) => el("td", {}, v))))))));
    if (vigia) { c.classList.add("por-ver"); vigia.observe(c); }
    return c;
  }

  // Cada gráfico anima quando entra no ecrã e pára quando sai, para não gastar bateria.
  const vigia = "IntersectionObserver" in window && new IntersectionObserver((lista) => {
    for (const { target, isIntersecting, intersectionRatio } of lista) {
      if (!isIntersecting) target.classList.add("por-ver");
      else if (intersectionRatio >= 0.25 && target.classList.contains("por-ver")) {
        target.classList.remove("por-ver");
        contar(target.querySelector(".valor-grande"));
      }
    }
  }, { threshold: [0, 0.25] });

  // O número grande sobe de zero até ao valor.
  const parado = matchMedia("(prefers-reduced-motion: reduce)");
  function contar(no) {
    const texto = no && no.firstChild, escrito = no && no.dataset.valor, fim = no && Number(escrito.replace(",", "."));
    if (!fim || parado.matches) return;
    const inicio = performance.now();
    const passo = (agora) => {
      const t = Math.max(0, Math.min(1, (agora - inicio) / 900));
      texto.data = no.dataset.unidade === "min" ? L.formatarMinutos(Math.round(fim * (1 - (1 - t) ** 3))) : t === 1 ? escrito : escrito.includes(",") ? (fim * (1 - (1 - t) ** 3)).toFixed(1).replace(".", ",") : String(Math.round(fim * (1 - (1 - t) ** 3)));
      if (t < 1 && no.isConnected) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }

  // Coluna com o topo redondo.
  const coluna = (x, y, largura, altura, raio) => {
    const r = Math.min(raio, altura, largura / 2);
    return `M${x} ${y + altura}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + largura - r}Q${x + largura} ${y} ${x + largura} ${y + r}V${y + altura}Z`;
  };

  const legenda = (entradas) => el("ul", { classe: "legenda" }, entradas.map(([nome, cor, traco]) => {
    const marca = el("i", { classe: traco ? "traco" : "" });
    marca.style.background = cor;
    return el("li", {}, marca, nome);
  }));

  /* ---------- Os gráficos ---------- */

  function progressoPorMeta(d, hoje) {
    const linhas = L.ordenarMetas(d.metas, d.itens, hoje).map((m) => {
      const itens = d.itens.filter((i) => i.metaId === m.id), contas = L.contas(d).filter((i) => i.metaId === m.id);
      return { m, p: L.percentagem(L.progressoMeta(contas)), previsto: L.percentagem(L.progressoPrevisto(contas, hoje)), feitos: itens.filter((i) => i.feito).length, total: itens.length, proximo: L.proximaAccao(itens, hoje) };
    });
    const emDia = linhas.filter(({ m }) => !d.itens.some((i) => i.metaId === m.id && L.estaAtrasado(i, hoje))).length;
    return cartao({ titulo: "Metas em dia", valor: emDia, unidade: ` de ${linhas.length}`, nota: linhas.some((l) => l.previsto > 0) ? "O traço marca onde devias estar hoje." : null },
      el("div", {}, linhas.map(({ m, p, previsto, feitos, total, proximo }) => {
        const cheio = el("span"), marca = el("i");
        cheio.style.width = p + "%";
        marca.style.left = previsto + "%";
        return comDica(el("div", { classe: "barra-meta " + corDaMeta(m) }, el("span", { classe: "nome" }, m.nome.replace(/\s*\(.+\)$/, ""), proximo && el("small", { classe: L.estaAtrasado(proximo, hoje) ? "atraso" : "" }, L.estaAtrasado(proximo, hoje) ? "em atraso" : "até " + L.formatarData(proximo.prazo))),
          el("div", { classe: "calibre" }, el("div", { classe: "barra" }, cheio), previsto > 0 && marca), el("strong", {}, p + "%")),
        m.nome, [`Feito: ${p}%`, `Previsto: ${previsto}%`, `${feitos} de ${total} itens`]);
      })),
      ["Meta", "Feito", "Previsto"], linhas.map(({ m, p, previsto }) => [m.nome, p + "%", previsto + "%"]));
  }

  function evolucaoDoAno(d, hoje, largura) {
    const { inicio, fim } = d.definicoes;
    const pontos = L.evolucao(d.metas, L.contas(d), inicio, fim, hoje);
    const reais = pontos.filter((p) => p.real !== null);
    const esq = 4, topo = 14, alto = 170, larg = largura - esq - 10;
    const dias = L.diasEntre(inicio, fim);
    const x = (data) => esq + L.diasEntre(inicio, data) / dias * larg;
    const y = (v) => topo + (1 - v) * alto;
    const caminho = (lista, k) => lista.map((p, i) => `${i ? "L" : "M"}${x(p.data).toFixed(1)} ${y(p[k]).toFixed(1)}`).join("");
    const ultimo = reais[reais.length - 1];
    // Os marcos aparecem na linha do previsto, com a cor da meta. Cheios quando estão feitos.
    const marcos = d.itens.filter((i) => i.tipo === "marco" && i.prazo >= inicio && i.prazo <= fim).map((i) =>
      ({ i, meta: d.metas.find((m) => m.id === i.metaId), planeado: L.progressoGlobal(d.metas, L.contas(d).map((o) => ({ metaId: o.metaId, pontos: o.pontos, feito: o.prazo <= i.prazo }))) }));
    const guia = svg("line", { y1: topo, y2: topo + alto, stroke: "var(--contorno)", visibility: "hidden" });

    const s = svg("svg", { width: largura, height: topo + alto + 26, role: "img",
      "aria-label": "Progresso previsto e real ao longo do ano. Os valores estão na tabela." },
      svg("defs", {}, svg("linearGradient", { id: "area-ano", x1: 0, y1: 0, x2: 0, y2: 1 },
        svg("stop", { offset: 0, "stop-color": "var(--c1)", "stop-opacity": 0.32 }), svg("stop", { offset: 1, "stop-color": "var(--c1)", "stop-opacity": 0 }))),
      [0, 0.5, 1].map((v) => [
        svg("line", { x1: esq, x2: esq + larg, y1: y(v), y2: y(v), class: "grade" }),
        v > 0 && svg("text", { x: esq + larg, y: y(v) - 5, "text-anchor": "end" }, v * 100 + "%")]).flat(),
      [0, 3, 6, 9].map((n) => svg("text", { x: x(`2027-${String(n + 1).padStart(2, "0")}-01`), y: topo + alto + 20 }, L.MESES[n])),
      svg("text", { x: esq + larg, y: topo + alto + 20, "text-anchor": "end" }, "Dez"),
      svg("path", { d: caminho(pontos, "planeado"), fill: "none", stroke: "var(--contorno)", "stroke-width": 1.8, "stroke-linejoin": "round", "stroke-linecap": "round", "stroke-dasharray": "1 5", class: "corre" }),
      ultimo && svg("path", { d: `${caminho(reais, "real")}L${x(ultimo.data)} ${y(0)}L${x(reais[0].data)} ${y(0)}Z`, fill: "url(#area-ano)", class: "area" }),
      ultimo && svg("path", { d: caminho(reais, "real"), fill: "none", stroke: "var(--c1)", "stroke-width": 3.2, "stroke-linejoin": "round", "stroke-linecap": "round", pathLength: 1, class: "linha-real" }),
      ultimo && reais.length > 1 && svg("path", { d: caminho(reais, "real"), pathLength: 1, class: "brilho" }),
      marcos.map(({ i, meta, planeado }) => svg("circle", { cx: x(i.prazo), cy: y(planeado), r: 4.5, stroke: "var(--cor)", "stroke-width": 2.4, fill: i.feito ? "var(--cor)" : "var(--w-cartao)", class: corDaMeta(meta) })),
      guia,
      ultimo && svg("circle", { cx: x(ultimo.data), cy: y(ultimo.real), r: 6, class: "onda" }),
      ultimo && svg("circle", { cx: x(ultimo.data), cy: y(ultimo.real), r: 6, fill: "var(--folha)", stroke: "var(--c1)", "stroke-width": 3.2, class: "ponto" }));

    const seguir = (e) => {
      const r = s.getBoundingClientRect();
      const px = e.clientX - r.left;
      const p = pontos.reduce((a, b) => (Math.abs(x(b.data) - px) < Math.abs(x(a.data) - px) ? b : a));
      guia.setAttribute("x1", x(p.data)); guia.setAttribute("x2", x(p.data)); guia.setAttribute("visibility", "visible");
      mostrarDica(r.left + x(p.data), r.top + y(Math.max(p.planeado, p.real || 0)), L.formatarData(p.data),
        [p.real === null ? null : `Real: ${pct(p.real)}`, `Previsto: ${pct(p.planeado)}`, ...marcos.filter(({ i }) => Math.abs(L.diasEntre(i.prazo, p.data)) <= 3).map(({ i }) => i.texto)].filter(Boolean));
    };
    s.addEventListener("pointermove", seguir);
    s.addEventListener("pointerdown", seguir);
    s.addEventListener("pointerleave", () => { guia.setAttribute("visibility", "hidden"); esconderDica(); });

    const fins = L.MESES.map((nome, n) => [nome, L.fimDoMes(`2027-${String(n + 1).padStart(2, "0")}-01`)]);
    const ate = (data) => pontos.filter((p) => p.data <= data).pop();
    const real = L.progressoGlobal(d.metas, L.contas(d)), previsto = L.previstoGlobal(d.metas, L.contas(d), hoje);
    const diferenca = Math.round((real - previsto) * 100), mes = Organizar.objectivoDoMes(d, hoje);
    const distancia = Math.abs(diferenca) === 1 ? "1 ponto" : `${Math.abs(diferenca)} pontos`;
    return cartao({ titulo: "O meu ano", valor: L.umaCasa(real), unidade: "%", nota: previsto > 0 ? `Previsto para hoje: ${L.umaCasa(previsto)}%` : `Objectivo para o fim de ${mes.nome}: ${mes.alvo}%`,
      etiqueta: !ultimo ? null : diferenca > 0 ? [`${distancia} à frente`, "concluida"] : diferenca < 0 ? [`${distancia} atrás`, "atrasada"] : ["Em dia", "curso"] },
      el("div", {}, s, legenda([["Feito", "var(--c1)", true], ["Previsto", "var(--contorno)", true], ["Marco", "var(--suave)"]])),
      ["Até ao fim de", "Real", "Previsto"], fins.map(([nome, data]) => {
        const p = ate(data);
        return [nome, data.slice(0, 7) > hoje.slice(0, 7) || p.real === null && !ultimo ? "" : pct((p.real === null ? ultimo : p).real), pct(p.planeado)];
      }));
  }

  function cargaPorMes(d, hoje, largura) {
    const meses = L.itensPorMes(d.itens, 2027, hoje);
    const partes = [["feitos", "Feitos", "var(--w-verde)"], ["porFazer", "Por fazer", "var(--azul-claro)"], ["atrasados", "Atrasados", "var(--ambar)"]];
    const total = (m) => m.feitos + m.porFazer + m.atrasados;
    const maximo = Math.max(1, ...meses.map(total));
    const topo = 20, alto = 140, passo = largura / 12, larg = Math.min(26, passo - 7);
    const s = svg("svg", { width: largura, height: topo + alto + 24, role: "img", "aria-label": "Itens com prazo em cada mês. Os valores estão na tabela." },
      meses.map((m, n) => {
        const cx = passo * n + passo / 2;
        let base = topo + alto;
        const visiveis = partes.filter(([k]) => m[k] > 0);
        const g = svg("g", { class: "coluna", style: `--n:${n}` },
          svg("rect", { x: passo * n, y: 0, width: passo, height: topo + alto + 24, fill: "transparent" }),
          visiveis.map(([k, , cor], i) => {
            const h = m[k] / maximo * alto;
            base -= h;
            const a = Math.max(1, h - (i ? 2 : 0));
            return svg("path", { fill: cor, d: i === visiveis.length - 1 ? coluna(cx - larg / 2, base, larg, a, 7) : `M${cx - larg / 2} ${base}h${larg}v${a}h${-larg}Z` });
          }),
          total(m) > 0 && svg("text", { x: cx, y: base - 6, "text-anchor": "middle", class: "valor" }, total(m)),
          svg("text", { x: cx, y: topo + alto + 18, "text-anchor": "middle" }, largura < 400 ? m.nome[0] : m.nome));
        return comDica(g, m.nome, partes.map(([k, nome]) => `${nome}: ${m[k]}`));
      }),
      svg("line", { x1: 0, x2: largura, y1: topo + alto, y2: topo + alto, class: "grade" }));
    const porFazer = meses.reduce((t, m) => t + m.porFazer + m.atrasados, 0);
    return cartao({ titulo: "Prazos por mês", valor: porFazer, unidade: " por fazer" },
      el("div", {}, s, legenda(partes.map(([, nome, cor]) => [nome, cor]))),
      ["Mês", "Feitos", "Por fazer", "Atrasados"], meses.map((m) => [m.nome, m.feitos, m.porFazer, m.atrasados]));
  }

  function diasComProgresso(d, hoje, largura) {
    const data = hoje < d.definicoes.inicio ? d.definicoes.inicio : hoje;
    const { inicio, fim, dias } = L.diasActivos(L.movimento(d), data);
    const diaSemana = (x) => (new Date(x + "T00:00:00Z").getUTCDay() + 6) % 7;
    const desvio = diaSemana(inicio);
    const colunas = Math.ceil((dias.length + desvio) / 7);
    const esq = 34, passo = Math.min(30, (largura - esq) / colunas), lado = passo - 4, topo = 20;
    const nivel = (n) => (n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : 3);
    const activos = dias.filter((x) => x.total > 0).length;
    const s = svg("svg", { width: largura, height: topo + passo * 7, role: "img",
      "aria-label": `${activos} dias com confirmações entre ${L.formatarData(inicio)} e ${L.formatarData(fim)}` },
      [["Seg", 0], ["Qua", 2], ["Sex", 4], ["Dom", 6]].map(([nome, n]) => svg("text", { x: 0, y: topo + passo * n + lado / 2 + 4 }, nome)),
      dias.map((x, i) => {
        const pos = i + desvio, cx = esq + Math.floor(pos / 7) * passo, cy = topo + (pos % 7) * passo;
        const hojeAqui = x.data === hoje;
        return [
          x.data.endsWith("-01") && svg("text", { x: cx, y: 12 }, L.MESES[Number(x.data.slice(5, 7)) - 1]),
          comDica(svg("rect", { x: cx, y: cy, width: lado, height: lado, rx: Math.min(6, lado / 3), fill: `var(--calor-${nivel(x.total)})`,
            stroke: hojeAqui ? "var(--tinta)" : null, "stroke-width": hojeAqui ? 2 : null, class: hojeAqui ? "dia respira" : "dia", style: `--n:${Math.floor(pos / 7)}` }),
          L.formatarData(x.data), [x.total === 1 ? "1 confirmação" : `${x.total} confirmações`])];
      }).flat());
    const porMes = [0, 1, 2].map((n) => {
      const mes = dias.filter((x) => Number(x.data.slice(5, 7)) === Number(inicio.slice(5, 7)) + n);
      return [L.MESES[Number(mes[0].data.slice(5, 7)) - 1], mes.filter((x) => x.total).length, mes.reduce((t, x) => t + x.total, 0)];
    });
    return cartao({ titulo: "Dias activos", valor: activos, unidade: activos === 1 ? " dia neste trimestre" : " dias neste trimestre" },
    el("div", {}, s, legenda([["Nada", "var(--calor-0)"], ["1", "var(--calor-1)"], ["2 a 3", "var(--calor-2)"], ["4 ou mais", "var(--calor-3)"]])),
    ["Mês", "Dias activos", "Confirmações"], porMes);
  }

  // Colunas de oito semanas, com o limite semanal marcado.
  function tempoSemanal(d, hoje, largura) {
    const data = hoje < d.definicoes.inicio ? d.definicoes.inicio : hoje;
    // Nas primeiras oito semanas mostra-as desde o princípio, para não haver semanas de antes do plano.
    const oitava = L.somarDias(d.definicoes.inicio, 49);
    const semanas = L.tempoPorSemana(d.tempos, data < oitava ? oitava : data, 8);
    const diaMes = (x) => `${Number(x.slice(8))} ${L.MESES[Number(x.slice(5, 7)) - 1]}`;
    const limite = d.definicoes.limiteSemanal;
    const passadas = semanas.filter((x) => x.ate >= d.definicoes.inicio && x.de <= data);
    const media = Math.round(passadas.reduce((t, x) => t + x.minutos, 0) / passadas.length);
    const maximo = Math.max(limite * 1.15, ...semanas.map((x) => x.minutos));
    const topo = 22, alto = 130, passo = largura / 8, larg = Math.min(30, passo - 10);
    const y = (m) => topo + (1 - m / maximo) * alto;
    const s = svg("svg", { width: largura, height: topo + alto + 24, role: "img", "aria-label": "Tempo em cada uma de oito semanas. Os valores estão na tabela." },
      semanas.map(({ de, ate, minutos }, n) => {
        const cx = passo * n + passo / 2, actual = de <= data && data <= ate, h = topo + alto - y(minutos);
        return comDica(svg("g", { class: "coluna", style: `--n:${n}` },
          svg("rect", { x: passo * n, y: 0, width: passo, height: topo + alto + 24, fill: "transparent" }),
          svg("path", { d: coluna(cx - larg / 2, topo, larg, alto, 9), fill: "var(--w-cinza)", class: "fundo" }),
          minutos > 0 && svg("path", { d: coluna(cx - larg / 2, y(minutos), larg, h, 9), fill: "var(--w-coral)", opacity: actual ? 1 : 0.5, class: actual ? "respira" : null }),
          minutos > 0 && actual && svg("text", { x: cx, y: Math.max(12, y(minutos) - 6), "text-anchor": "middle", class: "valor" }, L.formatarMinutos(minutos)),
          n % 2 === 1 && svg("text", { x: cx, y: topo + alto + 18, "text-anchor": "middle" }, diaMes(de))),
        `${L.formatarData(de)} a ${L.formatarData(ate)}`, [L.formatarMinutos(minutos)]);
      }),
      svg("line", { x1: 0, x2: largura, y1: y(limite), y2: y(limite), stroke: "var(--tinta)", "stroke-width": 1.4, "stroke-dasharray": "4 4", opacity: 0.55, class: "corre" }),
      svg("text", { x: 0, y: y(limite) - 6 }, `Limite ${L.formatarMinutos(limite)}`));
    return cartao({ titulo: "Tempo por semana", valor: L.formatarMinutos(media), minutos: media, unidade: " em média" }, el("div", {}, s),
      ["Semana de", "Tempo"], semanas.map((x) => [L.formatarData(x.de), L.formatarMinutos(x.minutos)]));
  }

  // Roda com a parte de cada meta no tempo total.
  function tempoPorMeta(d) {
    const soma = L.minutosPorMeta(d.tempos);
    const metas = d.metas.filter((m) => soma[m.id]).sort((a, b) => soma[b.id] - soma[a.id]);
    const total = metas.reduce((t, m) => t + soma[m.id], 0);
    const r = 56, volta = 2 * Math.PI * r, folga = metas.length > 1 ? 3 : 0;
    let feito = 0;
    const centro = svg("text", { x: 70, y: 73, "text-anchor": "middle", class: "total" }, L.formatarMinutos(total));
    const baixo = svg("text", { x: 70, y: 90, "text-anchor": "middle" }, "no total");
    let escolhida = null;
    const escolher = (m, n) => {
      escolhida = escolhida === m.id ? null : m.id;
      centro.textContent = L.formatarMinutos(escolhida ? soma[m.id] : total);
      baixo.textContent = escolhida ? `${Math.round(soma[m.id] / total * 100)}%` : "no total";
      roda.classList.toggle("com-escolha", !!escolhida);
      [...roda.querySelectorAll("circle")].forEach((c, i) => c.classList.toggle("escolhida", !!escolhida && i === n));
      [...lista.children].forEach((c, i) => c.classList.toggle("apagada", !!escolhida && i !== n));
    };
    const roda = svg("svg", { viewBox: "0 0 140 140", class: "roda", role: "img", "aria-label": metas.map((m) => `${m.nome} ${L.formatarMinutos(soma[m.id])}`).join(", ") },
      metas.map((m, n) => {
        const parte = soma[m.id] / total * volta;
        const arco = svg("circle", { cx: 70, cy: 70, r, fill: "none", stroke: "var(--cor)", "stroke-width": 20, class: corDaMeta(m),
          "stroke-dasharray": `${Math.max(1, parte - folga)} ${volta}`, "stroke-dashoffset": -feito, transform: "rotate(-90 70 70)", style: `--n:${n}`, onclick: () => escolher(m, n) });
        feito += parte;
        return arco;
      }), centro, baixo);
    const lista = el("ul", { classe: "legenda" }, metas.map((m, n) =>
      el("li", { classe: corDaMeta(m) }, el("button", { type: "button", onclick: () => escolher(m, n) }, el("i"), el("span", {}, m.nome), el("b", {}, L.formatarMinutos(soma[m.id]))))));
    return cartao({ titulo: "Tempo por meta" },
      el("div", { classe: "com-roda" }, roda, lista));
  }

  function pesoDasMetas(d) {
    const metas = d.metas.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    const total = metas.reduce((s, m) => s + m.peso, 0);
    const parte = (m) => Math.round(m.peso / total * 100);
    return cartao({ titulo: "Quanto vale cada meta" },
      el("div", {},
        el("div", { classe: "partes", role: "img", "aria-label": metas.map((m) => `${m.nome} ${parte(m)}%`).join(", ") }, metas.map((m) => {
          const n = el("div", { classe: corDaMeta(m) }, parte(m) >= 10 ? parte(m) + "%" : "");
          n.style.flex = `${m.peso} 1 0`;
          return comDica(n, m.nome, [`${parte(m)}% do ano`]);
        })),
        el("ul", { classe: "legenda" }, metas.map((m) => el("li", { classe: corDaMeta(m) }, el("i"), m.nome)))),
      ["Meta", "Peso"], metas.map((m) => [m.nome, parte(m) + "%"]));
  }

  function painel(d, hoje, largura) {
    const temTempo = d.tempos.length > 0, temFeitos = d.itens.some((i) => i.feito);
    const falta = !temTempo && !temFeitos ? "O tempo e os dias activos aparecem aqui assim que começares."
      : !temTempo ? "O tempo aparece aqui depois da primeira sessão." : !temFeitos ? "Os dias activos aparecem aqui quando concluíres a primeira tarefa." : null;
    return [
      evolucaoDoAno(d, hoje, largura),
      progressoPorMeta(d, hoje),
      // Sem registos, estes gráficos só mostravam zeros.
      ...(temTempo ? [tempoSemanal(d, hoje, largura), tempoPorMeta(d)] : []),
      temFeitos && diasComProgresso(d, hoje, largura),
      cargaPorMes(d, hoje, largura),
      pesoDasMetas(d),
      falta && el("p", { classe: "nota ao-centro por-vir" }, falta),
    ].filter(Boolean);
  }

  return { painel, esconderDica };
})();
