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

// ---------- piezas que también usa la otra aplicación ----------
// Dato principal: rótulo, número grande y una línea que lo explica.
function cifra(rotulo, valor, detalle = "") {
  const largo = String(valor).length;
  return `<div class="cifra"><span>${esc(rotulo)}</span><b${largo > 6 ? ` style="--t:${Math.round(560 / largo)}px"` : ""}>${valor}</b>${detalle ? `<em>${detalle}</em>` : ""}</div>`;
}
// Datos que acompañan: { n, l, attr }. Con attr se pueden tocar.
const trio = (items) => `<div class="trio">${items.filter(Boolean).map((g) => (g.attr ? `<button type="button" ${g.attr}><b>${g.n}</b><span>${esc(g.l)}</span></button>` : `<div><b>${g.n}</b><span>${esc(g.l)}</span></div>`)).join("")}</div>`;
// Comparación en barras. items: { k, n: nombre, v: valor, t: valor escrito, d: detalle }. Con attr, cada fila es un botón (attr="k").
function filas(items, elegida, attr, tope) {
  const max = tope || Math.max(1, ...items.map((x) => x.v));
  return `<div class="filas">${items.map((x) => {
    const dentro = `<span>${esc(x.n)}${x.d ? `<em>${x.d}</em>` : ""}</span><b>${esc(x.t ?? x.v)}</b><i style="width:${x.v ? Math.max(1.5, Math.min(100, (100 * x.v) / max)).toFixed(1) : 0}%"></i>`;
    return attr ? `<button type="button" class="fb" ${attr}="${esc(x.k)}" aria-pressed="${x.k === elegida}">${dentro}</button>` : `<div class="fb">${dentro}</div>`;
  }).join("")}</div>`;
}
// Texto plegado. Recuerda si estaba abierto cuando la pantalla se vuelve a pintar; en el ordenador empieza abierto.
const abiertos = {};
const mas = (clave, titulo, html) => `<details class="mas" data-mas="${clave}"${abiertos[clave] ?? matchMedia("(min-width: 1040px)").matches ? " open" : ""}><summary>${titulo}</summary><div>${html}</div></details>`;
document.addEventListener("toggle", (e) => { const c = e.target.dataset?.mas; if (c && e.target.isConnected) abiertos[c] = e.target.open; }, true);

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
