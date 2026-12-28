/* Paisagem viva do cabeçalho: uma serra e um lago com a luz da hora do dia.
   Arrastar para os lados muda a hora; tocar na água faz ondas. Sem WebGL devolve null e ficam os desenhos de cenas.js. */
const Paisagem = (function () {
  "use strict";
  const LARGURA = 2048, ALTURA = 284, HORIZONTE = 250; // medidas do relevo
  const AGUA = 56; // altura do lago no ecrã, onde fica o versículo
  // Ponto do relevo que fica ao centro de cada ecrã: mudar de ecrã desliza a vista.
  const VISTAS = { hoje: 1370, metas: 690, mes: 1010, graficos: 1530, definicoes: 850 };
  const NASCER = 6, POR = 18.4;

  // hora, cimo do céu, horizonte, luz, ambiente, fundo da água, força da luz, estrelas
  const LUZES = [
    [0, "#0b1733", "#28467a", "#a9c4f2", "#2b4474", "#0c1f43", 0.42, 1],
    [4.8, "#0b1733", "#28467a", "#a9c4f2", "#2b4474", "#0c1f43", 0.42, 1],
    [5.8, "#33548f", "#f2b391", "#ff9d6b", "#6076ab", "#1d3c74", 0.6, 0.2],
    [6.8, "#7fb2ea", "#ffdcb8", "#ffc48a", "#8aa3cf", "#27569a", 1, 0],
    [9, "#8ac0f6", "#e3f0fc", "#fff0d8", "#9db9e2", "#2260b0", 1.05, 0],
    [13, "#78b5f6", "#dcecfb", "#fffaf0", "#a0c0ea", "#1f61b6", 1.1, 0],
    [16.4, "#84b8f0", "#f4ebdc", "#ffe6bd", "#9db7de", "#225da8", 1.05, 0],
    [17.8, "#74a4e0", "#ffc995", "#ffb26c", "#8896c4", "#264f90", 1, 0],
    [18.7, "#3d5f9f", "#f2906f", "#ff8258", "#6270a5", "#1e3a70", 0.65, 0.12],
    [19.8, "#152750", "#4d6398", "#9fb6e4", "#354d80", "#11264f", 0.42, 0.7],
    [21, "#0b1733", "#28467a", "#a9c4f2", "#2b4474", "#0c1f43", 0.42, 1],
    [24, "#0b1733", "#28467a", "#a9c4f2", "#2b4474", "#0c1f43", 0.42, 1],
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
uniform vec2 tamanho, astro, desvio;
uniform float densidade, escala, centro, tempo, forca, estrelas, noite;
uniform vec3 cimo, horizonte, luz, ambiente, fundo;
uniform vec4 ondas[5];

float acaso(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float ruido(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(acaso(i), acaso(i + vec2(1, 0)), f.x), mix(acaso(i + vec2(0, 1)), acaso(i + vec2(1, 1)), f.x), f.y);
}
float nuvem(vec2 p) {
  float s = 0., a = .5;
  for (int i = 0; i < 5; i++) { s += a * ruido(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s;
}
// p em pontos do ecrã, com a origem no horizonte
float canal(vec2 t, float n) { return texture2D(relevo, vec2(t.x, (t.y + n) / 6.)).r; }
vec2 noRelevo(vec2 p) {
  return vec2((p.x / escala + centro) / ${LARGURA}., clamp(${HORIZONTE}. - p.y / escala, 1., ${ALTURA - 1}.) / ${ALTURA}.);
}

vec3 ceu(vec2 p, float detalhe) {
  float y = clamp(p.y / 118., 0., 1.);
  vec3 c = mix(horizonte, cimo, pow(y, .62));
  float d = length(p - astro);
  c += luz * forca * (.34 * exp(-d / 46.) + .2 * exp(-d * d / 420.)) * (1. - .45 * noite);
  if (detalhe > .5) {
    if (estrelas > .01) {
      vec2 g = p / 6.5, i = floor(g);
      float a = acaso(i + 3.), brilho = smoothstep(.93, 1., a) * (.6 + .4 * sin(tempo * (1. + a * 3.) + a * 90.));
      c += estrelas * brilho * smoothstep(.16, .0, length(fract(g) - .5 - (vec2(acaso(i), acaso(i + 9.)) - .5) * .6)) * smoothstep(8., 60., p.y);
    }
    float raio = mix(9.5, 7.5, noite), disco = smoothstep(raio + .7, raio - .7, d);
    vec3 cor = mix(mix(luz, vec3(1.02), .85), vec3(.93, .95, 1.) * (.86 + .14 * ruido(p * .45)), noite);
    c = mix(c, cor, disco * smoothstep(.2, .5, forca));
  }
  vec2 q = vec2(p.x * .011 + tempo * .0045, p.y * .038);
  float n = nuvem(q + vec2(centro * .0012, 0.)), denso = smoothstep(.50, .80, n) * smoothstep(2., 40., p.y) * (1. - .92 * exp(-d * d / 500.));
  float orla = clamp((n - nuvem(q + normalize(astro - p + .001) * .16 + vec2(centro * .0012, 0.))) * 2.6 + .55, 0., 1.);
  vec3 nuvens = mix(ambiente * 1.12, mix(luz, vec3(1.), .45) * min(forca + .1, 1.), orla);
  return mix(c, nuvens, denso * mix(.8, .32, noite));
}

vec4 terra(vec2 p, float detalhe) {
  vec2 t = noRelevo(p);
  t.x += desvio.x * (1. - canal(t, 3.)) / ${LARGURA}.;
  float cheio = canal(t, 0.);
  if (cheio < .01) return vec4(0.);
  float nx = canal(t, 1.) * 2. - 1., ny = canal(t, 2.), longe = canal(t, 3.), tipo = canal(t, 4.), sombra = canal(t, 5.);
  vec3 n = vec3(nx, ny, sqrt(max(0., 1. - nx * nx - ny * ny)));
  vec3 s = normalize(vec3((astro.x - p.x * .35) / 90., .28 + max(astro.y, 0.) / 90., .42));
  float directa = pow(max(dot(n, s), 0.), 1.25);
  vec3 cor = tipo < .5 ? mix(vec3(.07, .15, .12), vec3(.38, .38, .41), tipo * 2.) : mix(vec3(.38, .38, .41), vec3(.97, .98, 1.), tipo * 2. - 1.);
  cor *= (luz * forca * directa * 1.55 + ambiente * (.34 + .36 * ny)) * (.35 + .9 * sombra);
  float d = 500. * pow(84., longe);
  float bruma = 1. - exp(-d / 26000.);
  bruma += (1. - bruma) * .42 * exp(-max(p.y, 0.) / 8.) * smoothstep(900., 5000., d);
  // névoa rasteira, a passear na margem
  bruma += (1. - bruma) * .42 * smoothstep(.42, .8, nuvem(vec2(p.x * .014 - tempo * .012, p.y * .11))) * exp(-pow((p.y - 9.) / 9., 2.)) * smoothstep(650., 2200., d);
  vec3 ar = mix(horizonte, luz, .3 * forca * exp(-length(p - astro) / 80.) * (1. - noite));
  return vec4(mix(cor, ar, bruma), cheio);
}

void main() {
  vec2 e = gl_FragCoord.xy / densidade, p = vec2(e.x - tamanho.x * .5, e.y - ${AGUA}.);
  vec4 chao = terra(p, 1.);
  vec3 cor;
  if (p.y > 0.) cor = ceu(p, 1.);
  else {
    // água: espelha a serra, com ondulação mais larga perto de quem vê
    float perto = -p.y / ${AGUA}., z = 1. / (perto + .06);
    vec2 w = vec2(p.x * .022 * z, z * 2.6);
    vec2 on = vec2(ruido(w * 1.7 + vec2(tempo * .35, tempo * .5)) - .5, ruido(w * vec2(3.1, 4.) + vec2(-tempo * .6, tempo * .8)) - .5);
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
    vec2 q = vec2(p.x + on.x * (3. + 15. * perto), max(.5, -p.y * 1.75 + on.y * (3. + 17. * perto)));
    vec4 m = terra(q, 0.);
    vec3 espelho = mix(ceu(q, 0.), m.rgb, m.a);
    float rasante = mix(.88, .30, smoothstep(0., .75, perto));
    cor = mix(fundo * (1. + on.y * .22), espelho, rasante);
    // caminho de luz por baixo do sol ou da lua
    float faixa = exp(-pow((p.x - astro.x) / (9. + 34. * perto), 2.)) * smoothstep(-6., 14., astro.y);
    cor += luz * forca * faixa * smoothstep(.16, .44, on.y + on.x * .35) * mix(.75, .16, smoothstep(0., .4, perto));
    cor += mix(luz, vec3(1.), .5) * crista * .26 * max(forca, .55);
    // assenta o fundo para o texto branco se ler sempre
    float assento = smoothstep(.04, .34, perto);
    cor = mix(cor, mix(min(cor, vec3(.8)), fundo, .6) * .77, assento);
  }
  cor = mix(cor, chao.rgb, chao.a);
  cor += (acaso(gl_FragCoord.xy + fract(tempo)) - .5) / 200.; // evita degraus nos degradês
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
    let vista = VISTAS.hoje, vistaAlvo = vista, desvio = 0, desvioAlvo = 0;
    let hora = 5.2, alvo = null, regresso = 0, mostrada = null;
    const ondas = new Float32Array(20);
    let proxima = 0;

    // No modo escuro é sempre noite; no claro é a hora do telefone.
    const horaCerta = () => {
      if (document.documentElement.dataset.tema === "escuro") return 22;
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
      gl.enableVertexAttribArray(gl.getAttribLocation(programa, "a"));
      gl.vertexAttribPointer(gl.getAttribLocation(programa, "a"), 2, gl.FLOAT, false, 0, 0);
      for (const n of ["tamanho", "astro", "desvio", "densidade", "escala", "centro", "tempo", "forca", "estrelas", "noite", "cimo", "horizonte", "luz", "ambiente", "fundo", "ondas"])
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

    function acordar() { if (pronto && !pedido) { antes = 0; pedido = requestAnimationFrame(quadro); } }

    function quadro(agora) {
      pedido = 0;
      if (quieta()) return;
      if (antes && agora - ultimo < 30) { pedido = requestAnimationFrame(quadro); return; } // 30 imagens por segundo chegam
      const dt = antes ? Math.min((agora - antes) / 1000, 0.1) : 0.033;
      ultimo = antes = agora;
      if (!parado.matches) tempo += dt;

      const certa = horaCerta();
      if (alvo !== null && regresso && agora > regresso) { alvo = null; regresso = 0; }
      const destino = alvo === null ? certa : alvo;
      const suave = (v, para, rapidez) => (parado.matches || Math.abs(para - v) < 0.002 ? para : v + (para - v) * (1 - Math.exp(-dt * rapidez)));
      hora = suave(hora, destino, alvo === null ? 1.7 : 14);
      vista = suave(vista, vistaAlvo, 3.2);
      desvio = suave(desvio, desvioAlvo, 6);
      desenhar();
      const corre = !parado.matches || hora !== destino || vista !== vistaAlvo || desvio !== desvioAlvo || regresso;
      if (corre && !document.body.classList.contains("deslizou")) pedido = requestAnimationFrame(quadro);
    }

    function desenhar() {
      const w = tela.clientWidth, h = tela.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
      if (!w) return;
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
      if (tela.width !== pw || tela.height !== ph) { tela.width = pw; tela.height = ph; gl.viewport(0, 0, pw, ph); }
      const [, cimo, horizonte, luz, ambiente, fundo, forca, estrelas] = luzDaHora(hora);
      const escala = Math.max(0.3, w / 1980), meia = w / 2 / escala;
      const noite = hora < NASCER - 0.5 || hora > POR + 0.5;
      const s = noite ? (((hora + 24 - 19) % 24) / 10.5) : (hora - NASCER) / (POR - NASCER);
      const curso = Math.min(w, 560);
      gl.uniform2f(u.tamanho, w, h);
      gl.uniform2f(u.astro, (s - 0.5) * curso * 0.74, Math.sin(Math.PI * Math.max(-0.1, Math.min(1.1, s))) * (noite ? 56 : 78) - 2);
      gl.uniform2f(u.desvio, desvio, 0);
      gl.uniform1f(u.densidade, dpr);
      gl.uniform1f(u.escala, escala);
      gl.uniform1f(u.centro, Math.max(meia, Math.min(LARGURA - meia, vista)));
      gl.uniform1f(u.tempo, tempo);
      gl.uniform1f(u.forca, forca);
      gl.uniform1f(u.estrelas, estrelas);
      gl.uniform1f(u.noite, noite ? 1 : 0);
      for (const [n, c] of [["cimo", cimo], ["horizonte", horizonte], ["luz", luz], ["ambiente", ambiente], ["fundo", fundo]]) gl.uniform3fv(u[n], c);
      gl.uniform4fv(u.ondas, ondas);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const cor = "#" + cimo.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
      if (cor !== mostrada) { mostrada = cor; aoMudarDeLuz(cor, cimo[0] * 0.3 + cimo[1] * 0.59 + cimo[2] * 0.11 < 0.5); }
    }

    if (!preparar()) return null;
    imagem.onload = carregar;
    imagem.src = RELEVO;
    tela.addEventListener("webglcontextlost", (e) => { e.preventDefault(); pronto = false; });
    tela.addEventListener("webglcontextrestored", () => { if (preparar()) carregar(); });
    document.addEventListener("visibilitychange", acordar);
    document.getElementById("janela").addEventListener("close", acordar);
    window.addEventListener("resize", acordar);
    const vigia = new MutationObserver(acordar);
    vigia.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    vigia.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    setInterval(acordar, 60000);

    return {
      tela,
      mostrar(nome) { vistaAlvo = VISTAS[nome]; acordar(); },
      // x e y em pontos, a partir do canto superior esquerdo da imagem
      onda(x, y) {
        if (parado.matches) return;
        ondas.set([x - tela.clientWidth / 2, tela.clientHeight - y - AGUA, tempo, 1], proxima * 4);
        proxima = (proxima + 1) % 5;
        acordar();
      },
      arrastar(dx, inicio) {
        alvo = Math.max(0.5, Math.min(23.5, inicio + dx / tela.clientWidth * 15));
        desvioAlvo = Math.max(-26, Math.min(26, -dx * 0.16));
        regresso = 0;
        acordar();
      },
      largar() { regresso = performance.now() + 2200; desvioAlvo = 0; acordar(); },
      hora: () => hora,
    };
  }
  return { criar };
})();
