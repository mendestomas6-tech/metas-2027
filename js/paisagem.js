/* Paisagem viva do cabeçalho: uma serra verdadeira (Teton, EUA), iluminada pela hora do telefone.
   O relevo e as sombras vêm calculados em relevo.js; aqui só se junta a luz, o ar, as nuvens e a água.
   Arrastar para os lados muda a hora; tocar na água faz ondas; a névoa levanta com o progresso do dia.
   Sem WebGL devolve null e ficam os desenhos de cenas.js. */
const Paisagem = (function () {
  "use strict";
  const LARGURA = 2048, ALTURA = 296, HORIZONTE = 282; // medidas do relevo
  const AGUA = 54; // altura do lago no ecrã, onde fica o versículo
  // Ponto do relevo que fica ao centro de cada ecrã: mudar de ecrã desliza a vista.
  const VISTAS = { hoje: 1010, metas: 1140, mes: 1326, graficos: 724, definicoes: 880 };
  const NASCER = 6, POR = 18.4;
  const SOSSEGO = 25; // segundos sem toques até a paisagem parar e deixar de gastar bateria

  // hora, cimo do céu, horizonte, luz directa, luz do céu, força da luz, estrelas
  const LUZES = [
    [0, "#060d22", "#1d3561", "#b4cbfa", "#3a5b9e", 0.46, 1],
    [4.6, "#060d22", "#1d3561", "#b4cbfa", "#3a5b9e", 0.46, 1],
    [5.4, "#1c3566", "#c49a98", "#ffab8c", "#6a80b4", 0.10, 0.45],
    [6.1, "#35609f", "#f8c6a4", "#ffa06c", "#8598c4", 1.25, 0.05],
    [7.2, "#3467ab", "#fbdcbc", "#ffbd85", "#8fb0e0", 2.1, 0],
    [9, "#2c70c2", "#c9e0f4", "#ffe3bf", "#88b0e4", 2.25, 0],
    [13, "#226bc4", "#b9d8f4", "#fff3e2", "#86b0e6", 2.7, 0],
    [16.2, "#306fbd", "#dbe2e6", "#ffdcaa", "#8aaee0", 2.3, 0],
    [17.5, "#3f66a4", "#fccf9f", "#ffb070", "#8ba2d2", 2.1, 0],
    [18.3, "#37578f", "#fab183", "#ff9a62", "#8290bc", 1.3, 0.04],
    [19.1, "#1b3064", "#b893a6", "#f0a89c", "#6076ac", 0.10, 0.35],
    [20.2, "#0a1530", "#2b4474", "#b4cbfa", "#3e60a4", 0.42, 0.9],
    [21, "#060d22", "#1d3561", "#b4cbfa", "#3a5b9e", 0.46, 1],
    [24, "#060d22", "#1d3561", "#b4cbfa", "#3a5b9e", 0.46, 1],
  ].map((l) => l.map((v) => (typeof v === "string" ? [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) : v)));

  function luzDaHora(h) {
    const i = Math.max(1, LUZES.findIndex((l) => l[0] >= h));
    const a = LUZES[i - 1], b = LUZES[i], t = (h - a[0]) / (b[0] - a[0]);
    const mistura = (x, y) => (Array.isArray(x) ? x.map((v, k) => v + (y[k] - v) * t) : x + (y - x) * t);
    return a.map((v, k) => mistura(v, b[k]));
  }

  const VERTICES = "attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }";
  const PIXEIS = `
precision highp float;
uniform sampler2D relevo;
uniform vec2 tamanho, astro, sol;
uniform float densidade, escala, centro, desvio, tempo, forca, estrelas, noite, nevoa, clarao;
uniform vec3 cimo, horizonte, luz, ambiente;
uniform vec4 ondas[5];

float acaso(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float ruido(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(acaso(i), acaso(i + vec2(1, 0)), f.x), mix(acaso(i + vec2(0, 1)), acaso(i + vec2(1, 1)), f.x), f.y);
}
const mat2 GIRA = mat2(1.6, 1.2, -1.2, 1.6);
float nuvem3(vec2 p) { float s = .5 * ruido(p); p = GIRA * p + 7.3; s += .25 * ruido(p); p = GIRA * p + 7.3; return (s + .125 * ruido(p)) * 1.1; }
float nuvem(vec2 p) {
  float s = 0., a = .5;
  for (int i = 0; i < 5; i++) { s += a * ruido(p); p = GIRA * p + 7.3; a *= .5; }
  return s;
}
// As cores misturam-se em luz linear, como numa câmara.
vec3 linear(vec3 c) { return c * c * (c * .305306 + .682171) + c * .012523; }
vec3 pelicula(vec3 c) { return clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.); }

// Quatro imagens inteiras (recorte, lado, cima, solo) e quatro a metade (distância, céu, horizontes).
float canal(vec2 t, float n) { return texture2D(relevo, vec2(t.x / ${LARGURA}., (t.y + n * ${ALTURA}.) / ${ALTURA * 5}.)).r; }
float meio(vec2 t, vec2 n) {
  return texture2D(relevo, vec2((clamp(t.x, 1., ${LARGURA - 1}.) * .5 + n.x * ${LARGURA / 2}.) / ${LARGURA}., (t.y * .5 + ${ALTURA * 4}. + n.y * ${ALTURA / 2}.) / ${ALTURA * 5}.)).r;
}

// p em pontos do ecrã, com a origem na margem
vec3 ceu(vec2 p, float detalhe) {
  float y = clamp(p.y / 122., 0., 1.);
  vec3 c = mix(horizonte, cimo, 1. - pow(1. - y, 2.1));
  float d = length(p - astro), perto = exp(-d / 62.), brilho = min(forca, 1.);
  // de manhã o sol passa por trás do título: aí fica só a claridade
  float livre = mix(1. - smoothstep(16., 46., astro.y) * step(astro.x, 0.), 1., noite);
  c += luz * brilho * (.12 + .88 * livre) * (.30 * perto + .55 * exp(-d * d / 190.)) * (1. - .62 * noite);
  if (detalhe > .5 && estrelas > .01) {
    vec2 g = p / 4.6, i = floor(g);
    float a = acaso(i + 3.), b = smoothstep(.90, 1., a);
    float via = exp(-pow((p.y - 84. + p.x * .22) / 26., 2.)) * (.35 + .65 * ruido(p * .05 + 4.));
    c += estrelas * vec3(.72, .8, 1.) * (b * b * (.75 + .25 * sin(tempo * (1. + a * 2.) + a * 90.)) * smoothstep(.15, .02, length(fract(g) - .5 - (vec2(acaso(i), acaso(i + 9.)) - .5) * .6)) * smoothstep(6., 50., p.y) * .9 + via * .022);
  }
  // nuvens altas, esticadas pelo vento, com a luz a entrar pela orla
  vec2 q = vec2((p.x + centro * escala * .25) * .0085 + tempo * .0035, p.y * .034);
  q += (ruido(q * 2.1 + 3.) - .5) * vec2(.45, .22);
  float n = detalhe > .5 ? nuvem(q) : nuvem3(q);
  float denso = smoothstep(.47, .82, n) * smoothstep(-4., 46., p.y) * (1. - .6 * smoothstep(95., 150., p.y)) * (.25 + .75 * smoothstep(-.28, .02, p.x / tamanho.x));
  float orla = clamp((n - nuvem3(q + vec2((astro.x - p.x) / (60. + abs(astro.x - p.x)) * .10, .16 * (astro.y - p.y) / (30. + abs(astro.y - p.y))))) * 3.2 + .5, 0., 1.);
  vec3 sombraN = mix(ambiente, horizonte, .55) * mix(1., .55, noite);
  vec3 nuvens = mix(sombraN, mix(luz, vec3(1.), .5 * min(forca / 2.5, 1.)) * mix(1.02, .42, noite), orla * (.45 + .55 * brilho));
  c = mix(c, nuvens, denso * mix(.82, .4, noite));
  if (detalhe > .5) {
    float raio = mix(6.2, 6.6, noite), disco = smoothstep(raio + .7, raio - .7, d);
    vec3 cor = mix(mix(luz, vec3(1.), .9), vec3(.86, .89, .95) * (.80 + .24 * ruido(p * .42 + 2.)), noite);
    c = mix(c, cor, disco * livre * (1. - denso * .75) * smoothstep(.02, .2, forca));
  }
  return c;
}

vec4 terra(vec2 p) {
  vec2 t = vec2(p.x / escala + centro, clamp(${HORIZONTE}. - p.y / escala, 1., ${ALTURA - 1}.));
  // o que está longe mexe menos do que o que está perto
  t.x += desvio * (1. - meio(t, vec2(0.)));
  float cheio = canal(t, 0.);
  if (cheio < .01) return vec4(0.);
  float nx = canal(t, 1.) * 2. - 1., ny = canal(t, 2.), tipo = canal(t, 3.);
  float longe = meio(t, vec2(0.)), aberto = meio(t, vec2(1., 0.));
  float muro = mix(meio(t, vec2(0., 1.)), meio(t, vec2(1., 1.)), smoothstep(.56, .68, sol.x));
  vec3 n = vec3(nx, ny, sqrt(max(0., 1. - nx * nx - ny * ny)));
  vec3 s = normalize(vec3((-cos(3.1416 * sol.x) * .9 - .45 * exp(-pow((sol.x - .5) / .2, 2.))) * cos(sol.y), sin(sol.y), .52 * cos(sol.y)));
  float directa = max(dot(n, s), 0.) * smoothstep(-.035, .045, sol.y - muro);
  vec3 rocha = vec3(.19, .175, .165), mata = vec3(.010, .030, .020);
  vec3 cor = tipo < .5 ? mix(mata, rocha, tipo * 2.) : mix(rocha, vec3(.84, .87, .92), tipo * 2. - 1.);
  cor = pelicula(cor * (luz * forca * directa * 1.15 + ambiente * aberto * mix(.62, .5, noite)));
  float m = 500. * pow(84., longe);
  vec3 ar = exp(-m / mix(vec3(130000., 88000., 54000.), vec3(60000.), noite));
  vec3 azul = mix(horizonte, ambiente, .38) * mix(1., .8, noite);
  azul += luz * .22 * min(forca, 1.) * exp(-length(p - astro) / 90.) * (1. - noite);
  return vec4(cor * ar + azul * (1. - ar), cheio);
}

void main() {
  vec2 e = gl_FragCoord.xy / densidade, p = vec2(e.x - tamanho.x * .5, e.y - ${AGUA}.);
  vec3 cor;
  float faixaClarao = clarao < 0. ? 0. : exp(-pow((p.x - (clarao * 1.7 - .85) * tamanho.x) / 52., 2.)) * sin(3.1416 * clarao);
  if (p.y > 0.) {
    vec4 chao = terra(p);
    cor = chao.a > .995 ? vec3(0.) : ceu(p, 1.);
    cor = mix(cor, chao.rgb * (1. + .9 * faixaClarao) + luz * .07 * faixaClarao, chao.a);
  } else {
    // água: espelha a serra; quanto mais perto de quem vê, mais larga a ondulação
    float perto = -p.y / ${AGUA}., z = 1. / (perto + .07);
    vec2 w = vec2(p.x * .020 * z, z * 3.1);
    vec2 on = vec2(ruido(w * 1.7 + vec2(tempo * .22, tempo * .34)) - .5, ruido(w * vec2(2.6, 4.4) + vec2(-tempo * .4, tempo * .55)) - .5);
    on *= mix(.55, 1.25, nevoa);
    float crista = 0.;
    for (int i = 0; i < 5; i++) {
      float idade = tempo - ondas[i].z;
      if (ondas[i].w > 0. && idade < 4.) {
        vec2 v = (p - ondas[i].xy) * vec2(1., 2.7);
        float r = length(v), frente = idade * 58.;
        float o = sin((r - frente) * .34) * exp(-abs(r - frente) / 20.) * exp(-idade * .85) * smoothstep(0., .12, idade) * ondas[i].w;
        crista += o; on += v / max(r, 1.) * o * vec2(1.3, 1.8);
      }
    }
    vec2 q = vec2(p.x + on.x * (1.5 + 9. * perto), max(.4, -p.y * 1.55 + on.y * (2. + 15. * perto)));
    vec4 m = terra(q);
    cor = m.a > .995 ? m.rgb : mix(ceu(q, 0.), m.rgb, m.a);
    vec3 fundo = mix(ambiente * vec3(.07, .19, .36), cimo * vec3(.25, .42, .5), .5);
    cor = mix(fundo, cor * mix(vec3(1.), vec3(.74, .92, 1.08), smoothstep(0., .5, perto)), mix(.86, .46, smoothstep(0., .9, perto)) * (1. + on.y * .35));
    float faixa = exp(-pow((p.x - astro.x) / (7. + 30. * perto), 2.)) * smoothstep(-6., 10., astro.y) * smoothstep(150., 70., astro.y);
    cor += luz * min(forca, 1.) * faixa * smoothstep(.10, .34, on.y + on.x * .3) * mix(.7, .2, perto);
    cor += luz * faixaClarao * .10 + mix(luz, vec3(1.), .5) * crista * .12 * max(min(forca, 1.), .4);
    // segura os claros atrás do versículo, sem apagar o reflexo
    float claro = dot(cor, vec3(.2126, .7152, .0722)), tecto = mix(.50, .125, smoothstep(.02, .24, perto));
    cor *= tecto / (tecto + claro * .62);
  }
  // névoa da manhã: cobre a margem e levanta à medida que o dia se cumpre
  if (nevoa > .01 && p.y > -14. && p.y < 70.) {
    float f = nuvem3(vec2(p.x * .010 - tempo * .010 + centro * .002, p.y * .05 + tempo * .004));
    float alto = 7. + 46. * nevoa * (f - .12), v = smoothstep(alto + 13., alto - 11., p.y) * smoothstep(-13., 3., p.y);
    vec3 branca = mix(mix(horizonte, ambiente, .3), luz, .22 * min(forca, 1.)) * mix(1.03, .8, noite);
    cor = mix(cor, branca, v * (.35 + .75 * f) * min(nevoa * 1.5, 1.));
  }
  // aprofunda o azul atrás do título, para as letras brancas se lerem com qualquer luz
  float canto = smoothstep(290., 170., e.x) * smoothstep(96., 52., tamanho.y - e.y);
  cor = mix(cor, cimo * .78, canto * .86 * (1. - noite));
  cor = pow(clamp(cor, 0., 1.), vec3(1. / 2.2));
  cor += (acaso(gl_FragCoord.xy * .37 + .5) - .5) / 160.; // evita degraus nos degradês
  gl_FragColor = vec4(cor, 1.);
}`;

  function criar(aoMudarDeLuz) {
    const tela = document.createElement("canvas");
    tela.className = "paisagem";
    tela.setAttribute("aria-hidden", "true");
    const gl = tela.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) return null;

    const parado = matchMedia("(prefers-reduced-motion: reduce)");
    const imagem = new Image();
    const u = {};
    let pronto = false, pedido = 0, ultimo = 0, antes = 0, tempo = 0;
    let vista = VISTAS.hoje - 70, vistaAlvo = VISTAS.hoje, desvio = 0, desvioAlvo = 0;
    let hora = null, alvo = null, regresso = 0, mostrado = null;
    let nevoa = 0.55, nevoaAlvo = 0.55, clarao = -1;
    let vento = 1, mexeu = performance.now(), densidade = 1;
    const ondas = new Float32Array(20);
    let proxima = 0;

    // No modo escuro é sempre noite; no claro é a hora do telefone.
    const horaCerta = () => {
      if (document.documentElement.dataset.tema === "escuro") return 22.5;
      const d = new Date();
      return d.getHours() + d.getMinutes() / 60;
    };

    function preparar() {
      const programa = gl.createProgram();
      for (const [tipo, texto] of [[gl.VERTEX_SHADER, VERTICES], [gl.FRAGMENT_SHADER, PIXEIS]]) {
        const s = gl.createShader(tipo);
        gl.shaderSource(s, texto);
        gl.compileShader(s);
        gl.attachShader(programa, s);
      }
      gl.linkProgram(programa);
      if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) return false;
      gl.useProgram(programa);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(programa, "a");
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      for (const n of ["tamanho", "astro", "sol", "desvio", "densidade", "escala", "centro", "tempo", "forca", "estrelas", "noite", "nevoa", "clarao", "cimo", "horizonte", "luz", "ambiente", "ondas"])
        u[n] = gl.getUniformLocation(programa, n);
      return true;
    }

    function carregar() {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, imagem);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      pronto = true;
      tela.classList.add("pronta");
      acordar();
    }

    const quieta = () => document.hidden || !tela.isConnected || document.getElementById("janela").open;

    function acordar() {
      mexeu = performance.now();
      if (pronto && !pedido) { antes = 0; pedido = requestAnimationFrame(quadro); }
    }

    function quadro(agora) {
      pedido = 0;
      if (quieta()) return;
      if (antes && agora - ultimo < 30) { pedido = requestAnimationFrame(quadro); return; } // 30 imagens por segundo chegam
      const dt = antes ? Math.min((agora - antes) / 1000, 0.1) : 0.033;
      ultimo = antes = agora;
      const quieto = parado.matches;
      const suave = (v, para, rapidez, perto = 0.002) => (quieto || Math.abs(para - v) < perto ? para : v + (para - v) * (1 - Math.exp(-dt * rapidez)));

      // O vento abranda até parar; qualquer toque acorda-o.
      vento = suave(vento, agora - mexeu > SOSSEGO * 1000 ? 0 : 1, 0.9, 0.02);
      if (!quieto) tempo += dt * vento;
      if (alvo !== null && regresso && agora > regresso) { alvo = null; regresso = 0; }
      const destino = alvo === null ? horaCerta() : alvo;
      if (hora === null) hora = quieto ? destino : Math.max(0.5, destino - 0.9);
      hora = suave(hora, destino, alvo === null ? 1.7 : 14);
      vista = suave(vista, vistaAlvo, 2.6, 0.2);
      desvio = suave(desvio, desvioAlvo, 6, 0.05);
      nevoa = suave(nevoa, nevoaAlvo, 1.1);
      if (clarao >= 0) { clarao += dt / 1.9; if (clarao > 1) clarao = -1; }
      const corre = (!quieto && vento > 0) || hora !== destino || vista !== vistaAlvo || desvio !== desvioAlvo || nevoa !== nevoaAlvo || clarao >= 0 || regresso;
      // A mexer, nitidez 2x, que custa menos; ao parar, uma última imagem à nitidez do ecrã.
      densidade = Math.min(devicePixelRatio || 1, corre ? 2 : 3);
      desenhar();
      if (corre && !document.body.classList.contains("deslizou")) pedido = requestAnimationFrame(quadro);
    }

    function desenhar() {
      const w = tela.clientWidth, h = tela.clientHeight;
      if (!w) return;
      const pw = Math.round(w * densidade), ph = Math.round(h * densidade);
      if (tela.width !== pw || tela.height !== ph) { tela.width = pw; tela.height = ph; gl.viewport(0, 0, pw, ph); }
      const [, cimo, horizonte, luz, ambiente, forca, estrelas] = luzDaHora(hora);
      const escala = Math.max(0.27, w / 1980), meia = w / 2 / escala;
      const noite = Math.max(0, Math.min(1, hora < 12 ? (5.5 - hora) / 0.3 : (hora - 19) / 0.5));
      const s = noite > 0.5 ? ((hora + 24 - 18.8) % 24) / 10.6 : (hora - NASCER) / (POR - NASCER);
      const arco = Math.sin(Math.PI * Math.max(-0.1, Math.min(1.1, s)));
      const curso = Math.min(w, 620);
      gl.uniform2f(u.tamanho, w, h);
      // De dia o sol sobe acima do cabeçalho; só se vê a nascer e a pôr-se.
      if (noite > 0.5) gl.uniform2f(u.astro, (0.15 + (s - 0.35) * 0.3) * curso, arco * 46 + 42);
      else gl.uniform2f(u.astro, (s - 0.5) * curso * 0.86, arco * 250 + 2);
      gl.uniform2f(u.sol, Math.max(0, Math.min(1, s)), noite > 0.5 ? 0.5 : Math.max(0.06, 0.05 + arco * 0.6));
      gl.uniform1f(u.desvio, desvio);
      gl.uniform1f(u.densidade, pw / w);
      gl.uniform1f(u.escala, escala);
      gl.uniform1f(u.centro, Math.max(meia, Math.min(LARGURA - meia, vista)));
      gl.uniform1f(u.tempo, tempo);
      gl.uniform1f(u.forca, forca);
      gl.uniform1f(u.estrelas, estrelas);
      gl.uniform1f(u.noite, noite);
      gl.uniform1f(u.nevoa, nevoa);
      gl.uniform1f(u.clarao, clarao);
      const emLinear = (c) => c.map((v) => Math.pow(v, 2.2));
      for (const [n, c] of [["cimo", cimo], ["horizonte", horizonte], ["luz", luz], ["ambiente", ambiente]]) gl.uniform3fv(u[n], emLinear(c));
      gl.uniform4fv(u.ondas, ondas);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const escuro = cimo[0] * 0.3 + cimo[1] * 0.59 + cimo[2] * 0.11 < 0.6;
      if (escuro !== mostrado) { mostrado = escuro; aoMudarDeLuz(escuro); }
    }

    if (!preparar()) return null;
    imagem.onload = carregar;
    imagem.src = RELEVO;
    tela.addEventListener("webglcontextlost", (e) => { e.preventDefault(); pronto = false; });
    tela.addEventListener("webglcontextrestored", () => { if (preparar()) carregar(); });
    document.addEventListener("visibilitychange", acordar);
    document.getElementById("janela").addEventListener("close", acordar);
    window.addEventListener("resize", acordar);
    document.addEventListener("pointerdown", acordar, { passive: true });
    const vigia = new MutationObserver(acordar);
    vigia.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    vigia.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    // De 5 em 5 minutos acerta a luz com uma só imagem, sem voltar a pôr tudo a mexer.
    setInterval(() => { if (pronto && !pedido && !quieta()) { antes = 0; pedido = requestAnimationFrame(quadro); } }, 300000);

    return {
      tela,
      mostrar(nome) { vistaAlvo = VISTAS[nome]; acordar(); },
      // parte: 0 a 1, o que já está feito do dia. Sem nada marcado passar null.
      progresso(parte, acabouDeConcluir) {
        nevoaAlvo = parte === null ? 0.3 : 1 - Math.max(0, Math.min(1, parte));
        if (acabouDeConcluir && !parado.matches) clarao = 0;
        acordar();
      },
      // x e y em pontos, a partir do canto superior esquerdo da imagem
      onda(x, y) {
        if (parado.matches) return;
        ondas.set([x - tela.clientWidth / 2, tela.clientHeight - y - AGUA, tempo, 1], proxima * 4);
        proxima = (proxima + 1) % 5;
        acordar();
      },
      arrastar(dx, inicio) {
        alvo = Math.max(0.5, Math.min(23.5, inicio + dx / tela.clientWidth * 15));
        desvioAlvo = Math.max(-70, Math.min(70, -dx * 0.45));
        regresso = 0;
        acordar();
      },
      largar() { regresso = performance.now() + 2200; desvioAlvo = 0; acordar(); },
      hora: () => (hora === null ? horaCerta() : hora),
    };
  }
  return { criar };
})();
