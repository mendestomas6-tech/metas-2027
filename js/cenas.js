/* Paisagens do cabeçalho, desenhadas de raiz. As cores vêm do CSS e mudam no modo escuro. */
const Cenas = (function () {
  "use strict";
  const { svg } = Elementos;
  const forma = (d, cor, extra) => svg("path", Object.assign({ d, fill: cor }, extra));
  const traco = (d, cor, largura, extra) =>
    svg("path", Object.assign({ d, fill: "none", stroke: cor, "stroke-width": largura, "stroke-linecap": "round", "stroke-linejoin": "round" }, extra));

  const LONGE = "M0 104C40 96 70 86 104 90S170 78 206 82 268 70 306 78 372 88 410 84 470 74 506 80 566 90 604 84 668 70 706 76 768 84 800 78V140H0Z";
  const MEIO = "M0 116C60 104 110 100 168 106S280 114 336 106 440 94 498 102 604 116 660 106 760 96 800 100V140H0Z";
  const PERTO = "M0 128C80 116 150 118 230 124S390 130 470 120 620 112 690 120 770 126 800 122V140H0Z";

  const sol = (x, y, r) => [
    svg("circle", { cx: x, cy: y, r: r * 3.4, fill: "url(#cena-luz)", class: "luz" }),
    svg("circle", { cx: x, cy: y, r, fill: "var(--cena-sol)" })];

  const pinheiro = (x, y, a) =>
    forma(`M${x} ${y - a}L${x + a * 0.3} ${y}H${x - a * 0.3}Z`, "var(--cena-escuro)");

  const DESENHOS = {
    // Nascer do sol e um caminho até ao horizonte
    hoje: () => [sol(560, 80, 15), forma(LONGE, "url(#cena-1)"), forma(MEIO, "url(#cena-2)"), forma(PERTO, "url(#cena-3)"),
      forma("M640 140C628 132 584 131 560 126S556 118 566 114L570 114C566 118 574 121 598 125S676 131 688 140Z", "var(--cena-claro)", { opacity: 0.75 })],
    // Um pico com a bandeira no topo
    metas: () => [forma(LONGE, "url(#cena-1)"),
      forma("M470 122L516 88 530 92 566 58 590 82 604 80 662 122Z", "url(#cena-2)"),
      forma("M566 58L590 82 604 80 662 122H610L588 100 578 104 566 84Z", "var(--cena-escuro)", { opacity: 0.22 }),
      forma("M566 58L581 73 574 77 567 72 559 79 550 74Z", "var(--cena-claro)"),
      traco("M566 58V38", "var(--cena-escuro)", 1.6), forma("M566 38L582 43 566 48Z", "var(--cena-bandeira)"),
      forma(PERTO, "url(#cena-3)"), [[452, 124, 13], [463, 124, 17], [476, 123, 12], [672, 122, 15], [684, 122, 11]].map((p) => pinheiro(...p))],
    // O percurso do sol, do princípio ao fim do mês
    mes: () => [traco("M430 104C478 46 620 46 700 104", "var(--cena-escuro)", 1.4, { "stroke-dasharray": "0.1 7", opacity: 0.55 }), sol(530, 63, 10),
      forma(LONGE, "url(#cena-1)"), forma(MEIO, "url(#cena-2)"), forma(PERTO, "url(#cena-3)")],
    // Uma encosta a subir, com os pontos do percurso
    graficos: () => [forma(LONGE, "url(#cena-1)"),
      forma("M400 124L448 114 494 116 540 98 588 102 640 82 700 88 800 60V140H400Z", "url(#cena-2)"),
      traco("M400 118L448 108 494 110 540 92 588 96 640 76 700 82 800 54", "var(--cena-claro)", 2.4),
      [[448, 108], [494, 110], [540, 92], [588, 96], [640, 76]].map(([cx, cy]) => svg("circle", { cx, cy, r: 3.6, fill: "var(--cena-claro)", stroke: "var(--cena-escuro)", "stroke-width": 1.6 })),
      forma(PERTO, "url(#cena-3)")],
    // Vale com árvores
    definicoes: () => [forma(LONGE, "url(#cena-1)"), forma(MEIO, "url(#cena-2)"), forma(PERTO, "url(#cena-3)"),
      [[438, 124, 20], [452, 124, 28], [468, 123, 18], [520, 120, 14], [532, 119, 20], [596, 117, 16], [642, 117, 24], [656, 117, 17], [716, 122, 22]].map((p) => pinheiro(...p))],
  };

  const degrade = (id, de, ate) => svg("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 },
    svg("stop", { offset: 0, "stop-color": `var(${de})` }), svg("stop", { offset: 1, "stop-color": `var(${ate})` }));

  function cena(nome) {
    return svg("svg", { viewBox: "0 0 800 132", preserveAspectRatio: "xMaxYMax slice", class: "cena", "aria-hidden": "true" },
      svg("defs", {}, degrade("cena-1", "--cena-longe", "--cena-ceu2"), degrade("cena-2", "--cena-meio", "--cena-longe"), degrade("cena-3", "--cena-perto", "--cena-chao"),
        svg("radialGradient", { id: "cena-luz" }, svg("stop", { offset: 0.25, "stop-color": "var(--cena-sol)", "stop-opacity": 0.5 }), svg("stop", { offset: 1, "stop-color": "var(--cena-sol)", "stop-opacity": 0 }))),
      DESENHOS[nome]().flat(2));
  }
  return { cena };
})();
