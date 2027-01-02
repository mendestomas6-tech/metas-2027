/* Guarda os ficheiros da app no aparelho, para abrir sem internet.
   Os dados estão em IndexedDB e nunca passam por aqui.
   Ao publicar alterações, mudar VERSAO: a app actualiza-se na abertura seguinte. */
const VERSAO = "20";
const PREFIXO = "metas-2027-app-";
const FICHEIROS = [
  "./", "index.html", "manifest.webmanifest", "css/estilo.css", "css/hoje.css",
  "js/logica.js", "js/fusao.js", "js/bd.js", "js/sinc.js", "js/rede-supabase.js", "js/conta.js", "js/avisos.js", "js/notificacoes.js", "js/supabase.js", "js/copias.js", "js/elementos.js", "js/cenas.js", "js/relevo.js", "js/paisagem.js", "js/versiculos.js", "js/organizar.js", "js/graficos.js", "js/exportar.js", "js/gestos.js", "js/app.js",
  "icones/icone-180.png", "icones/icone-192.png", "icones/icone-512.png",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(PREFIXO + VERSAO)
    .then((c) => c.addAll(FICHEIROS.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys()
    .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith(PREFIXO) && n !== PREFIXO + VERSAO).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (ev) => {
  if (ev.request.method !== "GET" || new URL(ev.request.url).origin !== location.origin) return;
  const pedido = ev.request.mode === "navigate" ? "index.html" : ev.request;
  ev.respondWith(caches.open(PREFIXO + VERSAO)
    .then((c) => c.match(pedido, { ignoreSearch: true }))
    .then((r) => r || fetch(ev.request)));
});

/* ---------- Avisos ---------- */

// Desde o iOS 18.4 é o próprio iPhone que mostra o aviso. Nos outros, é aqui.
// Mostra sempre alguma coisa, mesmo com a carga vazia ou estragada: o iPhone corta os avisos a quem recebe em silêncio.
self.addEventListener("push", (ev) => {
  let n = {};
  try { n = ev.data.json().notification || {}; } catch { /* fica o texto de reserva */ }
  ev.waitUntil(self.registration.showNotification(String(n.title || "Metas 2027"), {
    body: String(n.body || "Abre a app para veres o teu dia."), lang: "pt-PT", tag: String(n.tag || "metas"),
    icon: "icones/icone-192.png", data: { destino: n.navigate },
  }));
});

// Só abre endereços desta app.
function destinoDoAviso(endereco) {
  const inicio = new URL("./#/hoje", self.registration.scope).href;
  try { const u = new URL(endereco || inicio, self.registration.scope).href; return u.startsWith(self.registration.scope) ? u : inicio; } catch { return inicio; }
}

self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  const destino = destinoDoAviso((ev.notification.data || {}).destino);
  ev.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
    const aberta = janelas.find((j) => j.url.startsWith(self.registration.scope));
    if (!aberta) return self.clients.openWindow(destino);
    aberta.postMessage({ abrir: new URL(destino).hash });
    return aberta.focus();
  }));
});
