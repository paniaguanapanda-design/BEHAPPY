// BE HAPPY Redes: entrada con clave, menú y secciones. El contenido lo pintan redes.js, pedidos.js y difusion.js.
const KEY = "bh-redes-token";
const NAV = [
  { k: "pedidos", label: "Pedidos", icon: "chat" },
  { k: "difusion", label: "Difusión", icon: "megaphone" },
  { k: "cifras", label: "Cifras", icon: "chart" },
  { k: "tareas", label: "Tareas", icon: "check" },
  { k: "textos", label: "Textos", icon: "doc" },
];
const TITLE = Object.fromEntries(NAV.map((x) => [x.k, x.label]));

const app = document.getElementById("app");
let token = read();
let error = "";
let loading = false;
let installEvent = null;
let section = fromHash();

function read() { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } }
function save(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* modo privado */ } }
function fromHash() { const h = location.hash.slice(1); return TITLE[h] ? h : "pedidos"; }

// ---------- piezas que usan redes.js, pedidos.js y difusion.js ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const icon = (name) => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const filtro = (attr, items, on, label, cls = "") => `<div class="chips tira ${cls}" role="group" aria-label="${label}">${items.map(([k, l, c]) => `<button type="button" class="chip" ${attr}="${k}" aria-pressed="${String(k) === String(on)}">${l}${c == null ? "" : `<span class="n">${c}</span>`}</button>`).join("")}</div>`;
const datos = (filas) => `<dl class="datos">${filas.filter(Boolean).map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
// Tras volver a pintar, los filtros se quedan donde estaban y se ve el elegido.
function centrar(raiz) {
  for (const c of raiz.querySelectorAll('.tira [aria-pressed="true"], .r-list [aria-pressed="true"]')) { const t = c.closest(".tira, .r-list"), x = c.getBoundingClientRect(), y = t.getBoundingClientRect(); if (x.right > y.right || x.left < y.left) t.scrollLeft += x.left - y.left - 24; }
}

// ---------- formas que también usa la otra aplicación ----------
const FORMA = `<path d="M176 24c62-6 118 32 126 96 8 62-24 92-44 134-20 40-66 58-118 48C82 292 38 252 32 190 26 122 78 34 176 24z" fill="var(--soft)"/><path d="M180 56c46-4 86 26 92 72 6 46-18 68-34 98-16 30-48 42-86 34-42-8-74-38-78-82-4-50 34-116 106-122z" fill="var(--main)"/>`;
// Dato principal en grande y, si hacen falta, dos datos más pequeños: { n, l, attr } con attr se puede tocar.
function mancha(valor, texto, a, b, k = 1) {
  const gota = (g, c) => (!g ? "" : `<${g.attr ? "button type=\"button\"" : "div"} class="gota ${c}" ${g.attr || ""}><b>${g.n}</b><span>${esc(g.l)}</span></${g.attr ? "button" : "div"}>`);
  const largo = String(valor).length;
  return `<div class="mancha"><svg class="forma" viewBox="0 0 342 340" style="--k:${k}" aria-hidden="true"><g>${FORMA}</g></svg>
    <div class="centro"${largo > 3 ? ` style="--t:${(76 / largo).toFixed(1)}cqw"` : ""}><b>${valor}</b><span>${esc(texto)}</span></div>${gota(a, "a")}${gota(b, "b")}</div>`;
}
// Coloca círculos sin que se pisen, lo más juntos posible, y ajusta el conjunto a una caja de W × H.
function empaquetar(radios, W, H) {
  const hechos = [];
  for (const { r, i } of radios.map((r, i) => ({ r, i })).sort((a, b) => b.r - a.r)) {
    if (!hechos.length) { hechos.push({ i, r, x: 0, y: 0 }); continue; }
    let mejor = null;
    for (const p of hechos) for (let g = 0; g < 360; g += 8) {
      const x = p.x + (p.r + r + 5) * Math.cos((g * Math.PI) / 180), y = p.y + (p.r + r + 5) * Math.sin((g * Math.PI) / 180);
      if (hechos.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + r + 4)) continue;
      const todos = [...hechos, { x, y, r }];
      const ancho = Math.max(...todos.map((q) => q.x + q.r)) - Math.min(...todos.map((q) => q.x - q.r));
      const alto = Math.max(...todos.map((q) => q.y + q.r)) - Math.min(...todos.map((q) => q.y - q.r));
      const nota = Math.max(ancho / W, alto / H) + Math.hypot(x, y) / 5000;
      if (!mejor || nota < mejor.nota) mejor = { i, r, x, y, nota };
    }
    hechos.push(mejor);
  }
  const x0 = Math.min(...hechos.map((q) => q.x - q.r)), x1 = Math.max(...hechos.map((q) => q.x + q.r));
  const y0 = Math.min(...hechos.map((q) => q.y - q.r)), y1 = Math.max(...hechos.map((q) => q.y + q.r));
  const k = Math.min(W / (x1 - x0), H / (y1 - y0), 1.15);
  const dx = (W - (x1 - x0) * k) / 2, alto = (y1 - y0) * k;
  return { alto, sitios: hechos.sort((a, b) => a.i - b.i).map((q) => ({ x: (q.x - x0) * k + dx, y: (q.y - y0) * k, r: q.r * k })) };
}
// items: { k, n: nombre, v: valor, t: valor escrito }. Con attr, cada burbuja es un botón (attr="k").
function burbujas(items, elegida, attr) {
  const W = 342, max = Math.max(1, ...items.map((x) => x.v));
  const { alto, sitios } = empaquetar(items.map((x) => Math.max(48, 10 + x.n.length * 4.3, Math.sqrt(x.v / max) * 100)), W, 350);
  return `<div class="burbujas" style="aspect-ratio:${W}/${Math.ceil(alto)}">${items.map((x, i) => {
    const s = sitios[i], t = String(x.t ?? x.v), letra = Math.min(s.r * 0.5, (s.r * 2.6) / t.length);
    const css = `left:${((s.x - s.r) / W) * 100}%;top:${((s.y - s.r) / alto) * 100}%;width:${((s.r * 2) / W) * 100}%;height:${((s.r * 2) / alto) * 100}%`;
    const dentro = `<b style="font-size:${((letra / W) * 100).toFixed(1)}cqw">${esc(t)}</b><span>${esc(x.n)}</span>`;
    return attr ? `<button type="button" class="bb c${i % 4}" style="${css}" ${attr}="${esc(x.k)}" aria-pressed="${x.k === elegida}">${dentro}</button>` : `<div class="bb c${i % 4}" style="${css}">${dentro}</div>`;
  }).join("")}</div>`;
}
// Texto plegado. Recuerda si estaba abierto cuando la pantalla se vuelve a pintar; en el ordenador empieza abierto.
const abiertos = {};
const mas = (clave, titulo, html) => `<details class="mas" data-mas="${clave}"${abiertos[clave] ?? matchMedia("(min-width: 1040px)").matches ? " open" : ""}><summary>${titulo}</summary><div>${html}</div></details>`;
document.addEventListener("toggle", (e) => { const c = e.target.dataset?.mas; if (c && e.target.isConnected) abiertos[c] = e.target.open; }, true);

// Un dibujo por tema: el pedido se reconoce sin leer.
const DIBUJO = {
  casa: `<path class="m" d="M30 50H62V40H54V30H92V40H84V50H92C110 50 116 62 116 78H98C98 72 96 68 90 68H30Z"/><path class="a" d="M107 88C113 96 116 100 116 105A9 9 0 0 1 98 105C98 100 101 96 107 88Z"/>`,
  auto: `<path class="m" d="M24 84c0-14 6-20 18-22l12-20c3-5 6-7 12-7h22c6 0 10 2 13 7l10 18c12 2 17 9 17 24H24z"/><path class="l" d="M54 60h44M76 36v24"/><circle class="a" cx="48" cy="86" r="12"/><circle class="a" cx="104" cy="86" r="12"/>`,
  jardin: `<path class="m" d="M40 100C30 60 60 28 114 28 118 78 90 110 40 100Z"/><path class="l" d="M32 110C52 88 70 70 94 50"/>`,
  hogar: `<path class="m" d="M58 54h34c8 10 10 18 10 28v18a8 8 0 0 1-8 8H56a8 8 0 0 1-8-8V82c0-10 2-18 10-28z"/><path class="a" d="M62 54V38h24l14-8v12l-10 4v8z"/><path class="l" d="M48 84h54"/>`,
};
const dibujo = (k) => `<svg class="dibujo" viewBox="0 0 150 130" aria-hidden="true"><path class="f" d="M78 4c36-3 64 20 66 54s-24 66-66 68S6 104 6 66 42 7 78 4z"/>${DIBUJO[k] || DIBUJO.casa}</svg>`;

// ---------- pantallas ----------
const part = () => ({ pedidos: Pedidos, difusion: Difusion })[section] || Redes;
function installHint() {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return "";
  if (installEvent) return `<div class="banner aviso-instalar"><span>Instala BE HAPPY Redes para abrirla como una app.</span><button type="button" class="btn sm" id="install">Instalar</button></div>`;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return `<div class="banner aviso-instalar"><span>Para instalarla: botón <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>.</span></div>`;
  // Los enlaces que se abren dentro de otra app no dejan instalar: hay que pasar a Chrome.
  if (/android.*; wv\)/i.test(navigator.userAgent)) return `<div class="banner aviso-instalar"><span>Para instalarla, ábrela en Chrome.</span><a class="btn sm" href="intent://${location.host}/#Intent;scheme=https;package=com.android.chrome;end">Abrir en Chrome</a></div>`;
  // Chrome no ofrece el botón si ya se rechazó una vez o si la página está abierta desde otra app.
  if (/android/i.test(navigator.userAgent)) return `<div class="banner aviso-instalar"><span>Para instalarla: abre esta página en Chrome, toca el menú <b>⋮</b> y después <b>Añadir a pantalla de inicio</b>.</span></div>`;
  return "";
}
function loginView() {
  return `<div class="login"><form class="lcard" id="login">
      <img src="/icons/icon-192.png" alt="">
      <h1>BE HAPPY Redes</h1>
      <p class="muted">Entra con la misma clave que en el panel.</p>
      <label class="sr" for="key">Clave</label>
      <input id="key" type="password" autocomplete="current-password" placeholder="Clave" required>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
      <button class="btn block"${loading ? " disabled" : ""}>${loading ? "Comprobando…" : "Entrar"}</button>
    </form>${installHint()}</div>`;
}
const navBtn = (x) => `<button type="button" data-go="${x.k}" aria-label="${x.label}"${section === x.k ? ` aria-current="page"` : ""}>${icon(x.icon)}<span class="lb">${x.label}</span></button>`;
let entra = true; // la pantalla es nueva: aparece con movimiento
function shell() {
  if (part() === Redes) Redes.show(section);
  return `<div class="shell">
      <nav class="nav" aria-label="Secciones">
        <div class="marca"><img src="/icons/icon-192.png" alt="">Redes</div>
        ${NAV.map(navBtn).join("")}
        <button type="button" class="fuera" data-out>${icon("logout")}Salir</button>
      </nav>
      <div class="main">
        <header class="top"><h1>${TITLE[section]}</h1>
          ${section === "pedidos" ? `<button type="button" class="rnd" data-p="pegar" aria-label="Pegar un pedido" title="Pegar un pedido">${icon("plus")}</button>` : ""}
          <button type="button" class="rnd" id="refresh" aria-label="Actualizar" title="Actualizar">${icon("refresh")}</button></header>
        <main class="content" id="panel" tabindex="-1">${installHint()}${part().html()}<div class="pie solo-m"><button type="button" class="link" data-out>Salir</button></div></main>
      </div>
    </div>`;
}
function render() {
  app.innerHTML = token ? shell() : loginView();
  if (entra) document.querySelector("#panel > :not(.banner)")?.classList.add("entra");
  entra = false;
  centrar(app);
}
// No se llama open: taparía window.open, que usa pedidos.js.
function abrir() { render(); if (token) part().load(); }

async function login(key) {
  loading = true; error = ""; render();
  try {
    const r = await fetch("/api/admin/redes", { headers: { "X-Admin-Token": key }, cache: "no-store" });
    if (r.status === 403) throw new Error("Clave incorrecta");
    if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
    token = key; save(key);
  } catch (e) { error = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message; }
  loading = false;
  abrir();
}

// ---------- eventos ----------
app.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.go) {
    if (b.dataset.go === section) return scrollTo({ top: 0 });
    section = b.dataset.go; entra = true;
    history.replaceState(null, "", `#${section}`);
    abrir();
    app.querySelector(`[data-go="${section}"]`)?.focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: "instant" });
  } else if ("out" in b.dataset) { token = ""; error = ""; save(""); Redes.reset(); Pedidos.reset(); Difusion.reset(); render(); }
  else if (b.id === "refresh") { b.classList.add("spin"); Promise.resolve(part().load()).finally(() => b.classList.remove("spin")); }
  else if (b.id === "install" && installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; b.closest(".banner")?.remove(); }
});
app.addEventListener("submit", (e) => {
  if (e.target.id !== "login") return;
  e.preventDefault();
  const key = document.getElementById("key").value.trim();
  if (key) login(key);
});
addEventListener("hashchange", () => { const s = fromHash(); if (s !== section) { section = s; entra = true; abrir(); } });
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e;
  // Solo cambia el aviso: así aparece también mientras se escribe, sin perder lo escrito.
  const aviso = app.querySelector(".aviso-instalar"), hueco = app.querySelector("#panel, .login");
  if (aviso) aviso.outerHTML = installHint(); else hueco?.insertAdjacentHTML(token ? "afterbegin" : "beforeend", installHint());
});
addEventListener("appinstalled", () => { installEvent = null; app.querySelector(".aviso-instalar")?.remove(); });

// Se actualiza sola cada minuto y al volver a la app, salvo que se esté escribiendo.
const refresh = () => { if (token && document.visibilityState === "visible" && !part().busy()) part().load(); };
setInterval(refresh, 60_000);
document.addEventListener("visibilitychange", refresh);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
abrir();
