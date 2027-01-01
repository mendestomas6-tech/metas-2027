/* Motor: decide quando enviar e receber. Não mexe no ecrã.
   rede: { sincronizar({desde, mudancas, hora, aSair}) -> resposta, ouvir(aoTocar, aoLigar) -> parar }
   Erros da rede: { tipo: "rede" | "sessao" | "servidor" }. */
const Sinc = (function () {
  "use strict";

  const LOTE = 300;
  const ESPERAS = [2, 5, 15, 60, 300]; // segundos entre tentativas falhadas
  const COM_CAMPAINHA = 60, SEM_CAMPAINHA = 30; // segundos entre verificações com a app à vista

  /* aoMudar(): chegaram alterações de outro aparelho, a app deve reler os dados.
     aoEstado({ tipo, porEnviar, ultimaVez, recusados, conta }): tipo = desligado | guardado | a-sincronizar | por-enviar | sem-internet | sessao | erro */
  function criar({ bd, rede, aoMudar = () => {}, aoEstado = () => {}, hora = Date.now, janela = globalThis.document ? globalThis : null, automatico = true }) {
    let conta = null, emCurso = null, outraVez = false, falhas = 0;
    let relogio = 0, marcado = 0, pararDeOuvir = null, campainha = false, tipo = "desligado", ligacoes = [];

    const visivel = () => !janela || !janela.document.hidden;

    async function estado() {
      const e = await bd.sinc.estado();
      const t = !e.conta ? "desligado" : tipo !== "guardado" ? tipo : e.porEnviar ? "por-enviar" : e.recusados.length ? "erro" : tipo;
      return { tipo: t, porEnviar: e.porEnviar, ultimaVez: e.ultimaVez, recusados: e.recusados, conta: e.conta };
    }
    async function mudarEstado(novo) { tipo = novo; aoEstado(await estado()); }

    // Fica sempre a marcação mais próxima: a verificação de rotina não pode adiar uma alteração acabada de fazer.
    function marcar(segundos) {
      const quando = Date.now() + segundos * 1000;
      if (!automatico || !conta || (relogio && marcado <= quando)) return;
      desmarcar();
      // Em segundo plano não se marca nada: ao voltar, a app verifica logo.
      if (!visivel()) return;
      marcado = quando;
      relogio = setTimeout(() => { sincronizar(); }, segundos * 1000);
    }
    function desmarcar() { clearTimeout(relogio); relogio = 0; }

    // Uma volta completa: envia o que falta, recebe o que há, repete até não sobrar nada.
    async function volta() {
      let mudou = false, correcoes = 0;
      try {
        for (let n = 0; n < 200; n++) {
          const lote = await bd.sinc.porEnviar(LOTE);
          if (!lote.conta || lote.conta !== conta) return;
          const r = await rede.sincronizar({ desde: lote.desde, mudancas: lote.mudancas, hora: lote.hora, aSair: !visivel() });
          if (r.erro) {
            if (++correcoes > 3) throw Object.assign(new Error("O servidor recusou: " + r.erro), { tipo: "servidor" });
            if (r.erro === "RELOGIO") await bd.sinc.acertarRelogio(r.agora);
            else if (r.erro === "RECOMECAR") await bd.sinc.recomecar();
            else throw Object.assign(new Error(r.erro), { tipo: "servidor" });
            continue;
          }
          mudou = await bd.sinc.receber(conta, lote.mudancas, r) || mudou;
          if (!r.mais && !(await bd.sinc.estado()).porEnviar) return;
        }
      } finally {
        // Mesmo que a rede falhe a meio, o que já chegou aparece.
        if (mudou) { aoMudar(); if (canal) canal.postMessage("mudou"); }
      }
    }

    // Dois separadores abertos não enviam ao mesmo tempo.
    const aVez = (f) => janela && janela.navigator && janela.navigator.locks ? janela.navigator.locks.request("metas-2027-sinc", f) : f();

    // Devolve true se ficou tudo igual ao servidor. Chamadas a meio de outra juntam-se numa só volta a seguir.
    function sincronizar() {
      if (!conta) return Promise.resolve(false);
      desmarcar();
      if (emCurso) { outraVez = true; return emCurso; }
      emCurso = (async () => {
        try {
          do {
            outraVez = false;
            await mudarEstado("a-sincronizar");
            await aVez(volta);
          } while (outraVez && conta);
          falhas = 0;
          if (!conta) return false;
          await mudarEstado("guardado");
          marcar(campainha ? COM_CAMPAINHA : SEM_CAMPAINHA);
          return true;
        } catch (e) {
          if (!conta) return false;
          if (e.tipo === "sessao") { await mudarEstado("sessao"); return false; } // espera por novo login
          await mudarEstado(e.tipo === "rede" ? "sem-internet" : "erro");
          if (e.tipo !== "rede") console.error(e);
          // Se a rede voltou ou houve uma alteração enquanto esta tentativa falhava, tenta já a seguir.
          marcar(outraVez ? 0.5 : ESPERAS[Math.min(falhas, ESPERAS.length - 1)]);
          falhas++;
          return false;
        } finally {
          emCurso = null;
          // Um pedido que chegou mesmo no fim desta volta não se perde.
          if (outraVez && tipo === "guardado") marcar(0);
        }
      })();
      return emCurso;
    }

    const acordar = () => { falhas = 0; return sincronizar(); };

    const canal = janela && janela.BroadcastChannel ? new janela.BroadcastChannel("metas-2027-sinc") : null;
    if (canal) canal.onmessage = () => aoMudar();

    function escutar(alvo, evento, f) { alvo.addEventListener(evento, f); ligacoes.push(() => alvo.removeEventListener(evento, f)); }

    function arrancar(nova) {
      conta = nova;
      bd.sinc.aoGravar(() => {
        if (!visivel()) sincronizar(); // a app está a sair: já não há tempo para esperar
        else if (tipo !== "sessao") marcar(0.3); // junta as teclas seguidas num só envio
        estado().then(aoEstado);
      });
      if (janela) {
        escutar(janela.document, "visibilitychange", () => {
          if (!janela.document.hidden) acordar();
          else sincronizar(); // o iPhone dá poucos segundos; se não chegar, segue ao reabrir
        });
        escutar(janela, "online", acordar);
        escutar(janela, "pageshow", acordar);
      }
      if (automatico) ouvir();
      return sincronizar();
    }

    function ouvir() {
      if (pararDeOuvir) pararDeOuvir();
      // O toque só diz que há novidades. Quando a ligação volta, verifica-se sempre, porque pode ter-se perdido um toque.
      pararDeOuvir = rede.ouvir ? rede.ouvir(() => sincronizar(), (ligada) => { campainha = ligada; if (ligada) sincronizar(); }) : null;
    }

    function parar() {
      conta = null; tipo = "desligado"; campainha = false;
      desmarcar();
      if (pararDeOuvir) { pararDeOuvir(); pararDeOuvir = null; }
      for (const f of ligacoes) f();
      ligacoes = [];
      bd.sinc.aoGravar(() => {});
    }

    /* Ligar este aparelho a uma conta. Devolve:
       { ok: true }                        já está a sincronizar
       { perguntar: true, locais, naConta } há dados neste aparelho: repetir com modo "juntar" ou "usar-conta"
       { outraConta: true }                o aparelho tem dados de outra conta: é preciso sair primeiro */
    async function entrar(nova, modo) {
      const e = await bd.sinc.estado();
      if (e.conta && e.conta !== nova) return { outraConta: true };
      if (!e.conta) {
        const locais = await bd.sinc.locais();
        if (locais && !modo) {
          const r = await rede.sincronizar({ desde: 0, mudancas: [], hora: hora() });
          // Com o relógio errado a resposta vem sem registos; a pergunta faz-se na mesma.
          return { perguntar: true, locais, naConta: r.registos ? r.registos.some((x) => !x.apagado && Fusao.sincroniza(x.lista, x.id)) : null };
        }
        await bd.sinc.ligar(nova, modo !== "usar-conta");
        if (modo === "usar-conta") aoMudar();
      }
      if (conta) parar();
      await arrancar(nova);
      return { ok: true };
    }

    // Abrir a app: retoma a conta que já estava ligada, mesmo sem internet.
    async function retomar() {
      const e = await bd.sinc.estado();
      if (e.conta && !conta) await arrancar(e.conta);
      return !!e.conta;
    }

    // Sai e limpa este aparelho. Se houver algo por enviar, não sai sem "forcar".
    async function sair({ forcar = false } = {}) {
      if (!forcar) {
        await sincronizar();
        const e = await bd.sinc.estado();
        if (e.porEnviar || e.recusados.length) return { porEnviar: e.porEnviar + e.recusados.length };
      }
      const aAcabar = emCurso;
      parar();
      if (aAcabar) await aAcabar;
      await bd.sinc.limpar();
      aoEstado(await estado());
      aoMudar();
      return { ok: true };
    }

    // Lê a conta inteira e compara com este aparelho. Serve para confirmar a primeira subida.
    async function conferir() {
      const registos = [];
      for (let desde = 0, mais = true; mais;) {
        const r = await rede.sincronizar({ desde, mudancas: [], hora: (await bd.sinc.porEnviar(0)).hora });
        if (r.erro) throw Object.assign(new Error(r.erro), { tipo: "servidor" });
        registos.push(...r.registos); desde = r.rev; mais = r.mais;
      }
      return bd.sinc.diferencas(registos);
    }

    return { conferir, entrar, retomar, sair, parar, sincronizar, acordar, estado };
  }

  return { criar };
})();
if (typeof module !== "undefined") module.exports = Sinc;
