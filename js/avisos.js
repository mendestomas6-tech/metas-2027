/* Decide os avisos dos próximos 14 dias. Regras explicadas em regras.md.
   Recebe a lógica da app (js/logica.js) e devolve a lista que `avisos_guardar` espera (contrato.md).
   Não leva textos: o servidor tem uma lista fixa de modelos, e confirma o que falta antes de enviar. */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Avisos = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const PADRAO = { manha: "07:00", noite: "20:30" };
  const DIAS = 14;
  const ANTES = 10;                     // minutos antes de uma actividade com hora
  const SILENCIO = [7 * 60, 22 * 60];   // só há avisos entre as 07:00 e as 22:00
  const FIM_DE_SEMANA = 8 * 60;         // ao sábado e domingo, a manhã nunca é antes das 08:00
  const DISTANCIA = 90;                 // minutos mínimos entre dois avisos
  const MAXIMO = 3;                     // por dia
  const JUNTAR = 30;                    // actividades com menos de 30 min entre si dão um só aviso
  const BASTA = 0.8;                    // com 80% do dia feito, a noite fica calada
  const AUSENCIA = [3, 5, 7, 10, 13];   // dias sem marcar nada em que ainda há um aviso; depois, pausa

  const minutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
  const horas = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  function partes(instante, fuso) {
    const p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: fuso, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(instante).forEach((x) => { p[x.type] = x.value; });
    return { data: `${p.year}-${p.month}-${p.day}`, minuto: Number(p.hour) * 60 + Number(p.minute) };
  }

  // Actividades com hora, juntas quando vêm seguidas. As já feitas contam, para o grupo não mudar de número.
  function grupos(certas) {
    const lista = [];
    for (const v of certas.filter((x) => x.hora)) {
      const de = minutos(v.hora), ate = de + (v.rotina.minutos || 0), g = lista[lista.length - 1];
      if (g && de - g.ate < JUNTAR) { g.vezes.push(v); g.ate = Math.max(g.ate, ate); }
      else lista.push({ vezes: [v], ate });
    }
    return lista.map((g, n) => ({ chave: `hora-${n + 1}`, inicio: minutos(g.vezes[0].hora), porFazer: g.vezes.filter((v) => !v.feito) }));
  }

  const avisoDe = (g) => g.inicio - ANTES;
  const cedo = (g) => avisoDe(g) < SILENCIO[0];

  const rotina = (L, v) => ({ lista: "registosRotina", id: L.idDoRegisto(v.rotina, v.data) });
  const tarefa = (i) => ({ lista: "itens", id: i.id });
  function avisoDaHora(L, g) {
    const total = g.porFazer.reduce((s, v) => s + (v.rotina.minutos || 0), 0);
    return Object.assign({ tipo: g.chave, minuto: minutos(g.porFazer[0].hora) - ANTES, modelo: total ? "hora" : "hora_sem_tempo", falta: g.porFazer.map((v) => rotina(L, v)) }, total ? { minutos: total } : {});
  }

  function doDia(L, dados, data, opcoes, semMarcar) {
    const { certas } = L.rotinasDoDia(dados, data);
    const comPrazo = (d) => dados.itens.some((i) => !i.feito && i.prazo === d);
    const amanha = L.somarDias(data, 1);
    const tarefas = dados.itens.filter((i) => i.prazo === data);
    const total = certas.length + tarefas.length;
    const feitas = certas.filter((v) => v.feito).length + tarefas.filter((i) => i.feito).length;
    const mexeuHoje = semMarcar === 0;
    const todos = grupos(certas), comAviso = todos.filter((g) => !cedo(g) && avisoDe(g) < SILENCIO[1]);

    const fimDeSemana = [0, 6].includes(new Date(data + "T00:00:00Z").getUTCDay());
    const porFazer = [...certas.filter((v) => !v.feito).map((v) => rotina(L, v)), ...tarefas.filter((i) => !i.feito).map(tarefa)];
    const prazoDe = (d) => dados.itens.filter((i) => !i.feito && i.prazo === d).map(tarefa);
    const manha = Object.assign({ tipo: "manha", minuto: Math.max(minutos(opcoes.manha), SILENCIO[0], fimDeSemana ? FIM_DE_SEMANA : 0) },
      comPrazo(data) ? { modelo: "prazo_hoje", falta: prazoDe(data) } : comPrazo(amanha) ? { modelo: "prazo_amanha", falta: prazoDe(amanha) } : { modelo: "manha", falta: porFazer });
    const temManha = porFazer.length > 0 || comPrazo(amanha);

    // Depois de dias sem marcar nada: um só aviso, cada vez mais espaçado, e por fim silêncio.
    if (semMarcar >= AUSENCIA[0]) {
      if (!AUSENCIA.includes(semMarcar) || !porFazer.length) return [];
      const g = comAviso.find((x) => x.porFazer.length);
      return [{ tipo: g ? g.chave : "manha", minuto: g ? avisoDaHora(L, g).minuto : manha.minuto, modelo: "recomeco", falta: porFazer }];
    }

    // Os lugares do dia escolhem-se sem olhar ao que já foi feito. Assim, marcar algo só tira avisos, nunca acrescenta.
    const ocupados = comAviso.slice(0, MAXIMO).map(avisoDe);
    const cabe = (m) => ocupados.length < MAXIMO && ocupados.every((x) => Math.abs(x - m) >= DISTANCIA);
    const avisos = comAviso.slice(0, MAXIMO).filter((g) => g.porFazer.length).map((g) => avisoDaHora(L, g));

    const noite = Math.min(minutos(opcoes.noite), SILENCIO[1] - 30);
    if (cabe(noite)) {
      ocupados.push(noite);
      const madrugada = grupos(L.rotinasDoDia(dados, amanha).certas).find((g) => cedo(g) && g.porFazer.length);
      if (madrugada) avisos.push({ tipo: "noite", minuto: noite, modelo: "amanha_cedo", falta: madrugada.porFazer.map((v) => rotina(L, v)) });
      else if (total && feitas / total < BASTA) avisos.push({ tipo: "noite", minuto: noite, modelo: "noite", falta: porFazer });
    }
    if (temManha && (!mexeuHoje || comPrazo(data) || comPrazo(amanha)) && cabe(manha.minuto)) avisos.push(manha);
    return avisos.sort((a, b) => a.minuto - b.minuto);
  }

  // O dia em que marcou, que num atraso não é o dia a que a rotina pertence.
  const diaDaMarca = (x) => x.feitoEm || x.data;

  // O último dia em que marcou alguma coisa ou contou tempo. Ligar os avisos também conta.
  function ultimaMarca(dados, ligadoEm, hoje) {
    return [ligadoEm, ...(dados.registosRotina || []).filter((x) => x.feito).map(diaDaMarca), ...dados.itens.filter((i) => i.feito).map((i) => i.feitoEm), ...(dados.tempos || []).map((t) => t.data)]
      .filter((d) => d && d <= hoje).sort().pop() || hoje;
  }

  /* opcoes: ligado, ligadoEm (AAAA-MM-DD), manha, noite, fuso (por defeito, o do aparelho).
     Devolve { chave, data, hora, modelo, minutos, falta }: as horas são as do relógio do telefone e o servidor converte-as. */
  function proximos(L, dados, agora, opcoes) {
    const o = Object.assign({}, PADRAO, opcoes), fuso = o.fuso || Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!o.ligado || !dados.definicoes) return [];
    const { data: hoje, minuto: minutoAgora } = partes(agora, fuso), marca = ultimaMarca(dados, o.ligadoEm, hoje), marcouHoje = temMarcaEm(dados, hoje), lista = [];
    for (let n = 0; n < DIAS; n++) {
      const data = L.somarDias(hoje, n);
      if (data < dados.definicoes.inicio || data > dados.definicoes.fim) continue;
      let semMarcar = L.diasEntre(marca, data);
      if (semMarcar === 0 && !marcouHoje) semMarcar = 1; // ligou hoje, mas ainda não marcou nada
      for (const a of doDia(L, dados, data, o, semMarcar)) {
        if (data === hoje && a.minuto <= minutoAgora) continue;
        const { tipo, minuto, ...resto } = a;
        lista.push(Object.assign({ chave: `${data}:${tipo}`, data, hora: horas(minuto) }, resto, { falta: a.falta.slice(0, 50) }));
      }
    }
    return lista;
  }

  const temMarcaEm = (d, dia) => (d.registosRotina || []).some((x) => x.feito && diaDaMarca(x) === dia) || d.itens.some((i) => i.feito && i.feitoEm === dia) || (d.tempos || []).some((t) => t.data === dia);

  // Para as Definições: "em pausa" quando passaram mais de 13 dias sem marcar nada.
  const emPausa = (L, dados, hoje, ligadoEm) => L.diasEntre(ultimaMarca(dados, ligadoEm, hoje), hoje) > AUSENCIA[AUSENCIA.length - 1];

  return { proximos, emPausa, PADRAO };
});
