/* Guarda os dados no aparelho, em IndexedDB. */
const BD = (function () {
  "use strict";

  const NOME = "metas-2027";
  const VERSAO = 2;
  const LISTAS = ["metas", "itens", "emEspera", "tempos", "meses"];
  let ligacao = null;

  function abrir() {
    if (ligacao) return Promise.resolve(ligacao);
    return new Promise((resolver, falhar) => {
      const pedido = indexedDB.open(NOME, VERSAO);
      // Só acrescenta o que falta. Nunca apagar aqui dados que já existam.
      pedido.onupgradeneeded = (ev) => {
        if (ev.oldVersion < 1) {
          for (const nome of ["metas", "itens", "emEspera", "tempos"]) pedido.result.createObjectStore(nome, { keyPath: "id" });
          pedido.result.createObjectStore("geral");
        }
        if (ev.oldVersion < 2) pedido.result.createObjectStore("meses", { keyPath: "id" });
      };
      pedido.onsuccess = () => {
        ligacao = pedido.result;
        ligacao.onversionchange = () => { ligacao.close(); ligacao = null; };
        resolver(ligacao);
      };
      pedido.onerror = () => falhar(pedido.error);
      pedido.onblocked = () => falhar(new Error("A app está aberta noutro separador."));
    });
  }

  // Corre várias alterações de uma vez: ou ficam todas guardadas, ou nenhuma.
  async function alterar(listas, trabalho) {
    const bd = await abrir();
    return new Promise((resolver, falhar) => {
      const t = bd.transaction(listas, "readwrite");
      t.oncomplete = () => resolver();
      t.onerror = t.onabort = () => falhar(t.error);
      // Se o código falhar a meio, desfaz o que já foi pedido.
      try { trabalho((nome) => t.objectStore(nome)); }
      catch (e) { falhar(e); t.abort(); }
    });
  }

  async function lerTudo() {
    const bd = await abrir();
    const t = bd.transaction([...LISTAS, "geral"], "readonly");
    const ler = (pedido) => new Promise((resolver, falhar) => {
      pedido.onsuccess = () => resolver(pedido.result);
      pedido.onerror = () => falhar(pedido.error);
    });
    const [metas, itens, emEspera, tempos, meses, definicoes, horasPlaneadas, ultimaCopia, perfil, contagem, conselho] = await Promise.all([
      ...LISTAS.map((nome) => ler(t.objectStore(nome).getAll())),
      ler(t.objectStore("geral").get("definicoes")),
      ler(t.objectStore("geral").get("horasPlaneadas")),
      ler(t.objectStore("geral").get("ultimaCopia")),
      ler(t.objectStore("geral").get("perfil")),
      ler(t.objectStore("geral").get("contagem")),
      ler(t.objectStore("geral").get("conselho")),
    ]);
    return { metas, itens, emEspera, tempos, meses, definicoes, horasPlaneadas: horasPlaneadas || [], ultimaCopia: ultimaCopia || null, perfil: perfil || null, contagem: contagem || null, conselho: conselho || null };
  }

  function substituirTudo(dados) {
    return alterar([...LISTAS, "geral"], (lista) => {
      for (const nome of LISTAS) {
        lista(nome).clear();
        for (const x of dados[nome] || []) lista(nome).put(x);
      }
      lista("geral").put(dados.definicoes, "definicoes");
      lista("geral").put(dados.horasPlaneadas || [], "horasPlaneadas");
      // Um ficheiro sem perfil não apaga o que já está no aparelho.
      if (dados.perfil) lista("geral").put(dados.perfil, "perfil");
    });
  }

  const guardarCopia = (data) => alterar(["geral"], (lista) => lista("geral").put(data, "ultimaCopia"));
  const guardarPerfil = (perfil) => alterar(["geral"], (lista) => lista("geral").put(perfil, "perfil"));
  // O que o Claude respondeu da última vez: { data, pergunta, linhas }, ou null para apagar.
  const guardarConselho = (conselho) => alterar(["geral"], (lista) => lista("geral").put(conselho, "conselho"));
  const guardarContagem = (contagem) => alterar(["geral"], (lista) => lista("geral").put(contagem, "contagem"));
  // Fecha a contagem e regista o tempo na mesma operação, para nunca ficar registado duas vezes.
  const fecharContagem = (tempo) => alterar(["geral", "tempos"], (lista) => {
    lista("geral").delete("contagem");
    if (tempo) lista("tempos").put(tempo);
  });
  const apagarTudo = () => alterar([...LISTAS, "geral"], (lista) => {
    for (const nome of [...LISTAS, "geral"]) lista(nome).clear();
  });
  const guardar = (nome, registo) => alterar([nome], (lista) => lista(nome).put(registo));
  const guardarVarios = (nome, registos) =>
    alterar([nome], (lista) => { for (const r of registos) lista(nome).put(r); });
  // Tudo ou nada: grava e apaga na mesma operação.
  const mudarItens = (gravar, apagar) =>
    alterar(["itens"], (lista) => { for (const i of gravar) lista("itens").put(i); for (const id of apagar) lista("itens").delete(id); });
  const apagarVarios = (nome, ids) =>
    alterar([nome], (lista) => { for (const id of ids) lista(nome).delete(id); });
  const apagar = (nome, id) => alterar([nome], (lista) => lista(nome).delete(id));

  // Apagar uma meta apaga também os seus marcos, actividades e tempos.
  function apagarMeta(id, idsItens, idsTempos) {
    return alterar(["metas", "itens", "tempos"], (lista) => {
      lista("metas").delete(id);
      for (const i of idsItens) lista("itens").delete(i);
      for (const t of idsTempos) lista("tempos").delete(t);
    });
  }

  return { lerTudo, substituirTudo, guardarCopia, guardarPerfil, guardarConselho, guardarContagem, fecharContagem, apagarTudo, guardar, guardarVarios, mudarItens, apagar, apagarVarios, apagarMeta };
})();
