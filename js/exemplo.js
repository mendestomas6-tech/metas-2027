/* Dados inventados para mostrar os gráficos cheios. Nunca são guardados. */
const Exemplo = (function () {
  "use strict";
  const hoje = "2027-08-18";
  // nome, peso, área, prazo, fracção que é cumprida
  const metas = [
    ["Correr 10 km", 25, "saude", "2027-10-31", 0.95],
    ["Plantar uma horta", 20, "sonhos", "2027-09-30", 0.8],
    ["Tocar guitarra", 25, "pessoal", "2027-12-31", 0.9],
    ["Ler 12 livros", 15, "pessoal", "2027-12-31", 0.7],
    ["Poupar para uma viagem", 15, "financas", "2027-11-30", 1],
  ].map(([nome, peso, area, prazo, ritmo], i) => ({ id: "ex" + i, ordem: i + 1, nome, peso, area, prazo, ritmo }));

  const itens = [];
  metas.forEach((m, n) => {
    const juntar = (tipo, prazo, pontos, k) => {
      // Conta fixa, para o exemplo ser sempre igual.
      const sorte = ((k * 37 + n * 53 + 11) % 100) / 100;
      const dia = Logica.somarDias(prazo, -((k * 5 + n * 3) % 9));
      const feito = sorte < m.ritmo && dia <= hoje && dia >= "2027-01-01";
      itens.push({ id: `${m.id}-${itens.length}`, metaId: m.id, tipo, prazo, pontos, feito, feitoEm: feito ? dia : null, texto: `${m.nome}, ${tipo} ${k}` });
    };
    for (let mes = 1; mes <= Number(m.prazo.slice(5, 7)); mes++) {
      const primeiro = `2027-${String(mes).padStart(2, "0")}-01`;
      juntar("marco", Logica.fimDoMes(primeiro), 10, mes);
      if ((mes + n) % 2 === 0) juntar("semanal", Logica.fimDaSemana(Logica.somarDias(primeiro, 8)), 3, mes + 20);
      if ((mes + n) % 3 === 0) juntar("semanal", Logica.fimDaSemana(Logica.somarDias(primeiro, 15)), 3, mes + 40);
    }
  });

  const tempos = [];
  for (let d = "2027-01-04", k = 0; d <= hoje; d = Logica.somarDias(d, 3), k++)
    tempos.push({ id: "t" + k, metaId: metas[k * 7 % 11 % metas.length].id, data: d, minutos: [15, 30, 60, 30][k % 4] });

  return { hoje, dados: { definicoes: { inicio: "2027-01-01", fim: "2027-12-31", limiteSemanal: 240 }, metas, itens, emEspera: [], tempos } };
})();
