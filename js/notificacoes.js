/* Avisos no iPhone: autorização, ligação deste aparelho e entrega da lista ao servidor.
   Que avisos e quando está em avisos.js; os textos estão no servidor e nunca levam nomes de metas.
   "Ligado" é por aparelho. As horas são da conta. */
const Notificacoes = (function () {
  "use strict";
  const NO_APARELHO = "metas-avisos", HORA = 3600000;
  const ler = () => { try { return JSON.parse(localStorage.getItem(NO_APARELHO)) || {}; } catch { return {}; } };
  const guardar = (x) => localStorage.setItem(NO_APARELHO, JSON.stringify(Object.assign(ler(), x)));

  let lerDados = () => null, aoPerder = () => {};
  let chave = "", entregue = "", relogio = 0, aEnviar = null, outraVez = false, tentarDepois = 0, vistoEm = 0, aRever = null, aMudar = false;

  const suporta = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const noIPhone = () => navigator.standalone !== undefined || /iPhone|iPad/.test(navigator.userAgent);

  // instalar | sem-suporte | sem-conta | recusado | desligado | ligado
  function situacao() {
    if (!suporta()) return noIPhone() && navigator.standalone !== true ? "instalar" : "sem-suporte";
    if (!Conta.ligada()) return "sem-conta";
    if (Notification.permission === "denied") return "recusado";
    return ler().ligado && Notification.permission === "granted" ? "ligado" : "desligado";
  }

  async function chamar(nome, valores) {
    const { data, error } = await Conta.cliente().rpc(nome, valores);
    if (error) throw error;
    return data;
  }

  const emTexto = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const emBytes = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const aChave = async () => chave || (chave = (await chamar("avisos_chave")).replace(/=+$/, ""));
  const subscricao = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();

  // Cria a subscrição ou aproveita a que existe, e entrega-a. Repetir não duplica.
  async function registar() {
    const publica = await aChave(), { pushManager } = await navigator.serviceWorker.ready;
    let s = await pushManager.getSubscription();
    const daChave = s && s.options && s.options.applicationServerKey;
    if (daChave && emTexto(daChave) !== publica) { await s.unsubscribe(); s = null; }
    if (!s) s = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: emBytes(publica) });
    const { aparelho = crypto.randomUUID() } = ler(), { endpoint, keys } = s.toJSON();
    guardar({ aparelho });
    await chamar("avisos_ligar", { p_aparelho: aparelho, p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
    return s;
  }

  /* ---------- Horas, guardadas na conta ---------- */

  const preferencias = () => { const { manha, noite, ligadoEm } = Object.assign({}, Avisos.PADRAO, ler().horas); return { manha, noite, ligadoEm }; };
  async function lerHoras() {
    const { data, error } = await Conta.cliente().from("avisos_preferencias").select("dados").maybeSingle();
    if (error) throw error;
    if (data) guardar({ horas: data.dados });
  }
  async function gravarHoras(mudanca) {
    const dados = Object.assign(preferencias(), mudanca);
    const { error } = await Conta.cliente().from("avisos_preferencias").upsert({ dados });
    if (error) throw error;
    guardar({ horas: dados });
  }
  async function mudarHoras(mudanca) {
    try { await lerHoras(); await gravarHoras(mudanca); agendar(0); return { ok: true }; }
    catch (e) { console.error(e); return { erro: "Não ficou guardado. Vê a internet e tenta outra vez." }; }
  }

  /* ---------- Ligar e desligar este aparelho ---------- */

  // Chamar directamente do toque: o iPhone só mostra o pedido de autorização nesse momento.
  async function ligar() {
    if (aMudar) return { erro: "" };
    aMudar = true;
    try {
      const resposta = await Notification.requestPermission();
      if (resposta === "denied") return { recusado: true };
      if (resposta !== "granted") return { erro: "Sem autorização, não chegam avisos." };
      await registar();
      await lerHoras();
      await gravarHoras({ ligadoEm: Logica.hojeEmLuanda() });
      guardar({ ligado: true });
      vistoEm = Date.now();
      agendar(0);
      return { ok: true };
    } catch (e) {
      console.error(e);
      await largar(); // nada fica ligado a meio
      return { erro: "Não foi possível ligar. Vê a internet e tenta outra vez." };
    } finally { aMudar = false; }
  }

  // Cancelar no aparelho chega para deixarem de aparecer, mesmo sem internet: o servidor descobre no envio seguinte.
  async function largar() {
    guardar({ ligado: false });
    clearTimeout(relogio);
    entregue = ""; outraVez = false;
    await aRever; // senão voltava a ligar logo a seguir
    const s = suporta() && await Promise.race([subscricao(), new Promise((r) => setTimeout(r, 3000))]).catch(() => null);
    if (!s) return true;
    const avisado = Promise.race([chamar("avisos_desligar", { p_endpoint: s.endpoint }), new Promise((r) => setTimeout(r, 4000))]).catch(console.error);
    const cancelada = await s.unsubscribe().catch(() => false);
    await avisado;
    return cancelada;
  }
  async function desligar() {
    if (aMudar) return { erro: "" };
    aMudar = true;
    try { return await largar() ? { ok: true } : { erro: "Não ficou tudo desligado. Tenta outra vez." }; } finally { aMudar = false; }
  }

  // Antes de sair da conta. Quem entrar a seguir começa com os avisos desligados.
  async function esquecer() {
    if (ler().ligado || ler().aparelho) await largar();
    localStorage.removeItem(NO_APARELHO);
  }

  /* ---------- Manter a ligação viva ---------- */

  // O iPhone pode perder ou trocar a subscrição sem avisar. Confirma-se ao abrir e de hora a hora.
  async function rever() {
    if (aRever || aMudar || !ler().ligado || !Conta.emDia() || situacao() !== "ligado" || Date.now() - vistoEm < HORA) return;
    vistoEm = Date.now();
    aRever = (async () => {
      try { await registar(); entregue = ""; agendar(0); }
      catch (e) {
        console.error(e);
        // Sem autorização para subscrever sozinha, é preciso um toque. Falhas de rede repetem-se daqui a um minuto.
        if (e.name === "NotAllowedError") { guardar({ ligado: false }); aoPerder(); } else vistoEm = Date.now() - HORA + 60000;
      } finally { aRever = null; }
    })();
  }

  const limpar = async () => {
    if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
    if (!suporta()) return;
    const r = await navigator.serviceWorker.getRegistration();
    if (r && r.getNotifications) (await r.getNotifications()).forEach((n) => n.close());
  };

  /* ---------- Entregar a lista ---------- */

  // Junta mudanças seguidas num só envio e não repete uma lista igual.
  function agendar(espera = 2000) {
    if (!ler().ligado) return;
    clearTimeout(relogio);
    relogio = setTimeout(enviar, espera);
  }
  function enviar() {
    clearTimeout(relogio);
    relogio = 0;
    if (aEnviar) { outraVez = true; return aEnviar; }
    // Só depois de receber o que os outros aparelhos marcaram, senão a lista sairia desactualizada.
    if (situacao() !== "ligado" || !Conta.emDia() || Date.now() < tentarDepois) { outraVez = !!ler().ligado; return Promise.resolve(); }
    outraVez = false;
    return (aEnviar = (async () => {
      try {
        const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const lista = () => JSON.stringify([fuso, Avisos.proximos(Logica, lerDados(), new Date(), Object.assign({ ligado: true, fuso }, preferencias()))]);
        if (lista() === entregue) return;
        await lerHoras(); // podem ter mudado noutro aparelho
        const nova = lista();
        if (!ler().ligado) return;
        const r = await chamar("avisos_guardar", { p_fuso: fuso, p_avisos: JSON.parse(nova)[1] });
        // O servidor já não conhece nenhum aparelho desta conta: volta a registar este, com calma para não insistir sem parar.
        if (r && r.desligado) { vistoEm = Date.now() - HORA + 60000; return; }
        entregue = nova;
      } catch (e) { console.error(e); outraVez = true; tentarDepois = Date.now() + 60000; }
      finally { aEnviar = null; }
    })());
  }

  // Chamada de 5 em 5 segundos com a app aberta: só trabalha se houver alguma coisa por fazer.
  function bater() { rever(); if (outraVez && !relogio && !aEnviar) enviar(); }

  /* ---------- Aviso de teste ---------- */

  async function testar() {
    try {
      const s = await subscricao();
      const r = s ? await chamar("avisos_testar", { p_endpoint: s.endpoint }) : { erro: "DESLIGADO" };
      if (r.erro === "ESPERA") return { erro: "Já pediste um há pouco. Tenta mais tarde." };
      if (r.erro) return renovar();
      for (let n = 0; n < 15; n++) {
        await new Promise((f) => setTimeout(f, 1000));
        const { data } = await Conta.cliente().from("avisos").select("estado").eq("chave", r.chave).maybeSingle();
        if (data && data.estado === "enviado") return { ok: true };
        if (data && data.estado === "falhou") return renovar();
      }
      return { erro: "Está a demorar. Espera mais um pouco." };
    } catch (e) { console.error(e); return { erro: "Não foi possível enviar. Vê a internet e tenta outra vez." }; }
  }
  // O servidor já não conhece este aparelho: troca a subscrição por uma nova.
  async function renovar() {
    const s = await subscricao();
    if (s) await s.unsubscribe();
    await registar();
    entregue = ""; agendar(0);
    return { erro: "A ligação tinha caído e foi refeita. Espera um minuto e tenta outra vez." };
  }

  function iniciar(opcoes) {
    lerDados = opcoes.dados; aoPerder = opcoes.aoPerder;
    limpar().catch(console.error);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) limpar().catch(console.error);
      else if (relogio) enviar(); // não esperar: o iPhone dá poucos segundos
    });
  }

  const emPausa = (dados) => !!dados.definicoes && Avisos.emPausa(Logica, dados, Logica.hojeEmLuanda(), preferencias().ligadoEm);

  return { iniciar, situacao, ligar, desligar, esquecer, agendar, bater, testar, mudarHoras, preferencias, lerHoras, emPausa };
})();
