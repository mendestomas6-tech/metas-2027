/* Cópias automáticas no aparelho, para desfazer uma importação errada ou um "Apagar tudo".
   Ficam numa base à parte: nada do que apaga os dados da app lhes toca.
   Não protegem de perder o telemóvel nem de apagar a app. Para isso serve o ficheiro exportado. */
const Copias = (function () {
  "use strict";
  const MAXIMO = 5;

  const abrir = () => new Promise((resolver, falhar) => {
    const pedido = indexedDB.open("metas-2027-copias", 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore("copias", { keyPath: "id", autoIncrement: true });
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = pedido.onblocked = () => falhar(pedido.error || new Error("As cópias estão abertas noutro separador."));
  });

  async function usar(modo, trabalho) {
    const bd = await abrir();
    try {
      return await new Promise((resolver, falhar) => {
        const t = bd.transaction("copias", modo), pedido = trabalho(t.objectStore("copias"));
        t.oncomplete = () => resolver(pedido && pedido.result);
        t.onerror = t.onabort = () => falhar(t.error);
      });
    } finally { bd.close(); }
  }

  // Da mais recente para a mais antiga.
  const lista = async () => (await usar("readonly", (s) => s.getAll())).reverse();
  const apagarTodas = () => usar("readwrite", (s) => s.clear());

  // Guarda o que está na app e deixa só as últimas. Uma app vazia não ocupa o lugar de uma cópia boa.
  async function guardar(dados, motivo) {
    if (!dados.definicoes || !(dados.metas.length || dados.itens.length || dados.emEspera.length || dados.meses.length)) return;
    await usar("readwrite", (s) => {
      s.add({ quando: Date.now(), motivo, ultimaCopia: dados.ultimaCopia, conselho: dados.conselho, dados: Logica.dadosParaExportar(dados) });
      const chaves = s.getAllKeys();
      chaves.onsuccess = () => { for (const k of chaves.result.slice(0, -MAXIMO)) s.delete(k); };
    });
  }

  // Uma por semana, mesmo que não se mude nada de importante.
  async function semanal(dados) {
    const [ultima] = await lista();
    if (!ultima || Date.now() - ultima.quando > 7 * 86400000) await guardar(dados, "Cópia semanal");
  }

  return { lista, guardar, semanal, apagarTodas };
})();
