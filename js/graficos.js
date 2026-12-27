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

  function comDica(no, titulo, linhas) {
    no.addEventListener("pointermove", (e) => mostrarDica(e.clientX, e.clientY, titulo, linhas));
    no.addEventListener("pointerdown", (e) => mostrarDica(e.clientX, e.clientY, titulo, linhas));
    no.addEventListener("pointerleave", esconderDica);
    return no;
  }
  window.addEventListener("scroll", esconderDica, { passive: true });

  /* ---------- Peças comuns ---------- */

  function cartao(titulo, explicacao, desenho, cabecas, linhas) {
    return el("section", { classe: "widget grafico" }, el("h2", {}, titulo), el("p", {}, explicacao), desenho,
      cabecas && el("details", {}, el("summary", {}, "Ver em tabela"),
        el("table", {}, el("thead", {}, el("tr", {}, cabecas.map((c) => el("th", { scope: "col" }, c)))),
          el("tbody", {}, linhas.map(([nome, ...resto]) =>
            el("tr", {}, el("th", { scope: "row" }, nome), resto.map((v) => el("td", {}, v))))))));
  }

  const legenda = (entradas) => el("ul", { classe: "legenda" }, entradas.map(([nome, cor, traco]) => {
    const marca = el("i", { classe: traco ? "traco" : "" });
    marca.style.background = cor;
    return el("li", {}, marca, nome);
  }));

  /* ---------- Os gráficos ---------- */

  function progressoPorMeta(d) {
    const linhas = L.ordenarMetas(d.metas, d.itens).map((m) => {
      const itens = d.itens.filter((i) => i.metaId === m.id);
      return { m, p: L.percentagem(L.progressoMeta(itens)), feitos: itens.filter((i) => i.feito).length, total: itens.length };
    });
    return cartao("Progresso por meta", "Quanto já fizeste de cada meta.",
      el("div", {}, linhas.map(({ m, p, feitos, total }) => {
        const cheio = el("span");
        cheio.style.width = p + "%";
        return comDica(el("div", { classe: "barra-meta " + corDaMeta(m) }, el("span", { classe: "nome" }, m.nome),
          el("div", { classe: "barra" }, cheio), el("strong", {}, p + "%")), m.nome, [`${feitos} de ${total} itens feitos`]);
      })),
      ["Meta", "Feitos", "Progresso"], linhas.map(({ m, p, feitos, total }) => [m.nome, `${feitos} de ${total}`, p + "%"]));
  }

  function evolucaoDoAno(d, hoje, largura) {
    const { inicio, fim } = d.definicoes;
    const pontos = L.evolucao(d.metas, d.itens, inicio, fim, hoje);
    const reais = pontos.filter((p) => p.real !== null);
    const esq = 42, topo = 10, alto = 170, larg = largura - esq - 14;
    const dias = L.diasEntre(inicio, fim);
    const x = (data) => esq + L.diasEntre(inicio, data) / dias * larg;
    const y = (v) => topo + (1 - v) * alto;
    const caminho = (lista, k) => lista.map((p, i) => `${i ? "L" : "M"}${x(p.data).toFixed(1)} ${y(p[k]).toFixed(1)}`).join("");
    const ultimo = reais[reais.length - 1];
    const guia = svg("line", { y1: topo, y2: topo + alto, stroke: "var(--contorno)", visibility: "hidden" });

    const s = svg("svg", { width: largura, height: topo + alto + 26, role: "img",
      "aria-label": "Progresso planeado e real ao longo do ano. Os valores estão na tabela." },
      [0, 0.5, 1].map((v) => [
        svg("line", { x1: esq, x2: esq + larg, y1: y(v), y2: y(v), class: "grade" }),
        svg("text", { x: esq - 8, y: y(v) + 4, "text-anchor": "end" }, v * 100 + "%")]).flat(),
      [0, 3, 6, 9].map((n) => svg("text", { x: x(`2027-${String(n + 1).padStart(2, "0")}-01`), y: topo + alto + 20 }, L.MESES[n])),
      svg("text", { x: esq + larg, y: topo + alto + 20, "text-anchor": "end" }, "Dez"),
      svg("path", { d: caminho(pontos, "planeado"), fill: "none", stroke: "var(--contorno)", "stroke-width": 2, "stroke-linejoin": "round" }),
      ultimo && svg("path", { d: `${caminho(reais, "real")}L${x(ultimo.data)} ${y(0)}L${x(reais[0].data)} ${y(0)}Z`, fill: "var(--c1)", opacity: 0.12 }),
      ultimo && svg("path", { d: caminho(reais, "real"), fill: "none", stroke: "var(--c1)", "stroke-width": 3, "stroke-linejoin": "round", "stroke-linecap": "round" }),
      guia,
      ultimo && svg("circle", { cx: x(ultimo.data), cy: y(ultimo.real), r: 5, fill: "var(--c1)", stroke: "var(--folha)", "stroke-width": 2 }),
      ultimo && svg("text", { x: x(ultimo.data) + 9, y: y(ultimo.real) + 18, class: "valor" }, pct(ultimo.real)));

    const seguir = (e) => {
      const r = s.getBoundingClientRect();
      const px = e.clientX - r.left;
      const p = pontos.reduce((a, b) => (Math.abs(x(b.data) - px) < Math.abs(x(a.data) - px) ? b : a));
      guia.setAttribute("x1", x(p.data)); guia.setAttribute("x2", x(p.data)); guia.setAttribute("visibility", "visible");
      mostrarDica(r.left + x(p.data), r.top + y(Math.max(p.planeado, p.real || 0)), L.formatarData(p.data),
        [p.real === null ? null : `Real: ${pct(p.real)}`, `Planeado: ${pct(p.planeado)}`].filter(Boolean));
    };
    s.addEventListener("pointermove", seguir);
    s.addEventListener("pointerdown", seguir);
    s.addEventListener("pointerleave", () => { guia.setAttribute("visibility", "hidden"); esconderDica(); });

    const fins = L.MESES.map((nome, n) => [nome, L.fimDoMes(`2027-${String(n + 1).padStart(2, "0")}-01`)]);
    const ate = (data) => pontos.filter((p) => p.data <= data).pop();
    return cartao("O meu ano, semana a semana",
      ultimo ? "Se a linha azul estiver acima da cinzenta, vais adiantado." : `A linha azul começa a ${L.formatarData(inicio)}. A cinzenta é o ritmo dos teus prazos.`,
      el("div", {}, s, legenda([["Real", "var(--c1)", true], ["Planeado", "var(--contorno)", true]])),
      ["Até ao fim de", "Real", "Planeado"], fins.map(([nome, data]) => {
        const p = ate(data);
        return [nome, data.slice(0, 7) > hoje.slice(0, 7) || p.real === null && !ultimo ? "" : pct((p.real === null ? ultimo : p).real), pct(p.planeado)];
      }));
  }

  function cargaPorMes(d, hoje, largura) {
    const meses = L.itensPorMes(d.itens, 2027, hoje);
    const partes = [["feitos", "Feitos", "var(--c1)"], ["porFazer", "Por fazer", "var(--azul-claro)"], ["atrasados", "Atrasados", "var(--critico)"]];
    const total = (m) => m.feitos + m.porFazer + m.atrasados;
    const maximo = Math.max(1, ...meses.map(total));
    const topo = 20, alto = 140, passo = largura / 12, larg = Math.min(24, passo - 6);
    const s = svg("svg", { width: largura, height: topo + alto + 24, role: "img", "aria-label": "Itens com prazo em cada mês. Os valores estão na tabela." },
      meses.map((m, n) => {
        const cx = passo * n + passo / 2;
        let base = topo + alto;
        const visiveis = partes.filter(([k]) => m[k] > 0);
        const g = svg("g", {},
          svg("rect", { x: passo * n, y: 0, width: passo, height: topo + alto + 24, fill: "transparent" }),
          visiveis.map(([k, , cor], i) => {
            const h = m[k] / maximo * alto;
            base -= h;
            const ultima = i === visiveis.length - 1;
            const a = Math.max(1, h - (i ? 2 : 0)), r = ultima ? Math.min(4, a) : 0, x0 = cx - larg / 2;
            return svg("path", { fill: cor, d: `M${x0} ${base + a}V${base + r}Q${x0} ${base} ${x0 + r} ${base}H${x0 + larg - r}Q${x0 + larg} ${base} ${x0 + larg} ${base + r}V${base + a}Z` });
          }),
          total(m) > 0 && svg("text", { x: cx, y: base - 6, "text-anchor": "middle", class: "valor" }, total(m)),
          svg("text", { x: cx, y: topo + alto + 18, "text-anchor": "middle" }, largura < 400 ? m.nome[0] : m.nome));
        return comDica(g, m.nome, partes.map(([k, nome]) => `${nome}: ${m[k]}`));
      }),
      svg("line", { x1: 0, x2: largura, y1: topo + alto, y2: topo + alto, class: "grade" }));
    return cartao("Prazos por mês", "Marcos e actividades com prazo em cada mês.",
      el("div", {}, s, legenda(partes.map(([, nome, cor]) => [nome, cor]))),
      ["Mês", "Feitos", "Por fazer", "Atrasados"], meses.map((m) => [m.nome, m.feitos, m.porFazer, m.atrasados]));
  }

  function diasComProgresso(d, hoje, largura) {
    const data = hoje < d.definicoes.inicio ? d.definicoes.inicio : hoje;
    const { inicio, fim, dias } = L.diasActivos(d.itens, data);
    const diaSemana = (x) => (new Date(x + "T00:00:00Z").getUTCDay() + 6) % 7;
    const desvio = diaSemana(inicio);
    const colunas = Math.ceil((dias.length + desvio) / 7);
    const esq = 34, passo = Math.min(30, (largura - esq) / colunas), lado = passo - 3, topo = 20;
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
          comDica(svg("rect", { x: cx, y: cy, width: lado, height: lado, rx: 4, fill: `var(--calor-${nivel(x.total)})`,
            stroke: hojeAqui ? "var(--tinta)" : null, "stroke-width": hojeAqui ? 2 : null }),
          L.formatarData(x.data), [x.total === 1 ? "1 confirmação" : `${x.total} confirmações`])];
      }).flat());
    const porMes = [0, 1, 2].map((n) => {
      const mes = dias.filter((x) => Number(x.data.slice(5, 7)) === Number(inicio.slice(5, 7)) + n);
      return [L.MESES[Number(mes[0].data.slice(5, 7)) - 1], mes.filter((x) => x.total).length, mes.reduce((t, x) => t + x.total, 0)];
    });
    return cartao("Dias em que avançaste", `${activos} ${activos === 1 ? "dia" : "dias"} com algo feito neste trimestre. Quanto mais escuro, mais fizeste.`
      .replace("mais escuro", document.documentElement.dataset.tema === "escuro" ? "mais claro" : "mais escuro"),
    el("div", {}, s, legenda([["Nada", "var(--calor-0)"], ["1", "var(--calor-1)"], ["2 a 3", "var(--calor-2)"], ["4 ou mais", "var(--calor-3)"]])),
    ["Mês", "Dias activos", "Confirmações"], porMes);
  }

  function tempoPorMeta(d) {
    const soma = L.minutosPorMeta(d.tempos);
    const metas = d.metas.filter((m) => soma[m.id]).sort((a, b) => soma[b.id] - soma[a.id]);
    const maximo = Math.max(1, ...metas.map((m) => soma[m.id]));
    return cartao("Tempo por meta", metas.length ? "Horas registadas desde o início do ano." : "Ainda não registaste tempo. Fazes isso no ecrã Hoje.",
      el("div", {}, metas.map((m) => {
        const cheio = el("span");
        cheio.style.width = soma[m.id] / maximo * 100 + "%";
        return comDica(el("div", { classe: "barra-meta " + corDaMeta(m) }, el("span", { classe: "nome" }, m.nome),
          el("div", { classe: "barra sem-fundo" }, cheio), el("strong", {}, L.formatarMinutos(soma[m.id]))), m.nome, [L.formatarMinutos(soma[m.id])]);
      })),
      metas.length ? ["Meta", "Tempo"] : null, metas.map((m) => [m.nome, L.formatarMinutos(soma[m.id])]));
  }

  function pesoDasMetas(d) {
    const metas = d.metas.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    const total = metas.reduce((s, m) => s + m.peso, 0);
    const parte = (m) => Math.round(m.peso / total * 100);
    return cartao("Quanto vale cada meta", "O peso de cada meta nos teus 100%.",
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
    return [
      progressoPorMeta(d),
      evolucaoDoAno(d, hoje, largura),
      diasComProgresso(d, hoje, largura),
      tempoPorMeta(d),
      cargaPorMes(d, hoje, largura),
      pesoDasMetas(d),
    ];
  }

  return { painel, esconderDica };
})();
