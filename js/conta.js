/* Conta e sincronização. Só funciona depois de a pessoa entrar: até lá nada sai do aparelho.
   A chave é pública por natureza. Quem protege os dados são as regras da base de dados: cada conta só vê o que é seu. */
const Conta = (function () {
  "use strict";
  const ENDERECO = "https://jzwmqrwnwxrhdsjqnroj.supabase.co";
  const CHAVE = "sb_publishable_pZ03MUhMCc-StjeZqiujhA_ElMwZebx";

  // Quem não tem email entra com um nome. ".invalid" nunca existe na internet: nenhuma mensagem sai para lado nenhum.
  const SEM_EMAIL = "@metas-2027.invalid";
  const enderecoDe = (nome) => nome.includes("@") ? nome.trim() : nome.toLowerCase().replace(/\s+/g, "") + SEM_EMAIL;

  let cliente = null, motor = null, rede = null, email = "", porDecidir = null;
  let actual = { tipo: "desligado", porEnviar: 0, recusados: [], conta: null, ultimaVez: null }, desde = Date.now();
  let avisarMudanca = () => {}, avisarEstado = () => {};

  // A biblioteca só se carrega quando há conta. Está no aparelho, como o resto da app.
  const carregar = () => typeof supabase !== "undefined" ? Promise.resolve() : new Promise((resolver, falhar) => {
    const s = document.createElement("script");
    s.src = "js/supabase.js";
    s.onload = resolver;
    s.onerror = () => falhar(new Error("Falta a biblioteca de ligação."));
    document.head.append(s);
  });

  async function abrirCliente() {
    await carregar();
    if (!cliente) cliente = supabase.createClient(ENDERECO, CHAVE, { auth: { storageKey: "metas-2027-sessao", detectSessionInUrl: false }, realtime: { worker: true } });
  }

  function criarMotor(conta) {
    rede = RedeSupabase.criar({ cliente, url: ENDERECO, chavePublica: CHAVE, conta });
    motor = Sinc.criar({ bd: BD, rede, aoMudar: () => avisarMudanca(), aoEstado: receberEstado });
  }

  // Um problema só conta a partir do momento em que começou.
  const grupo = (e) => e.recusados.length ? "recusado" : ["a-sincronizar", "por-enviar"].includes(e.tipo) ? "a-enviar" : e.tipo;
  let comProblema = false;
  function receberEstado(e) {
    // Entre duas tentativas falhadas passa por "a-sincronizar": não é uma melhoria.
    if (grupo(e) !== grupo(actual) && !(comProblema && grupo(e) === "a-enviar")) { desde = Date.now(); comProblema = ["erro", "sem-internet"].includes(e.tipo); }
    else if (comProblema && grupo(e) === "a-enviar") e = Object.assign({}, e, { tipo: actual.tipo });
    actual = e;
    avisarEstado();
  }

  // Abrir a app. Com conta ligada, retoma-a mesmo sem internet.
  async function iniciar({ aoMudar, aoEstado }) {
    avisarMudanca = aoMudar; avisarEstado = aoEstado;
    const e = await BD.sinc.estado();
    if (!e.conta) return;
    actual = Object.assign({}, actual, { conta: e.conta, porEnviar: e.porEnviar, ultimaVez: e.ultimaVez });
    email = localStorage.getItem("metas-conta") || "";
    await abrirCliente();
    criarMotor(e.conta);
    avisarEstado();
    await motor.retomar();
  }

  const esquecerSessao = () => cliente.auth.signOut({ scope: "local" }).catch(() => {});

  // Distingue o que a pessoa pode corrigir (nome, internet) do que não depende dela (o serviço).
  function porqueNaoEntrou(error) {
    if (error.code === "invalid_credentials" || error.status === 400) return "Nome ou palavra-passe errados.";
    if (error.status === 429) return "Demasiadas tentativas. Espera um pouco.";
    if (navigator.onLine === false) return "Sem internet.";
    if (error.name === "AuthRetryableFetchError" && !error.status) return "Sem ligação ao serviço. Vê a internet e tenta outra vez.";
    return "O serviço não respondeu. Tenta daqui a pouco.";
  }

  /* Devolve { ok }, { perguntar, naConta } ou { erro } com uma frase para a pessoa. */
  async function entrar(endereco, palavra) {
    let id;
    try {
      await abrirCliente();
      const { data, error } = await cliente.auth.signInWithPassword({ email: enderecoDe(endereco), password: palavra });
      if (error) return { erro: porqueNaoEntrou(error) };
      id = data.user.id;
      const { conta } = await BD.sinc.estado();
      if (conta && conta !== id) { await esquecerSessao(); return { erro: "Este aparelho está ligado a outra conta. Sai dela primeiro." }; }
      if (motor) motor.parar();
      criarMotor(id);
      const r = await motor.entrar(id);
      email = endereco;
      if (r.perguntar) { porDecidir = id; return { perguntar: true, naConta: r.naConta, preparada: r.naConta === false && (await entradas()).length > 0 }; }
      localStorage.setItem("metas-conta", email);
      return { ok: true };
    } catch (e) {
      console.error(e);
      // Só se esquece a sessão se este aparelho ainda não tinha conta.
      if (cliente && !(await BD.sinc.estado()).conta) await esquecerSessao();
      return { erro: "Não foi possível ligar. Os teus dados não mudaram." };
    }
  }

  // modo: "juntar" ou "usar-conta". Depois de juntar, lê tudo de volta e confirma que ficou igual.
  async function decidir(modo) {
    const id = porDecidir;
    porDecidir = null;
    try {
      await motor.entrar(id, modo);
      localStorage.setItem("metas-conta", email);
      const e = await motor.estado();
      if (e.porEnviar || e.recusados.length) return { ok: true, porEnviar: true };
      return { ok: true, igual: (await motor.conferir()).length === 0 };
    } catch (e) {
      console.error(e);
      return (await BD.sinc.estado()).conta ? { ok: true, porEnviar: true } : { erro: "Não foi possível ligar. Os teus dados não mudaram." };
    }
  }

  /* Um plano deixado na conta para a app juntar na primeira entrada: lista "entrada", fora das listas da app.
     Fica lá até ser junto e gravado. Se a app fechar a meio, repete-se, e repetir não muda nada. */
  async function entradas() {
    const achadas = [];
    for (let desde = 0, mais = true; mais;) {
      const r = await rede.sincronizar({ desde, mudancas: [], hora: Date.now() });
      if (!r.registos) throw new Error(r.erro || "Resposta sem registos.");
      achadas.push(...r.registos.filter((x) => x.lista === "entrada" && !x.apagado));
      desde = r.rev; mais = r.mais;
    }
    return achadas;
  }
  async function fecharEntrada(x) {
    const hora = Date.now();
    const r = await rede.sincronizar({ desde: x.rev, mudancas: [{ lista: x.lista, id: x.id, dados: {}, relogios: { _apagado: hora }, apagado: true }], hora });
    if (r.erro || (r.recusados || []).length) throw new Error("A entrada não ficou fechada.");
  }

  async function cancelar() {
    if (!porDecidir) return;
    porDecidir = null;
    await esquecerSessao();
  }

  // Sem "forcar", recusa sair com alterações por enviar.
  async function sair(forcar) {
    const r = await motor.sair({ forcar });
    if (!r.ok) return r;
    await Notificacoes.esquecer().catch(console.error); // precisa da sessão ainda aberta
    await esquecerSessao();
    localStorage.removeItem("metas-conta"); localStorage.removeItem("metas-entrada"); localStorage.removeItem("metas-entrada-desde");
    email = ""; motor = null; comProblema = false;
    return r;
  }

  async function mudarPalavra(nova) {
    const { error } = await cliente.auth.updateUser({ password: nova }).catch((error) => ({ error }));
    if (!error) return { ok: true };
    return { erro: error.code === "same_password" ? "É igual à actual." : error.code === "weak_password" ? "Escolhe uma palavra-passe mais forte." : error.code === "reauthentication_needed" ? "Sai da conta, volta a entrar e tenta outra vez." : "Não foi possível mudar. Tenta outra vez." };
  }

  // O que mostrar: "nivel" é null (nada a dizer), "espera" ou "problema". Nunca diz "Sincronizado" antes de o servidor confirmar.
  function sinal() {
    const e = actual, ha = Date.now() - desde;
    const falta = e.porEnviar === 1 ? "1 alteração por enviar" : `${e.porEnviar} alterações por enviar`;
    if (!e.conta) return { nivel: null, texto: "" };
    if (e.tipo === "sessao") return { nivel: "problema", texto: `Entra outra vez${e.porEnviar ? `, ${falta}` : ""}`, accao: "entrar" };
    if (e.recusados.length) return { nivel: "problema", texto: e.recusados.length === 1 ? "1 alteração não foi aceite" : `${e.recusados.length} alterações não foram aceites`, accao: "ver" };
    if (e.tipo === "sem-internet") return { nivel: "espera", texto: `Sem internet.${e.porEnviar ? ` ${falta}.` : ""} Segue sozinho.` };
    if (e.tipo === "erro" && ha > 60000) return { nivel: "problema", texto: `Falhou o envio${e.porEnviar ? `, ${falta}` : ""}`, accao: "tentar" };
    if (e.tipo === "guardado" && e.ultimaVez) return { nivel: null, texto: `Sincronizado, às ${new Intl.DateTimeFormat("pt-PT", { timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit" }).format(new Date(e.ultimaVez))}` };
    return { nivel: ha > 3000 && e.porEnviar ? "espera" : null, texto: e.porEnviar ? `A enviar, ${falta}` : "A ligar" };
  }

  return { iniciar, entrar, decidir, cancelar, sair, mudarPalavra, entradas, fecharEntrada, emDia: () => !!actual.conta && actual.tipo === "guardado", sinal, tentar: () => motor.acordar(), ligada: () => !!actual.conta, cliente: () => cliente, email: () => email, recusados: () => actual.recusados };
})();
