/* Liga o motor ao Supabase. Recebe o cliente já criado pela app (supabase-js) com a sessão iniciada. */
const RedeSupabase = (function () {
  "use strict";
  const falha = (tipo, causa) => Object.assign(new Error(causa && causa.message || tipo), { tipo });

  function criar({ cliente, url, chavePublica, conta, prazo = 15000 }) {
    async function sincronizar({ desde, mudancas, hora, aSair }) {
      const { data, error } = await cliente.auth.getSession();
      if (!data.session) throw falha(error && error.name === "AuthRetryableFetchError" ? "rede" : "sessao", error);
      // Nunca enviar os dados de uma conta com a sessão de outra.
      if (data.session.user.id !== conta) throw falha("sessao");
      const corpo = JSON.stringify({ p_desde: desde, p_mudancas: mudancas, p_hora: hora });
      const corte = new AbortController(), relogio = setTimeout(() => corte.abort(), prazo);
      try {
        const r = await fetch(url + "/rest/v1/rpc/sincronizar", {
          method: "POST", body: corpo, signal: corte.signal,
          // keepalive deixa acabar o envio com a app a fechar; os browsers limitam-no a 64 KB.
          keepalive: !!aSair && new Blob([corpo]).size < 60000,
          headers: { "Content-Type": "application/json", apikey: chavePublica, Authorization: "Bearer " + data.session.access_token },
        }).catch((e) => { throw falha("rede", e); });
        if (r.status === 401 || r.status === 403) throw falha("sessao");
        if (!r.ok) throw falha("servidor", new Error(`${r.status} ${(await r.text()).slice(0, 200)}`));
        return await r.json().catch((e) => { throw falha("rede", e); });
      } finally { clearTimeout(relogio); }
    }

    function ouvir(aoTocar, aoLigar) {
      const canal = cliente.channel("sinc:" + conta, { config: { private: true } }).on("broadcast", { event: "mudou" }, aoTocar);
      let parado = false;
      // Num erro não se fecha o canal: o supabase-js volta a tentar sozinho, e ao ligar o motor vai buscar o que se perdeu.
      const abrir = () => { if (!parado) canal.subscribe((e) => aoLigar(e === "SUBSCRIBED")); };
      cliente.realtime.setAuth().then(abrir, abrir); // abrir a app sem internet também não pode deixar o canal por abrir
      return () => { parado = true; cliente.removeChannel(canal); };
    }

    return { sincronizar, ouvir };
  }
  return { criar };
})();
if (typeof module !== "undefined") module.exports = RedeSupabase;
