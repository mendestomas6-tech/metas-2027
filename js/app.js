/* Desenha os ecrãs e responde aos toques. */
(function () {
  "use strict";
  const L = Logica;
  const { el, svg, icone, aneis, corDaMeta, simboloDaMeta } = Elementos;
  const $ = (id) => document.getElementById(id);

  let dados = null;
  let vista = "dia";       // período escolhido no ecrã Hoje
  let dataVista = null;    // null = o período actual
  let feitasAbertas = false;
  let feitasAntes = null; // quantas do dia estavam feitas da última vez, para a luz da paisagem
  let listaAberta = false;
  let atrasosAbertos = false;
  let rotinasAbertas = false;
  let metaDoTempo = null, minutosDoTempo = 30;
  let mesVisto = null;     // "AAAA-MM"; null = o mês actual
  let mesPorGuardar = null, relogioMes = null;
  const listasCompletas = new Set();
  const barrasAntes = new Map();

  /* ---------- Avisos e gravação ---------- */

  // Com "accao" (nome e função), o aviso leva um botão e fica mais tempo. "detalhe" é uma segunda linha, mais pequena.
  function avisar(texto, accao, detalhe) {
    const a = $("aviso");
    a.replaceChildren(el("span", {}, texto, detalhe && el("small", {}, detalhe)), ...(accao ? [el("button", { type: "button", onclick: () => { a.classList.remove("visivel"); accao[1](); } }, accao[0])] : []));
    a.classList.add("visivel");
    clearTimeout(avisar.relogio);
    avisar.relogio = setTimeout(() => a.classList.remove("visivel"), accao ? 8000 : 3500);
  }

  // Guarda primeiro; só muda o ecrã se tiver ficado mesmo guardado.
  async function gravar(trabalho, mensagem) {
    try {
      await guardarMesPendente();
      await trabalho();
      dados = await BD.lerTudo();
      await registarFalhas();
      await Gestos.livre();
      desenhar();
      acompanharContagem();
      if (dados.metas.length) protegerDados();
      if (mensagem) avisar(mensagem);
      return true;
    } catch (e) {
      console.error(e);
      avisar("Não foi possível guardar. Tenta outra vez.");
      document.querySelectorAll(".a-sair").forEach((li) => li.classList.remove("a-sair"));
      return false;
    }
  }

  // Apaga e deixa anular. "apagados" são os registos que saem, por lista. Com "motivo", guarda antes uma cópia de tudo.
  async function apagarComAnular(apagados, trabalho, mensagem, motivo) {
    const ok = await gravar(async () => { if (motivo) await Copias.guardar(await BD.lerTudo(), motivo); await trabalho(); });
    if (ok) avisar(mensagem, ["Anular", () => gravar(() => BD.repor(apagados), "Ficou como estava.")]);
    return ok;
  }

  // Uma rotina por marcar num dia que já passou fica como falhada. Nunca troca o que já estava marcado.
  async function registarFalhas() {
    const falhas = L.falhasPorRegistar(dados.rotinas, dados.registosRotina, hoje());
    if (!falhas.length) return;
    try { await BD.guardarAutomaticos("registosRotina", falhas); dados.registosRotina = dados.registosRotina.concat(falhas); } catch (e) { console.error(e); }
  }

  // Só para saber que sessão acabou neste aparelho. Não identifica a pessoa.
  const aparelho = localStorage.getItem("metas-aparelho") || Math.random().toString(36).slice(2, 10);
  localStorage.setItem("metas-aparelho", aparelho);

  const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const hoje = () => L.hojeEmLuanda();
  // Antes do arranque, a app trabalha como se fosse o primeiro dia.
  const diaActivo = () => (dados.definicoes && hoje() < dados.definicoes.inicio ? dados.definicoes.inicio : hoje());
  const itensDe = (id) => dados.itens.filter((i) => i.metaId === id);
  const rotinasDe = (id) => dados.rotinas.filter((r) => r.metaId === id);
  const registosDe = (rotinas) => dados.registosRotina.filter((x) => rotinas.some((r) => r.id === x.rotinaId));
  // Com as rotinas incluídas. Serve para as percentagens; as listas usam só as tarefas.
  const contasDe = (id) => L.contas(dados).filter((i) => i.metaId === id);
  const porOrdem = (lista) => lista.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const ordemSeguinte = (lista) => Math.max(0, ...lista.map((x) => x.ordem || 0)) + 1;
  const estadoDe = (meta) =>
    L.estadoMeta(contasDe(meta.id), hoje(), dados.tempos.some((t) => t.metaId === meta.id));

  /* ---------- Janelas ---------- */

  const poucoMovimento = matchMedia("(prefers-reduced-motion: reduce)");
  let aFechar = 0, porGravar = false;

  function abrirJanela(...conteudo) {
    const j = $("janela");
    clearTimeout(aFechar);
    j.classList.remove("a-fechar");
    porGravar = false;
    j.replaceChildren(...conteudo.filter(Boolean));
    mostrador = null;
    if (!j.open) { $("aviso").classList.remove("visivel"); j.showModal(); }
    // O cursor começa no título, para nenhum botão abrir com o anel azul à volta.
    const titulo = $("janela-titulo");
    if (titulo && !j.querySelector("[autofocus]")) { titulo.tabIndex = -1; titulo.focus({ preventScroll: true }); }
  }

  // Desce a janela e só depois a fecha.
  function fecharJanela() {
    const j = $("janela");
    clearTimeout(aFechar);
    const fim = () => { j.classList.remove("a-fechar"); if (j.open) j.close(); };
    // Mostra o menu, para se ver a cápsula com o tempo que falta.
    if (mostrador) { mostrador = null; document.body.classList.remove("sem-menu"); acompanharContagem(); }
    if (poucoMovimento.matches) return fim();
    j.classList.add("a-fechar");
    aFechar = setTimeout(fim, 230);
  }

  // Tocar no fundo é o mesmo que Cancelar. Se havia alterações, dá para voltar a elas.
  function sairDaJanela() {
    const j = $("janela"), havia = porGravar, conteudo = [...j.childNodes];
    if (j.classList.contains("a-fechar")) return;
    fecharJanela();
    if (havia) avisar("Não guardado", ["Retomar", () => { abrirJanela(...conteudo); porGravar = true; }]);
  }

  {
    const j = $("janela");
    const fora = (e) => {
      const c = j.getBoundingClientRect();
      return e.target === j && (e.clientX < c.left || e.clientX > c.right || e.clientY < c.top || e.clientY > c.bottom);
    };
    // Puxar a folha para baixo, a partir do topo, é o mesmo que tocar fora.
    let puxar = null;
    j.addEventListener("touchstart", (e) => {
      const y = e.touches[0].clientY;
      puxar = e.touches.length === 1 && j.scrollTop <= 0 && !j.classList.contains("com-teclado") && !e.target.closest("button, input, textarea, select")
        && y - j.getBoundingClientRect().top < 72 && y >= j.getBoundingClientRect().top ? { y, d: 0 } : null;
    }, { passive: true });
    j.addEventListener("touchmove", (e) => {
      if (!puxar) return;
      puxar.d = Math.max(0, e.touches[0].clientY - puxar.y);
      e.preventDefault();
      j.style.translate = `0 ${puxar.d}px`;
    }, { passive: false });
    for (const tipo of ["touchend", "touchcancel"]) j.addEventListener(tipo, () => {
      if (!puxar) return;
      const fechar = tipo === "touchend" && puxar.d > 90;
      puxar = null;
      if (fechar) { sairDaJanela(); setTimeout(() => { j.style.translate = ""; }, 260); }
      else j.style.translate = "";
    });
    let comecouFora = false; // arrastar de dentro para fora não fecha
    j.addEventListener("pointerdown", (e) => { comecouFora = fora(e); });
    j.addEventListener("click", (e) => {
      if (comecouFora && fora(e)) return sairDaJanela();
      if (e.target.closest("form button") && !e.target.closest(".botoes")) porGravar = true;
    });
    j.addEventListener("cancel", (e) => { if (e.target !== j) return; e.preventDefault(); sairDaJanela(); });
    /* Com o teclado aberto, a janela passa a caber na parte do ecrã que se vê.
       Usa só as medidas da parte visível, porque no iPhone as do ecrã inteiro mudam com o teclado. */
    const vista = window.visualViewport;
    const alturas = new Map(); // a maior altura vista em cada largura, ou seja, sem teclado
    // Com o teclado aberto, tocar num botão tira o cursor do texto: a janela só volta ao lugar depois de o teclado fechar,
    // senão fugia debaixo do dedo e o toque perdia-se.
    const medir = (fechou) => {
      const largura = window.innerWidth;
      alturas.set(largura, Math.max(alturas.get(largura) || 0, window.innerHeight, vista.height));
      const f = document.activeElement;
      const aEscrever = f && f.matches("textarea, input:not([type=date], [type=checkbox], [type=file])");
      const aberto = (!!aEscrever || (fechou !== true && j.classList.contains("com-teclado"))) && vista.scale < 1.05 && alturas.get(largura) - vista.height > 120;
      j.classList.toggle("com-teclado", aberto);
      j.style.setProperty("--vista-topo", vista.offsetTop + "px");
      j.style.setProperty("--vista-altura", vista.height + "px");
    };
    // Falha conhecida das apps instaladas no iPhone: depois do teclado, o ecrã fica mais baixo do que devia.
    const endireitar = () => {
      if (j.open || !navigator.standalone || window.innerHeight >= (alturas.get(window.innerWidth) || 0) - 4) return;
      const y = window.scrollY;
      document.body.style.display = "none";
      void document.body.offsetHeight;
      document.body.style.display = "";
      window.scrollTo(0, y);
    };
    if (vista) {
      for (const tipo of ["resize", "scroll"]) vista.addEventListener(tipo, medir);
      document.addEventListener("focusin", medir);
      document.addEventListener("focusout", () => { setTimeout(() => { medir(true); endireitar(); }, 700); });
      j.addEventListener("close", () => setTimeout(() => { medir(true); endireitar(); }, 350));
      medir();
    }
    for (const tipo of ["input", "change"]) j.addEventListener(tipo, () => { porGravar = true; });
  }

  function confirmar(titulo, texto, botao, accao) {
    abrirJanela(
      el("h2", { id: "janela-titulo" }, titulo),
      el("p", {}, texto),
      el("div", { classe: "botoes" },
        el("button", { type: "button", onclick: fecharJanela, autofocus: true }, "Cancelar"),
        el("button", { type: "button", classe: "perigo", onclick: () => { fecharJanela(); accao(); } }, botao)));
  }

  function campo(rotulo, entrada, ajuda) {
    return el("label", { classe: "campo" }, el("span", {}, rotulo), entrada,
      ajuda && el("small", {}, ajuda));
  }

  function formulario(titulo, corpo, aoGuardar, aoApagar, botao = "Guardar", emBaixo = false) {
    let ocupado = false;
    abrirJanela(el("form", {
      onsubmit: async (ev) => {
        ev.preventDefault();
        if (ocupado) return;
        ocupado = true;
        const feito = await aoGuardar(); // null quer dizer que já abriu outra janela
        if (feito) fecharJanela();
        else ocupado = false;
      },
    },
      !emBaixo && el("div", { classe: "botoes barra-folha" },
        el("button", { type: "button", classe: "redondo cinza", "aria-label": "Cancelar", onclick: fecharJanela }, icone("fechar")),
        el("h2", { id: "janela-titulo" }, titulo),
        el("button", { type: "submit", classe: "principal" }, botao)),
      emBaixo && el("h2", { id: "janela-titulo" }, titulo),
      corpo,
      emBaixo && el("div", { classe: "botoes" },
        el("button", { type: "button", onclick: fecharJanela }, "Cancelar"),
        el("button", { type: "submit", classe: "principal" }, botao)),
      aoApagar && el("button", { type: "button", classe: "apagar", onclick: aoApagar }, "Apagar")));
  }

  const entradaTexto = (valor, maximo) =>
    el("input", { type: "text", valor, maxlength: maximo || 120, required: true, autocomplete: "off" });

  function textoLimpo(entrada) {
    const t = entrada.value.trim();
    entrada.setCustomValidity(t ? "" : "Escreve alguma coisa.");
    if (!t) { entrada.reportValidity(); entrada.setCustomValidity(""); }
    return t;
  }

  /* ---------- Formulários ---------- */

  function editarMeta(meta) {
    const nome = entradaTexto(meta ? meta.nome : "");
    const prazo = el("input", { type: "date", required: true, max: dados.definicoes.fim, valor: meta ? meta.prazo : dados.definicoes.fim });
    const area = el("select", {}, Object.entries(L.AREAS).map(([k, v]) => el("option", { value: k }, v)));
    area.value = meta ? meta.area : "pessoal";
    const peso = el("input", { type: "number", inputmode: "numeric", min: 1, max: 100, step: 1, required: true, valor: meta ? meta.peso : 15 });
    const efeito = el("p", { classe: "efeito", "aria-live": "polite" });

    const proposta = () => Object.assign({}, meta || { id: "nova", ordem: ordemSeguinte(dados.metas) }, {
      nome: nome.value.trim(), prazo: prazo.value, area: area.value, peso: Number(peso.value),
    });
    const calcular = () => {
      const nova = proposta();
      if (!(nova.peso > 0)) { efeito.textContent = ""; return; }
      const metas = dados.metas.filter((m) => m.id !== nova.id).concat(nova);
      const total = metas.reduce((s, m) => s + m.peso, 0);
      const antes = L.percentagem(L.progressoGlobal(dados.metas, L.contas(dados)));
      const depois = L.percentagem(L.progressoGlobal(metas, L.contas(dados)));
      efeito.textContent = `Vale ${Math.round(nova.peso / total * 100)}% do teu ano.` +
        (antes === depois ? "" : ` O progresso global passa de ${antes}% para ${depois}%.`);
    };
    peso.addEventListener("input", calcular);
    calcular();

    formulario(meta ? "Editar meta" : "Nova meta", [
      campo("Nome", nome),
      campo("Prazo", prazo),
      campo("Área", area),
      campo("Peso", peso, "Quanto maior o impacto na tua vida, maior o peso."),
      efeito,
    ], async () => {
      if (!textoLimpo(nome)) return false;
      const m = proposta();
      if (!meta) m.id = novoId();
      return gravar(() => BD.guardar("metas", m), "Meta guardada.");
    }, meta && (() => {
      const n = itensDe(meta.id).length;
      confirmar("Apagar esta meta?",
        (n === 0 ? `"${meta.nome}" será apagada.`
          : `"${meta.nome}" será apagada, com ${n === 1 ? "o que tem lá dentro" : `os seus ${n} marcos e actividades`}.`) + " Antes, a app guarda uma cópia neste aparelho.",
        "Apagar", async () => {
          const saem = { metas: dados.metas.filter((m) => m.id === meta.id), itens: itensDe(meta.id), tempos: dados.tempos.filter((t) => t.metaId === meta.id),
            rotinas: rotinasDe(meta.id), registosRotina: registosDe(rotinasDe(meta.id)) };
          const ids = (lista) => saem[lista].map((x) => x.id);
          const ok = await apagarComAnular(saem, async () => {
            await BD.apagarMeta(meta.id, ids("itens"), ids("tempos"), ids("rotinas"), ids("registosRotina"));
            // Muda de ecrã antes do aviso, porque mudar de ecrã esconde os avisos com botão.
            if (location.hash !== "#/metas") await new Promise((r) => { window.addEventListener("hashchange", r, { once: true }); location.hash = "#/metas"; });
          }, "Meta apagada", "Antes de apagar uma meta");
          return ok;
        });
    }));
  }

  // meta = null quando se abre pelo botão "+": a meta escolhe-se no formulário.
  function editarItem(meta, item, tipoInicial = "diaria") {
    const marco = !item && tipoInicial === "marco";
    const texto = entradaTexto(item ? item.texto : "", 160);
    const metas = L.ordenarMetas(dados.metas, dados.itens, diaActivo());
    const escolhaMeta = el("select", {}, metas.map((m) => el("option", { value: m.id }, m.nome)));
    escolhaMeta.value = item ? item.metaId : meta ? meta.id : metas[0].id;
    const tipo = el("select", {}, Object.entries(L.TIPOS).map(([k, v]) => el("option", { value: k }, v.nome)));
    tipo.value = item ? item.tipo : tipoInicial;
    const prazo = el("input", { type: "date", required: true, max: dados.definicoes.fim, valor: item ? item.prazo : diaActivo() });
    const pontos = el("input", { type: "number", inputmode: "decimal", min: 0.01, max: 100, step: "any", required: true,
      valor: item ? Math.round(item.pontos * 100) / 100 : L.TIPOS[tipoInicial].pontos });
    const notaPrazo = el("small", { "aria-live": "polite" });
    const efeito = el("p", { classe: "efeito", "aria-live": "polite" });
    let mexeuNosPontos = !!item;

    const niveis = el("div", { classe: "niveis", role: "group", "aria-label": "Impacto" },
      [["Pequeno", 1], ["Médio", 3], ["Grande", 10]].map(([nome, valor]) =>
        el("button", { type: "button", "data-pontos": valor, "aria-pressed": "false", onclick: () => {
          pontos.value = valor; mexeuNosPontos = true; calcular();
        } }, nome)));

    // Repetição: só ao criar uma actividade diária.
    const diasEscolhidos = new Set();
    const ate = el("input", { type: "date", max: dados.definicoes.fim, valor: dados.metas.find((m) => m.id === escolhaMeta.value).prazo });
    let mexeuNoFim = false;
    const campoAte = campo("Repetir até", ate);
    const semana = el("div", { classe: "niveis dias" }, [["S", 1, "Segunda"], ["T", 2, "Terça"], ["Q", 3, "Quarta"], ["Q", 4, "Quinta"], ["S", 5, "Sexta"], ["S", 6, "Sábado"], ["D", 0, "Domingo"]]
      .map(([letra, n, nome]) => {
        const b = el("button", { type: "button", "aria-label": nome, "aria-pressed": "false", onclick: () => {
          if (!diasEscolhidos.delete(n)) diasEscolhidos.add(n);
          b.setAttribute("aria-pressed", String(diasEscolhidos.has(n)));
          calcular();
        } }, letra);
        return b;
      }));
    const repetir = el("div", { role: "group", "aria-label": "Repetir nestes dias" }, el("span", {}, "Repetir nestes dias (opcional)"), semana, campoAte);
    const campoPontos = el("div", {}, campo("Impacto em pontos", pontos, "Quanto mais te aproxima da meta, mais pontos."), niveis);

    const emSerie = () => !item && tipo.value === "diaria" && diasEscolhidos.size > 0;

    // Devolve o que vai ser guardado: um item, ou todos os da série.
    function propostas() {
      const base = Object.assign({}, item || { feito: false, feitoEm: null }, { metaId: escolhaMeta.value, texto: texto.value.trim(), tipo: tipo.value });
      if (emSerie()) {
        const datas = prazo.value && ate.value ? L.datasDaSerie(prazo.value, ate.value, [...diasEscolhidos]) : [];
        return datas.map((d) => Object.assign({}, base, { prazo: d, pontos: L.PONTOS_DA_SERIE / datas.length }));
      }
      const valor = Number(pontos.value);
      return [Object.assign(base, {
        // Se os pontos não foram mudados, mantém o valor exacto que já tinham.
        pontos: item && valor === Math.round(item.pontos * 100) / 100 ? item.pontos : valor,
        prazo: prazo.value && L.ajustarPrazo(tipo.value, prazo.value, dados.definicoes.fim),
      })];
    }

    function calcular() {
      const serie = emSerie();
      repetir.hidden = !!item || tipo.value !== "diaria";
      campoAte.hidden = !serie;
      campoPontos.hidden = serie;
      pontos.disabled = serie;
      for (const b of niveis.children) b.setAttribute("aria-pressed", String(b.dataset.pontos === pontos.value));
      const novos = propostas();
      notaPrazo.textContent = !serie && novos[0].prazo && novos[0].prazo !== prazo.value
        ? `Conta até ${L.formatarData(novos[0].prazo)}, o fim ${tipo.value === "semanal" ? "da semana" : "do mês"}.` : "";
      if (serie && !novos.length) { efeito.textContent = "Não há nenhum desses dias entre as duas datas."; return; }
      if (!novos.every((n) => n.pontos > 0)) { efeito.textContent = ""; return; }
      const itens = contasDe(escolhaMeta.value);
      const antes = L.percentagem(L.progressoMeta(itens));
      const depois = L.percentagem(L.progressoMeta(itens.filter((i) => !item || i.id !== item.id).concat(novos)));
      efeito.textContent = (serie ? `${novos.length} ${novos.length === 1 ? "vez" : "vezes"}. Todas juntas valem ${L.PONTOS_DA_SERIE} pontos. ` : "") +
        (antes === depois ? "" : `O progresso desta meta passa de ${antes}% para ${depois}%.`);
    }
    tipo.addEventListener("change", () => {
      if (!mexeuNosPontos) pontos.value = L.TIPOS[tipo.value].pontos;
      calcular();
    });
    escolhaMeta.addEventListener("change", () => {
      if (!mexeuNoFim) ate.value = dados.metas.find((m) => m.id === escolhaMeta.value).prazo;
      calcular();
    });
    pontos.addEventListener("input", () => { mexeuNosPontos = true; calcular(); });
    prazo.addEventListener("input", calcular);
    ate.addEventListener("input", () => { mexeuNoFim = true; calcular(); });
    calcular();

    const campoPrazo = campo(item || marco ? "Prazo" : "Dia", prazo);
    campoPrazo.append(notaPrazo);
    formulario(item ? "Editar" : marco ? "Novo marco" : "Nova actividade", [
      campo("O que é", texto),
      (!meta || item) && campo("Meta", escolhaMeta),
      campoPrazo,
      repetir,
      el("details", {}, el("summary", {}, item || marco ? `Tipo e impacto: ${L.TIPOS[tipo.value].nome.toLowerCase()}, ${L.formatarPontos(Number(pontos.value))}` : "Mais opções"), campo("Tipo", tipo), campoPontos),
      efeito,
    ].filter(Boolean), async () => {
      if (!textoLimpo(texto)) return false;
      const novos = propostas();
      if (!novos.length) return false;
      // O que se repete guarda-se como rotina: falhar um dia não acumula.
      if (emSerie()) return gravar(() => BD.guardar("rotinas", { id: novoId(), metaId: escolhaMeta.value, texto: texto.value.trim(), inicio: prazo.value, fim: ate.value,
        dias: [...diasEscolhidos], minutos: null, hora: null, bloco: false, contaNoLimite: false, acumula: false, pontos: L.PONTOS_DA_SERIE }), "Rotina guardada.");
      const prontos = novos.map((n) => Object.assign(n, item ? { editada: true, prazoSuposto: false } : { id: novoId() }));
      return gravar(() => BD.guardarVarios("itens", prontos), prontos.length > 1 ? `${prontos.length} actividades guardadas.` : "Guardado.");
    }, item && (() => apagarItem(item)));
  }

  /* ---------- Falar, organizar e guardar ---------- */

  const contexto = () => ({ metas: dados.metas, itens: dados.itens, hoje: diaActivo(), fim: dados.definicoes.fim });
  const areaTexto = (valor, exemplo, linhas) =>
    el("textarea", { rows: linhas, maxlength: 8000, placeholder: exemplo, "aria-labelledby": "janela-titulo", valor });

  let ultimaTroca = null; // para anular, enquanto a app estiver aberta

  // O "+" abre aqui. O microfone é o do teclado do iPhone; tocar nele põe o cursor no texto.
  // Uma tarefa guarda-se logo, para hoje se nada for dito; várias, ou uma repetição, passam pela confirmação.
  function adicionar(meta, inicial = "") {
    const h = diaActivo(), { inicio, fim } = dados.definicoes, amanha = L.somarDias(h, 1);
    const texto = areaTexto(inicial, "Ex.: ligar ao João", 2);
    const atalho = (simbolo, nome, accao) => el("button", { type: "button", onclick: accao }, icone(simbolo), nome);
    const escolhaMeta = el("select", {}, el("option", { value: "" }, "Escolhe a meta"), porOrdem(dados.metas).map((m) => el("option", { value: m.id }, m.nome)));
    escolhaMeta.value = meta ? meta.id : "";
    const prazo = el("input", { type: "date", min: inicio, max: fim, valor: h });
    const outroDia = campo("Dia", prazo), nota = el("p", { classe: "nota", "aria-live": "polite" });
    // Até ele escolher, a meta e o dia seguem o que está escrito.
    let mexeuNaMeta = !!meta, mexeuNoDia = false, aberto = false;
    const dias = el("div", { classe: "niveis escolher-dia", role: "group", "aria-label": "Dia" }, [["Hoje", h], ["Amanhã", amanha], ["Outro dia", ""]].map(([nome, d]) =>
      el("button", { type: "button", "data-dia": d, disabled: d > fim, onclick: () => { mexeuNoDia = true; aberto = !d; if (d) prazo.value = d; mostrar(); if (!d) prazo.focus(); } }, nome)));
    const mostrar = () => {
      const d = prazo.value, outro = aberto || (d !== h && d !== amanha);
      for (const b of dias.children) b.setAttribute("aria-pressed", String(outro ? !b.dataset.dia : b.dataset.dia === d));
      outroDia.hidden = !outro;
      nota.textContent = d < h ? "Esse dia já passou: entra em atraso." : d === h ? "Se não a fizeres hoje, fica em atraso." : "";
    };
    const ler = () => Organizar.organizar(texto.value, contexto());
    const seguir = () => {
      const t = ler()[0];
      if (!mexeuNaMeta) escolhaMeta.value = t && t.metaId || "";
      if (!mexeuNoDia) { prazo.value = t && !t.semData ? t.prazo : h; aberto = false; }
      mostrar();
    };
    texto.addEventListener("input", seguir);
    escolhaMeta.addEventListener("change", () => { mexeuNaMeta = true; });
    prazo.addEventListener("input", () => { mexeuNoDia = aberto = true; mostrar(); });
    formulario("Nova tarefa", [
      texto,
      el("p", { classe: "nota dica-curta" }, icone("microfone"), "Uma ou várias, a escrever ou a ditar."),
      dias, outroDia, campo("Conta para a meta", escolhaMeta), nota,
      el("details", { classe: "outras-formas" }, el("summary", {}, "Outras formas"), el("div", { classe: "atalhos" },
        atalho("enviar", "Pedir ao Claude", () => {
          if (!textoLimpo(texto)) return;
          const c = contexto();
          pedirAoClaude((comLista) => Organizar.pedidoDeAlteracoes(texto.value, c, comLista), Organizar.mexeNaLista(texto.value), () => adicionar(meta, texto.value));
        }),
        atalho("colar", "Colar resposta", () => colarResposta()),
        atalho("editar", "Preencher à mão", () => editarItem(meta, null)),
        ultimaTroca && atalho("limpar", "Anular a última resposta", anularTroca))),
    ], async () => {
      if (!textoLimpo(texto)) return false;
      const voltar = () => adicionar(meta, texto.value);
      // Uma resposta do Claude colada aqui também serve.
      const resposta = /```|^\s*(\+|(feito|data|nome|apagar) [a-z]\d[a-z])/im.test(texto.value) && Organizar.lerResposta(texto.value, contexto());
      if (resposta) { confirmarTudo(resposta, voltar); return null; }
      const novas = ler();
      if (!novas.length) { recusar(texto, "Não encontrei nenhuma tarefa."); return false; }
      const uma = novas.length === 1;
      if (!prazo.value || !prazo.checkValidity()) { recusar(prazo, "Escolhe um dia deste ano."); return false; }
      for (const t of novas) {
        if (mexeuNaMeta && escolhaMeta.value) t.metaId = escolhaMeta.value;
        // O dia escolhido vale para a única tarefa, ou para as que não trazem dia no texto.
        if (mexeuNoDia && !t.dias.length && (uma || t.semData)) { t.tipo = uma && t.prazo === prazo.value ? t.tipo : "diaria"; t.prazo = prazo.value; t.semData = false; }
      }
      if (!uma || novas[0].dias.length) { confirmarTudo({ novas, alteracoes: [], duvidas: [] }, voltar); return null; }
      if (!novas[0].metaId) { recusar(escolhaMeta, "Escolhe a meta para contar na percentagem."); return false; }
      const { novos } = Organizar.paraGuardar(novas, dados.itens, novoId, dados.rotinas);
      if (!novos.length) { recusar(texto, "Já tens esta tarefa nesse dia."); return false; }
      if (!await gravar(() => BD.guardarVarios("itens", novos))) return false;
      const t = novos[0];
      avisar((t.prazo < h ? "Em atraso: " : t.prazo === h ? "Para hoje: " : t.prazo === amanha ? "Para amanhã: " : `Até ${L.formatarData(t.prazo)}: `) + t.texto,
        ["Anular", () => gravar(() => BD.apagar("itens", t.id), "Ficou como estava.")]);
      return true;
    });
    seguir();
    porGravar = !!inicial;
  }

  function recusar(campo, recado) {
    campo.setCustomValidity(recado);
    campo.reportValidity();
    campo.setCustomValidity("");
  }

  const NOMES_DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const descreverRepeticao = (t) => (t.dias.length === 7 ? "Todos os dias" : t.dias.slice().sort((a, b) => (a || 7) - (b || 7)).map((n) => NOMES_DIAS[n]).join(", ")) + ` até ${L.formatarData(t.ate)}`;

  // Nada muda sem passar por aqui. Tudo pode ser corrigido ou retirado.
  function confirmarTudo({ novas, alteracoes, duvidas }, voltar, ditos = []) {
    const lista = el("ul", { classe: "propostas" });
    const vivas = new Map(), mudancas = new Map();
    const actualizar = () => {
      const n = vivas.size + mudancas.size, apagam = [...mudancas.values()].filter((a) => a.accao === "apagar").length;
      $("janela-titulo").textContent = !alteracoes.length ? (n === 1 ? "1 tarefa" : `${n} tarefas`) : n === 1 ? "1 alteração" : `${n} alterações`;
      const b = $("janela").querySelector("[type=submit]");
      b.disabled = !n;
      b.textContent = !alteracoes.length ? "Guardar" : apagam ? `Aplicar e apagar ${apagam}` : "Aplicar";
      b.classList.toggle("perigo", apagam > 0);
    };
    const retirar = (linha) => el("button", { type: "button", classe: "redondo", "aria-label": "Retirar esta linha", onclick: () => { vivas.delete(linha()); mudancas.delete(linha()); linha().remove(); actualizar(); } }, icone("fechar"));

    // Primeiro o que apaga, para não passar despercebido.
    const ordem = ["apagar", "feito", "data", "nome"];
    for (const a of alteracoes.slice().sort((x, y) => ordem.indexOf(x.accao) - ordem.indexOf(y.accao))) {
      const [simbolo, verbo, resto] = {
        apagar: ["lixo", "Apagar", a.vezes > 1 ? `Todas as ${a.vezes} por fazer` : null],
        feito: ["certo", "Marcar como feita", a.prazo && L.formatarData(a.prazo)],
        data: ["hoje", "Mudar a data", a.de && `${L.formatarData(a.de)} → ${L.formatarData(a.para)}`],
        nome: ["editar", "Mudar o nome", `→ ${a.para}`],
      }[a.accao];
      const linha = el("li", { classe: "mudanca " + a.accao }, el("i", {}, icone(simbolo)),
        el("div", {}, el("small", {}, verbo), el("strong", {}, a.texto), resto && el("span", {}, resto)), retirar(() => linha));
      mudancas.set(linha, a);
      lista.append(linha);
    }

    for (const t of novas) {
      const texto = entradaTexto(t.texto, 160);
      texto.setAttribute("aria-label", "Tarefa");
      const meta = el("select", { required: true, "aria-label": "Meta" }, el("option", { value: "" }, "Escolhe a meta"), porOrdem(dados.metas).map((m) => el("option", { value: m.id }, m.nome)));
      meta.value = t.metaId || "";
      const prazo = el("input", { type: "date", required: true, "aria-label": "Dia", min: dados.definicoes.inicio, max: dados.definicoes.fim, valor: t.prazo });
      const nota = el("small", {});
      const notas = () => {
        const fim = prazo.value && L.ajustarPrazo(t.tipo, prazo.value, dados.definicoes.fim);
        nota.replaceChildren([t.tipo !== "diaria" && L.TIPOS[t.tipo].nome, t.tipo !== "marco" && fim && fim !== prazo.value && `conta até ${L.formatarData(fim)}`,
          t.semData && prazo.value === t.prazo && "Sem data dita, fica para hoje", t.dataMudada && prazo.value === t.prazo && "A data dita ficava fora do plano"].filter(Boolean).join(", "));
      };
      prazo.addEventListener("input", notas);
      notas();
      const repete = t.dias.length > 0 && el("button", { type: "button", classe: "repete", onclick: () => { t.dias = []; repete.remove(); } },
        descreverRepeticao(t), icone("fechar"), el("span", { classe: "so-leitor" }, "Retirar a repetição"));
      const linha = el("li", {},
        el("div", { classe: "proposta-topo" }, texto, retirar(() => linha)),
        el("div", { classe: "proposta-campos" }, meta, prazo), repete, nota);
      vivas.set(linha, () => Object.assign({}, t, { texto: texto.value.trim(), metaId: meta.value, prazo: prazo.value && L.ajustarPrazo(t.dias.length ? "diaria" : t.tipo, prazo.value, dados.definicoes.fim) }));
      lista.append(linha);
    }
    formulario("Tarefas", [
      ditos.length > 0 && el("div", { classe: "resposta" }, ditos.map((l) => el("p", {}, l))),
      el("p", { classe: "nota" }, "Confirma antes de guardar."), lista,
      duvidas.length > 0 && el("details", { classe: "duvidas", open: !novas.length && !alteracoes.length }, el("summary", {}, duvidas.length === 1 ? "1 linha ficou de fora" : `${duvidas.length} linhas ficaram de fora`),
        duvidas.map((x) => el("p", {}, x.linha.slice(0, 120), el("small", {}, x.razao)))),
      voltar && el("button", { type: "button", classe: "ligacao", onclick: voltar }, "Voltar ao texto"),
    ].filter(Boolean), async () => {
      for (const campo of lista.querySelectorAll(".proposta-topo input")) if (!textoLimpo(campo)) return false;
      const { novos, rotinas, repetidas } = Organizar.paraGuardar([...vivas.values()].map((ler) => ler()), dados.itens, novoId, dados.rotinas);
      const jaHavia = repetidas ? ` ${repetidas} já ${repetidas === 1 ? "existia" : "existiam"}.` : "";
      const troca = Organizar.prepararAlteracoes([...mudancas.values()], novos, dados.itens, diaActivo(), rotinas);
      if (!troca.gravar.length && !troca.apagar.length && !rotinas.length) { avisar(jaHavia ? "Nada de novo." + jaHavia : "Não há dias entre essas datas."); return !!jaHavia; }
      const n = novos.length + rotinas.length + mudancas.size;
      const quantas = [novos.length && `${novos.length} ${novos.length === 1 ? "tarefa" : "tarefas"}`, rotinas.length && `${rotinas.length} ${rotinas.length === 1 ? "rotina" : "rotinas"}`].filter(Boolean).join(" e ");
      const ok = await gravar(() => BD.mudarItens(troca.gravar, troca.apagar, { gravar: rotinas }));
      if (!ok) return false;
      ultimaTroca = troca;
      avisar((mudancas.size ? (n === 1 ? "1 alteração feita" : `${n} alterações feitas`) : `${quantas} ${n === 1 ? "guardada" : "guardadas"}`) + (jaHavia ? "." + jaHavia : ""), ["Anular", anularTroca]);
      return true;
    }, null, "Guardar", true);
    actualizar();
    porGravar = true;
  }

  async function anularTroca() {
    const troca = ultimaTroca;
    if (!troca) return;
    if ($("janela").open) fecharJanela();
    const { gravar: repor, apagar, rotinas, registos } = Organizar.anular(troca, dados.itens, dados.rotinas, dados.registosRotina);
    if (await gravar(() => BD.mudarItens(repor, apagar, { apagar: rotinas, registos }), "Ficou como estava.")) ultimaTroca = null;
  }

  // Resume o que vai sair do telefone; "Ver" mostra tudo. Só sai com Enviar ou Copiar.
  const passos = (actual) => el("ol", { classe: "passos" }, ["Enviar", "Copiar a resposta", "Colar aqui"].map((nome, n) =>
    el("li", { classe: n < actual ? "feito" : n === actual ? "agora" : "", "aria-current": n === actual ? "step" : null }, el("i", {}, n < actual ? icone("certo") : String(n + 1)), nome)));
  let ultimoPedido = null; // { texto, pergunta }

  function pedirAoClaude(fazer, comLista, voltar, pergunta) {
    const partilhar = navigator.maxTouchPoints > 0 && navigator.share;
    const caixa = el("pre", { classe: "vai-sair" });
    const levar = comLista !== null && el("input", { type: "checkbox", checked: comLista, onchange: () => { caixa.textContent = fazer(levar.checked); } });
    caixa.textContent = fazer(comLista);
    const seguir = () => { ultimoPedido = { texto: caixa.textContent, pergunta }; colarResposta(true, !!pergunta); };
    const copiar = async () => {
      try { await navigator.clipboard.writeText(caixa.textContent); } catch {
        caixa.parentNode.open = true;
        getSelection().selectAllChildren(caixa);
        if (!document.execCommand("copy")) { avisar("Não deu para copiar. Selecciona o texto à mão."); return; }
      }
      seguir();
    };
    const enviar = async () => {
      try { await navigator.share({ text: caixa.textContent }); seguir(); }
      catch (e) { if (e.name !== "AbortError") copiar(); }
    };
    abrirJanela(
      el("h2", { id: "janela-titulo" }, pergunta || "Pedir ao Claude"),
      passos(0),
      !levar ? "" : el("label", { classe: "interruptor" }, el("span", {}, "Levar a minha lista", el("small", {}, "Para poder mudar o que já existe")), levar),
      el("details", {}, el("summary", {}, "Ver tudo o que sai do telefone"), caixa),
      partilhar && el("p", { classe: "nota" }, "Escolhe o Claude na lista. Se não aparecer, usa Copiar."),
      el("div", { classe: "botoes" },
        el("button", { type: "button", onclick: voltar || fecharJanela }, voltar ? "Voltar" : "Cancelar"),
        partilhar && el("button", { type: "button", onclick: copiar }, "Copiar"),
        el("button", { type: "button", classe: "principal", onclick: partilhar ? enviar : copiar }, partilhar ? "Enviar" : "Copiar")));
  }

  /* Um toque em Colar chega; a caixa de texto fica para quando o iPhone não deixar.
     Numa pergunta, as frases do Claude ficam guardadas nos Gráficos. */
  function colarResposta(enviado, eraPergunta) {
    const texto = areaTexto("", "Ou cola aqui à mão", 2);
    const ler = async () => {
      if (ultimoPedido && texto.value.trim() === ultimoPedido.texto.trim()) { recusar(texto, "Isto ainda é o pedido. Copia primeiro a resposta do Claude."); return false; }
      const r = Organizar.lerResposta(texto.value, contexto());
      const ditos = eraPergunta || /^\W*conselho/im.test(texto.value) ? Organizar.lerConselhos(texto.value) : [];
      const mudancas = r && (r.novas.length || r.alteracoes.length || (!ditos.length && r.duvidas.length));
      if (!mudancas && !ditos.length) { recusar(texto, "Não encontrei nada para usar neste texto. Copia a resposta toda."); return false; }
      if (ditos.length) {
        const conselho = { data: hoje(), pergunta: (eraPergunta && ultimoPedido && ultimoPedido.pergunta) || "Resposta do Claude", linhas: ditos };
        if (!await gravar(() => BD.guardarConselho(conselho))) return false;
      }
      if (mudancas) confirmarTudo(r, null, ditos);
      else mostrarConselho();
      return true;
    };
    texto.addEventListener("paste", () => setTimeout(ler));
    formulario("Resposta do Claude", [
      passos(enviado ? 1 : 2),
      enviado && el("p", { classe: "nota" }, "No Claude, toca em copiar no bloco da resposta e volta aqui. ", el("a", { href: "https://claude.ai/new", target: "_blank", rel: "noopener" }, "Abrir o Claude")),
      navigator.clipboard && navigator.clipboard.readText && el("button", { type: "button", classe: "colar", onclick: async () => {
        try { texto.value = await navigator.clipboard.readText(); } catch { texto.focus(); return; }
        ler();
      } }, icone("colar"), "Colar resposta"),
      texto,
    ].filter(Boolean), async () => (textoLimpo(texto) && await ler() ? null : false), null, "Continuar");
  }

  function mostrarConselho() {
    const c = dados.conselho;
    abrirJanela(
      el("h2", { id: "janela-titulo" }, c.pergunta),
      el("div", { classe: "resposta" }, c.linhas.map((l) => el("p", {}, l))),
      el("p", { classe: "nota" }, "Fica guardado nos Gráficos."),
      el("div", { classe: "botoes" }, el("button", { type: "button", classe: "principal", onclick: fecharJanela }, "Fechar")));
  }

  function apagarItem(item) {
    const apagar = (itens) => apagarComAnular({ itens }, () => BD.apagarVarios("itens", itens.map((i) => i.id)), "Apagado");
    const irmaos = item.serieId ? dados.itens.filter((i) => i.serieId === item.serieId && !i.feito) : [];
    if (irmaos.length < 2) {
      confirmar("Apagar?", `"${item.texto}" será apagado.`, "Apagar", () => apagar([item]));
      return;
    }
    const opcao = (nome, itens) => el("button", { type: "button", classe: "perigo", onclick: () => { fecharJanela(); apagar(itens); } }, nome);
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Apagar?"),
      el("p", {}, `"${item.texto}" repete-se. O que já fizeste fica.`),
      el("div", { classe: "botoes empilhados" },
        opcao(`Só a de ${L.formatarData(item.prazo)}`, [item]),
        opcao(`Todas as ${irmaos.length} por fazer`, irmaos),
        el("button", { type: "button", onclick: fecharJanela }, "Cancelar")));
  }

  function editarEspera(registo) {
    const nome = entradaTexto(registo ? registo.nome : "");
    const nota = el("input", { type: "text", valor: registo ? registo.nota || "" : "", maxlength: 160, autocomplete: "off" });
    formulario(registo ? "Editar" : "Pôr em espera", [campo("Nome", nome), campo("Nota (opcional)", nota)], async () => {
      if (!textoLimpo(nome)) return false;
      const r = Object.assign({}, registo || { id: novoId(), ordem: ordemSeguinte(dados.emEspera) },
        { nome: nome.value.trim(), nota: nota.value.trim() });
      return gravar(() => BD.guardar("emEspera", r), "Guardado.");
    }, registo && (() => confirmar("Apagar?", `"${registo.nome}" será apagado.`, "Apagar",
      () => apagarComAnular({ emEspera: [registo] }, () => BD.apagar("emEspera", registo.id), "Apagado"))));
  }

  /* ---------- Perfil ---------- */

  // Corta ao centro e reduz. Passar pelo canvas também tira a localização da fotografia.
  async function reduzirFoto(ficheiro) {
    const url = URL.createObjectURL(ficheiro);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const lado = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement("canvas");
      c.width = c.height = 320;
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 320, 320);
      g.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, 320, 320);
      return c.toDataURL("image/jpeg", 0.85);
    } finally { URL.revokeObjectURL(url); }
  }

  function editarPerfil() {
    const actual = dados.perfil || { nome: "", foto: null };
    let foto = actual.foto;
    const nome = entradaTexto(actual.nome, 40);
    nome.autocomplete = "given-name";
    const moldura = el("div", { classe: "moldura" });
    const tirar = el("button", { type: "button", onclick: () => { foto = null; mostrar(); } }, "Retirar");
    const escolher = el("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
      const f = escolher.files[0];
      escolher.value = "";
      if (!f) return;
      try { foto = await reduzirFoto(f); mostrar(); }
      catch { avisar("Não foi possível abrir essa imagem."); }
    } });
    const mostrar = () => { moldura.replaceChildren(retrato({ foto })); tirar.hidden = !foto; };
    mostrar();
    formulario("Perfil", [moldura, escolher,
      el("div", { classe: "botoes-foto" }, el("button", { type: "button", onclick: () => escolher.click() }, "Escolher fotografia"), tirar),
      campo("Nome", nome, "O nome e a fotografia ficam só neste aparelho e no ficheiro que exportares.")], async () => {
      if (!textoLimpo(nome)) return false;
      return gravar(() => BD.guardarPerfil({ nome: nome.value.trim(), foto }), "Perfil guardado.");
    });
  }

  /* ---------- Importar ---------- */

  // Pede ao browser para não apagar os dados quando faltar espaço. Basta uma vez por abertura.
  let protegido = false;
  function protegerDados() {
    if (protegido || !(navigator.storage && navigator.storage.persist)) return;
    protegido = true;
    navigator.storage.persist().catch(() => {});
  }

  // Para o que substitui ou apaga tudo: guarda primeiro uma cópia e deixa anular.
  async function gravarComCopia(motivo, trabalho, mensagem) {
    const havia = dados.metas.length || dados.itens.length || dados.emEspera.length || dados.meses.length;
    const ok = await gravar(async () => { await Copias.guardar(await BD.lerTudo(), motivo); await trabalho(); });
    if (ok) avisar(mensagem, havia ? ["Anular", async () => { const [c] = await Copias.lista(); if (c) reporCopia(c); }] : null);
    return ok;
  }

  const reporCopia = (c) => gravarComCopia("Antes de repor", async () => {
    await BD.substituirTudo(L.validarDados(c.dados));
    if (c.ultimaCopia) await BD.guardarCopia(c.ultimaCopia);
    await BD.guardarConselho(c.conselho || null);
  }, "Dados repostos.");

  async function verCopias() {
    let copias;
    try { copias = await Copias.lista(); } catch (e) { console.error(e); avisar("Não foi possível abrir as cópias."); return; }
    const quando = (c) => { const d = new Date(c.quando); return `${L.formatarData(L.hojeEmLuanda(d))}, ${new Intl.DateTimeFormat("pt-PT", { timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit" }).format(d)}`; };
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Cópias automáticas"),
      el("p", { classe: "nota" }, copias.length ? "As últimas 5, guardadas só neste aparelho. Toca numa para a repor." : "Ainda não há cópias. A app guarda uma por semana e antes de substituir ou apagar tudo."),
      copias.length > 0 && el("div", { classe: "opcoes formatos" }, copias.map((c) => {
        const feitas = c.dados.itens.filter((i) => i.feito).length;
        return opcao("limpar", 1, quando(c), `${c.motivo}. ${c.dados.metas.length} metas, ${feitas} de ${c.dados.itens.length} feitas`, { accao: () => confirmar("Repor esta cópia?",
          `Os dados da app voltam a como estavam a ${quando(c)}. Os de agora ficam guardados numa cópia.`, "Repor", () => reporCopia(c)) });
      })),
      el("div", { classe: "botoes" },
        copias.length > 0 && el("button", { type: "button", classe: "perigo", onclick: () => confirmar("Apagar as cópias?", "Os dados da app não mudam. As cópias não se recuperam.", "Apagar", async () => {
          try { await Copias.apagarTodas(); avisar("Cópias apagadas."); } catch (e) { console.error(e); avisar("Não foi possível apagar as cópias."); }
        }) }, "Apagar cópias"),
        el("button", { type: "button", onclick: fecharJanela }, "Fechar")));
  }

  async function importar(ficheiro) {
    let novos;
    try {
      let lido;
      try { lido = JSON.parse(await ficheiro.text()); }
      catch { throw new Error("O ficheiro não é um JSON válido."); }
      novos = L.validarDados(lido);
    } catch (e) {
      confirmarErro(e.message);
      return;
    }
    if (novos.modo === "juntar") { mostrarPlano(novos); return; }
    const guardar = async () => {
      const ok = await gravarComCopia("Antes de importar", async () => { await BD.substituirTudo(novos); await BD.guardarCopia(hoje()); }, "Dados importados.");
      if (!ok) return;
      location.hash = "#/hoje";
    };
    const vazio = !dados.metas.length && !dados.itens.length && !dados.emEspera.length && !dados.meses.length;
    if (vazio) return guardar();
    confirmar("Substituir tudo?",
      `O ficheiro tem ${novos.metas.length} metas e ${novos.itens.length} marcos e actividades. Os dados que tens agora na app saem, mas ficam numa cópia automática.${emTodos()}`,
      "Substituir", guardar);
  }

  // Um plano junta-se ao que já existe. Primeiro mostra o que entra, muda e sai.
  function mostrarPlano(plano) {
    let j;
    try { j = L.juntarPlano(dados, plano); L.validarDados(L.dadosParaExportar(j.dados)); }
    catch (e) { console.error(e); confirmarErro("O plano não encaixa no que tens na app."); return; }
    const conta = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`, nome = (x) => x.nome || x.texto;
    const grupoDe = (titulo, { metas, itens, rotinas = [] }, aberto) => {
      if (!(metas.length + itens.length + rotinas.length)) return null;
      const resumo = [metas.length && conta(metas.length, "meta", "metas"), itens.length && conta(itens.length, "tarefa", "tarefas"), rotinas.length && conta(rotinas.length, "rotina", "rotinas")].filter(Boolean).join(", ");
      return el("details", { open: aberto }, el("summary", {}, `${titulo}: ${resumo}`), el("ul", { classe: "do-plano" }, [...metas, ...itens, ...rotinas].map((x) => el("li", {}, nome(x), x.prazo && el("small", {}, L.formatarData(x.prazo))))));
    };
    const grupos = [grupoDe("Entram", j.entram), grupoDe("Mudam", j.mudam), grupoDe("Saem", j.saem, true)].filter(Boolean);
    if (!grupos.length) {
      abrirJanela(el("h2", { id: "janela-titulo" }, "Nada a mudar"), el("p", {}, "Este plano já está na app."),
        el("div", { classe: "botoes" }, el("button", { type: "button", classe: "principal", onclick: fecharJanela }, "Fechar")));
      return;
    }
    formulario("Juntar o plano", [
      el("p", { classe: "nota" }, "O que já fizeste, os tempos e as páginas do Mês ficam como estão."),
      ...grupos,
      j.ficam.length > 0 && el("p", { classe: "nota" }, `Ficam, porque têm registos ou tarefas tuas: ${j.ficam.map(nome).join(", ")}.`),
    ].filter(Boolean), async () => {
      // Lê outra vez, para não perder o que tenha mudado com a janela aberta.
      const ok = await gravarComCopia("Antes de juntar o plano", async () => BD.substituirTudo(L.juntarPlano(await BD.lerTudo(), plano).dados), "Plano na app.");
      if (ok) location.hash = "#/hoje";
      return ok;
    }, null, "Juntar");
  }

  function confirmarErro(mensagem) {
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Não foi possível importar"),
      el("p", {}, mensagem),
      el("p", {}, "Os teus dados não foram alterados."),
      el("div", { classe: "botoes" }, el("button", { type: "button", classe: "principal", onclick: fecharJanela }, "Fechar")));
  }

  const botaoImportar = (classe) =>
    el("button", { type: "button", classe, onclick: () => $("ficheiro").click() }, "Importar");

  /* ---------- Ecrãs ---------- */

  // A barra parte do valor que tinha da última vez, para se ver a subir.
  function barra(fraccao, nome) {
    const p = L.percentagem(fraccao);
    const antes = barrasAntes.has(nome) ? barrasAntes.get(nome) : p;
    barrasAntes.set(nome, p);
    const cheio = el("span");
    cheio.style.width = antes + "%";
    if (antes !== p) requestAnimationFrame(() => requestAnimationFrame(() => { cheio.style.width = p + "%"; }));
    return el("div", { classe: "barra", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": p, "aria-label": nome }, cheio);
  }

  // Fotografia do perfil, ou um boneco neutro enquanto não houver.
  const retrato = (perfil) => perfil && perfil.foto ? el("img", { classe: "retrato", src: perfil.foto, alt: "" })
    : el("i", { classe: "retrato" }, icone("pessoa"));

  /* Versículos: começa num diferente em cada dia, muda sozinho e também ao tocar. */
  let qualVersiculo = Math.floor(Date.now() / 86400000) % VERSICULOS.length;
  const versiculo = el("button", { type: "button", classe: "versiculo", onclick: () => mudarVersiculo() });
  function mudarVersiculo() {
    qualVersiculo = (qualVersiculo + 1) % VERSICULOS.length;
    const antigo = versiculo.lastElementChild;
    for (const x of [...versiculo.children]) if (x !== antigo) x.remove();
    antigo.className = "sai";
    setTimeout(() => antigo.remove(), 600);
    mostrarVersiculo("entra");
    contarVersiculo();
  }
  function mostrarVersiculo(classe) {
    const [texto, onde] = VERSICULOS[qualVersiculo];
    versiculo.setAttribute("aria-label", `${texto} ${onde}. Toca para ver outro.`);
    versiculo.append(el("span", { classe }, el("q", { classe: texto.length > 40 ? "longo" : null }, texto), el("cite", {}, onde)));
  }
  function contarVersiculo() {
    clearInterval(contarVersiculo.relogio);
    contarVersiculo.relogio = setInterval(() => { if (!document.hidden && !$("janela").open && !poucoMovimento.matches) mudarVersiculo(); }, 12000);
  }
  mostrarVersiculo("");
  contarVersiculo();

  const paisagem = Paisagem.criar((escuro) => $("topo").classList.toggle("ceu-escuro", escuro));
  if (paisagem) {
    // Arrastar o cabeçalho para os lados muda a hora do dia; ao largar, volta à hora certa.
    const topo = $("topo");
    let dedo = null, arrastou = false;
    topo.classList.add("viva");
    topo.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.target.closest(".topo :is(a, button)")) return;
      dedo = { id: e.pointerId, x: e.clientX, hora: paisagem.hora() };
      arrastou = false;
    });
    topo.addEventListener("pointermove", (e) => {
      if (!dedo || e.pointerId !== dedo.id) return;
      const dx = e.clientX - dedo.x;
      if (!arrastou && Math.abs(dx) < 8) return;
      if (!arrastou) { arrastou = true; topo.setPointerCapture(e.pointerId); }
      paisagem.arrastar(dx, dedo.hora);
    });
    for (const tipo of ["pointerup", "pointercancel"]) topo.addEventListener(tipo, () => { if (dedo && arrastou) paisagem.largar(); dedo = null; });
    topo.addEventListener("click", (e) => {
      if (arrastou) { arrastou = false; e.stopPropagation(); e.preventDefault(); return; } // foi um arrasto, não um toque
      if (!e.target.closest(".versiculo") || !e.detail) return;
      const c = paisagem.tela.getBoundingClientRect();
      paisagem.onda(e.clientX - c.left, e.clientY - c.top);
    }, true);
  }

  // Preenche o cabeçalho fixo, que fica fora do ecrã que desliza.
  // "nome" é o que toma o lugar do título quando o bloco com o nome já passou para cima.
  function cabecalho(titulo, cena, { voltar, porCima, nome: nomeLongo } = {}) {
    document.title = `${nomeLongo || titulo} · Metas 2027`;
    const topo = $("topo");
    if (topo.dataset.cena !== cena) {
      topo.dataset.cena = cena;
      if (!paisagem) topo.replaceChildren(el("div", { classe: "nuvens" }), Cenas.cena(cena), versiculo, el("div", { classe: "topo" }));
      else {
        if (!paisagem.tela.isConnected) topo.replaceChildren(paisagem.tela, versiculo, el("div", { classe: "topo" }));
        paisagem.mostrar(cena);
      }
    }
    const nome = dados && dados.perfil && dados.perfil.nome;
    const copia = dados && dados.definicoes && L.precisaDeCopia(dados.ultimaCopia, hoje());
    topo.lastElementChild.replaceChildren(...[
      voltar && el("a", { href: voltar, classe: "redondo", "aria-label": "Voltar", onclick: () => { aVoltar = true; } }, icone("voltar")),
      el("div", {}, porCima && el("small", {}, porCima),
        nomeLongo ? el("h1", { tabindex: -1, "aria-label": `${titulo}: ${nomeLongo}` }, el("span", { classe: "t-ecra" }, titulo), el("span", { classe: "t-nome" }, nomeLongo))
          : el("h1", { tabindex: -1 }, titulo)),
      cena !== "definicoes" && el("a", { href: "#/definicoes", classe: "redondo conta", "data-copia": copia && "sim", "data-nome": nome }, retrato(dados.perfil)),
    ].filter(Boolean));
    mostrarSinal();
  }

  // Quando está tudo bem, não se vê nada. O sinal da conta passa à frente do da cópia.
  function mostrarSinal() {
    const b = document.querySelector("#topo .conta"), s = Conta.sinal(), linha = $("estado-conta");
    if (linha) linha.textContent = s.texto;
    const avisos = document.querySelector(".linha-avisos b"); // a conta só fica pronta depois do primeiro desenho
    if (avisos) avisos.textContent = estadoDosAvisos();
    if (!b) return;
    b.classList.toggle("com-aviso", s.nivel === "problema" || (!s.nivel && !!b.dataset.copia));
    b.classList.toggle("com-espera", s.nivel === "espera");
    b.querySelectorAll(".sinal").forEach((x) => x.remove());
    if (s.nivel === "espera") b.append(el("i", { classe: "sinal" }, icone("nuvem")));
    b.setAttribute("aria-label", (b.dataset.nome ? `Perfil de ${b.dataset.nome} e definições` : "Perfil e definições") + (s.nivel ? `. ${s.texto}` : b.dataset.copia ? ", falta fazer uma cópia" : ""));
  }

  function etiquetaEstado(estado) {
    const [classe, sinal] = { "Atrasada": ["atrasada", "alerta"], "Concluída": ["concluida", "certo"], "Em curso": ["curso"] }[estado] || [""];
    return el("span", { classe: "estado " + classe }, sinal && icone(sinal), estado);
  }

  function ecraVazio(titulo, cena) {
    cabecalho(titulo, cena);
    return [
      el("section", { classe: "vazio" },
        el("p", {}, "Ainda não há metas."),
        el("div", { classe: "botoes empilhados" },
          !Conta.ligada() && el("button", { type: "button", classe: "principal", onclick: entrarNaConta }, "Entrar na conta"),
          el("button", { type: "button", classe: Conta.ligada() && "principal", onclick: comecarDoZero }, "Criar a primeira meta"),
          botaoImportar("")),
        // navigator.standalone só existe no iPhone e no iPad.
        navigator.standalone === false && el("p", { classe: "nota" }, Conta.ligada() ? "Para a teres no ecrã principal: Partilhar, Adicionar ao ecrã principal." : "Para a teres no ecrã principal: Partilhar, Adicionar ao ecrã principal. Sem conta, faz isso antes de criar metas: o que fica aqui não passa para lá."))];
  }

  async function comecarDoZero() {
    const fim = "2027-12-31", inicio = hoje() > fim ? fim : hoje();
    if (dados.definicoes || await gravar(() => BD.guardarDefinicoes({ inicio, fim, limiteSemanal: 240 }))) editarMeta(null);
  }

  function editarLimite() {
    const horas = el("input", { type: "number", inputmode: "decimal", min: 0.5, max: 80, step: 0.5, required: true, valor: dados.definicoes.limiteSemanal / 60 });
    formulario("Limite por semana", [campo("Horas", horas, "Conta o tempo das sessões e dos blocos de estudo.")],
      () => gravar(() => BD.guardarDefinicoes(Object.assign({}, dados.definicoes, { limiteSemanal: Math.round(Number(horas.value) * 60) })), "Guardado."));
  }

  /* ---------- Conta ---------- */

  const emTodos = () => (Conta.ligada() ? " Vale para todos os aparelhos ligados a esta conta." : "");

  function entrarNaConta() {
    const email = el("input", { type: "text", autocomplete: "username", autocapitalize: "none", autocorrect: "off", spellcheck: "false", required: true, valor: Conta.email() });
    const palavra = el("input", { type: "password", autocomplete: "current-password", required: true });
    const erro = el("p", { classe: "efeito", role: "alert" });
    formulario("Entrar", [
      el("p", { classe: "nota" }, "As tuas metas passam a ficar também na tua conta, para as teres em todos os teus aparelhos. Quem gere a base de dados consegue vê-las."),
      campo("Nome ou email", email), campo("Palavra-passe", palavra), erro,
      el("p", { classe: "nota" }, "Esqueceste-te? Pede a quem te criou a conta."),
    ], async () => {
      erro.classList.remove("erro");
      erro.textContent = "A ligar…";
      aEntrar = true;
      const r = await Conta.entrar(email.value.trim(), palavra.value);
      if (r.perguntar && r.preparada) { await juntarConta("juntar"); return true; }
      if (r.perguntar) { decidirConta(r.naConta); return null; }
      aEntrar = false;
      if (r.erro) { erro.classList.add("erro"); erro.textContent = r.erro; return false; }
      await reler();
      avisar("Conta ligada.");
      setTimeout(verEntrada, 400);
      return true;
    }, null, "Entrar");
  }

  let aEntrar = false, aVerEntrada = false, entradaDepoisDe = 0;
  async function juntarConta(modo) {
    try { await guardarMesPendente(); await Copias.guardar(await BD.lerTudo(), "Antes de entrar na conta"); }
    catch (e) { console.error(e); aEntrar = false; Conta.cancelar(); avisar("Não foi possível guardar uma cópia. Nada mudou."); return; }
    avisar("A ligar…");
    const r = await Conta.decidir(modo);
    aEntrar = false;
    await reler();
    avisar(r.erro || (r.porEnviar ? "Conta ligada. O que falta enviar segue sozinho." : r.igual ? "Conta ligada. Está tudo igual nos dois lados." : "Conta ligada, mas há diferenças. Exporta uma cópia e diz ao Claude."));
    setTimeout(verEntrada, 400);
  }

  // Um plano à espera na conta junta-se uma vez, com cópia antes. O que já está feito fica como está.
  async function verEntrada() {
    if (aEntrar || aVerEntrada || Date.now() < entradaDepoisDe || !dados || !Conta.emDia() || ocupado() || localStorage.getItem("metas-entrada") === Conta.email()) return;
    aVerEntrada = true;
    try {
      const entradas = await Conta.entradas();
      if (!entradas.length) {
        // O plano pode ser posto na conta depois da primeira entrada: procura de 5 em 5 minutos, durante uma semana.
        const desde = Number(localStorage.getItem("metas-entrada-desde")) || Date.now();
        localStorage.setItem("metas-entrada-desde", desde);
        if (Date.now() - desde < 7 * 86400000) { entradaDepoisDe = Date.now() + 300000; return; }
      }
      for (const x of entradas) {
        const plano = L.validarDados(x.dados);
        if (plano.modo !== "juntar") continue;
        const agora = L.juntarPlano(await BD.lerTudo(), plano);
        L.validarDados(L.dadosParaExportar(agora.dados));
        if ([agora.entram, agora.mudam, agora.saem].some((g) => Object.values(g).some((l) => l.length))) {
          if (!await gravarComCopia("Antes de juntar o plano", async () => BD.substituirTudo(L.juntarPlano(await BD.lerTudo(), plano).dados), "Plano na app.")) return;
        }
        await Conta.fecharEntrada(x);
      }
      localStorage.setItem("metas-entrada", Conta.email());
    } catch (e) { console.error(e); entradaDepoisDe = Date.now() + 60000; } finally { aVerEntrada = false; } // tenta outra vez daqui a um minuto
  }

  // Este aparelho já tem dados: nada sobe sem a pessoa dizer.
  function decidirConta(naConta) {
    let decidido = false;
    const fazer = (modo) => { decidido = true; fecharJanela(); juntarConta(modo); };
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Juntar os dados à conta?"),
      el("p", {}, `Este aparelho já tem metas. Juntam-se à conta de ${Conta.email()}? Confirma que a conta é tua.`),
      el("p", { classe: "nota" }, "Antes disso, a app guarda uma cópia neste aparelho."),
      el("div", { classe: "botoes empilhados" },
        el("button", { type: "button", classe: "principal", onclick: () => fazer("juntar") }, "Juntar os dados"),
        naConta !== false && el("button", { type: "button", classe: "perigo", onclick: () => fazer("usar-conta") }, "Usar só os da conta"),
        el("button", { type: "button", onclick: fecharJanela }, "Cancelar")));
    $("janela").addEventListener("close", () => { if (!decidido) { aEntrar = false; Conta.cancelar(); } }, { once: true });
  }

  function sairDaConta() {
    const fazer = async (forcar) => {
      let r;
      try { await guardarMesPendente(); r = await Conta.sair(forcar); } catch (e) { console.error(e); avisar("Não foi possível sair. Tenta outra vez."); return; }
      if (!r.ok) {
        confirmar("Sair e perder alterações?", `Há ${r.porEnviar} por enviar. Se saíres agora, perdem-se. Espera por internet para as enviar.`, "Sair na mesma", () => fazer(true));
        return;
      }
      await Copias.apagarTodas().catch(console.error); // as cópias também são da conta
      await reler();
      location.hash = "#/hoje";
      avisar("Saíste da conta.");
    };
    confirmar("Sair da conta?", "As metas, o perfil e as cópias saem deste aparelho. Na conta fica tudo, menos o nome e a fotografia.", "Sair", () => fazer(false));
  }

  function mudarPalavra() {
    const nova = el("input", { type: "password", autocomplete: "new-password", minlength: 8, required: true });
    const erro = el("p", { classe: "efeito", role: "alert" });
    formulario("Mudar palavra-passe", [campo("Nova palavra-passe", nova, "Pelo menos 8 caracteres. Guarda-a no telemóvel."), erro], async () => {
      const r = await Conta.mudarPalavra(nova.value);
      if (r.erro) { erro.classList.add("erro"); erro.textContent = r.erro; return false; }
      avisar("Palavra-passe mudada.");
      return true;
    });
  }

  function verEstadoDaConta() {
    const { accao, texto } = Conta.sinal();
    if (accao === "entrar") return entrarNaConta();
    if (accao === "ver") {
      const nomes = Conta.recusados().map(({ lista, id }) => { const x = (dados[lista] || []).find((y) => y.id === id); return x ? x.nome || x.texto || "Registo" : "Registo"; });
      abrirJanela(el("h2", { id: "janela-titulo" }, "Não foi aceite"), el("p", {}, "Fica só neste aparelho. Abre e volta a guardar, para tentar outra vez."),
        el("ul", { classe: "do-plano" }, nomes.map((n) => el("li", {}, n))), el("div", { classe: "botoes" }, el("button", { type: "button", classe: "principal", onclick: fecharJanela }, "Fechar")));
      return;
    }
    Conta.tentar();
    avisar(texto);
  }

  function ecraMetas() {
    if (!dados.definicoes) return ecraVazio("Metas", "metas");
    const h = diaActivo();
    const falta = L.diasEntre(hoje(), dados.definicoes.inicio);
    return [
      cabecalho("Metas", "metas"),
      resumoDoAno(h),
      falta > 0 && el("p", { classe: "nota modo-teste" },
        `Modo de teste. A contagem começa a ${L.formatarData(dados.definicoes.inicio)}, ${falta === 1 ? "amanhã" : `daqui a ${falta} dias`}.`),
      el("div", { classe: "widget lista-metas" }, L.ordenarMetas(dados.metas, dados.itens, diaActivo()).map((m) => cartaoMeta(m, h))),
      el("section", { classe: "widget opcoes fim-das-metas" },
        opcao("mais", 1, "Nova meta", null, { accao: () => editarMeta(null) }),
        opcao("relogio", 0, "Em espera", null, { valor: String(dados.emEspera.length), accao: verEspera })),
    ];
  }

  function verEspera() {
    abrirJanela(
      el("div", { classe: "botoes barra-folha" },
        el("button", { type: "button", classe: "redondo cinza", "aria-label": "Fechar", onclick: fecharJanela }, icone("fechar")),
        el("h2", { id: "janela-titulo" }, "Em espera"),
        el("button", { type: "button", onclick: () => editarEspera(null) }, "Juntar")),
      el("p", { classe: "nota" }, "Não conta para o progresso."),
      el("ul", { classe: "linhas" }, porOrdem(dados.emEspera).map((e) => el("li", {}, el("button", { type: "button", classe: "linha-botao", onclick: () => editarEspera(e) }, el("span", {}, e.nome, e.nota && el("small", {}, e.nota)))))));
  }

  function resumoDoAno(h) {
    const p = L.progressoGlobal(dados.metas, L.contas(dados));
    const marcos = dados.itens.filter((i) => i.tipo === "marco");
    const atrasados = dados.itens.filter((i) => L.estaAtrasado(i, h)).length;
    return el("section", { classe: "widget resumo curto" },
      el("div", { classe: "resumo-topo" }, el("span", {}, "O meu ano"), el("strong", {}, L.umaCasa(p) + "%")),
      barra(p, "Progresso global"),
      el("p", {}, `${marcos.filter((i) => i.feito).length} de ${marcos.length} marcos` + (atrasados ? `, ${atrasados} em atraso` : "")));
  }

  // Um prazo perto diz-se em dias; um prazo longe diz-se pela data.
  const prazoCurto = (prazo, h) => {
    const texto = L.descreverPrazo(prazo, h).replace(/^é /, "");
    return Math.abs(L.diasEntre(h, prazo)) <= 7 ? texto[0].toUpperCase() + texto.slice(1) : L.formatarData(prazo);
  };

  function cartaoMeta(m, h) {
    const itens = itensDe(m.id), p = L.progressoMeta(contasDe(m.id)), rotinas = rotinasDe(m.id);
    const prox = L.proximaAccao(itens, h);
    const estado = estadoDe(m);
    return el("a", { href: "#/metas/" + encodeURIComponent(m.id), classe: "cartao " + corDaMeta(m) },
      el("i", { classe: "anel" }, aneis([{ chave: "meta" + m.id, fraccao: p, cor: "var(--cor)" }], { tamanho: 60, grossura: 4.5, nome: "" }),
        el("b", {}, L.percentagem(p) + "%")),
      el("div", { classe: "cartao-texto" },
        el("h2", {}, m.nome),
        el("p", {}, prox ? prox.texto : rotinas.length ? rotinas[0].texto : itens.length ? "Tudo feito." : "Ainda sem marcos."),
        // Só se assinala o que foge ao normal: atrasada ou concluída.
        estado === "Concluída" ? etiquetaEstado(estado)
          : prox && L.diasEntre(h, prox.prazo) <= 7 && el("small", { classe: L.estaAtrasado(prox, h) ? "atraso" : "" }, prazoCurto(prox.prazo, h))),
      icone("voltar"));
  }

  const espera = (ms) => new Promise((r) => setTimeout(r, ms));

  // Um ponto vai do sítio tocado até ao anel do dia.
  function voarParaOAnel(id) {
    const de = $(id), ate = document.querySelector(".w-aneis .aneis");
    if (!de || !ate || Gestos.calmo.matches) return;
    const a = de.getBoundingClientRect(), b = ate.getBoundingClientRect(), ponto = el("i", { classe: "ponto-feito" });
    document.body.append(ponto);
    const em = (r, t) => `translate(${Math.max(20, Math.min(innerWidth - 20, r.left + r.width / 2)) - 7}px, ${r.top + r.height / 2 - 7}px) scale(${t})`;
    ponto.animate([{ transform: em(a, 1.2) }, { transform: em(b, .7) }], { duration: 460, easing: "cubic-bezier(.5,0,.2,1)" }).finished.finally(() => ponto.remove());
  }

  async function marcar(i, feito) {
    const noHoje = $("ecra").dataset.dia, atrasado = i.prazo < diaActivo(), ano = anoAgora();
    const antes = L.percentagem(L.progressoMeta(contasDe(i.metaId)));
    const linha = $("item-" + i.id);
    if (noHoje && feito) voarParaOAnel("item-" + i.id);
    if (linha && linha.closest("li")) linha.closest("li").classList.toggle("a-sair", feito);
    // Fica logo guardado; o ecrã só se refaz depois de a linha sair.
    const ok = await gravar(async () => {
      await BD.guardar("itens", Object.assign({}, i, { feito, feitoEm: feito ? diaActivo() : null }));
      if (noHoje && feito) await espera(480);
    });
    if (!ok || !feito) return ok;
    const meta = dados.metas.find((m) => m.id === i.metaId);
    const depois = L.percentagem(L.progressoMeta(contasDe(i.metaId)));
    if (depois === 100 && antes < 100) { celebrar(); avisar(`${meta.nome}: concluída`, noHoje && ["Anular", () => marcar(dados.itens.find((x) => x.id === i.id), false)]); }
    else if (noHoje) {
      const fechou = !atrasado && diaFechado();
      if (fechou) celebrar();
      avisar(fechou ? "Dia fechado" : "Feito: " + i.texto, ["Anular", () => marcar(dados.itens.find((x) => x.id === i.id), false)],
        fechou ? "Feito: " + i.texto : atrasado && anoMudou(ano) || depois > antes && `${antes}% → ${depois}%`);
    } else if (depois > antes) avisar(`${antes}% → ${depois}%`);
    return ok;
  }

  function diaFechado() {
    const h = diaActivo();
    const r = L.itensDoPeriodo(dados.itens, h, h, h), { certas } = L.rotinasDoDia(dados, h);
    return r.feitas.length + certas.length > 0 && !r.porFazer.length && certas.every((v) => v.feito);
  }

  // Um brilho breve no bloco dos anéis.
  function celebrar() {
    const w = document.querySelector(".w-aneis");
    if (w) w.classList.add("celebra");
  }

  // Com mostrarMeta, a linha diz a que meta pertence em vez de mostrar os pontos.
  function linhaItem(i, h, mostrarMeta) {
    const id = "item-" + i.id;
    const meta = dados.metas.find((m) => m.id === i.metaId);
    const caixa = el("input", { type: "checkbox", id, checked: i.feito, onchange: async () => {
      if (!await marcar(i, caixa.checked)) caixa.checked = i.feito;
    } });
    const tipo = i.tipo === "marco" ? (mostrarMeta ? "Marco, " : "") : i.serieId ? "Repetida, " : L.TIPOS[i.tipo].nome + ", ";
    const quando = i.feito
      ? (i.feitoEm ? "feito a " + L.formatarData(i.feitoEm) : "feito")
      : `${L.formatarData(i.prazo)}, ${L.descreverPrazo(i.prazo, h)}`;
    caixa.setAttribute("aria-label", i.texto);
    return el("li", { classe: corDaMeta(meta) + (i.feito ? " feito" : "") },
      el("label", { for: id, classe: "so-caixa" }, caixa),
      el("button", { type: "button", classe: "linha-texto", "aria-label": "Abrir: " + i.texto, onclick: () => abrirTarefa(meta, i) },
        el("span", { classe: "texto" }, i.texto),
        mostrarMeta && el("small", { classe: "da-meta" }, el("i"), meta.nome),
        el("small", { classe: L.estaAtrasado(i, h) ? "atraso" : "" }, tipo + quando)));
  }

  // Listas grandes mostram as primeiras 20 linhas e um botão para ver o resto.
  function listaItens(chave, itens, h, mostrarMeta) {
    const limite = listasCompletas.has(chave) ? itens.length : 20;
    return [
      el("ul", { classe: "linhas" }, itens.slice(0, limite).map((i) => linhaItem(i, h, mostrarMeta))),
      itens.length > limite && el("button", { type: "button", classe: "acrescentar", onclick: () => { listasCompletas.add(chave); desenhar(); } }, `Ver todas (${itens.length})`),
    ];
  }

  /* ---------- Hoje ---------- */

  // Um bloco do ecrã Hoje. Com acção, o bloco inteiro é um botão.
  const bloco = (classe, props, ...filhos) => el(props.onclick ? "button" : props.href ? "a" : "section",
    Object.assign({ classe: "widget " + classe }, props.onclick ? { type: "button" } : {}, props), ...filhos);

  function ecraHoje() {
    if (!dados.definicoes) return ecraVazio("Hoje", "hoje");
    const h = diaActivo();
    const base = dataVista || h;
    return [
      cabecalho("Hoje", "hoje", { porCima: L.periodo("dia", h).titulo }),
      L.precisaDeCopia(dados.ultimaCopia, hoje()) && el("a", { href: "#/dados", classe: "faixa-copia" }, icone("exportar"), "Fazer cópia dos dados"),
      (diasAbertos || base !== h || vista !== "dia") && el("div", { classe: "outros-dias" }, faixaDaSemana(h, base), vista === "dia" && menuDosPeriodos("Semana, mês ou ano")),
      vista === "dia" ? diaNumaLista(h, base) : widgetLista(h, base),
    ];
  }

  let diasAbertos = false; // a semana e os outros períodos só aparecem ao tocar em "Hoje"
  const NOMES_PERIODOS = { dia: "Dia", semana: "Semana", mes: "Mês", trimestre: "Trimestre", semestre: "Semestre", ano: "Ano" };
  function menuDosPeriodos(titulo) {
    const periodos = el("select", { "aria-label": "Período", onchange: () => transitar(() => { vista = periodos.value; dataVista = null; listaAberta = feitasAbertas = rotinasAbertas = false; }) },
      Object.entries(NOMES_PERIODOS).map(([k, nome]) => el("option", { value: k }, nome)));
    periodos.value = vista;
    return el("label", { classe: "escolher-periodo" }, el("h2", {}, titulo), icone("voltar"), periodos);
  }

  function amanha(h) {
    const d = L.somarDias(h, 1), { certas } = L.rotinasDoDia(dados, d), i = L.itensDoPeriodo(dados.itens, d, d, h).porFazer[0];
    const x = certas.find((v) => v.rotina.bloco) || certas[0], texto = i ? i.texto : x && x.rotina.texto;
    return texto && el("small", {}, `Amanhã: ${texto}`);
  }

  // O que vai para o cartão. À hora de uma rotina, a rotina, primeiro os blocos de estudo; fora dela, as tarefas da meta principal do trimestre, depois as outras, depois as rotinas.
  function emDestaque(linhas, dia) {
    const agora = new Date(), minuto = agora.getHours() * 60 + agora.getMinutes();
    // De 30 minutos antes da hora até 2 horas depois de acabar.
    const falta = (v) => Number(v.hora.slice(0, 2)) * 60 + Number(v.hora.slice(3)) - minuto;
    const daHora = (x) => x.v && x.v.hora && falta(x.v) <= 30 && falta(x.v) + (x.v.rotina.minutos || 0) + 120 >= 0;
    const trimestre = ((dados.plano || {}).trimestres || []).find((x) => x.n === Math.ceil(Number(dia.slice(5, 7)) / 3));
    const primeiro = (...testes) => testes.map((teste) => linhas.findIndex(teste)).find((n) => n >= 0) ?? -1;
    return primeiro((x) => daHora(x) && x.v.rotina.bloco, daHora, (x) => x.i && trimestre && x.i.metaId === trimestre.principal, (x) => x.i, () => true);
  }

  // O dia numa só lista: um cartão com o que fazer agora e, por baixo, tarefas e rotinas juntas, por ordem.
  function diaNumaLista(h, base) {
    const p = L.periodo("dia", base), { inicio, fim } = dados.definicoes;
    const r = L.itensDoPeriodo(dados.itens, base, base, h), { certas, livres } = L.rotinasDoDia(dados, base);
    const actual = base === h, conta = contaDoDia(base, h);
    // A névoa da paisagem levanta à medida que o dia se cumpre.
    if (paisagem && actual) {
      paisagem.progresso(conta.total ? conta.feitas / conta.total : null, feitasAntes !== null && conta.feitas > feitasAntes);
      feitasAntes = conta.feitas;
    }
    // As rotinas sem dia certo entram na lista do dia quando já só cabem nos dias que restam.
    const semana = actual ? livres.map((v) => Object.assign(v, L.faltaNaSemana(v))) : [];
    const urgentes = semana.filter((v) => v.urgente), semDia = livres.filter((v) => !v.urgente), porFazerNaSemana = semana.reduce((s, v) => s + v.faltam, 0);
    const linhas = [
      // Hoje, o que vem de trás está no cartão "Em atraso".
      ...(actual ? [] : r.acumuladas.map((i) => ({ i, ordem: "0" + i.prazo }))),
      ...certas.filter((v) => !v.feito && v.hora).map((v) => ({ v, ordem: "2" + v.hora })),
      ...r.porFazer.map((i) => ({ i, ordem: "1" })),
      ...certas.filter((v) => !v.feito && !v.hora).map((v) => ({ v, ordem: "3" })),
      ...urgentes.map((v) => ({ v, ordem: "4" })),
    ].sort((a, b) => (a.ordem < b.ordem ? -1 : a.ordem > b.ordem ? 1 : 0));
    const fechado = actual && diaFechado();
    const n = !actual || dados.contagem || fechado ? -1 : emDestaque(linhas, base);
    const agora = n >= 0 ? linhas.splice(n, 1)[0] : null;
    const desenhada = (x) => comDeslize(x.i ? tarefa(x.i, h) : linhaRotina(x.v, h, x.deOutroDia), x.v && x.v.vezes && !x.v.urgente);
    const atrasos = actual ? atrasosJuntos(h) : [];
    // Com atrasos à vista, a lista do dia mostra menos uma linha, para o ecrã não passar das 17 coisas para tocar.
    const doDia = linhas, MAXIMO = atrasos.length && agora ? 2 : 3, visiveis = listaAberta ? doDia : doDia.slice(0, MAXIMO);
    const feitas = [...r.feitas.map((i) => ({ i })), ...certas.filter((v) => v.feito).map((v) => ({ v })), ...(actual ? L.recuperadas(dados, h).map((v) => ({ v, deOutroDia: true })) : [])];
    const guardadas = doDia.length - Math.min(MAXIMO, doDia.length) + semDia.length + feitas.length;
    const passar = (nome, d, parado, classe) => el("button", { type: "button", classe: "seta " + classe, "aria-label": nome, disabled: parado,
      onclick: () => transitar(() => { dataVista = d === h ? null : d; listaAberta = feitasAbertas = rotinasAbertas = false; }) }, icone("voltar"));
    const verTudo = (classe) => guardadas > 0 && el("button", { type: "button", id: "ver-tudo", classe, "aria-expanded": String(listaAberta), onclick: () => transitar(() => { listaAberta = !listaAberta; }) }, listaAberta ? "Ver menos" : "Ver tudo");
    // Com rotinas da semana por fazer, o "Ver tudo" passa para essa linha: um só botão, e abre onde elas estão.
    const linhaDaSemana = porFazerNaSemana > 0 && !listaAberta;
    const verSemana = () => {
      listaAberta = true;
      desenhar();
      const s = $("esta-semana") || document.querySelector(".ver-tudo");
      s.focus({ preventScroll: true });
      if (s.id) s.scrollIntoView({ block: "center" });
    };
    return [
      actual && widgetAneis(h),
      agora && el("section", { classe: "widget w-agora" }, agora.i ? cartaoAgora(agora.i, h) : cartaoBloco(agora.v)),
      atrasos.length > 0 && cartaoAtrasos(atrasos, h),
      bloco("w-lista", {},
        el("div", { classe: "lista-topo" },
          el("button", { type: "button", id: "ver-dias", classe: "escolher-periodo", "aria-expanded": String(diasAbertos || !actual), onclick: () => transitar(() => { diasAbertos = actual && !diasAbertos; dataVista = null; listaAberta = false; }) },
            el("h2", {}, actual ? "Hoje" : p.titulo.split(",")[0].replace("-feira", "") + " " + Number(base.slice(8))), icone("voltar")),
          actual ? !linhaDaSemana && verTudo("ver-tudo")
            : el("span", { classe: "setas" }, passar("Dia anterior", L.somarDias(base, -1), base <= inicio, ""), passar("Dia seguinte", L.somarDias(base, 1), base >= fim, "virado"))),
        !agora && (fechado || !doDia.length) && !dados.contagem && el("div", { classe: "limpo" }, el("i", { classe: feitas.length ? "cheio" : "" }, icone(feitas.length ? "certo" : "estrela")), el("span", {}, el("strong", {}, feitas.length ? "Dia fechado" : "Dia livre"), actual && amanha(h))),
        visiveis.length > 0 && el("ul", { classe: "tarefas" }, visiveis.map(desenhada)),
        linhaDaSemana && el("button", { type: "button", id: "ver-tudo", classe: "mais-linhas aviso-linha", "aria-expanded": "false", onclick: verSemana }, el("span", {}, `Esta semana: ${porFazerNaSemana} por fazer`), "Ver tudo"),
        listaAberta && semDia.length > 0 && [titulinho("Esta semana, no dia que der"), el("ul", { id: "esta-semana", tabindex: -1, classe: "tarefas" }, semDia.map((v) => linhaRotina(v, h)))],
        listaAberta && feitas.length > 0 && [titulinho("Feitas"), el("ul", { classe: "tarefas" }, feitas.map(desenhada))],
        !actual && verTudo("mais-linhas")),
    ];
  }

  // Deslizar para a direita é um atalho do círculo: faz o mesmo que tocar nele. "fica": a linha volta ao sítio depois de marcar.
  function comDeslize(li, fica) {
    const caixa = li.querySelector("input");
    if (caixa.checked || caixa.disabled) return li;
    const gesto = Gestos.deslizar(li, {
      aoMudar: (px, pronto) => { li.style.transform = px ? `translateX(${px}px)` : ""; li.classList.toggle("a-deslizar", px !== 0); li.classList.toggle("pronto", pronto); if (!px) relerSeFaltar(); },
      aoConcluir: (px, v) => { caixa.click(); gesto.ir(fica ? 0 : li.offsetWidth + 60, v); setTimeout(() => { if (li.isConnected) gesto.ir(0, 0); }, 1500); /* não gravou */ } });
    return li;
  }

  /* ---------- Em atraso ---------- */

  // Os atrasos da mesma actividade ficam numa só linha, do mais antigo para o mais recente.
  function atrasosJuntos(h) {
    const juntos = new Map();
    for (const a of Organizar.atrasos(dados, h)) {
      const chave = a.metaId + "|" + a.texto.trim().toLowerCase();
      if (!juntos.has(chave)) juntos.set(chave, []);
      juntos.get(chave).push(a);
    }
    return [...juntos.values()];
  }

  // Um atraso de rotina, como as outras vezes dela: serve para marcar, abrir e começar.
  function vezDoAtraso(a) {
    const r = dados.rotinas.find((x) => x.id === a.id);
    return { rotina: r, data: a.data, feito: false, hora: L.horaDaRotina(r, a.data), texto: L.textoDaVez(r, a.data) };
  }
  const idDoAtraso = (a) => "item-" + (a.registoId || a.id);
  const marcarAtraso = (a, feito) => (a.tipo === "rotina" ? marcarRotina(vezDoAtraso(a), feito) : marcar(dados.itens.find((i) => i.id === a.id), feito));
  const abrirAtraso = (a) => (a.tipo === "rotina" ? abrirRotina(vezDoAtraso(a)) : abrirTarefa(dados.metas.find((m) => m.id === a.metaId), dados.itens.find((i) => i.id === a.id)));
  const haQuanto = (dias) => (dias === 1 ? "de ontem" : `há ${dias} dias`);

  function cartaoAtrasos(juntos, h) {
    const total = juntos.reduce((s, g) => s + g.length, 0), MAXIMO = 2;
    return bloco("w-lista w-atrasos", { "aria-labelledby": "titulo-atrasos" },
      el("div", { classe: "lista-topo" }, el("h2", { id: "titulo-atrasos" }, "Em atraso"), el("span", { classe: "em-atraso" }, String(total)),
        juntos.length > MAXIMO && el("button", { type: "button", id: "ver-atrasos", classe: "ver-tudo", "aria-label": atrasosAbertos ? "Ver menos atrasos" : "Ver todos os atrasos", "aria-expanded": String(atrasosAbertos),
          onclick: () => transitar(() => { atrasosAbertos = !atrasosAbertos; }) }, atrasosAbertos ? "Ver menos" : "Ver todos")),
      el("ul", { classe: "tarefas" }, (atrasosAbertos ? juntos : juntos.slice(0, MAXIMO)).map((g) => comDeslize(linhaAtraso(g)))));
  }

  // O círculo conclui a vez mais antiga. Com várias, tocar no texto mostra os dias.
  function linhaAtraso(grupo) {
    const a = grupo[0], varias = grupo.length > 1, meta = dados.metas.find((m) => m.id === a.metaId), id = idDoAtraso(a);
    const nota = varias ? `${grupo.length} em atraso` : haQuanto(a.dias);
    const caixa = el("input", { type: "checkbox", id, "aria-label": `Concluir: ${a.texto}, ${varias ? `a de ${L.formatarData(a.data)}, ` : ""}${meta.nome}`, onchange: async () => { if (!await marcarAtraso(a, caixa.checked)) caixa.checked = false; } });
    return el("li", { classe: corDaMeta(meta) }, el("label", { for: id }, caixa),
      el("button", { type: "button", classe: "tarefa-texto", "aria-label": `Abrir: ${a.texto}, ${nota}`, onclick: () => (varias ? abrirAtrasos(grupo) : abrirAtraso(a)) },
        nomeDaRotina(a.texto, !varias && a.detalhe), el("small", { classe: "atraso" }, nota), el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta)))));
  }

  // Os dias em atraso de uma actividade. Marcar e desmarcar fica logo guardado.
  function abrirAtrasos(grupo) {
    const meta = dados.metas.find((m) => m.id === grupo[0].metaId);
    abrirJanela(
      el("div", { classe: "botoes barra-folha" },
        el("button", { type: "button", classe: "redondo cinza", "aria-label": "Fechar", onclick: fecharJanela }, icone("fechar")), el("span")),
      el("div", { classe: "ver-tarefa " + corDaMeta(meta) }, el("h2", { id: "janela-titulo" }, grupo[0].texto),
        el("p", {}, el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta))), meta.nome), el("p", { classe: "nota" }, "Marca os dias que já fizeste. Contam na percentagem do ano.")),
      el("ul", { classe: "tarefas" }, grupo.map((a, n) => {
        const dia = L.periodo("dia", a.data).titulo.split(" de ")[0], id = "atraso-" + n;
        const li = el("li", { classe: corDaMeta(meta) });
        const caixa = el("input", { type: "checkbox", id, "aria-label": `Concluir: ${dia}`, onchange: async () => {
          const sim = caixa.checked;
          caixa.disabled = true;
          if (await marcarAtraso(a, sim)) li.classList.toggle("feito", sim); else caixa.checked = !sim;
          caixa.disabled = false;
        } });
        li.append(el("label", { for: id }, caixa), el("button", { type: "button", classe: "tarefa-texto", "aria-label": `Abrir: ${dia}`, onclick: () => { if (!caixa.checked) abrirAtraso(a); } },
          nomeDaRotina(dia, a.detalhe), el("small", { classe: "atraso" }, haQuanto(a.dias))));
        return li;
      })));
  }

  // Para o aviso depois de concluir um atraso: a percentagem do ano, se tiver mudado à vista.
  const anoAgora = () => L.umaCasa(L.progressoGlobal(dados.metas, L.contas(dados)));
  const anoMudou = (antes) => (anoAgora() === antes ? "" : `Ano: ${antes}% → ${anoAgora()}%`);

  // Tarefas e rotinas do dia, juntas.
  function contaDoDia(d, h) {
    const r = L.itensDoPeriodo(dados.itens, d, d, h), { certas } = L.rotinasDoDia(dados, d);
    // O que vem de outros dias não entra na conta de hoje: senão o anel nunca fechava.
    // E o que se fez nesse dia de outro anterior conta no dia a que pertence.
    const tarde = r.feitas.filter((i) => i.prazo < d).length;
    return { feitas: r.feitas.length - tarde + certas.filter((v) => v.feito).length, total: r.total - tarde - (d === h ? r.acumuladas.length : 0) + certas.length };
  }

  // Os sete dias, cada um com o seu anel. Tocar num dia mostra o que ele tem.
  function faixaDaSemana(h, base) {
    const { de } = L.periodo("semana", base);
    return el("div", { classe: "faixa-semana", role: "group", "aria-label": "Dias da semana" }, ["S", "T", "Q", "Q", "S", "S", "D"].map((letra, n) => {
      const d = L.somarDias(de, n);
      const r = contaDoDia(d, h);
      const activo = L.diasComMovimento(L.movimento(dados), dados.tempos, d, d).length > 0;
      const fora = d < dados.definicoes.inicio || d > dados.definicoes.fim;
      return el("button", { type: "button", disabled: fora, "aria-pressed": String(vista === "dia" && d === base),
        classe: (d === h ? "agora" : "") + (activo ? " activo" : ""),
        "aria-label": `${L.formatarData(d)}, ${r.feitas} de ${r.total} feitas${activo ? ", dia activo" : ""}`,
        onclick: () => transitar(() => { vista = "dia"; dataVista = d === h ? null : d; listaAberta = feitasAbertas = rotinasAbertas = false; }) },
      el("span", {}, letra),
      el("i", {}, aneis([{ chave: "dia" + d, fraccao: r.total ? r.feitas / r.total : 0, cor: "var(--w-verde)" }], { tamanho: 38, grossura: 3, nome: "" }),
        el("b", {}, String(Number(d.slice(8))))));
    }));
  }

  function widgetAneis(h) {
    const ano = L.progressoGlobal(dados.metas, L.contas(dados));
    const dia = contaDoDia(h, h);
    const tempo = L.tempoDaSemana(dados.tempos, h).total, limite = dados.definicoes.limiteSemanal;
    const linha = (cor, nome, valor, resto) => el("div", { classe: "medida " + cor }, el("span", {}, nome), el("strong", {}, valor, resto && el("small", { classe: resto === "%" ? null : "resto" }, resto)));
    return el("section", { classe: "widget w-aneis", "aria-label": "Ano, dia e tempo da semana" },
      aneis([
        { chave: "ano", fraccao: ano, cor: "var(--w-azul)" },
        { chave: "dia", fraccao: dia.total ? dia.feitas / dia.total : 0, cor: "var(--w-verde)" },
        { chave: "tempo", fraccao: tempo / limite, cor: "var(--w-coral)" },
      ], { tamanho: 152, grossura: 14, intervalo: 5, nome: "Ano, dia e tempo da semana" }),
      el("div", { classe: "medidas" },
        linha("azul", "Ano", L.umaCasa(ano), "%"),
        linha("verde", "Dia", String(dia.feitas), "de " + dia.total),
        linha(tempo > limite ? "passou" : "coral", tempo > limite ? "Acima do limite" : "Tempo", L.formatarMinutos(tempo).replace(" min", ""), (tempo < 60 ? "min " : "") + "de " + L.formatarMinutos(limite))));
  }

  function widgetLista(h, base) {
    const p = L.periodo(vista, base);
    const r = L.itensDoPeriodo(dados.itens, p.de, p.ate, h);
    const { inicio, fim } = dados.definicoes;
    const actual = p.de <= h && h <= p.ate;
    const emAtraso = actual ? Organizar.atrasos(dados, h).length : r.acumuladas.length;
    const nomes = { dia: "Dia", semana: "Semana", mes: "Mês", trimestre: "Trimestre", semestre: "Semestre", ano: "Ano" };
    const titulo = vista === "dia" ? (actual ? "Hoje" : p.titulo.split(",")[0].replace("-feira", "") + " " + Number(p.de.slice(8)))
      : vista === "semana" ? (actual ? "Esta semana" : p.titulo) : vista === "mes" ? p.titulo.split(" ")[0] : p.titulo;
    const periodos = el("select", { "aria-label": "Período", onchange: () => transitar(() => { vista = periodos.value; dataVista = null; listaAberta = feitasAbertas = rotinasAbertas = false; }) },
      Object.entries(nomes).map(([k, nome]) => el("option", { value: k }, nome)));
    periodos.value = vista;
    const porFazer = [...r.acumuladas, ...r.porFazer];
    // Com uma sessão a contar, a cápsula já mostra o que está a ser feito.
    const agora = vista === "dia" && actual && !dados.contagem ? porFazer.shift() : null;
    const doDia = vista === "dia" ? L.rotinasDoDia(dados, base) : { certas: [], livres: [] };
    // Sem tarefas para hoje, o destaque vai para o próximo bloco do plano.
    const blocoAgora = vista === "dia" && actual && !dados.contagem && !agora ? doDia.certas.find((v) => v.rotina.bloco && !v.feito) : null;
    const rotinas = vista === "dia" ? rotinasDoHoje(doDia, blocoAgora, h) : rotinasResumidas(p);
    const MAXIMO = 4;
    const visiveis = listaAberta ? porFazer.slice(0, 60) : porFazer.slice(0, porFazer.length === MAXIMO + 1 ? MAXIMO + 1 : MAXIMO);
    const escondidas = porFazer.length - visiveis.length;
    const seta = (nome, data, parado, classe) => el("button", { type: "button", classe: "seta " + classe, "aria-label": nome, disabled: parado,
      onclick: () => transitar(() => { dataVista = data; listaAberta = feitasAbertas = rotinasAbertas = false; }) }, icone("voltar"));
    return bloco("w-lista", {},
      el("div", { classe: "lista-topo" },
        // O título é o menu dos períodos: no iPhone abre o menu do próprio sistema.
        el("label", { classe: "escolher-periodo" }, el("h2", {}, titulo), icone("voltar"), periodos),
        emAtraso > 0 && el("span", { classe: "em-atraso" }, `${emAtraso} em atraso`),
        el("span", { classe: "setas" }, seta("Período anterior", L.somarDias(p.de, -1), p.de <= inicio, ""), seta("Período seguinte", L.somarDias(p.ate, 1), p.ate >= fim, "virado"))),
      agora && cartaoAgora(agora, h),
      blocoAgora && cartaoBloco(blocoAgora),
      visiveis.length > 0 && el("ul", { classe: "tarefas" }, visiveis.map((i) => tarefa(i, h))),
      escondidas > 0 && el("button", { type: "button", classe: "mais-linhas", onclick: () => transitar(() => { listaAberta = true; }) }, `Mais ${escondidas}`),
      !agora && !porFazer.length && (r.feitas.length > 0 || !rotinas.length) && !doDia.certas.some((v) => !v.feito) && el("div", { classe: "limpo" }, el("i", { classe: r.feitas.length ? "cheio" : "" }, icone(r.feitas.length ? "certo" : "estrela")),
        el("strong", {}, r.feitas.length ? "Tudo feito" : "Livre")),
      r.feitas.length > 0 && el("button", { type: "button", classe: "mais-linhas feitas-botao", "aria-expanded": String(feitasAbertas),
        onclick: () => transitar(() => { feitasAbertas = !feitasAbertas; }) }, icone("certo"), `${r.feitas.length} ${r.feitas.length === 1 ? "feita" : "feitas"}`),
      feitasAbertas && el("ul", { classe: "tarefas" }, r.feitas.slice(0, 60).map((i) => tarefa(i, h))),
      rotinas);
  }

  /* ---------- Rotinas ---------- */

  const titulinho = (nome, nota) => el("h3", { classe: "titulo-rotinas" }, nome, nota && el("small", {}, nota));
  const maisRotinas = (n, nome) => el("button", { type: "button", classe: "mais-linhas", "aria-expanded": String(rotinasAbertas),
    onclick: () => transitar(() => { rotinasAbertas = !rotinasAbertas; }) }, rotinasAbertas ? "Ver menos" : nome);

  // No dia: as que têm dia certo, por hora. As outras, que só têm um número por semana, ficam a um toque.
  function rotinasDoHoje({ certas, livres }, destaque, h) {
    const lista = certas.filter((v) => v !== destaque), MAXIMO = 6;
    if (!certas.length && !livres.length) return [];
    const soma = (sim) => certas.filter((v) => Boolean(v.rotina.bloco) === sim).reduce((s, v) => s + (v.rotina.minutos || 0), 0);
    const estudo = soma(true), resto = soma(false);
    const nota = [estudo && `${L.formatarMinutos(estudo)} de estudo`, resto && `${L.formatarMinutos(resto)}${estudo ? " do resto" : ""}`].filter(Boolean).join(", ");
    const visiveis = rotinasAbertas || lista.length <= MAXIMO ? lista : lista.slice(0, MAXIMO);
    const escondidas = lista.length - visiveis.length, porCumprir = livres.filter((v) => v.feitas < v.vezes).length;
    return [
      titulinho("Rotinas", nota),
      visiveis.length > 0 && el("ul", { classe: "tarefas" }, visiveis.map((v) => linhaRotina(v, h))),
      rotinasAbertas && livres.length > 0 && titulinho("Esta semana, no dia que der"),
      rotinasAbertas && livres.length > 0 && el("ul", { classe: "tarefas" }, livres.map((v) => linhaRotina(v, h))),
      (rotinasAbertas || escondidas + livres.length > 0) && maisRotinas(escondidas + livres.length, escondidas ? `Mais ${escondidas + livres.length}` : porCumprir ? `Mais ${porCumprir} esta semana` : "As desta semana estão feitas"),
    ];
  }

  // Nos outros períodos: quantas vezes foram feitas e quantas cabem.
  function rotinasResumidas({ de, ate }) {
    const lista = L.rotinasDoPeriodo(dados, de, ate), MAXIMO = 4;
    if (!lista.length) return [];
    const visiveis = rotinasAbertas || lista.length <= MAXIMO + 1 ? lista : lista.slice(0, MAXIMO);
    return [
      titulinho("Rotinas"),
      el("ul", { classe: "tarefas" }, visiveis.map(({ rotina, feitas, vezes }) => linhaResumo(rotina, `${feitas} de ${vezes}`))),
      lista.length > MAXIMO + 1 && maisRotinas(0, `Mais ${lista.length - MAXIMO}`),
    ];
  }

  // Com detalhe, o nome fica numa linha para o detalhe se ler sempre.
  const nomeDaRotina = (nome, detalhe) => (detalhe ? el("span", { classe: "duas" }, el("b", {}, nome), el("small", {}, detalhe)) : el("span", {}, nome));

  function linhaResumo(r, nota, detalhe) {
    const meta = dados.metas.find((m) => m.id === r.metaId);
    return el("li", { classe: corDaMeta(meta) }, el("button", { type: "button", classe: "tarefa-texto", "aria-label": `Abrir: ${r.texto}, ${nota}`, onclick: () => abrirRotina({ rotina: r }) },
      nomeDaRotina(r.texto, detalhe), el("small", {}, nota), el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta)))));
  }

  // No ecrã da meta: todas, com os dias e o que já foi feito.
  function listaRotinas(id, h) {
    const rotinas = rotinasDe(id).sort((a, b) => (a.fim < h) - (b.fim < h) || (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0));
    if (!rotinas.length) return el("p", { classe: "nota" }, "Ainda sem rotinas.");
    const todas = listasCompletas.has("rotinas" + id) || rotinas.length <= 6;
    return [
      el("ul", { classe: "tarefas" }, (todas ? rotinas : rotinas.slice(0, 5)).map((r) => {
        const vezes = L.vezesDaRotina(r).length, feitas = dados.registosRotina.filter((x) => x.rotinaId === r.id && x.feito).length;
        return linhaResumo(r, `${feitas} de ${vezes}`, r.inicio > h ? `${L.descreverVezes(r)}, desde ${L.formatarData(r.inicio)}` : r.fim < h ? `Acabou a ${L.formatarData(r.fim)}` : L.descreverVezes(r));
      })),
      !todas && el("button", { type: "button", classe: "acrescentar", onclick: () => { listasCompletas.add("rotinas" + id); desenhar(); } }, `Ver todas (${rotinas.length})`),
    ];
  }

  function linhaRotina(v, h, deOutroDia) {
    const r = v.rotina, meta = dados.metas.find((m) => m.id === r.metaId), id = "item-" + L.idDoRegisto(r, v.data);
    const emAtraso = !v.vezes && !v.feito && v.data < h && !L.ehFolga(r);
    const caixa = el("input", { type: "checkbox", id, checked: v.feito, disabled: v.data > h, "aria-label": `${r.texto}, ${meta.nome}`, onchange: async () => {
      if (!await marcarRotina(v, caixa.checked)) caixa.checked = v.feito;
    } });
    const nota = deOutroDia ? `de ${L.formatarData(v.data)}` : v.vezes ? `${v.feitas} de ${v.vezes}` : emAtraso ? "em atraso" : v.hora || (r.minutos ? L.formatarMinutos(r.minutos) : "");
    return el("li", { classe: corDaMeta(meta) + (v.feito ? " feito" : "") },
      el("label", { for: id }, caixa),
      el("button", { type: "button", classe: "tarefa-texto", "aria-label": `Abrir: ${r.texto}`, onclick: () => abrirRotina(v) },
        nomeDaRotina(r.texto, v.texto), nota && el("small", {}, nota), el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta)))));
  }

  // Minutos já contados num bloco. "data" é o dia do plano; "fora" é uma sessão a deixar de parte.
  const minutosDoBloco = (r, data, fora) => L.minutosDoBloco(dados.tempos, r, data, fora);
  // Um bloco feito tarde conta os minutos hoje; "dia" guarda o dia a que pertence.
  const quandoConta = (data) => (data < diaActivo() ? { data: diaActivo(), dia: data } : { data });

  // Marca ou desmarca uma vez. Um bloco de estudo sem tempo contado regista também os seus minutos; se já houver, não se inventa o resto.
  async function marcarRotina(v, feito) {
    const r = v.rotina, id = L.idDoRegisto(r, v.data), noHoje = $("ecra").dataset.dia, ano = anoAgora();
    const antes = L.percentagem(L.progressoMeta(contasDe(r.metaId)));
    if (noHoje && feito) { if (!v.vezes) voarParaOAnel("item-" + id); const li = $("item-" + id) && $("item-" + id).closest("li"); if (li && (!v.vezes || v.urgente)) li.classList.add("a-sair"); }
    const tempo = feito && r.contaNoLimite && r.minutos && !minutosDoBloco(r, v.data)
      ? Object.assign({ id: id + "-tempo", metaId: r.metaId, minutos: r.minutos, registadoEm: Date.now(), rotinaId: r.id }, quandoConta(v.data)) : null;
    const ok = await gravar(async () => {
      await BD.marcarRotina(L.registoDaRotina(r, v.data, feito, diaActivo()), tempo, feito ? null : id + "-tempo");
      if (noHoje && feito) await espera(480); // já está guardado; só falta a linha sair
    });
    if (!ok || !feito) return ok;
    const anular = noHoje && ["Anular", () => marcarRotina(v, false)];
    const depois = L.percentagem(L.progressoMeta(contasDe(r.metaId)));
    if (noHoje && v.data === diaActivo() && !v.vezes && diaFechado()) { celebrar(); avisar("Dia fechado", anular, "Feito: " + r.texto); }
    else if (noHoje || tempo) avisar("Feito: " + r.texto, anular, [v.vezes && `${v.feitas + 1} de ${v.vezes} ${L.periodo("semana", v.data).ate < diaActivo() ? "nessa" : "esta"} semana`, tempo && `+ ${L.formatarMinutos(tempo.minutos)}`, v.data < diaActivo() && anoMudou(ano)].filter(Boolean).join(", "));
    else if (depois > antes) avisar(`${antes}% → ${depois}%`);
    return ok;
  }

  const accoesDaRotina = (v) => el("div", {},
    v.rotina.bloco && el("button", { type: "button", classe: "principal", onclick: () => abrirTempo(v) }, icone("comecar"), "Começar"),
    el("button", { type: "button", classe: v.rotina.bloco ? null : "principal", onclick: async () => {
      if ($("janela").open) fecharJanela();
      if (await marcarRotina(v, true) && !$("ecra").dataset.dia) avisar("Feito: " + v.rotina.texto, ["Anular", () => marcarRotina(v, false)]);
    } }, icone("certo"), "Já fiz"));

  // Um bloco com minutos começa logo, com o passo que ficou escrito no fim da última sessão.
  function cartaoBloco(v) {
    const r = v.rotina, meta = dados.metas.find((m) => m.id === r.metaId), passo = r.bloco && (L.ultimaSessao(dados.tempos, r.metaId) || {}).proximo;
    return cartaoDestaque(meta, { texto: r.texto, nota: [v.hora || "Hoje", r.minutos && L.formatarMinutos(r.minutos)].filter(Boolean).join(", "), passo, id: "item-" + L.idDoRegisto(r, v.data),
      abrir: () => abrirRotina(v), marcar: (sim) => marcarRotina(v, sim),
      comecar: r.bloco && (() => (r.minutos ? comecarContagem(r.metaId, r.minutos, passo || "", Object.assign({ rotinaId: r.id }, quandoConta(v.data))) : abrirTempo(v))), minutos: r.minutos });
  }

  // O que fazer agora: o círculo marca, o texto abre e há um só botão.
  function cartaoDestaque(meta, { texto, nota, atraso, passo, id, abrir, marcar, comecar, minutos }) {
    const caixa = el("input", { type: "checkbox", id, "aria-label": `Concluir: ${texto}, ${meta.nome}`, onchange: async () => { if (!await marcar(caixa.checked)) caixa.checked = false; } });
    return el("div", { classe: "a-seguir " + corDaMeta(meta) },
      el("div", { classe: "agora-linha" }, el("label", { for: id }, caixa),
        el("button", { type: "button", classe: "agora-texto", "aria-label": `Abrir: ${texto}`, onclick: abrir },
          el("span", {}, el("small", { classe: atraso ? "atraso" : "" }, nota), texto, passo && el("small", { classe: "passo" }, `Começa por: ${passo}`)),
          el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta))))),
      comecar && el("button", { type: "button", classe: "principal", onclick: comecar }, icone("comecar"), minutos ? `Começar ${L.formatarMinutos(minutos)}` : "Começar"));
  }

  function abrirRotina(v) {
    const r = v.rotina, h = diaActivo(), meta = dados.metas.find((m) => m.id === r.metaId), semana = L.periodo("semana", v.data || h);
    const daSemana = L.rotinasDoPeriodo(Object.assign({}, dados, { rotinas: [r] }), semana.de, semana.ate)[0];
    const hora = v.data ? v.hora : r.hora;
    abrirJanela(
      el("div", { classe: "botoes barra-folha" },
        el("button", { type: "button", classe: "redondo cinza", "aria-label": "Fechar", onclick: fecharJanela }, icone("fechar")), el("span"),
        el("button", { type: "button", onclick: () => editarRotina(r, meta) }, "Editar")),
      el("div", { classe: "ver-tarefa " + corDaMeta(meta) },
        el("h2", { id: "janela-titulo" }, r.texto),
        v.texto && el("p", {}, v.texto),
        el("p", {}, el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta))), meta.nome),
        el("p", { classe: "nota" }, [L.descreverVezes(r), hora && `às ${hora}`, r.minutos && L.formatarMinutos(r.minutos)].filter(Boolean).join(", ")),
        daSemana && el("p", { classe: "nota" }, `${daSemana.feitas} de ${daSemana.vezes} na semana de ${L.formatarData(semana.de)}`),
        (r.horaSuposta || r.suposto) && el("p", { classe: "nota" }, r.suposto ? "Proposta. Abre Editar para mudar ou confirmar." : "Hora sugerida. Abre Editar para mudar ou confirmar."),
        r.passos && r.passos.length > 0 && el("ol", { classe: "passos-rotina" }, r.passos.map((p) => el("li", {}, p))),
        r.versaoCurta && el("p", { classe: "nota" }, `Num dia mau: ${r.versaoCurta.texto[0].toLowerCase() + r.versaoCurta.texto.slice(1)}.`)),
      v.data && !v.feito && v.data <= h && el("div", { classe: "accoes " + corDaMeta(meta) }, accoesDaRotina(v)));
  }

  function editarRotina(r, metaInicial) {
    const h = diaActivo(), def = dados.definicoes;
    const metas = porOrdem(dados.metas), escolhaMeta = el("select", {}, metas.map((m) => el("option", { value: m.id }, m.nome)));
    escolhaMeta.value = r ? r.metaId : metaInicial.id;
    const texto = entradaTexto(r ? r.texto : "", 160);
    const numero = (valor, min, max, props) => el("input", Object.assign({ type: "number", inputmode: "numeric", min, max, step: 1, valor }, props));
    const tipo = el("select", {}, [["dias", "Dias certos"], ["vezesPorSemana", "Vezes por semana"], ["cadaDias", "De tantos em tantos dias"]].map(([k, nome]) => el("option", { value: k }, nome)));
    tipo.value = r ? ["dias", "vezesPorSemana", "cadaDias"].find((k) => r[k]) : "dias";
    const dias = new Set(r && r.dias || []);
    const vezes = numero(r && r.vezesPorSemana || 3, 1, 7), cada = numero(r && r.cadaDias || 2, 2, 60);
    const minutos = numero(r && r.minutos || "", 1, 600, { placeholder: "Opcional" });
    const pontos = el("input", { type: "number", inputmode: "decimal", min: 0, max: 100, step: "any", valor: r ? Math.round(r.pontos * 100) / 100 : 10 });
    const inicio = el("input", { type: "date", required: true, min: def.inicio, max: def.fim, valor: r ? r.inicio : h });
    const fim = el("input", { type: "date", required: true, max: def.fim, valor: r ? r.fim : metaInicial.prazo });
    const desde = el("input", { type: "date", required: true, max: def.fim, valor: L.somarDias(L.fimDaSemana(h), 1) });
    const aviso = el("p", { classe: "efeito", "aria-live": "polite" });
    const NOMES = [["S", 1, "Segunda"], ["T", 2, "Terça"], ["Q", 3, "Quarta"], ["Q", 4, "Quinta"], ["S", 5, "Sexta"], ["S", 6, "Sábado"], ["D", 0, "Domingo"]];
    const semana = el("div", { classe: "niveis dias", role: "group", "aria-label": "Dias" }, NOMES.map(([letra, n, nome]) => {
      const b = el("button", { type: "button", "aria-label": nome, "aria-pressed": String(dias.has(n)), onclick: () => {
        if (!dias.delete(n)) dias.add(n);
        b.setAttribute("aria-pressed", String(dias.has(n)));
        mostrar();
      } }, letra);
      return b;
    }));
    // Se a rotina já tem uma hora por dia, mostra-as todas; senão, uma só.
    const hora = el("input", { type: "time", valor: r && r.hora || "" }), porDia = r && r.horas
      ? new Map(NOMES.map(([, n, nome]) => [n, { nome, entrada: el("input", { type: "time", valor: r.horas[n] || r.hora || "" }) }])) : null;
    const horas = el("div");

    const quando = () => tipo.value === "dias" ? { dias: [...dias].sort() } : { [tipo.value]: Number((tipo.value === "cadaDias" ? cada : vezes).value) };
    const mudou = () => !!r && Object.entries(quando()).some(([k, v]) => JSON.stringify(k === "dias" && r.dias ? r.dias.slice().sort() : r[k]) !== JSON.stringify(v));
    const temFeitas = !!r && dados.registosRotina.some((x) => x.rotinaId === r.id && x.feito);
    const campoDesde = campo("Mudar os dias a partir de", desde), campoVezes = campo("Vezes por semana", vezes), campoCada = campo("De quantos em quantos dias", cada);
    function mostrar() {
      semana.hidden = tipo.value !== "dias"; campoVezes.hidden = tipo.value !== "vezesPorSemana"; campoCada.hidden = tipo.value !== "cadaDias";
      vezes.disabled = campoVezes.hidden; cada.disabled = campoCada.hidden;
      campoDesde.hidden = desde.disabled = !(mudou() && temFeitas);
      horas.replaceChildren(...(porDia && tipo.value === "dias" ? [...porDia].filter(([n]) => dias.has(n)).map(([, { nome, entrada }]) => campo(`Hora, ${nome.toLowerCase()}`, entrada)) : [campo("Hora", hora)]));
      aviso.textContent = campoDesde.hidden ? "" : "O que já fizeste fica como está.";
    }
    tipo.addEventListener("change", mostrar);
    for (const x of [vezes, cada]) x.addEventListener("input", mostrar);
    mostrar();

    formulario(r ? "Editar rotina" : "Nova rotina", [
      campo("O que é", texto),
      campo("Meta", escolhaMeta),
      campo("Quando", tipo), semana, campoVezes, campoCada, campoDesde, aviso,
      horas,
      campo("Minutos", minutos),
      el("details", {}, el("summary", {}, "Mais opções"),
        !r && campo("Começa", inicio), campo("Acaba", fim), campo("Impacto em pontos", pontos, "Valem por inteiro com 80% das vezes feitas. Com 0, não conta para a percentagem.")),
    ].filter(Boolean), async () => {
      if (!textoLimpo(texto)) return false;
      const q = quando();
      if (q.dias && !q.dias.length) { aviso.textContent = "Escolhe pelo menos um dia."; return false; }
      if (fim.value < (campoDesde.hidden ? inicio.value : desde.value)) { aviso.textContent = "A data em que acaba é anterior ao começo."; return false; }
      const nova = Object.assign({ id: novoId(), bloco: false, contaNoLimite: false, acumula: false }, r, {
        texto: texto.value.trim(), metaId: escolhaMeta.value, inicio: inicio.value, fim: fim.value, minutos: Number(minutos.value) || null,
        pontos: r && Number(pontos.value) === Math.round(r.pontos * 100) / 100 ? r.pontos : Number(pontos.value) || 0, editada: true });
      for (const k of ["dias", "vezesPorSemana", "cadaDias", "hora", "horas", "horaSuposta", "suposto"]) delete nova[k];
      Object.assign(nova, q, porDia && q.dias ? { hora: null, horas: Object.fromEntries([...porDia].filter(([n, x]) => dias.has(n) && x.entrada.value).map(([n, x]) => [n, x.entrada.value])) } : { hora: hora.value || null });
      const guardar = campoDesde.hidden ? [nova] : L.mudarDias(r, nova, desde.value, novoId());
      return gravar(() => BD.guardarVarios("rotinas", guardar), "Rotina guardada.");
    }, r && (() => apagarRotina(r)));
  }

  function apagarRotina(r) {
    const registos = registosDe([r]), feitas = registos.filter((x) => x.feito).length, ontem = L.somarDias(diaActivo(), -1);
    const tudo = () => apagarComAnular({ rotinas: [r], registosRotina: registos }, () => BD.apagarRotina(r.id, registos.map((x) => x.id)), "Rotina apagada");
    if (!feitas || ontem < r.inicio) { confirmar("Apagar esta rotina?", `"${r.texto}" será apagada.`, "Apagar", tudo); return; }
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Parar ou apagar?"),
      el("p", {}, `Já fizeste "${r.texto}" ${feitas} ${feitas === 1 ? "vez" : "vezes"}. Ao parar, isso fica. Ao apagar, perde-se.`),
      el("div", { classe: "botoes empilhados" },
        el("button", { type: "button", classe: "principal", onclick: () => { fecharJanela(); gravar(() => BD.guardar("rotinas", Object.assign({}, r, { fim: ontem, editada: true })), "Rotina parada."); } }, "Parar a partir de hoje"),
        el("button", { type: "button", classe: "perigo", onclick: () => { fecharJanela(); tudo(); } }, "Apagar com os registos"),
        el("button", { type: "button", onclick: fecharJanela }, "Cancelar")));
  }

  const comecarTarefa = (meta, i) => { if (!dados.contagem) metaDoTempo = meta.id; abrirTempo(null, { nome: i.texto, itemId: i.id }); };
  function cartaoAgora(i, h) {
    const meta = dados.metas.find((m) => m.id === i.metaId), atraso = L.estaAtrasado(i, h);
    return cartaoDestaque(meta, { texto: i.texto, atraso, nota: atraso ? L.descreverPrazo(i.prazo, h) : "Hoje", id: "item-" + i.id,
      abrir: () => abrirTarefa(meta, i), marcar: (sim) => marcar(i, sim), comecar: () => comecarTarefa(meta, i) });
  }

  const accoesDaTarefa = (meta, i) => el("div", {},
    el("button", { type: "button", classe: "principal", onclick: () => comecarTarefa(meta, i) }, icone("comecar"), "Começar"),
    el("button", { type: "button", onclick: async () => {
      if ($("janela").open) fecharJanela();
      if (await marcar(i, true) && !$("ecra").dataset.dia) avisar("Feito: " + i.texto, ["Anular", () => marcar(dados.itens.find((x) => x.id === i.id), false)]);
    } }, icone("certo"), "Já fiz"),
    podeAdiar(i) && el("button", { type: "button", classe: "adiar", onclick: () => { fecharJanela(); adiar(i); } }, "Passar para amanhã"));

  // Um marco não se adia com um toque, e o que se repete não acumula.
  const podeAdiar = (i) => i.tipo !== "marco" && !i.serieId && i.prazo <= diaActivo() && diaActivo() < dados.definicoes.fim;
  async function adiar(i) {
    const para = L.somarDias(diaActivo(), 1), campos = ["prazo", "prazoSuposto", "editada"];
    if (!await gravar(() => BD.guardar("itens", Object.assign({}, i, { prazo: para, prazoSuposto: false, editada: true })))) return;
    avisar("Para amanhã: " + i.texto, ["Anular", () => {
      const agora = dados.itens.find((x) => x.id === i.id);
      if (!agora || agora.prazo !== para) return avisar("Esta tarefa já mudou entretanto.");
      const antes = Object.assign({}, agora);
      for (const k of campos) if (k in i) antes[k] = i[k]; else delete antes[k];
      gravar(() => BD.guardar("itens", antes), "Ficou como estava.");
    }]);
  }

  // Tocar numa tarefa mostra-a por inteiro. Editar é o passo seguinte.
  function abrirTarefa(meta, i) {
    const h = diaActivo();
    abrirJanela(
      el("div", { classe: "botoes barra-folha" },
        el("button", { type: "button", classe: "redondo cinza", "aria-label": "Fechar", onclick: fecharJanela }, icone("fechar")), el("span"),
        el("button", { type: "button", onclick: () => editarItem(meta, i) }, "Editar")),
      el("div", { classe: "ver-tarefa " + corDaMeta(meta) },
        el("h2", { id: "janela-titulo" }, i.texto),
        el("p", {}, el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta))), meta.nome),
        el("p", { classe: L.estaAtrasado(i, h) ? "atraso" : "nota" }, i.feito ? (i.feitoEm ? "Feito a " + L.formatarData(i.feitoEm) : "Feito") : `${L.formatarData(i.prazo)}, ${L.descreverPrazo(i.prazo, h)}${i.prazoSuposto ? ". Data proposta" : ""}`),
        i.decisao && el("dl", { classe: "decisao" }, el("dt", {}, "Continua se"), el("dd", {}, i.decisao.continuaSe), el("dt", {}, "Senão"), el("dd", {}, i.decisao.senao))),
      !i.feito && el("div", { classe: "accoes " + corDaMeta(meta) }, accoesDaTarefa(meta, i)));
  }

  // Círculo para marcar, texto para abrir. O resto só aparece ao tocar.
  function tarefa(i, h) {
    const meta = dados.metas.find((m) => m.id === i.metaId);
    const id = "item-" + i.id;
    const atraso = L.estaAtrasado(i, h);
    const caixa = el("input", { type: "checkbox", id, checked: i.feito, "aria-label": `${i.texto}, ${meta.nome}`, onchange: async () => {
      if (!await marcar(i, caixa.checked)) caixa.checked = i.feito;
    } });
    return el("li", { classe: corDaMeta(meta) + (i.feito ? " feito" : "") },
      el("label", { for: id }, caixa),
      el("button", { type: "button", classe: "tarefa-texto", "aria-label": `Abrir: ${i.texto}`, onclick: () => abrirTarefa(meta, i) },
        el("span", {}, i.texto),
        !i.feito && i.prazo !== h && el("small", { classe: atraso ? "atraso" : "" }, atraso ? `${-L.diasEntre(h, i.prazo)} d` : L.formatarData(i.prazo)),
        el("i", { classe: "simbolo" }, icone(simboloDaMeta(meta)))));
  }

  // Tira dos nomes o que está entre parênteses.
  const nomeCurto = (meta) => meta.nome.replace(/\s*\(.+\)$/, "");

  // Folha que sobe de baixo: escolher a meta, escolher o tempo e começar.
  // Com um bloco do plano, a meta e os minutos já vêm escolhidos.
  function abrirTempo(v, certa) {
    const rotina = v && v.rotina;
    if (dados.contagem) { abrirContagem(); return; }
    const h = diaActivo();
    const t = L.tempoDaSemana(dados.tempos, h);
    const plano = L.minutosPlaneados(dados.horasPlaneadas, h);
    const metas = porOrdem(dados.metas);
    if (!metas.length) return;
    if (rotina) metaDoTempo = rotina.metaId;
    let minutos = rotina && rotina.minutos || minutosDoTempo;
    if (!metas.some((m) => m.id === metaDoTempo)) metaDoTempo = (metas.find((m) => plano[m.id] > 0) || metas[0]).id;
    const ultimo = t.lista.slice().sort((a, b) => (a.registadoEm || 0) - (b.registadoEm || 0)).pop();
    const registar = async (data) => {
      if (!minutosValidos()) return;
      fecharJanela();
      if (rotina) { marcarRotina(v, true); return; }
      const feito = resultado.value.trim();
      const novo = Object.assign({ id: novoId(), metaId: metaDoTempo, data, minutos, registadoEm: Date.now() }, feito && { feito });
      if (await gravar(() => BD.guardar("tempos", novo))) avisar(`+ ${L.formatarMinutos(minutos)}${data === h ? "" : " ontem"}`, ["Anular", () => gravar(() => BD.apagar("tempos", novo.id), "Apagado")]);
    };
    const planeado = Object.values(plano).reduce((s, m) => s + m, 0);
    // Começa preenchido com o "Começo a próxima por" da última sessão desta meta.
    const proximoDe = (id) => (L.ultimaSessao(dados.tempos, id) || {}).proximo || "";
    const resultado = el("input", { type: "text", id: "resultado", maxlength: 140, autocomplete: "off", enterkeyhint: "done", placeholder: "No fim fica feito…", "aria-label": "No fim fica feito (opcional)", valor: proximoDe(metaDoTempo),
      oninput: () => { resultado.dataset.mudado = "1"; }, onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); resultado.blur(); } } });
    const escolhas = el("div", { classe: "escolher-meta", role: "group", "aria-label": "Meta" }, metas.map((m) => {
      const feito = t.porMeta[m.id] || 0;
      const [, nome, detalhe] = m.nome.match(/^(.+?)\s*\((.+)\)$/) || [null, m.nome]; // o que está entre parênteses vai para a segunda linha
      const b = el("button", { type: "button", classe: corDaMeta(m), "aria-pressed": String(m.id === metaDoTempo), onclick: () => {
        metaDoTempo = m.id;
        for (const x of escolhas.children) x.setAttribute("aria-pressed", String(x === b));
        tempos.className = "tempos " + corDaMeta(m);
        if (!resultado.dataset.mudado) resultado.value = proximoDe(m.id);
      } },
      // O anel enche com o tempo desta semana face ao planeado.
      el("i", { classe: "anel" }, aneis([{ chave: "tempo" + m.id, fraccao: plano[m.id] > 0 ? feito / plano[m.id] : 0, cor: "var(--cor)" }], { tamanho: 44, grossura: 3.5, nome: "" }), icone(simboloDaMeta(m))),
      el("span", {}, nome, detalhe && el("small", {}, detalhe)),
      (feito > 0 || plano[m.id] > 0) && el("b", {}, L.formatarMinutos(feito), plano[m.id] > 0 && el("small", {}, `de ${L.formatarMinutos(plano[m.id])}`)));
      return b;
    }));
    const ontem = L.somarDias(h, -1);
    const jaFeito = el("button", { type: "button", classe: "ja-feito", onclick: () => registar(h) });
    const foiOntem = !rotina && ontem >= dados.definicoes.inicio && el("button", { type: "button", classe: "ja-feito", onclick: () => registar(ontem) }, "Foi ontem, registar");
    const outro = el("input", { type: "number", inputmode: "numeric", min: 1, max: 600, step: 1, placeholder: "Quantos minutos?", "aria-label": "Quantos minutos", hidden: true,
      oninput: () => { if (outro.checkValidity() && outro.value) { minutos = minutosDoTempo = Number(outro.value); dizerJaFeito(); } } });
    const minutosValidos = () => {
      if (outro.hidden || (outro.value && outro.checkValidity())) return true;
      recusar(outro, "Escreve de 1 a 600 minutos.");
      return false;
    };
    const dizerJaFeito = () => { jaFeito.textContent = rotina && minutosDoBloco(rotina, v.data) ? "Já fiz, marcar como feito" : `Já fiz ${L.formatarMinutos(rotina ? rotina.minutos : minutos)}, só registar`; };
    const escolherTempo = (m) => {
      minutos = m;
      outro.hidden = true;
      if (!rotina) minutosDoTempo = m;
      for (const x of tempos.children) x.setAttribute("aria-pressed", String(x.value === String(m)));
      dizerJaFeito();
    };
    const tempos = el("div", { classe: "tempos " + corDaMeta(metas.find((m) => m.id === metaDoTempo)), role: "group", "aria-label": "Quanto tempo" }, [...new Set(rotina ? [15, 30, minutos] : [15, 30, 60])].sort((a, b) => a - b).map((m) =>
      el("button", { type: "button", value: String(m), onclick: () => escolherTempo(m), "aria-label": `${m} minutos` }, el("strong", {}, String(m)), el("small", {}, "min"))),
      !rotina && el("button", { type: "button", value: "outro", "aria-label": "Outro tempo", onclick: () => { escolherOutro(); outro.focus(); } }, el("strong", {}, "…"), el("small", {}, "outro")));
    const escolherOutro = () => {
      outro.hidden = false;
      outro.value = minutos;
      for (const x of tempos.children) x.setAttribute("aria-pressed", String(x.value === "outro"));
      dizerJaFeito();
    };
    if (rotina || [15, 30, 60].includes(minutos)) escolherTempo(minutos); else escolherOutro();
    abrirJanela(
      el("div", { classe: "folha-topo" }, el("div", {}, el("h2", { id: "janela-titulo" }, rotina ? rotina.texto : certa ? certa.nome : "Tempo"),
        el("p", { classe: "nota" }, `${L.formatarMinutos(t.total)}${planeado > 0 ? ` de ${L.formatarMinutos(planeado)}` : ""} esta semana`)),
        el("button", { type: "button", classe: "redondo cinza", "aria-label": "Fechar", onclick: fecharJanela }, icone("fechar"))),
      !rotina && !certa && escolhas,
      el("div", { classe: "comecar" }, tempos, outro, resultado, el("button", { type: "button", classe: "principal", onclick: () => minutosValidos() && comecarContagem(metaDoTempo, minutos, resultado.value.trim(), rotina ? Object.assign({ rotinaId: rotina.id }, quandoConta(v.data)) : certa && certa.itemId && { itemId: certa.itemId }) }, icone("comecar"), "Começar")),
      jaFeito, foiOntem,
      !rotina && !certa && ultimo && el("div", { classe: "ultimo" }, el("span", {}, `Último: ${L.formatarMinutos(ultimo.minutos)}, ${nomeCurto(dados.metas.find((m) => m.id === ultimo.metaId))}`),
        el("button", { type: "button", "aria-label": "Apagar o último registo", onclick: () => confirmar("Apagar o último registo?",
        `${L.formatarMinutos(ultimo.minutos)} em "${dados.metas.find((m) => m.id === ultimo.metaId).nome}".`, "Apagar",
        () => gravar(() => BD.apagar("tempos", ultimo.id), "Apagado")) }, "Apagar")));
  }

  /* ---------- Contagem decrescente ---------- */

  const metaDaContagem = () => dados.contagem && dados.metas.find((m) => m.id === dados.contagem.metaId);
  let mostrador = null; // o que está aberto na janela: { arco, volta, numeros }
  let relogioContagem = 0, aConcluir = false;

  async function mudarContagem(contagem) {
    try { await BD.guardarContagem(contagem); } catch { avisar("Não foi possível guardar. Tenta outra vez."); return false; }
    dados.contagem = contagem;
    return true;
  }

  // "de" diz o que se está a fazer: { rotinaId, data, dia } num bloco, { itemId } numa tarefa.
  async function comecarContagem(metaId, minutos, resultado = "", de) {
    Som.preparar();
    if (await mudarContagem(Object.assign({ id: novoId(), metaId, minutos, data: diaActivo(), fim: Date.now() + minutos * 60000, resta: null, resultado }, de))) { desenhar(); abrirContagem(); }
  }

  function abrirContagem() {
    const c = dados.contagem, meta = metaDaContagem();
    const feita = (c.itemId && dados.itens.find((i) => i.id === c.itemId)) || (c.rotinaId && dados.rotinas.find((r) => r.id === c.rotinaId));
    const raio = 112, volta = 2 * Math.PI * raio;
    const circulo = (classe) => svg("circle", { cx: 120, cy: 120, r: raio, fill: "none", stroke: "var(--cor)", "stroke-width": 11, "stroke-linecap": "round", transform: "rotate(-90 120 120)", class: classe });
    const arco = circulo("arco-contagem"), numeros = el("strong", {}), estado = el("small", {});
    arco.style.strokeDasharray = volta;
    const pausar = el("button", { type: "button", classe: "principal", onclick: async () => {
      Som.preparar();
      const a = dados.contagem, resta = a && L.restaDaContagem(a, Date.now());
      if (!resta) return;
      if (await mudarContagem(Object.assign({}, a, a.fim ? { fim: null, resta } : { fim: Date.now() + resta, resta: null }))) mostrarEstado();
    } });
    const mostrarEstado = () => {
      const corre = !!dados.contagem.fim;
      pausar.replaceChildren(icone(corre ? "pausa" : "comecar"), corre ? "Pausar" : "Continuar");
      estado.textContent = corre ? `de ${L.formatarMinutos(c.minutos)}` : "Em pausa";
      acompanharContagem();
    };
    abrirJanela(
      el("div", { classe: "folha-topo" }, el("div", {}, el("h2", { id: "janela-titulo" }, feita ? feita.texto : nomeCurto(meta)), feita && el("p", { classe: "nota" }, nomeCurto(meta))),
        el("button", { type: "button", classe: "redondo cinza", "aria-label": "Fechar. A contagem continua", onclick: fecharJanela }, icone("fechar"))),
      el("div", { classe: "contagem " + corDaMeta(meta) },
        svg("svg", { viewBox: "0 0 240 240", "aria-hidden": "true" }, circulo("calha"), arco),
        el("div", { role: "timer" }, icone(simboloDaMeta(meta)), numeros, estado)),
      c.resultado ? el("p", { classe: "resultado" }, el("small", {}, "No fim fica feito"), c.resultado)
        : el("input", { type: "text", id: "resultado", maxlength: 140, autocomplete: "off", enterkeyhint: "done", placeholder: "No fim fica feito…", "aria-label": "No fim fica feito (opcional)",
          onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.target.blur(); } },
          onchange: (ev) => { if (dados.contagem) mudarContagem(Object.assign({}, dados.contagem, { resultado: ev.target.value.trim() })); } }),
      el("div", { classe: "botoes" }, el("button", { type: "button", onclick: terminarContagem }, "Terminar"), pausar),
      el("p", { classe: "nota nota-contagem" }, "O tempo continua se saíres, mas o som só toca com a app aberta."));
    mostrador = { arco, volta, numeros };
    mostrarEstado();
  }

  // Terminar antes do fim regista os minutos completos já feitos.
  async function terminarContagem() {
    const c = dados.contagem;
    if (!c || aConcluir) return;
    const minutos = L.minutosContados(c, Date.now());
    const tempo = minutos > 0 ? sessao(c, minutos, Date.now()) : null;
    aConcluir = true;
    const ok = await gravar(() => BD.fecharContagem(tempo, registoDaSessao(tempo)));
    aConcluir = false;
    if (!ok) return;
    acompanharContagem();
    if (tempo) fecharSessao(tempo);
    else { fecharJanela(); avisar("Menos de 1 minuto, não ficou registado."); }
  }

  // O fecho fica pendente até se mostrar: se a app estiver fechada, aparece na abertura seguinte.
  const sessao = (c, minutos, registadoEm) => Object.assign({ id: c.id, metaId: c.metaId, data: c.data, minutos, registadoEm, fechoPendente: aparelho }, c.resultado && { resultado: c.resultado }, c.rotinaId && { rotinaId: c.rotinaId }, c.dia && { dia: c.dia }, c.itemId && { itemId: c.itemId });
  const diaDoTempo = (tempo) => tempo.dia || tempo.data; // o dia do plano a que a sessão pertence
  // Um bloco do plano fica feito quando o tempo contado nesse dia chega a 80% do previsto.
  function registoDaSessao(tempo) {
    const r = tempo && tempo.rotinaId && dados.rotinas.find((x) => x.id === tempo.rotinaId);
    if (!r) return null;
    return L.blocoFeito(r, minutosDoBloco(r, diaDoTempo(tempo), tempo.id) + tempo.minutos) ? L.registoDaRotina(r, diaDoTempo(tempo), true, tempo.data) : null;
  }

  // Chegou ao fim: regista sozinho, mesmo que tenha acabado com a app fechada.
  async function concluirContagem() {
    const c = dados.contagem, meta = metaDaContagem(), aVista = !!mostrador && $("janela").open;
    aConcluir = true;
    const haPouco = Date.now() - c.fim < 3000, tempo = sessao(c, c.minutos, c.fim);
    const ok = await gravar(() => BD.fecharContagem(tempo, registoDaSessao(tempo)));
    aConcluir = false;
    if (!ok) { clearInterval(relogioContagem); relogioContagem = 0; return; } // tenta outra vez ao voltar à app
    acompanharContagem();
    if (haPouco) Som.tocar();
    if (aVista) fecharSessao(tempo);
    else { avisar(`${L.formatarMinutos(c.minutos)} em ${nomeCurto(meta)}`); mostrarFechoPendente(); }
  }

  // Duas linhas opcionais. O tempo já está registado quando esta janela abre.
  function fecharSessao(tempo) {
    const meta = dados.metas.find((m) => m.id === tempo.metaId);
    const visto = Object.assign({}, tempo);
    delete visto.fechoPendente;
    delete visto.itemId; // só serve para esta pergunta
    const item = tempo.itemId && dados.itens.find((i) => i.id === tempo.itemId && !i.feito);
    const bloco = tempo.rotinaId && dados.rotinas.find((r) => r.id === tempo.rotinaId);
    const blocoMarcado = bloco && dados.registosRotina.some((x) => x.id === L.idDoRegisto(bloco, diaDoTempo(tempo)) && x.feito);
    const concluida = (item || (bloco && !blocoMarcado)) && el("input", { type: "checkbox", role: "switch" });
    const marcarFeito = () => (item ? marcar(dados.itens.find((i) => i.id === item.id) || item, true) : marcarRotina({ rotina: bloco, data: diaDoTempo(tempo), vezes: bloco.vezesPorSemana }, true));
    BD.guardar("tempos", visto).then(() => { dados.tempos = dados.tempos.map((t) => (t.id === visto.id ? visto : t)); }).catch(console.error);
    const feito = areaTexto("", tempo.resultado || "Ex.: duas páginas revistas", 2), proximo = areaTexto("", "Ex.: abrir o capítulo 3", 2);
    for (const x of [feito, proximo]) { x.maxLength = 140; x.removeAttribute("aria-labelledby"); }
    const guardar = () => {
      const ditos = { feito: feito.value.trim(), proximo: proximo.value.trim() };
      for (const k of Object.keys(ditos)) if (!ditos[k]) delete ditos[k];
      return Object.keys(ditos).length ? gravar(() => BD.guardar("tempos", Object.assign({}, visto, ditos))) : true;
    };
    formulario(`${L.formatarMinutos(tempo.minutos)} feitos`, [
      el("p", { classe: "nota ao-centro" }, `Já ficou registado em ${nomeCurto(meta)}${blocoMarcado ? " e o bloco conta como feito" : ""}.`),
      concluida && el("label", { classe: "interruptor" }, el("span", {}, item ? "Tarefa concluída" : "Contar como feito", el("small", {}, item ? item.texto : `${L.formatarMinutos(minutosDoBloco(bloco, diaDoTempo(tempo)))} de ${L.formatarMinutos(bloco.minutos || tempo.minutos)}`)), concluida),
      campo("Ficou feito", feito),
      campo("Começo a próxima por", proximo),
      el("div", { classe: "atalhos" },
        el("button", { type: "button", onclick: async () => {
          const seguinte = proximo.value.trim();
          if (!await guardar()) return;
          const acabou = concluida && concluida.checked;
          if (acabou && !await marcarFeito()) return;
          comecarContagem(tempo.metaId, tempo.minutos >= 5 ? tempo.minutos : minutosDoTempo, seguinte, concluida && !acabou ? (item ? { itemId: item.id } : Object.assign({ rotinaId: bloco.id }, quandoConta(diaDoTempo(tempo)))) : undefined);
        } }, icone("comecar"), "Outra sessão"),
        el("button", { type: "button", onclick: () => { fecharJanela();
          // Só desmarca o bloco se ele ficar sem minutos que cheguem.
          const registo = bloco && !L.blocoFeito(bloco, minutosDoBloco(bloco, diaDoTempo(tempo), tempo.id)) ? registoDaSessao(tempo) : null;
          gravar(() => registo ? BD.marcarRotina(L.registoDaRotina(bloco, diaDoTempo(tempo), false, diaActivo()), null, tempo.id) : BD.apagar("tempos", tempo.id))
            .then((ok) => { if (ok) avisar("Tempo apagado.", ["Anular", () => gravar(() => registo ? BD.marcarRotina(registo, visto) : BD.guardar("tempos", visto))]); }); } }, icone("lixo"), "Não registar")),
    ], async () => {
      if (!await guardar()) return false;
      if (!concluida || !concluida.checked) return true;
      fecharJanela();
      await marcarFeito();
      return null;
    });
  }

  // Não interrompe uma janela aberta nem quem está a escrever: espera que acabe.
  function mostrarFechoPendente() {
    if (!dados || document.hidden || $("janela").open || dados.contagem) return;
    if (document.activeElement && document.activeElement.matches("input:not([type=checkbox]), textarea, select")) return;
    const tempo = dados.tempos.filter((t) => t.fechoPendente === true || t.fechoPendente === aparelho).sort((a, b) => b.registadoEm - a.registadoEm)[0];
    if (tempo && dados.metas.some((m) => m.id === tempo.metaId)) fecharSessao(tempo);
  }

  // Actualiza os números e a cápsula por cima do menu. Os números saem sempre das horas guardadas.
  function acompanharContagem() {
    const c = dados && dados.contagem, meta = c && metaDaContagem(), capsula = $("contagem");
    if (c && !meta) { dados.contagem = null; BD.fecharContagem(null).catch(() => {}); return acompanharContagem(); } // a meta foi apagada
    capsula.hidden = !c;
    document.body.classList.toggle("com-contagem", !!c);
    if (!c) { clearInterval(relogioContagem); relogioContagem = 0; mostrador = null; ecraAceso(false); return; }
    const resta = L.restaDaContagem(c, Date.now()), texto = L.relogioDaContagem(resta);
    if (capsula.dataset.id !== c.id) {
      capsula.dataset.id = c.id;
      capsula.className = corDaMeta(meta);
      capsula.replaceChildren(el("i", {}, icone(simboloDaMeta(meta))), el("span", {}, nomeCurto(meta)), el("b", {}));
    }
    capsula.lastElementChild.textContent = c.fim ? texto : `Em pausa ${texto}`;
    if (mostrador) {
      mostrador.numeros.textContent = texto;
      mostrador.arco.style.strokeDashoffset = mostrador.volta * (1 - resta / (c.minutos * 60000));
    }
    ecraAceso(!!c.fim && !!mostrador);
    if (!c.fim) { clearInterval(relogioContagem); relogioContagem = 0; return; }
    if (!relogioContagem) relogioContagem = setInterval(acompanharContagem, 250);
    if (resta === 0 && !aConcluir) concluirContagem();
  }

  // Com a contagem aberta, pede ao telefone para não bloquear o ecrã.
  let trinco = null, querAceso = false;
  async function ecraAceso(sim) {
    querAceso = sim && !document.hidden;
    if (!querAceso) { if (trinco) { trinco.release().catch(() => {}); trinco = null; } return; }
    if (trinco || !navigator.wakeLock) return;
    trinco = { release: async () => {} }; // evita pedir duas vezes
    try {
      const novo = await navigator.wakeLock.request("screen");
      novo.addEventListener("release", () => { if (trinco === novo) trinco = null; });
      if (querAceso) trinco = novo; else { trinco = null; novo.release(); }
    } catch { /* sem bateria ou sem suporte: a contagem funciona na mesma */ }
  }

  // Toque suave no fim. O iPhone só deixa tocar som depois de um toque no ecrã.
  const Som = (() => {
    let audio = null;
    return {
      preparar() {
        try {
          if (navigator.audioSession) navigator.audioSession.type = "ambient"; // não interrompe a tua música
          audio = audio || new (window.AudioContext || window.webkitAudioContext)();
          audio.resume();
        } catch { audio = null; }
      },
      tocar() {
        if (!audio || audio.state !== "running") return;
        [[659, 0], [880, 0.22], [1319, 0.44]].forEach(([tom, atraso]) => {
          const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + atraso;
          o.frequency.value = tom;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
          o.connect(g).connect(audio.destination);
          o.start(t);
          o.stop(t + 1.2);
        });
      },
    };
  })();

  $("contagem").addEventListener("click", () => abrirContagem());
  document.addEventListener("visibilitychange", () => { if (dados) acompanharContagem(); });

  function escolherNovo(m) {
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Acrescentar"),
      el("div", { classe: "opcoes formatos" },
        opcao("hoje", 1, "Tarefa", "Uma coisa a fazer, num dia", { accao: () => editarItem(m, null, "diaria") }),
        opcao("metas", 2, "Marco", "Um passo grande até à meta", { accao: () => editarItem(m, null, "marco") }),
        opcao("limpar", 3, "Rotina", "Repete-se todas as semanas", { accao: () => editarRotina(null, m) })),
      el("div", { classe: "botoes" }, el("button", { type: "button", onclick: fecharJanela }, "Cancelar")));
  }

  function ecraMeta(id) {
    const m = dados.metas.find((x) => x.id === id);
    if (!m) { location.replace("#/metas"); return []; }
    const h = diaActivo();
    const itens = L.ordenarItens(itensDe(id));
    const p = L.progressoMeta(contasDe(id));
    const porFazer = itens.filter((i) => !i.feito), feitos = itens.filter((i) => i.feito), chave = "passos" + id, tudo = listasCompletas.has(chave), MAXIMO = 3;
    const rotinas = rotinasDe(id);
    return [
      cabecalho("Meta", "metas", { voltar: "#/metas", nome: m.nome }),
      el("article", { classe: "widget detalhe " + corDaMeta(m) },
        el("div", { classe: "faixa" }, el("i", { classe: "simbolo" }, icone(simboloDaMeta(m))), el("h2", {}, m.nome),
          el("button", { type: "button", classe: "botao-icone", "aria-label": "Editar meta", onclick: () => editarMeta(m) }, icone("editar"))),
        el("div", { classe: "corpo" },
          el("div", { classe: "linha progresso" }, barra(p, "Progresso de " + m.nome), el("strong", {}, L.percentagem(p) + "%")),
          el("p", { classe: "nota" }, `Até ${L.formatarData(m.prazo)}. ${estadoDe(m) === "Em curso" ? "" : estadoDe(m) + ". "}Vale ${Math.round(m.peso / dados.metas.reduce((s, x) => s + x.peso, 0) * 100)}% do teu ano.`),
          !dados.contagem && estadoDe(m) !== "Concluída" && el("button", { type: "button", classe: "principal largo", onclick: () => { metaDoTempo = m.id; abrirTempo(null, { nome: m.nome }); } }, icone("comecar"), "Começar"))),
      el("section", { classe: "widget" }, el("h2", {}, "Próximos passos"),
        porFazer.length ? el("ul", { classe: "linhas" }, (tudo ? porFazer : porFazer.slice(0, MAXIMO)).map((i) => linhaItem(i, h))) : el("p", { classe: "nota" }, itens.length ? "Tudo feito." : "Ainda sem passos."),
        tudo && feitos.length > 0 && el("ul", { classe: "linhas" }, feitos.map((i) => linhaItem(i, h))),
        (porFazer.length > MAXIMO || feitos.length > 0) && el("button", { type: "button", id: "ver-passos", classe: "acrescentar", "aria-expanded": String(tudo), onclick: () => { if (!listasCompletas.delete(chave)) listasCompletas.add(chave); desenhar(); } }, tudo ? "Ver menos" : `Ver todos (${itens.length})`)),
      rotinas.length > 0 && el("section", { classe: "widget" }, el("h2", {}, "Rotinas"), listaRotinas(id, h)),
      el("section", { classe: "widget opcoes" }, opcao("mais", m.ordem <= 8 ? m.ordem : 0, "Acrescentar", "Tarefa, marco ou rotina", { accao: () => escolherNovo(m) })),
    ];
  }

  /* ---------- Mês ---------- */

  const mesActual = () => diaActivo().slice(0, 7);
  const nomeDoMes = (id) => L.MESES_COMPLETOS[Number(id.slice(5)) - 1];
  const lerMes = (id) => dados.meses.find((m) => m.id === id) || L.mesVazio(id);

  // Guarda sozinho pouco depois de parares de escrever, sem redesenhar o ecrã.
  function alterarMes(mes) {
    dados.meses = dados.meses.filter((m) => m.id !== mes.id).concat(mes);
    mesPorGuardar = mes;
    clearTimeout(relogioMes);
    relogioMes = setTimeout(() => guardarMesPendente().catch(() => avisar("Não foi possível guardar. Tenta outra vez.")), 400);
  }
  async function guardarMesPendente() {
    clearTimeout(relogioMes);
    const mes = mesPorGuardar;
    if (!mes) return;
    mesPorGuardar = null;
    try { await BD.guardar("meses", mes); }
    catch (e) { mesPorGuardar = mesPorGuardar || mes; throw e; }
  }

  function ecraMes() {
    if (!dados.definicoes) return ecraVazio("Mês", "mes");
    const id = mesVisto || mesActual();
    const mes = lerMes(id);
    const { inicio, fim } = dados.definicoes;
    const primeiro = id + "-01", ultimo = L.fimDoMes(primeiro);
    const seguinte = L.somarDias(ultimo, 1).slice(0, 7);
    const ir = (novo) => { mesVisto = novo; desenhar(); window.scrollTo(0, 0); };
    const blocoArea = ([area, nome]) => el("section", { classe: "widget bloco area-" + area },
      el("h2", {}, nome),
      el("ul", {}, mes.blocos[area].map((linha, n, todas) => {
        const caixa = el("input", { type: "checkbox", checked: linha.feito, disabled: !linha.texto.trim(), "aria-label": `${nome}, linha ${n + 1} feita`,
          onchange: () => { linha.feito = caixa.checked; li.classList.toggle("feito", linha.feito); alterarMes(mes); } });
        const texto = el("input", { type: "text", valor: linha.texto, maxlength: 80, autocomplete: "off", enterkeyhint: "next", placeholder: "Acrescentar", "aria-label": `${nome}, linha ${n + 1}`,
          oninput: () => {
            linha.texto = texto.value;
            caixa.disabled = !linha.texto.trim();
            if (li.nextElementSibling && !caixa.disabled) li.nextElementSibling.hidden = false;
            if (caixa.disabled) { linha.feito = caixa.checked = false; li.classList.remove("feito"); }
            alterarMes(mes);
          },
          onkeydown: (e) => {
            if (e.key !== "Enter") return;
            const proxima = li.nextElementSibling;
            if (proxima) proxima.querySelector("input[type=text]").focus(); else texto.blur();
          } });
        // Mostra as linhas com texto e mais uma para escrever; a seguinte aparece quando esta tiver texto.
        const li = el("li", { classe: linha.feito ? "feito" : "", hidden: !linha.texto.trim() && todas.slice(0, n).some((x) => !x.texto.trim()) }, el("label", {}, caixa), texto);
        return li;
      })));
    const pergunta = (chave, rotulo) => {
      const t = el("textarea", { rows: 3, maxlength: 1000, oninput: () => { mes.revisao[chave] = t.value; alterarMes(mes); } });
      t.value = mes.revisao[chave];
      return campo(rotulo, t);
    };
    return [
      cabecalho("Mês", "mes", { voltar: "#/balanco" }),
      el("section", { classe: "periodo" }, el("div", { classe: "linha" },
        el("button", { type: "button", classe: "botao-icone", "aria-label": "Mês anterior", disabled: primeiro <= inicio,
          onclick: () => ir(L.somarDias(primeiro, -1).slice(0, 7)) }, icone("voltar")),
        el("div", { classe: "periodo-nome" }, el("strong", {}, `${nomeDoMes(id)} de ${id.slice(0, 4)}`), el("small", {}, "Não conta para a percentagem")),
        el("button", { type: "button", classe: "botao-icone virado", "aria-label": "Mês seguinte", disabled: ultimo >= fim, onclick: () => ir(seguinte) }, icone("voltar")))),
      el("div", { classe: "caderno" }, Object.entries(L.AREAS).map(blocoArea)),
      ultimo < fim && el("button", { type: "button", classe: "capsula largo", onclick: async () => {
        const r = L.copiarPorFazer(mes, lerMes(seguinte));
        if (!r.copiadas && !r.semEspaco) { avisar("Não há nada novo para copiar."); return; }
        await gravar(() => BD.guardar("meses", r.mes), `${r.copiadas} ${r.copiadas === 1 ? "copiada" : "copiadas"} para ${nomeDoMes(seguinte)}.` +
          (r.semEspaco ? ` ${r.semEspaco} não ${r.semEspaco === 1 ? "coube" : "couberam"}.` : ""));
      } }, `Copiar o que ficou por fazer para ${nomeDoMes(seguinte)}`),
      el("section", { classe: "widget revisao" }, el("h2", {}, "Revisão do mês"),
        pergunta("bem", "O que correu bem"), pergunta("ajustar", "O que ajustar"), pergunta("foco", "Foco do próximo mês")),
    ];
  }

  function ecraBalanco() {
    if (!(dados.definicoes && dados.metas.length)) return [cabecalho("Balanço", "graficos"), el("section", { classe: "vazio" }, el("p", {}, "Cria ou importa as tuas metas para veres como vais."))];
    const h = diaActivo(), largura = Math.min(document.documentElement.clientWidth, 720) - 68, b = Organizar.balanco(dados, h);
    const t = L.tempoDaSemana(dados.tempos, h).total;
    const semana = L.periodo("semana", h), nesta = (d) => !!d && d >= semana.de && d <= h;
    const feitas = dados.registosRotina.filter((x) => x.feito && nesta(L.feitoEm(x))).length + dados.itens.filter((i) => i.feito && nesta(i.feitoEm)).length;
    return [
      cabecalho("Balanço", "graficos"),
      el("section", { classe: "widget como-vou" }, el("h2", {}, b.rotinas || (feitas ? `${feitas} ${feitas === 1 ? "feita" : "feitas"} esta semana` : b.tom === "mau" ? "Semana por começar" : b.titulo)),
        el("p", {}, b.tom === "mau" ? `Há ${b.titulo.replace(/ cois.*/, "")} de outros dias por fazer. ${b.aviso}`.trim() : b.texto)),
      el("section", { classe: "widget opcoes" },
        opcao("relogio", 2, "Tempo", "Esta semana", { valor: L.formatarMinutos(t), accao: () => abrirTempo() }),
        opcao("mes", 3, nomeDoMes(mesActual()), "Caderno e revisão do mês", { accao: () => { location.hash = "#/mes"; } }),
        opcao("graficos", 1, "Gráficos", "Todos, e exportar", { accao: () => { location.hash = "#/graficos"; } }),
        opcao("conversa", 7, "O teu Claude", dados.conselho ? `Última resposta: ${L.formatarData(dados.conselho.data)}` : "Pergunta como estás", { accao: () => { location.hash = "#/claude"; } })),
      Graficos.painel(dados, h, largura)[0],
    ];
  }

  const ecraClaude = () => [cabecalho("O teu Claude", "graficos", { voltar: "#/balanco" }), cartaoBalanco(), cartaoClaude()];

  function ecraGraficos() {
    const largura = Math.min(document.documentElement.clientWidth, 720) - 68;
    return [cabecalho("Gráficos", "graficos", { voltar: "#/balanco" }), ...Graficos.painel(dados, diaActivo(), largura), linhaExportar()];
  }

  // Como estás e porquê. Regras fixas, sem internet.
  function cartaoBalanco() {
    const h = diaActivo(), b = Organizar.balanco(dados, h), i = b.seguinte;
    // Uma frase por meta, sem repetir o que já está em "A seguir".
    const frases = Organizar.analisar(dados, h, 12)
      .filter((f, n, todas) => f.texto !== "Nada em atraso." && !(i && f.itemId === i.id) && !(f.metaId && todas.slice(0, n).some((o) => o.metaId === f.metaId)))
      .slice(0, 3);
    const simbolos = { bom: "certo", mau: "alerta", aviso: "relogio", tempo: "relogio", alvo: "metas" };
    return el("section", { classe: "widget balanco" },
      el("div", { classe: "veredicto" },
        el("div", { classe: "medidor " + b.tom }, aneis([{ chave: "balanco", fraccao: b.real / 100, cor: "var(--tom)" }], { tamanho: 92, grossura: 9, nome: `${b.real}% do ano` }), el("strong", {}, String(b.real), el("small", {}, "%"))),
        el("div", {}, el("h2", {}, b.titulo), el("p", {}, b.texto))),
      frases.length > 0 && el("ul", {}, frases.map(({ tom, metaId, texto }) => {
        const dela = metaId && dados.metas.find((m) => m.id === metaId);
        const conteudo = [el("i", { classe: dela ? "simbolo " + corDaMeta(dela) : tom }, icone(dela ? simboloDaMeta(dela) : simbolos[tom])), el("span", {}, texto.replace(/ \([^)]*\):/, ":"))];
        return el("li", {}, dela ? el("a", { href: "#/metas/" + encodeURIComponent(metaId) }, conteudo, icone("voltar")) : el("div", {}, conteudo));
      })));
  }

  // O teu Claude: perguntas prontas e a última resposta, que fica guardada no telefone.
  function cartaoClaude() {
    const c = dados.conselho;
    const perguntar = (pergunta) => pedirAoClaude(() => Organizar.pedidoDeAnalise(dados, diaActivo(), pergunta), null, null, pergunta);
    return el("section", { classe: "widget claude" },
      el("div", { classe: "w-topo" }, el("h2", {}, "O teu Claude"), c && el("small", {}, L.formatarData(c.data))),
      c ? el("div", { classe: "resposta" }, el("small", {}, c.pergunta), c.linhas.map((l) => el("p", {}, l)),
        el("button", { type: "button", classe: "redondo", "aria-label": "Apagar esta resposta", onclick: () => gravar(() => BD.guardarConselho(null)) }, icone("fechar")))
        : el("p", { classe: "nota" }, "Escolhe uma pergunta. Ele responde com base nas tuas metas."),
      el("div", { classe: "perguntas" },
        [["Como estou?", "Como estou?", "graficos"], ["Esta semana", "O que faço esta semana?", "hoje"], ["Em risco", "O que está em risco?", "alerta"]]
          .map(([nome, p, simbolo]) => el("button", { type: "button", onclick: () => perguntar(p) }, icone(simbolo), nome)),
        el("button", { type: "button", onclick: () => {
          const texto = areaTexto("", "Ex.: consigo acabar tudo até Março?", 3);
          formulario("Pergunta ao Claude", texto, async () => { const p = textoLimpo(texto); if (!p) return false; perguntar(p.slice(0, 600)); return null; }, null, "Continuar");
        } }, icone("editar"), "Outra")),
      el("button", { type: "button", classe: "ligacao", onclick: () => colarResposta(null, true) }, icone("colar"), "Já tenho a resposta, colar"));
  }

  const linhaExportar = () => el("section", { classe: "widget opcoes" },
    opcao("exportar", 1, "Exportar gráficos", "CSV, Excel ou PowerPoint", { accao: escolherFormato }));

  function escolherFormato() {
    const formato = (simbolo, cor, nome, nota, extensao) => opcao(simbolo, cor, nome, nota, { accao: () => exportarGraficos(extensao) });
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Exportar gráficos"),
      el("div", { classe: "opcoes formatos" },
        formato("graficos", 3, "Excel", "Gráficos e fórmulas que recalculam", "xlsx"),
        formato("diapositivo", 2, "PowerPoint", "Um diapositivo por gráfico, editável", "pptx"),
        formato("mes", 1, "CSV", "Só os números", "csv")),
      el("p", { classe: "nota" }, "O ficheiro é criado neste aparelho, com os nomes das tuas metas."),
      el("div", { classe: "botoes" }, el("button", { type: "button", onclick: fecharJanela }, "Cancelar")));
  }

  async function exportarGraficos(extensao) {
    const { criar, tipo } = Exportar.FORMATOS[extensao];
    let ficheiro;
    try { ficheiro = new File([criar(dados, diaActivo())], `metas-2027-graficos-${hoje()}.${extensao}`, { type: tipo }); }
    catch (e) { console.error(e); avisar("Não deu para criar o ficheiro."); return; }
    if (await entregarFicheiro(ficheiro)) { fecharJanela(); avisar("Ficheiro criado."); }
  }

  // No iPhone abre o menu de partilha; no computador descarrega o ficheiro.
  // Devolve false se a partilha for cancelada.
  async function entregarFicheiro(ficheiro) {
    if (navigator.maxTouchPoints > 0 && navigator.canShare && navigator.canShare({ files: [ficheiro] })) {
      try { await navigator.share({ files: [ficheiro] }); return true; }
      catch (e) { if (e.name === "AbortError") return false; }
    }
    const url = URL.createObjectURL(ficheiro);
    const a = el("a", { href: url, download: ficheiro.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }

  const enviarParaCalendario = () =>
    entregarFicheiro(new File([L.calendario(dados.metas, dados.itens, new Date(), dados.rotinas, hoje(), Notificacoes.situacao() !== "ligado")], "metas-2027.ics", { type: "text/calendar" }));

  async function exportar() {
    const conteudo = JSON.stringify(L.dadosParaExportar(dados), null, 2);
    const entregue = await entregarFicheiro(new File([conteudo], `metas-2027-${hoje()}.json`, { type: "application/json" }));
    if (entregue) await gravar(() => BD.guardarCopia(hoje()), "Cópia criada. Guarda-a fora do telefone.");
  }

  function mudarTema(tema) {
    document.documentElement.dataset.tema = tema;
    corDaBarraDeEstado();
    try { localStorage.setItem("metas-tema", tema); } catch { /* fica só até fechar */ }
    desenhar();
  }

  // Uma linha das Definições. Com acção é um botão; sem acção é só informação.
  const opcao = (simbolo, cor, titulo, nota, { accao, valor, classe = "" } = {}) =>
    el(accao ? "button" : "div", { type: accao ? "button" : null, classe: `opcao cor-${cor} ${classe}`, onclick: accao },
      el("i", { classe: "simbolo" }, icone(simbolo)),
      el("span", {}, titulo, nota && el("small", {}, nota)),
      valor && el("b", {}, valor), accao && icone("voltar"));
  const grupo = (titulo, ...linhas) => el("section", { classe: "grupo" }, el("h2", {}, titulo), el("div", { classe: "widget opcoes" }, linhas));

  const estadoDosAvisos = () => ({ ligado: Notificacoes.emPausa(dados) ? "Em pausa" : "Ligados", recusado: "Bloqueados" })[Notificacoes.situacao()] || "Desligados";

  /* Tudo sobre avisos numa só janela. O pedido de autorização só aparece ao tocar no interruptor. */
  function verAvisos(recado = "") {
    const s = Notificacoes.situacao(), ligado = s === "ligado", { manha, noite } = Notificacoes.preferencias();
    const estado = el("p", { classe: "efeito", role: "status" }, recado);
    const aberta = () => $("janela").open && estado.isConnected;
    const refazer = (texto) => { if (aberta()) verAvisos(texto); desenhar(); };
    const interruptor = el("input", { type: "checkbox", role: "switch", checked: ligado, onchange: async () => {
      const ligar = interruptor.checked;
      interruptor.disabled = true;
      estado.textContent = ligar ? "A ligar…" : "A desligar…";
      const r = await (ligar ? Notificacoes.ligar() : Notificacoes.desligar());
      refazer(r.erro || "");
    } });
    // A roda das horas muda muitas vezes seguidas: guarda quando parar.
    let espera = 0;
    const hora = (nome, rotulo, valor, de, ate) => {
      const entrada = el("input", { type: "time", min: de, max: ate, required: true, valor, onchange: () => {
        clearTimeout(espera);
        espera = setTimeout(async () => {
          const pedida = entrada.value || valor, certa = pedida < de ? de : pedida > ate ? ate : pedida;
          entrada.value = certa;
          const r = await Notificacoes.mudarHoras({ [nome]: certa });
          estado.textContent = r.erro || (certa !== pedida ? `Aqui, só entre as ${de} e as ${ate}.` : "Guardado.");
        }, 700);
      } });
      return el("label", { classe: "hora-aviso" }, rotulo, entrada);
    };
    const teste = el("button", { type: "button", onclick: async () => {
      teste.disabled = true;
      estado.textContent = "A enviar…";
      const r = await Notificacoes.testar();
      estado.textContent = r.erro || "Enviado. Se não aparecer, vê se tens um modo de concentração ligado.";
      teste.disabled = false;
    } }, "Enviar aviso de teste");
    const passo = (...linhas) => linhas.map((t) => el("li", {}, t));
    const corpo = {
      "instalar": [el("p", {}, "No iPhone, os avisos só funcionam com a app no ecrã principal."),
        el("ol", { classe: "passos-avisos" }, passo("Toca em Partilhar.", "Escolhe Adicionar ao ecrã principal.", "Abre a app pelo ícone, entra na conta e volta aqui."))],
      "sem-suporte": [el("p", {}, navigator.standalone ? "Actualiza o iPhone em Definições, Geral, Actualização de software." : "Este navegador não recebe avisos.")],
      "sem-conta": [el("p", {}, "Entra na tua conta para receberes avisos."), el("button", { type: "button", classe: "principal", onclick: entrarNaConta }, "Entrar na conta")],
      "recusado": [el("p", {}, "Estão bloqueados no iPhone. Para os receberes:"),
        el("ol", { classe: "passos-avisos" }, passo("Abre as Definições do iPhone.", "Toca em Notificações e depois em Metas 2027.", "Liga Permitir notificações e volta aqui."))],
    }[s] || [
      el("label", { classe: "interruptor" }, el("span", {}, "Receber avisos", el("small", {}, ligado ? "Neste aparelho" : "O iPhone pede autorização. Toca em Permitir.")), interruptor),
      ligado && el("div", { classe: "horas-avisos" }, hora("manha", "Manhã", manha, "07:00", "12:00"), hora("noite", "Noite", noite, "17:00", "21:30")),
      el("p", { classe: "nota" }, ligado && Notificacoes.emPausa(dados) ? "Em pausa. Voltam quando marcares alguma coisa." : "Normalmente 2 por dia, no máximo 3. Nunca mostram nomes de metas."),
      ligado && teste];
    abrirJanela(
      el("h2", { id: "janela-titulo" }, "Avisos"),
      el("div", { classe: "avisos" }, corpo.filter(Boolean), estado),
      el("div", { classe: "botoes" },
        el("button", { type: "button", onclick: explicarCalendario }, "Calendário"),
        el("button", { type: "button", classe: s !== "sem-conta" && "principal", onclick: fecharJanela }, "Fechar")));
  }

  const explicarCalendario = () => abrirJanela(
    el("h2", { id: "janela-titulo" }, "Prazos no Calendário"),
    el("p", {}, "Cria um ficheiro com o que está por fazer. O Calendário avisa às 9h do dia e, nos marcos, também na véspera."),
    el("p", { classe: "nota" }, "Guarda-o num calendário só para isto. Se mudares prazos, apaga esse calendário e repete."),
    el("div", { classe: "botoes" }, el("button", { type: "button", onclick: fecharJanela }, "Cancelar"),
      el("button", { type: "button", classe: "principal", onclick: () => { fecharJanela(); enviarParaCalendario(); } }, "Continuar")));

  function ecraDefinicoes() {
    const tema = document.documentElement.dataset.tema;
    const def = dados.definicoes;
    const opcaoTema = (nome, valor, simbolo) =>
      el("button", { type: "button", "aria-pressed": String(tema === valor), onclick: () => mudarTema(valor) }, icone(simbolo), nome);
    const falta = def ? L.diasEntre(hoje(), def.inicio) : 0;
    // "Limpar testes" desaparece uma semana depois do arranque, para não apagar registos a sério.
    const testes = def && hoje() <= L.somarDias(def.inicio, 7);
    const numero = (valor, nome) => el("div", {}, el("strong", {}, String(valor)), el("span", {}, nome));
    const activos = def ? L.diasComMovimento(L.movimento(dados), dados.tempos, def.inicio, def.fim).length : 0;
    return [
      cabecalho("Definições", "definicoes", { voltar: "#/hoje" }),
      el("section", { classe: "widget cartao-perfil" },
        el("button", { type: "button", classe: "quem", onclick: editarPerfil }, retrato(dados.perfil),
          el("span", {}, el("strong", {}, dados.perfil ? dados.perfil.nome : "O teu perfil"), el("small", {}, dados.perfil ? "Editar perfil" : "Junta o teu nome e fotografia")), icone("voltar")),
        def && el("div", { classe: "numeros" }, numero(dados.metas.length, "metas"), numero(dados.itens.filter((i) => i.feito).length, "feitas"), numero(activos, activos === 1 ? "dia activo" : "dias activos"))),
      grupo("Aspecto", el("div", { classe: "escolha", role: "group", "aria-label": "Aspecto" }, opcaoTema("Claro", "claro", "sol"), opcaoTema("Escuro", "escuro", "lua"))),
      grupo("Conta", ...(Conta.ligada() ? [
        el("button", { type: "button", classe: "opcao", onclick: verEstadoDaConta }, el("i", { classe: "simbolo cor-1" }, icone("nuvem")), el("span", {}, Conta.email() || "A tua conta", el("small", { id: "estado-conta" }, Conta.sinal().texto))),
        opcao("editar", 2, "Mudar palavra-passe", null, { accao: mudarPalavra }),
        opcao("aparelho", 7, "Sair da conta", "Tira os dados deste aparelho", { accao: sairDaConta }),
      ]
        : [opcao("nuvem", 1, "Entrar na conta", "O mesmo em todos os teus aparelhos", { accao: entrarNaConta })])),
      grupo("Plano e dados",
        def && opcao("relogio", 2, "Limite por semana", null, { valor: L.formatarMinutos(def.limiteSemanal), accao: editarLimite }),
        def && opcao("sino", 8, "Avisos", null, { accao: () => verAvisos(), valor: estadoDosAvisos(), classe: "linha-avisos" }),
        opcao("exportar", 3, "Cópias e ficheiros", null, { valor: def && L.precisaDeCopia(dados.ultimaCopia, hoje()) && "Em falta", accao: () => { location.hash = "#/dados"; } })),
      testes && grupo("Modo de teste",
        falta > 0 && opcao("metas", 4, "Contagem a sério", `Até lá, a app trabalha como se fosse ${L.formatarData(def.inicio)}`, { valor: falta === 1 ? "amanhã" : `em ${falta} dias` }),
        opcao("limpar", 5, "Limpar testes", "Tira confirmações e tempos, mantém as metas", { accao: () => confirmar("Limpar testes?",
          "Todas as confirmações e tempos registados até agora serão apagados, e as caixas do Mês ficam por marcar. Antes disso, a app guarda uma cópia." + emTodos(), "Limpar",
          () => gravarComCopia("Antes de limpar os testes", () => BD.substituirTudo(L.limparTestes(dados)), "Testes limpos.")) })),
      el("p", { classe: "nota rodape" }, def && `Plano de ${L.formatarData(def.inicio)} a ${L.formatarData(def.fim)}`, def && el("br"), "Metas 2027, versão 20", el("br"), "Relevo: U.S. Geological Survey, por Mapzen/AWS", el("br"), "Versículos: Almeida Revista e Corrigida, Lisboa, 1911, com ortografia actualizada"),
    ];
  }

  function ecraDados() {
    const def = dados.definicoes;
    return [
      cabecalho("Cópias", "definicoes", { voltar: "#/definicoes" }),
      grupo("Dados",
        def && opcao("exportar", 3, "Exportar", dados.ultimaCopia ? `Última cópia: ${L.formatarData(dados.ultimaCopia)}` : "Ainda sem cópia",
          { accao: exportar, valor: L.precisaDeCopia(dados.ultimaCopia, hoje()) && "Em falta" }),
        opcao("importar", 1, "Importar", "Um plano junta-se, uma cópia substitui tudo", { accao: () => $("ficheiro").click() }),
        opcao("limpar", 6, "Cópias automáticas", "Repor dados de antes", { accao: verCopias }),
        !Conta.ligada() && opcao("aparelho", 7, "Guardados só neste aparelho", "Se apagares a app, só os recuperas com um ficheiro exportado")),
      def && el("div", { classe: "widget opcoes" },
        opcao("lixo", 8, "Apagar tudo", "Exporta primeiro", { classe: "perigosa", accao: () => confirmar("Apagar tudo?",
          `Metas, actividades, tempos, meses e perfil serão apagados. ${dados.ultimaCopia ? `A última cópia é de ${L.formatarData(dados.ultimaCopia)}.` : "Ainda não exportaste nenhum ficheiro."} Fica uma cópia automática neste aparelho, que podes apagar em Cópias automáticas.${emTodos()}`,
          "Apagar tudo", () => gravarComCopia("Antes de apagar tudo", BD.apagarTudo, "Tudo apagado.")) })),
    ];
  }

  /* ---------- Navegação ---------- */

  let porReler = false;
  const ocupado = () => $("janela").open || document.querySelector(".a-deslizar") || mesPorGuardar || (document.activeElement && document.activeElement.matches("input:not([type=checkbox]), textarea, select"));
  async function reler() {
    dados = await BD.lerTudo();
    porReler = false;
    await registarFalhas();
    desenhar();
    acompanharContagem();
  }
  async function novidades() {
    porReler = true;
    if (!dados || ocupado()) return;
    const novos = await BD.lerTudo();
    if (ocupado()) return;
    porReler = false;
    dados = novos;
    await registarFalhas();
    desenhar();
    acompanharContagem();
  }

  // Muda o ecrã com uma transição suave, onde o browser a souber fazer.
  function transitar(mudar, depois) {
    const fazer = () => { if (mudar) mudar(); desenhar(); if (depois) depois(); };
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(fazer);
    else fazer();
  }

  function desenhar() {
    const [, ecra = "hoje", id] = location.hash.split("/");
    Notificacoes.agendar();
    Graficos.esconderDica();
    const foco = document.activeElement && document.activeElement.id, noTitulo = document.activeElement && document.activeElement.matches("#topo h1");
    const conteudo =
      ecra === "hoje" ? ecraHoje()
      : ecra === "mes" ? ecraMes()
      : ecra === "graficos" ? ecraGraficos()
      : ecra === "balanco" ? ecraBalanco()
      : ecra === "claude" ? ecraClaude()
      : ecra === "dados" ? ecraDados()
      : ecra === "definicoes" ? ecraDefinicoes()
      : id ? ecraMeta(decodeURIComponent(id)) : ecraMetas();
    $("ecra").replaceChildren(...conteudo.flat(2).filter(Boolean));
    // O ecrã é refeito: o foco volta ao mesmo sítio, para o VoiceOver não recomeçar do topo.
    if (foco && /^(item|ver)-/.test(foco) && $(foco)) $(foco).focus({ preventScroll: true });
    else if (noTitulo) focarTitulo();

    if (ecra === "hoje") $("ecra").dataset.dia = "sim"; else delete $("ecra").dataset.dia;

    const metaAberta = ecra === "metas" && id && dados.metas.find((m) => m.id === decodeURIComponent(id));
    $("novo").hidden = !dados.definicoes || !dados.metas.length || ["definicoes", "dados"].includes(ecra);
    $("novo").onclick = () => adicionar(metaAberta || null);
    $("navegacao").replaceChildren(...[["hoje", "Hoje", "hoje"], ["metas", "Metas", "metas"], ["balanco", "Balanço", "graficos"]].map(([k, nome, simbolo]) =>
      el("a", { href: "#/" + k, "aria-current": k === (["mes", "graficos", "claude"].includes(ecra) ? "balanco" : ecra) ? "page" : null }, icone(simbolo), nome)));
  }

  const focarTitulo = () => { const t = document.querySelector("#topo h1"); if (t) t.focus({ preventScroll: true }); };

  /* O menu de baixo esconde-se ao descer a página e volta ao subir.
     No fim da página volta também, porque aí há espaço reservado para ele. */
  let alturaAntes = 0;
  function acompanharDeslize() {
    const maximo = document.documentElement.scrollHeight - window.innerHeight;
    const y = Math.max(0, Math.min(window.scrollY, maximo)); // o iPhone passa dos limites e volta
    document.body.classList.toggle("deslizou", y > 24);
    const nome = document.querySelector(".detalhe h2");
    document.body.classList.toggle("passou-nome", !!nome && nome.getBoundingClientRect().bottom < $("topo").getBoundingClientRect().bottom);
    if (y < 40 || y > maximo - 24) document.body.classList.remove("sem-menu");
    else if (Math.abs(y - alturaAntes) < 6) return;
    else document.body.classList.toggle("sem-menu", y > alturaAntes);
    alturaAntes = y;
  }
  window.addEventListener("scroll", acompanharDeslize, { passive: true });
  $("barra").addEventListener("focusin", () => document.body.classList.remove("sem-menu"));

  /* Cada ecrã guarda onde ficou. Só se repõe ao voltar: pelo botão Voltar, ou pelo histórico, cujas entradas já vistas têm estado. */
  const sitios = new Map();
  const ecraActual = () => location.hash || "#/hoje";
  let ecraAberto = ecraActual(), aVoltar = false;
  history.scrollRestoration = "manual";
  history.replaceState({ visto: true }, "");

  window.addEventListener("hashchange", () => {
    const volta = aVoltar || !!history.state;
    aVoltar = false;
    if (!history.state) history.replaceState({ visto: true }, "");
    if (!dados) return;
    sitios.set(ecraAberto, { y: window.scrollY, listaAberta, feitasAbertas, rotinasAbertas });
    const sitio = (volta && sitios.get(ecraActual())) || { y: 0, listaAberta: false, feitasAbertas: false, rotinasAbertas: false };
    ecraAberto = ecraActual();
    if ($("janela").open) { fecharJanela(); $("janela").addEventListener("close", focarTitulo, { once: true }); }
    if ($("aviso").querySelector("button")) $("aviso").classList.remove("visivel");
    dataVista = null;
    mesVisto = null;
    ({ listaAberta, feitasAbertas, rotinasAbertas } = sitio);
    document.body.classList.remove("sem-menu");
    transitar(null, () => {
      window.scrollTo(0, sitio.y);
      alturaAntes = window.scrollY; // repor o sítio não é descer a página: o menu fica à vista
      acompanharDeslize();
      focarTitulo();
    });
  });
  // Com o telemóvel deitado usa-se logo o cabeçalho pequeno. A largura mínima deixa de fora o teclado aberto com ele de pé.
  const deitado = matchMedia("(max-height: 499px) and (min-width: 500px)");
  const acertarAltura = () => document.body.classList.toggle("baixo", deitado.matches);
  deitado.addEventListener("change", acertarAltura);
  acertarAltura();
  let larguraAnterior = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === larguraAnterior) return;
    larguraAnterior = window.innerWidth;
    if (dados && /^#\/(graficos|balanco)/.test(location.hash)) desenhar();
  });
  // Ao voltar à app noutro dia, os prazos têm de estar certos.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { guardarMesPendente().catch(() => {}); return; }
    const aEscrever = document.activeElement && document.activeElement.matches("input, textarea, select");
    if (dados && !$("janela").open && !aEscrever) registarFalhas().then(() => { desenhar(); mostrarFechoPendente(); });
  });
  /* Chegaram alterações de outro aparelho. Nunca refaz o ecrã a meio de uma escrita ou com uma janela aberta: espera que acabe. */
  const relerSeFaltar = () => setTimeout(() => { if (porReler && !ocupado()) reler().catch(console.error); }, 700);
  document.addEventListener("focusout", relerSeFaltar);
  $("janela").addEventListener("close", relerSeFaltar);
  window.addEventListener("pagehide", () => { guardarMesPendente().catch(() => {}); });
  $("ficheiro").addEventListener("change", (ev) => {
    const f = ev.target.files[0];
    ev.target.value = "";
    if (f) importar(f);
  });

  $("janela").addEventListener("close", () => setTimeout(mostrarFechoPendente, 600));

  // Sem isto, o Safari não mostra o estado "premido" dos botões.
  document.addEventListener("touchstart", () => {}, { passive: true });
  $("novo").append(icone("mais"));

  // Só existe quando a app está publicada; por duplo clique não é preciso.
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    const jaInstalada = !!navigator.serviceWorker.controller;
    let porActualizar = false;
    // Com uma versão nova pronta, recarrega quando não houver nada a meio.
    const actualizar = async () => {
      const aEscrever = document.activeElement && document.activeElement.matches("input, textarea, select");
      if (!porActualizar || $("janela").open || (aEscrever && !document.hidden)) return;
      try { await guardarMesPendente(); } catch { return; }
      porActualizar = false;
      location.reload();
    };
    // Tocaram num aviso com a app já aberta. Se estiverem a escrever, fica onde está.
    navigator.serviceWorker.addEventListener("message", (ev) => { if (ev.data && ev.data.abrir && dados && !ocupado()) location.hash = ev.data.abrir; });
    navigator.serviceWorker.addEventListener("controllerchange", () => { porActualizar = jaInstalada; actualizar(); });
    navigator.serviceWorker.register("sw.js").then((registo) => {
      document.addEventListener("visibilitychange", () => { if (document.hidden) actualizar(); else registo.update().catch(() => {}); });
    }).catch(console.error);
    $("janela").addEventListener("close", () => setTimeout(actualizar, 1500));
  }

  // Os dados não abriram ou não responderam. Se ainda chegarem, o ecrã normal toma o lugar deste.
  function falhaAoAbrir() {
    cabecalho("Metas 2027", "definicoes");
    document.title = "Metas 2027";
    $("ecra").replaceChildren(el("section", { classe: "vazio", role: "alert" },
      el("p", {}, "Não foi possível abrir os teus dados. Não foram apagados pela app."),
      el("div", { classe: "botoes" }, el("button", { type: "button", classe: "principal", onclick: () => location.reload() }, "Tentar outra vez"))));
  }
  const semResposta = setTimeout(falhaAoAbrir, 8000);

  BD.lerTudo().then(async (d) => {
    // Quem já tinha dados antes de existir a exportação conta os 30 dias a partir de hoje.
    if (d.definicoes && !d.ultimaCopia) { await BD.guardarCopia(hoje()); d.ultimaCopia = hoje(); }
    dados = d;
    await registarFalhas();
    clearTimeout(semResposta);
    desenhar();
    acompanharContagem();
    Notificacoes.iniciar({ dados: () => dados, aoPerder: () => avisar("Os avisos pararam neste aparelho.", ["Ligar", () => verAvisos()]) });
    Copias.semanal(d).catch(console.error);
    mostrarFechoPendente();
    setInterval(() => { mostrarSinal(); verEntrada(); Notificacoes.bater(); }, 5000); // alguns sinais só aparecem passado um tempo
    Conta.iniciar({ aoMudar: () => { novidades().catch(console.error); }, aoEstado: mostrarSinal }).catch(console.error);
  }).catch((e) => {
    console.error(e);
    clearTimeout(semResposta);
    falhaAoAbrir();
  });
})();
