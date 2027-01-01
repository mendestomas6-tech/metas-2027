/* Guarda os dados no aparelho, em IndexedDB.
   Com uma conta ligada, cada gravação regista na mesma operação o que falta enviar:
   ou ficam as duas coisas guardadas, ou nenhuma. */
if (typeof Fusao === "undefined" && typeof require !== "undefined") globalThis.Fusao = require("./fusao.js");

const FabricaBD = (function () {
  "use strict";

  const LISTAS = Fusao.LISTAS;
  const TODAS = [...LISTAS, "geral", "sinc"];
  const ESTADO = "_estado"; // { chave, conta, cursor, desvio, relogio, ultimaVez }
  const { chaveDe } = Fusao;
  // Cada registo lido leva consigo os valores com que foi lido. Object.assign copia esta marca, JSON e IndexedDB ignoram-na.
  const LIDO = Symbol("lido");

  function criar({ indexedDB: idb = globalThis.indexedDB, hora = Date.now, nome: NOME = "metas-2027" } = {}) {
    let ligacao = null;
    let vistos = new Map();       // o que a app tem no ecrã: chave -> campos
    let aoGravar = () => {};      // o motor fica a saber que há algo para enviar

    function abrir() {
      if (ligacao) return Promise.resolve(ligacao);
      return new Promise((resolver, falhar) => {
        const pedido = idb.open(NOME, 4);
        // Só acrescenta o que falta. Nunca apagar aqui dados que já existam.
        pedido.onupgradeneeded = (ev) => {
          const bd = pedido.result;
          if (ev.oldVersion < 1) {
            for (const n of ["metas", "itens", "emEspera", "tempos"]) bd.createObjectStore(n, { keyPath: "id" });
            bd.createObjectStore("geral");
          }
          if (ev.oldVersion < 2) bd.createObjectStore("meses", { keyPath: "id" });
          if (ev.oldVersion < 3) for (const n of ["rotinas", "registosRotina"]) bd.createObjectStore(n, { keyPath: "id" });
          if (ev.oldVersion < 4) {
            bd.createObjectStore("sinc", { keyPath: "chave" });
            // A versão 13 da app guardava as duas partes do plano juntas.
            const geral = pedido.transaction.objectStore("geral"), antigo = geral.get("plano");
            antigo.onsuccess = () => {
              const p = antigo.result;
              if (p && p.trimestres) geral.put(p.trimestres, "trimestres");
              if (p && p.semanaMa) geral.put(p.semanaMa, "semanaMa");
              geral.delete("plano");
            };
          }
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

    /* Uma operação sobre todas as listas. "trabalho" recebe as fichas e o estado já lidos,
       e tudo o que escrever fica guardado de uma vez. */
    async function operar(trabalho) {
      const bd = await abrir();
      return new Promise((resolver, falhar) => {
        const t = bd.transaction(TODAS, "readwrite");
        let resultado, erro;
        t.oncomplete = () => resolver(resultado);
        t.onerror = t.onabort = () => falhar(erro || t.error);
        const pedido = t.objectStore("sinc").getAll();
        pedido.onsuccess = () => {
          try {
            const fichas = new Map(pedido.result.map((f) => [f.chave, f]));
            const estado = fichas.get(ESTADO) || { chave: ESTADO, conta: null, cursor: 0, desvio: 0, relogio: 0, ultimaVez: null };
            fichas.delete(ESTADO);
            resultado = trabalho({ t, fichas, estado, lista: (n) => t.objectStore(n) });
          } catch (e) { erro = e; t.abort(); }
        };
      });
    }

    const agora = (estado) => Math.round(hora() + estado.desvio);
    // Sempre a subir, mesmo que o relógio do telemóvel ande para trás.
    const tique = (estado) => (estado.relogio = Math.max(agora(estado), estado.relogio + 1));

    // Passa a ficha para a lista que a app lê.
    function mostrar(c, f) {
      const s = c.lista(f.lista);
      if (f.lista === "geral") { if (f.apagado) s.delete(f.id); else s.put(Fusao.montar("geral", f.id, f.dados), f.id); }
      else if (f.apagado) s.delete(f.id);
      else s.put(Fusao.montar(f.lista, f.id, f.dados));
      c.lista("sinc").put(f);
    }

    // Corre as gravações da app. Recolhe-as primeiro, para "limpar e voltar a pôr" não parecer uma eliminação.
    async function alterar(trabalho) {
      const pedidos = new Map(), limpas = new Set();
      trabalho((nome) => ({
        put(registo, chave) {
          const id = nome === "geral" ? chave : registo.id;
          pedidos.set(chaveDe(nome, id), { nome, id, registo: structuredClone(registo), lido: registo && registo[LIDO], original: registo });
        },
        delete(id) { pedidos.set(chaveDe(nome, id), { nome, id, registo: undefined }); },
        clear() {
          limpas.add(nome);
          for (const [k, p] of pedidos) if (p.nome === nome) pedidos.delete(k);
        },
      }));

      const novosVistos = new Map();
      const ligada = await operar((c) => {
        const activa = !!c.estado.conta;
        for (const nome of limpas) {
          if (!activa) { c.lista(nome).clear(); continue; }
          if (nome === "geral") for (const k of ["ultimaCopia", "perfil", "contagem", "conselho"]) c.lista("geral").delete(k);
          for (const f of c.fichas.values())
            if (f.lista === nome && !f.apagado && !pedidos.has(f.chave)) pedidos.set(f.chave, { nome, id: f.id, registo: undefined });
        }
        for (const [chave, { nome, id, registo, lido }] of pedidos) {
          const fora = registo === undefined || (Fusao.sincroniza(nome, id) && registo === null);
          if (!activa || !Fusao.sincroniza(nome, id)) {
            if (fora) c.lista(nome).delete(id);
            else if (nome === "geral") c.lista(nome).put(registo, id);
            else c.lista(nome).put(registo);
            continue;
          }
          const f = c.fichas.get(chave) || Fusao.fichaNova(nome, id);
          if (fora) {
            if (c.fichas.has(chave) && !f.apagado) { Fusao.apagar(f, tique(c.estado)); mostrar(c, f); }
            novosVistos.set(chave, null);
            continue;
          }
          const campos = Fusao.separar(nome, registo);
          const nova = !c.fichas.has(chave);
          // Compara com o que a pessoa tinha à frente. Um registo igual ao que foi lido é um "Anular": vale contra o estado de agora.
          // Um registo novo feito a partir da cópia de outro segue completo.
          let nomes = lido && !nova ? Fusao.mudados(nome, campos, lido) : [];
          if (!nomes.length) nomes = Fusao.mudados(nome, campos, vistos.get(chave) || (nova ? null : f.dados));
          if (nomes.length || f.apagado || nova) { Fusao.escrever(f, nomes, campos, tique(c.estado)); mostrar(c, f); }
          novosVistos.set(chave, campos);
        }
        if (activa) c.lista("sinc").put(c.estado);
        return activa;
      });
      for (const [k, v] of novosVistos) if (v) pedidos.get(k).original[LIDO] = v;
      for (const [k, v] of novosVistos) if (v) vistos.set(k, v); else vistos.delete(k);
      if (ligada) aoGravar();
    }

    /* Registos que a app cria sozinha (ex.: falha de uma rotina). Só entram se ainda não existirem e levam relógio 0,
       para nunca anularem o que a pessoa marcou noutro aparelho, mesmo que isso chegue depois. */
    async function guardarAutomaticos(nome, registos) {
      const criou = await operar((c) => {
        let n = 0;
        if (!c.estado.conta) { for (const r of registos) c.lista(nome).add(r).onerror = (ev) => { ev.preventDefault(); ev.stopPropagation(); }; return 0; }
        for (const r of registos) {
          if (c.fichas.has(chaveDe(nome, r.id))) continue;
          const f = Fusao.fichaNova(nome, r.id);
          Fusao.escrever(f, Object.keys(Fusao.separar(nome, r)), structuredClone(Fusao.separar(nome, r)), 0);
          c.fichas.set(f.chave, f);
          mostrar(c, f); n++;
        }
        return n;
      });
      if (criou) aoGravar();
    }

    /* "Anular" depois de apagar: volta só o que foi apagado. Com conta, cada registo volta com o que entretanto chegou de outro aparelho,
       e o que já tiver voltado por si fica como está. */
    async function repor(apagados) {
      const ligada = await operar((c) => {
        const activa = !!c.estado.conta;
        for (const [nome, registos] of Object.entries(apagados)) for (const r of registos) {
          if (!activa) { c.lista(nome).add(r).onerror = (ev) => { ev.preventDefault(); ev.stopPropagation(); }; continue; }
          const f = c.fichas.get(chaveDe(nome, r.id)) || Fusao.fichaNova(nome, r.id);
          if (c.fichas.has(f.chave) && !f.apagado) continue;
          const campos = c.fichas.has(f.chave) ? {} : structuredClone(Fusao.separar(nome, r));
          Fusao.escrever(f, Object.keys(campos), campos, tique(c.estado));
          mostrar(c, f);
        }
        if (activa) c.lista("sinc").put(c.estado);
        return activa;
      });
      if (ligada) aoGravar();
    }

    async function lerTudo() {
      const bd = await abrir();
      const t = bd.transaction([...LISTAS, "geral", "sinc"], "readonly");
      const ler = (pedido) => new Promise((resolver, falhar) => {
        pedido.onsuccess = () => resolver(pedido.result);
        pedido.onerror = () => falhar(pedido.error);
      });
      const geral = t.objectStore("geral");
      const [metas, itens, emEspera, tempos, meses, rotinas, registosRotina, definicoes, horasPlaneadas, trimestres, semanaMa, ultimaCopia, perfil, contagem, conselho, estado] = await Promise.all([
        ...LISTAS.map((nome) => ler(t.objectStore(nome).getAll())),
        ...["definicoes", "horasPlaneadas", "trimestres", "semanaMa", "ultimaCopia", "perfil", "contagem", "conselho"].map((k) => ler(geral.get(k))),
        ler(t.objectStore("sinc").get(ESTADO)),
      ]);
      const d = { metas, itens, emEspera, tempos, meses, rotinas, registosRotina, plano: trimestres || semanaMa ? { trimestres: trimestres || [], semanaMa: semanaMa || null } : null, definicoes, horasPlaneadas: horasPlaneadas || [], ultimaCopia: ultimaCopia || null, perfil: perfil || null, contagem: contagem || null, conselho: conselho || null };
      if (estado && estado.conta) {
        // A meio de uma descida pode haver uma tarefa cuja meta ainda não chegou: espera-se por ela.
        const ids = new Set(metas.map((m) => m.id));
        d.itens = itens.filter((i) => ids.has(i.metaId));
        d.tempos = tempos.filter((x) => ids.has(x.metaId));
        d.rotinas = rotinas.filter((x) => ids.has(x.metaId));
        const idsRotinas = new Set(d.rotinas.map((x) => x.id));
        d.registosRotina = registosRotina.filter((x) => idsRotinas.has(x.rotinaId));
        const novos = new Map();
        for (const nome of LISTAS) for (const r of d[nome]) {
          r[LIDO] = structuredClone(Fusao.separar(nome, r));
          novos.set(chaveDe(nome, r.id), r[LIDO]);
        }
        for (const [k, v] of Object.entries({ definicoes, horasPlaneadas, trimestres, semanaMa })) if (v) novos.set(chaveDe("geral", k), structuredClone(Fusao.separar("geral", v)));
        vistos = novos;
      }
      return d;
    }

    function substituirTudo(dados) {
      return alterar((lista) => {
        for (const nome of LISTAS) {
          lista(nome).clear();
          for (const x of dados[nome] || []) lista(nome).put(x);
        }
        lista("geral").put(dados.definicoes, "definicoes");
        lista("geral").put(dados.horasPlaneadas || [], "horasPlaneadas");
        const plano = dados.plano || {};
        lista("geral").put(plano.trimestres && plano.trimestres.length ? plano.trimestres : null, "trimestres");
        lista("geral").put(plano.semanaMa || null, "semanaMa");
        // Um ficheiro sem perfil não apaga o que já está no aparelho.
        if (dados.perfil) lista("geral").put(dados.perfil, "perfil");
      });
    }

    const noGeral = (chave) => (valor) => alterar((lista) => lista("geral").put(valor, chave));

    /* ---------- Só para o motor ---------- */

    const sinc = {
      aoGravar(f) { aoGravar = f; },

      async estado() {
        return operar(({ estado, fichas }) => {
          const fs = [...fichas.values()];
          return Object.assign({}, estado, {
            porEnviar: fs.filter((f) => f.pendentes.length && !f.recusado).length,
            recusados: fs.filter((f) => f.recusado).map((f) => ({ lista: f.lista, id: f.id, motivo: f.recusado })),
          });
        });
      },

      // Quantos registos há no aparelho antes de ligar a conta.
      async locais() {
        const d = await lerTudo();
        return LISTAS.reduce((n, l) => n + d[l].length, 0);
      },

      // juntar = true: o que está no aparelho sobe. false: o aparelho fica só com o que está na conta.
      async ligar(conta, juntar) {
        const d = await lerTudo();
        await operar((c) => {
          if (c.estado.conta) throw new Error("Já há uma conta ligada.");
          Object.assign(c.estado, { conta, cursor: 0 });
          const por = (lista, id, r) => c.lista("sinc").put(Fusao.fichaInicial(lista, id, r));
          for (const nome of LISTAS) {
            if (juntar) for (const r of d[nome]) por(nome, r.id, r);
            else c.lista(nome).clear();
          }
          for (const k of Fusao.GERAIS) {
            if (!juntar) c.lista("geral").delete(k);
            else if (d.definicoes) { const v = k in d ? d[k] : (d.plano || {})[k]; if (v && !(k === "trimestres" && !v.length)) por("geral", k, v); }
          }
          if (!juntar) c.lista("geral").delete("contagem");
          c.lista("sinc").put(c.estado);
        });
        vistos = new Map();
      },

      async porEnviar(limite) {
        return operar(({ fichas, estado }) => {
          // Metas primeiro e metas apagadas no fim, para nunca haver uma tarefa sem meta no servidor.
          const vez = (f) => f.lista === "geral" ? 0 : f.lista !== "metas" ? 2 : f.apagado ? 3 : 1;
          const fs = [...fichas.values()].filter((f) => f.pendentes.length && !f.recusado).sort((a, b) => vez(a) - vez(b));
          return { conta: estado.conta, desde: estado.cursor, hora: agora(estado), mudancas: structuredClone(fs.slice(0, limite).map(Fusao.paraEnviar)), faltam: Math.max(0, fs.length - limite) };
        });
      },

      // Resposta do servidor: confirma o que foi enviado e junta o que chegou. Devolve true se a app deve redesenhar.
      async receber(conta, enviadas, r) {
        return operar((c) => {
          if (c.estado.conta !== conta) return false; // a pessoa saiu entretanto
          let mudou = false;
          const recusas = new Map((r.recusados || []).map((x) => [chaveDe(x.lista, x.id), x.motivo]));
          const tocadas = new Map();
          const ficha = (lista, id) => {
            const k = chaveDe(lista, id);
            if (!c.fichas.has(k)) c.fichas.set(k, Fusao.fichaNova(lista, id));
            tocadas.set(k, c.fichas.get(k));
            return c.fichas.get(k);
          };
          for (const e of enviadas) {
            const f = ficha(e.lista, e.id);
            const motivo = recusas.get(f.chave);
            if (motivo) f.recusado = motivo;
            // Um campo mexido enquanto o pedido ia a caminho já tem outro relógio e continua por enviar.
            else f.pendentes = f.pendentes.filter((k) => f.relogios[k] !== e.relogios[k]);
          }
          for (const v of r.registos) {
            if (!Fusao.sincroniza(v.lista, v.id)) continue;
            mudou = Fusao.juntar(ficha(v.lista, v.id), v) || mudou;
            for (const t of Object.values(v.relogios)) {
              c.estado.relogio = Math.max(c.estado.relogio, t);
              c.estado.doServidor = Math.max(c.estado.doServidor || 0, t);
            }
          }
          if (!r.mais) {
            // Uma tarefa ou um tempo novo noutra meta entretanto apagada: a meta volta, para nada se perder.
            for (const f of c.fichas.values()) {
              // O mesmo para uma vez marcada numa rotina apagada. Uma falha que a app registou sozinha não a traz de volta.
              if (f.apagado || f.lista !== "registosRotina" || !f.dados.feito || !(f.relogios.feito > 2)) continue;
              const rotina = c.fichas.get(chaveDe("rotinas", f.dados.rotinaId));
              if (rotina && rotina.apagado) { Fusao.escrever(rotina, [], {}, tique(c.estado)); tocadas.set(rotina.chave, rotina); mudou = true; }
            }
            for (const f of c.fichas.values()) {
              if (f.apagado || !["itens", "tempos", "rotinas"].includes(f.lista)) continue;
              const meta = c.fichas.get(chaveDe("metas", f.dados.metaId));
              if (meta && meta.apagado) { Fusao.escrever(meta, [], {}, tique(c.estado)); tocadas.set(meta.chave, meta); mudou = true; }
            }
            c.estado.ultimaVez = r.agora;
          }
          for (const f of tocadas.values()) mostrar(c, f);
          c.estado.cursor = r.rev;
          c.estado.desvio = Math.abs(r.agora - hora()) > 2000 ? r.agora - hora() : 0;
          c.lista("sinc").put(c.estado);
          return mudou;
        });
      },

      // O relógio do telemóvel está errado: passa o que falta enviar para a hora do servidor, pela mesma ordem.
      async acertarRelogio(agoraServidor) {
        return operar((c) => {
          const diferenca = agoraServidor - hora() - c.estado.desvio;
          const porAcertar = [];
          for (const f of c.fichas.values()) for (const k of f.pendentes) if (f.relogios[k] > 2) porAcertar.push([f.relogios[k], f, k]);
          porAcertar.sort((a, b) => a[0] - b[0]);
          // Nunca antes do que este aparelho já recebeu: o servidor ignorava a alteração e os aparelhos ficavam diferentes.
          let ultimo = Math.max(c.estado.ultimaVez || 2, c.estado.doServidor || 0), antigo = null;
          for (const [t, f, k] of porAcertar) {
            // Campos gravados no mesmo toque ficam com o mesmo relógio.
            if (t !== antigo) ultimo = Math.max(ultimo + 1, Math.min(t + diferenca, agoraServidor - porAcertar.length));
            antigo = t;
            f.relogios[k] = Math.round(ultimo);
            c.lista("sinc").put(f);
          }
          c.estado.desvio = agoraServidor - hora();
          c.estado.relogio = Math.round(ultimo);
          c.lista("sinc").put(c.estado);
        });
      },

      // A base de dados da conta foi reposta de uma cópia antiga: volta a enviar e a receber tudo.
      async recomecar() {
        return operar((c) => {
          c.estado.cursor = 0;
          c.lista("sinc").put(c.estado);
          for (const f of c.fichas.values()) { f.pendentes = Object.keys(f.relogios); c.lista("sinc").put(f); }
        });
      },

      // Fichas que não coincidem com o que está na conta. Vazio = está tudo igual.
      async diferencas(registos) {
        return operar(({ fichas }) => {
          const la = new Map(registos.map((r) => [chaveDe(r.lista, r.id), r]));
          return [...fichas.values()].filter((f) => {
            const r = la.get(f.chave);
            return !r || r.apagado !== f.apagado || !Fusao.igual(r.dados, f.dados);
          }).map((f) => f.chave);
        });
      },

      // Tira tudo deste aparelho. Não apaga nada na conta.
      async limpar() {
        await operar((c) => { for (const n of TODAS) c.lista(n).clear(); });
        vistos = new Map();
      },
    };

    return {
      lerTudo, substituirTudo, guardarAutomaticos, repor, sinc,
      guardarDefinicoes: noGeral("definicoes"),
      guardarCopia: noGeral("ultimaCopia"),
      guardarPerfil: noGeral("perfil"),
      guardarConselho: noGeral("conselho"),
      guardarContagem: noGeral("contagem"),
      // Fecha a contagem e regista o tempo na mesma operação. Se era um bloco do plano e ficou completo, marca também a rotina.
      fecharContagem: (tempo, registo) => alterar((lista) => {
        lista("geral").delete("contagem");
        if (tempo) lista("tempos").put(tempo);
        if (registo) lista("registosRotina").put(registo);
      }),
      // Marca ou desmarca uma rotina e, nos blocos, o tempo que lhe corresponde.
      marcarRotina: (registo, tempo, idTempoApagar) => alterar((lista) => {
        lista("registosRotina").put(registo);
        if (tempo) lista("tempos").put(tempo);
        if (idTempoApagar) lista("tempos").delete(idTempoApagar);
      }),
      apagarRotina: (id, idsRegistos) => alterar((lista) => {
        lista("rotinas").delete(id);
        for (const r of idsRegistos) lista("registosRotina").delete(r);
      }),
      // Com conta ligada, apaga em todos os aparelhos. Para limpar só este, usar Sinc.sair().
      apagarTudo: () => alterar((lista) => { for (const nome of [...LISTAS, "geral"]) lista(nome).clear(); }),
      guardar: (nome, registo) => alterar((lista) => lista(nome).put(registo)),
      guardarVarios: (nome, registos) => alterar((lista) => { for (const r of registos) lista(nome).put(r); }),
      // rotinas: { gravar, apagar, registos }, na mesma operação.
      mudarItens: (gravar, apagar, rotinas = {}) => alterar((lista) => {
        for (const i of gravar) lista("itens").put(i);
        for (const id of apagar) lista("itens").delete(id);
        for (const r of rotinas.gravar || []) lista("rotinas").put(r);
        for (const id of rotinas.apagar || []) lista("rotinas").delete(id);
        for (const id of rotinas.registos || []) lista("registosRotina").delete(id);
      }),
      apagar: (nome, id) => alterar((lista) => lista(nome).delete(id)),
      apagarVarios: (nome, ids) => alterar((lista) => { for (const id of ids) lista(nome).delete(id); }),
      // Apagar uma meta apaga também os seus marcos, actividades, tempos e rotinas.
      apagarMeta: (id, idsItens, idsTempos, idsRotinas = [], idsRegistos = []) => alterar((lista) => {
        lista("metas").delete(id);
        for (const i of idsItens) lista("itens").delete(i);
        for (const t of idsTempos) lista("tempos").delete(t);
        for (const r of idsRotinas) lista("rotinas").delete(r);
        for (const r of idsRegistos) lista("registosRotina").delete(r);
      }),
    };
  }

  return { criar };
})();
if (typeof module !== "undefined") module.exports = FabricaBD;
else globalThis.BD = FabricaBD.criar();
