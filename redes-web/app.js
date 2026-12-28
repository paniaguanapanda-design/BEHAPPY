// BE HAPPY Redes: entrada con clave, menú y secciones. El contenido lo pintan redes.js, pedidos.js y difusion.js.
const KEY = "bh-redes-token";
const NAV = [
  { k: "pedidos", label: "Pedidos", icon: "inbox" },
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
const box = (v, l) => `<div class="sbox"><b>${v}</b><span>${esc(l)}</span></div>`;

// ---------- pantallas ----------
const part = () => ({ pedidos: Pedidos, difusion: Difusion })[section] || Redes;
function installHint() {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return "";
  if (installEvent) return `<div class="banner">${icon("store")}<span>Instala BE HAPPY Redes para abrirla como una app.</span><button type="button" class="btn sm" id="install">Instalar</button></div>`;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return `<div class="banner"><span>Para instalarla: botón <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>.</span></div>`;
  return "";
}
function loginView() {
  return `<div class="login"><form class="lcard" id="login">
      <img src="/icons/icon-192.png" alt="">
      <h1>BE HAPPY Redes</h1>
      <p class="muted">Introduce la misma clave que en el panel de administración.</p>
      <label class="sr" for="key">Clave</label>
      <input id="key" type="password" autocomplete="current-password" placeholder="Clave" required>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
      <button class="btn block"${loading ? " disabled" : ""}>${loading ? "Comprobando…" : "Entrar"}</button>
    </form>${installHint()}</div>`;
}
const navBtn = (x, cls) => {
  const on = section === x.k;
  return `<button type="button" class="${cls}" data-go="${x.k}"${on ? ` aria-current="page"` : ""}>${cls === "tab" ? `<span class="pill-ic">${icon(x.icon)}</span>` : icon(x.icon)}<span>${x.label}</span></button>`;
};
function shell() {
  if (part() === Redes) Redes.show(section);
  return `<div class="shell">
      <aside class="rail" aria-label="Secciones">
        <div class="brand"><img src="/icons/icon-192.png" alt=""><b>BE HAPPY Redes</b></div>
        ${NAV.map((x) => navBtn(x, "nav-i")).join("")}
        <button type="button" class="rail-out" data-out>${icon("logout")}Salir</button>
      </aside>
      <div class="main">
        <header class="top"><h1 class="grow">${TITLE[section]}</h1>
          <button type="button" class="icon-btn" id="refresh" aria-label="Actualizar" title="Actualizar">${icon("refresh")}</button>
          <button type="button" class="icon-btn only-m" data-out aria-label="Salir" title="Salir">${icon("logout")}</button></header>
        <main class="content" id="panel" tabindex="-1">${installHint()}${part().html()}</main>
      </div>
      <nav class="bottom" aria-label="Secciones">${NAV.map((x) => navBtn(x, "tab")).join("")}</nav>
    </div>`;
}
function render() { app.innerHTML = token ? shell() : loginView(); }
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
    section = b.dataset.go;
    history.replaceState(null, "", `#${section}`);
    abrir();
    app.querySelector(`.${b.classList[0]}[data-go="${section}"]`)?.focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: "instant" });
  } else if ("out" in b.dataset) { token = ""; error = ""; save(""); Redes.reset(); Pedidos.reset(); Difusion.reset(); render(); }
  else if (b.id === "refresh") part().load();
  else if (b.id === "install" && installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; b.closest(".banner")?.remove(); }
});
app.addEventListener("submit", (e) => {
  if (e.target.id !== "login") return;
  e.preventDefault();
  const key = document.getElementById("key").value.trim();
  if (key) login(key);
});
addEventListener("hashchange", () => { const s = fromHash(); if (s !== section) { section = s; abrir(); } });
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; if (!token || !part().busy()) render(); });
addEventListener("appinstalled", () => { installEvent = null; });

// Se actualiza sola cada minuto y al volver a la app, salvo que se esté escribiendo.
const refresh = () => { if (token && document.visibilityState === "visible" && !part().busy()) part().load(); };
setInterval(refresh, 60_000);
document.addEventListener("visibilitychange", refresh);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
abrir();
