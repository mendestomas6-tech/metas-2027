/* Gestos da app: uma mola e um só gesto, deslizar para a direita para concluir.
   Não depende de nada. O gesto é um atalho: quem o usa tem de ter sempre um controlo visível para o mesmo. */
const Gestos = (function () {
  "use strict";
  const BORDA = 24;      // pontos junto à margem do ecrã que ficam para o "voltar" do iPhone
  const FOLGA = 8;       // até aqui ainda pode ser um toque
  const PROJECCAO = 120; // ms de balanço somados à posição ao largar: um gesto curto e rápido também conta
  const calmo = matchMedia("(prefers-reduced-motion: reduce)");

  /* Mola que se pode agarrar a meio. Parte da velocidade do dedo (pontos por ms).
     resposta: duração aproximada em segundos. amortecimento: 1 = sem ressalto. */
  function mola({ de, para, velocidade = 0, resposta = 0.34, amortecimento = 0.84, aoMudar, aoFim }) {
    if (calmo.matches) { aoMudar(para); if (aoFim) aoFim(); return { parar: () => para }; }
    const k = (2 * Math.PI / resposta) ** 2, c = 4 * Math.PI * amortecimento / resposta;
    let x = de, v = velocidade * 1000, antes = performance.now(), pedido = 0;
    const passo = (agora) => {
      let dt = Math.min(0.05, Math.max(0, agora - antes) / 1000);
      antes = agora;
      for (; dt > 0; dt -= 0.004) { const h = Math.min(dt, 0.004); v += (-k * (x - para) - c * v) * h; x += v * h; }
      if (Math.abs(x - para) < 0.4 && Math.abs(v) < 12) { aoMudar(para); if (aoFim) aoFim(); return; }
      aoMudar(x);
      pedido = requestAnimationFrame(passo);
    };
    pedido = requestAnimationFrame(passo);
    return { parar() { cancelAnimationFrame(pedido); return x; } };
  }

  /* folha: o que se mexe (precisa de touch-action: pan-y, para o ecrã continuar a deslizar na vertical).
     aoMudar(x, pronto): a cada movimento. aoConcluir(x, velocidade): largou depois do ponto de concluir. */
  function deslizar(folha, { aoMudar, aoConcluir, limiar = () => Math.min(140, folha.offsetWidth * 0.36) }) {
    let dedo = null, x = 0, emMovimento = null, arrastou = false, desligado = false;
    const por = (valor) => { x = valor; aoMudar(x, x >= limiar()); };
    const voltar = (velocidade) => { emMovimento = mola({ de: x, para: 0, velocidade, aoMudar: por, aoFim: () => { emMovimento = null; } }); };

    folha.addEventListener("pointerdown", (e) => {
      arrastou = false;
      if (desligado || dedo || !e.isPrimary || e.button > 0 || e.clientX < BORDA) return;
      if (emMovimento) { emMovimento.parar(); emMovimento = null; }
      dedo = { id: e.pointerId, x: e.clientX, y: e.clientY, base: x, preso: false, rasto: [[e.timeStamp, e.clientX]] };
    });
    folha.addEventListener("pointermove", (e) => {
      if (!dedo || e.pointerId !== dedo.id) return;
      const dx = e.clientX - dedo.x, dy = e.clientY - dedo.y;
      if (!dedo.preso) {
        if (Math.abs(dy) > FOLGA && Math.abs(dy) > Math.abs(dx)) { largar(e, true); return; }
        if (Math.abs(dx) < FOLGA) return;
        dedo.preso = arrastou = true;
        dedo.x += Math.sign(dx) * FOLGA; // sem salto quando o gesto começa
        folha.setPointerCapture(e.pointerId);
      }
      dedo.rasto.push([e.timeStamp, e.clientX]);
      while (dedo.rasto.length > 2 && e.timeStamp - dedo.rasto[0][0] > 80) dedo.rasto.shift();
      const alvo = dedo.base + e.clientX - dedo.x;
      por(alvo < 0 ? -28 * (1 - Math.exp(alvo / 110)) : alvo); // para a esquerda não há nada: resiste
    });
    function largar(e, anular) {
      if (!dedo || e.pointerId !== dedo.id) return;
      const { preso, rasto } = dedo, a = rasto[0], b = rasto[rasto.length - 1];
      // Dedo parado antes de largar = sem balanço.
      const velocidade = preso && b[0] > a[0] && e.timeStamp - b[0] < 60 ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
      dedo = null;
      if (!preso && x === 0) return;
      if (!anular && preso && velocidade > -0.15 && x > 24 && x + velocidade * PROJECCAO >= limiar()) aoConcluir(x, Math.max(0, velocidade));
      else voltar(velocidade);
    }
    folha.addEventListener("pointerup", (e) => largar(e, false));
    folha.addEventListener("pointercancel", (e) => largar(e, true));
    // Um arrasto nunca pode acabar num toque no botão que está por baixo.
    folha.addEventListener("click", (e) => { if (arrastou && e.detail) { arrastou = false; e.preventDefault(); e.stopPropagation(); } }, true);

    return {
      // Sai pela direita ou volta de lá, sempre pelo mesmo caminho.
      ir(para, velocidade, aoFim) {
        if (emMovimento) emMovimento.parar();
        desligado = para !== 0;
        emMovimento = mola({ de: x, para, velocidade, amortecimento: 1, aoMudar: por, aoFim: () => { emMovimento = null; if (aoFim) aoFim(); } });
      },
      // Espreitadela que mostra que a linha se mexe.
      acenar() {
        if (dedo || emMovimento || calmo.matches) return;
        emMovimento = mola({ de: 0, para: 46, resposta: 0.5, amortecimento: 1, aoMudar: por, aoFim: () => voltar(0) });
      },
    };
  }

  let dedos = 0, aEspera = [];
  addEventListener("pointerdown", () => { dedos = 1; }, true);
  for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => { dedos = 0; setTimeout(() => { const f = aEspera; aEspera = []; f.forEach((x) => x()); }, 0); }, true);
  const livre = () => dedos ? new Promise((r) => aEspera.push(r)) : Promise.resolve();
  return { livre,  mola, deslizar, calmo };
})();
