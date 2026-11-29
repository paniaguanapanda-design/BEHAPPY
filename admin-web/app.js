// BE HAPPY Admin: private panel, installable as an app. Reads /api/admin/stats with the server's ADMIN_TOKEN.
"use strict";

const KEY = "bh-admin-token";
const CAT = { plumbing: "Fontanería", electrical: "Electricidad", hvac: "Climatización", masonry: "Obra", carpentry: "Carpintería" };
const app = document.getElementById("app");
let token = read();
let data = null;
let people = null; // lista de especialistas (/api/admin/specialists)
let loading = false;
let error = "";
let showTable = false;
let installEvent = null;
let anuncios = null; // anuncios publicados (/api/admin/anuncios)
let annMsg = "";
let annErr = false;
let annBusy = false;
const selected = {}; // chart id -> selected day index

// Barra de menus: cada seccion es su propia pantalla, asi no hay un scroll interminable.
const TABS = [["resumen", "Resumen"], ["personas", "Personas"], ["diagnosticos", "Diagnósticos"], ["ia", "IA"],
  ["especialistas", "Especialistas"], ["solicitudes", "Solicitudes"], ["anuncios", "Anuncios"]];
const fromHash = () => { const h = location.hash.slice(1); return TABS.some(([k]) => k === h) ? h : "resumen"; };
let tab = fromHash();
// Borrador del anuncio: se conserva al cambiar de seccion o si falla el envio.
const blankAnn = () => ({ type: "novedad", title: "", text: "", audience: "todos", nuevos: false, dur: "perm", fin: "", link: "" });
let ann = blankAnn();
let annPhoto = ""; // foto elegida, ya reducida (data URL JPEG)

function read() { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } }
function save(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private mode */ } }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDay = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const n = (v) => Number(v || 0).toLocaleString("es-ES");

async function load(t) {
  loading = true;
  error = "";
  render();
  try {
    const res = await fetch("/api/admin/stats?days=30", { headers: { "X-Admin-Token": t }, cache: "no-store" });
    if (res.status === 403) throw new Error("Clave incorrecta");
    if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
    data = await res.json();
    // La lista es aparte: si falla, el resto del panel sigue funcionando.
    try {
      const r2 = await fetch("/api/admin/specialists", { headers: { "X-Admin-Token": t }, cache: "no-store" });
      if (r2.ok) people = await r2.json();
    } catch { /* sin lista por ahora */ }
    try {
      const r3 = await fetch("/api/admin/anuncios", { headers: { "X-Admin-Token": t }, cache: "no-store" });
      if (r3.ok) anuncios = (await r3.json()).items;
    } catch { /* sin anuncios por ahora */ }
    return true;
  } catch (e) {
    error = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message;
    return false;
  } finally {
    loading = false;
    render();
  }
}

// --- views ---
function loginView() {
  return `
    <form class="login" id="login">
      <img src="/icons/icon-192.png" alt="">
      <h1>BE HAPPY Admin</h1>
      <p class="muted">Introduce la clave de administrador (ADMIN_TOKEN de Render).</p>
      <input id="key" type="password" autocomplete="current-password" placeholder="Clave de administrador" aria-label="Clave de administrador" required>
      ${error ? `<p class="error">${esc(error)}</p>` : ""}
      <button class="btn" ${loading ? "disabled" : ""}>${loading ? "Comprobando…" : "Entrar"}</button>
    </form>
    ${installHint()}`;
}

function installHint() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone) return "";
  if (installEvent) return `<div class="install"><span>Instala el panel en tu móvil para abrirlo como una app.</span><button class="btn" id="install">Instalar</button></div>`;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return `<div class="install"><span>Para instalarlo: botón <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>.</span></div>`;
  return "";
}

// Cada cifra puede llevar a su seccion (tercer valor): en el Resumen funcionan como accesos directos.
function tiles(items) {
  return `<div class="tiles">${items.map(([label, value, to]) => {
    const inner = `<div class="num">${n(value)}</div><div class="lbl">${esc(label)}</div>`;
    return to ? `<button type="button" class="tile go" data-tab="${to}" aria-label="${esc(label)}: ${n(value)}. Abrir sección">${inner}</button>` : `<div class="tile">${inner}</div>`;
  }).join("")}</div>`;
}

// Single-series bar chart (one hue, no legend): tap a bar to read that day; the plot is also in the table view.
function bars(id, title, pick, small) {
  const series = data.series;
  const values = series.map(pick);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const i = selected[id] ?? values.length - 1;
  const h = small ? 64 : 120;
  const cols = values.map((v, k) => {
    const height = v ? Math.max(3, (v / max) * h) : 1;
    return `<button type="button" data-chart="${id}" data-i="${k}" aria-pressed="${k === i}" aria-label="${fmtDay(series[k].day)}: ${v}"><i class="${v ? "" : "zero"}" style="height:${height}px"></i></button>`;
  }).join("");
  return `
    <div class="card">
      <h3>${esc(title)}</h3>
      <p class="readout">${fmtDay(series[i].day)}: <b>${values[i]}</b>${small ? "" : ` &nbsp;·&nbsp; 30 días: ${total}`}</p>
      <div class="plot${small ? " small" : ""}" role="group" aria-label="${esc(title)}: ${total} en 30 días">${cols}</div>
      <div class="axis"><span>${fmtDay(series[0].day)}</span><span>máx. ${max}</span><span>${fmtDay(series[series.length - 1].day)}</span></div>
    </div>`;
}

function ranks(list) {
  if (!list.length) return "";
  const max = list[0].count;
  return `<div class="card"><h3>Oficios más pedidos (30 días)</h3>${list.map((c) => `
    <div class="rank"><span>${esc(CAT[c.category] || c.category)}</span><div class="track"><i style="width:${Math.max(4, (c.count / max) * 100)}%"></i></div><b>${c.count}</b></div>`).join("")}</div>`;
}

function table() {
  const cols = [["Día", (d) => fmtDay(d.day)], ["Activas", (d) => d.active_users], ["Nuevas", (d) => d.new_users], ["Diagn.", (d) => d.diagnoses],
    ["Solic.", (d) => d.requests], ["Grok", (d) => d.ai_grok], ["Gemini", (d) => d.ai_gemini]];
  const rows = [...data.series].reverse().map((d) => `<tr>${cols.map(([, f]) => `<td>${f(d)}</td>`).join("")}</tr>`).join("");
  return `<div class="card"><table><thead><tr>${cols.map(([h]) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Aviso de una sola vía: el administrador escribe, el especialista lo recibe por correo y/o notificación.
let notice = null; // { sid, subject, text, email, push, busy, msg, err }
const noticeHistory = {}; // specialist_id -> avisos enviados

function noticeForm(p) {
  const hist = noticeHistory[p.specialist_id] || [];
  const list = hist.length
    ? `<ul class="hist">${hist.slice(0, 5).map((x) => `<li>${esc(fmtDay(x.created_at))} · ${esc(x.subject)}${x.read_at ? " · leído" : ""}</li>`).join("")}</ul>`
    : `<p class="muted">Todavía no se le ha enviado ningún aviso.</p>`;
  return `
    <form class="notice" id="notice-form" data-sid="${esc(p.specialist_id)}">
      <input id="n-subject" maxlength="120" placeholder="Asunto" aria-label="Asunto" value="${esc(notice.subject)}" required>
      <textarea id="n-text" rows="4" maxlength="2000" placeholder="Mensaje" aria-label="Mensaje" required>${esc(notice.text)}</textarea>
      <label class="check"><input type="checkbox" id="n-email" ${notice.email ? "checked" : ""}> Enviar por correo</label>
      <label class="check"><input type="checkbox" id="n-push" ${notice.push ? "checked" : ""}> Notificación en el móvil</label>
      ${notice.msg ? `<p class="${notice.err ? "error" : "muted"}">${esc(notice.msg)}</p>` : ""}
      <div class="row">
        <button class="btn" ${notice.busy ? "disabled" : ""}>${notice.busy ? "Enviando…" : "Enviar aviso"}</button>
        <button type="button" class="link" id="n-cancel">Cancelar</button>
      </div>
      <p class="muted">Últimos avisos:</p>${list}
    </form>`;
}

async function loadNotices(sid) {
  try {
    const res = await fetch(`/api/admin/specialists/${encodeURIComponent(sid)}/notices`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (res.ok) { noticeHistory[sid] = await res.json(); render(); }
  } catch { /* sin historial por ahora */ }
}

// Lista de especialistas: nombre, oficios, contacto y estado. Pensada para comprobar quién se ha inscrito.
function peopleList() {
  if (!people) return "";
  if (!people.length) return `<div class="card"><p class="muted">Todavía no hay especialistas inscritos.</p></div>`;
  const status = { verified: "Verificado", in_review: "En revisión", rejected: "Rechazado", none: "Sin verificar" };
  const rows = people.map((p) => `
    <li class="person">
      <div class="who"><b>${esc(p.name || "(sin nombre)")}</b>
        <span class="muted">${esc((p.categories || []).map((c) => CAT[c] || c).join(", "))}</span></div>
      <div class="meta">${p.phone ? `<a href="tel:${esc(p.phone)}">${esc(p.phone)}</a>` : ""}${p.email ? ` · ${esc(p.email)}` : ""}</div>
      <div class="meta">${esc(status[p.verification_status] || p.verification_status)} · ${p.membership_active ? "membresía activa" : "sin membresía"} · alta ${esc(fmtDay(p.created_at || "0000-00-00"))}</div>
      <button class="link" data-notice="${esc(p.specialist_id)}" aria-expanded="${notice?.sid === p.specialist_id}">${notice?.sid === p.specialist_id ? "▴ Cerrar" : "✉ Enviar aviso"}</button>
      ${notice?.sid === p.specialist_id ? noticeForm(p) : ""}
    </li>`).join("");
  return `<div class="card"><h3>Inscritos (${people.length})</h3><ul class="people">${rows}</ul></div>`;
}

function tabsBar() {
  const pend = data ? data.specialists.in_review : 0;
  return `<nav class="tabs" role="tablist" aria-label="Secciones del panel">${TABS.map(([k, label]) =>
    `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-selected="${tab === k}" aria-controls="panel" tabindex="${tab === k ? 0 : -1}">${label}${k === "especialistas" && pend ? `<span class="badge" aria-label="${pend} pendientes">${pend}</span>` : ""}</button>`).join("")}</nav>`;
}

// Cada seccion es una pantalla corta; los graficos van de dos en dos cuando hay ancho.
const SECTIONS = {
  resumen: (s) => `
    ${tiles([["Activas hoy", s.users.active_today, "personas"], ["Cuentas nuevas hoy", s.users.new_today, "personas"],
      ["Diagnósticos hoy", s.diagnoses.today, "diagnosticos"], ["Verificación pendiente", s.specialists.in_review, "especialistas"],
      ["Solicitudes abiertas", s.marketplace.requests_open, "solicitudes"], ["Ferreterías pendientes", s.stores.pending, "solicitudes"]])}
    <div class="cols2">${bars("active", "Personas activas por día", (d) => d.active_users)}${bars("diag", "Diagnósticos por día", (d) => d.diagnoses)}</div>
    <button class="link" id="table" aria-expanded="${showTable}">${showTable ? "▴ Ocultar tabla" : "☰ Ver los datos en tabla"}</button>
    ${showTable ? table() : ""}`,
  personas: (s) => `
    ${tiles([["Activas hoy", s.users.active_today], ["Activas 7 días", s.users.active_7d], ["Activas 30 días", s.users.active_30d],
      ["Cuentas en total", s.users.total], ["Nuevas hoy", s.users.new_today], ["Nuevas 7 días", s.users.new_7d]])}
    <div class="cols2">${bars("active", "Personas activas por día", (d) => d.active_users)}${bars("new", "Cuentas nuevas por día", (d) => d.new_users)}</div>
    <p class="note">«Activa» = abrió la app con sesión ese día. Se cuenta desde el 23/11/2026.</p>`,
  diagnosticos: (s) => `
    ${tiles([["Hoy", s.diagnoses.today], ["Últimos 7 días", s.diagnoses.last_7d], ["Fallidos 7 días", s.diagnoses.failed_7d], ["En total", s.diagnoses.total]])}
    <div class="cols2">${bars("diag", "Diagnósticos por día", (d) => d.diagnoses)}${ranks(s.diagnoses.top_categories_30d)}</div>`,
  ia: (s) => `
    ${tiles([[`Grok hoy (tope ${s.ai.grok_daily_cap})`, s.ai.grok_today], [`Gemini hoy (tope ${s.ai.gemini_daily_cap})`, s.ai.gemini_today]])}
    <div class="cols2">${bars("grok", "Grok por día", (d) => d.ai_grok)}${bars("gemini", "Gemini por día", (d) => d.ai_gemini)}</div>
    <p class="note">Principal: ${s.ai.primary === "grok" ? "Grok (Gemini de reserva)" : "Gemini"}. Incluye diagnósticos y traducciones.</p>`,
  especialistas: (s) => `
    ${tiles([["Registrados", s.specialists.total], ["Membresía activa", s.specialists.active_membership], ["Verificados", s.specialists.verified], ["Verificación pendiente", s.specialists.in_review]])}
    ${peopleList()}`,
  solicitudes: (s) => `
    ${tiles([["Solicitudes abiertas", s.marketplace.requests_open], ["Solicitudes 30 días", s.marketplace.requests_30d], ["Presupuestos 30 días", s.marketplace.quotes_30d],
      ["Presupuestos aceptados 30 días", s.marketplace.quotes_accepted_30d], ["Conversaciones 30 días", s.marketplace.conversations_30d], ["Conversaciones en total", s.marketplace.conversations_total]])}
    ${bars("req", "Solicitudes por día", (d) => d.requests)}
    <h2>Ferreterías</h2>
    ${tiles([["En el mapa", s.stores.on_map], ["Pendientes de revisión", s.stores.pending]])}`,
  anuncios: () => anunciosView(),
};

function dashboardView() {
  const s = data;
  const updated = s ? new Date(s.generated_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
  const head = `
    <div class="topbar">
      <div class="header">
        <img class="mark" src="/icons/icon-192.png" alt="">
        <div><h1>BE HAPPY Admin</h1><p class="muted">${s ? `Actualizado ${updated} · se actualiza cada minuto` : "Cargando…"}</p></div>
        <button class="icon-btn" id="refresh" aria-label="Actualizar" title="Actualizar">${loading ? "…" : "↻"}</button>
        <button class="icon-btn" id="logout" aria-label="Salir" title="Salir">⎋</button>
      </div>
      ${tabsBar()}
    </div>`;
  const msgs = `${error ? `<p class="error">${esc(error)}</p>` : ""}${installHint()}`;
  if (!s) return head + `<div class="content">${msgs}</div>`;
  return head + `<div class="content">${msgs}<div id="panel" role="tabpanel" aria-labelledby="tab-${tab}">${SECTIONS[tab](s)}</div></div>`;
}

// --- anuncios: novedades, promociones, eventos o sorteos para todos, clientes o especialistas ---
const KINDS = [["novedad", "Novedad"], ["promocion", "Promoción"], ["evento", "Evento"], ["sorteo", "Sorteo (necesita bases legales)"]];
const AUDS = [["todos", "Todos"], ["clientes", "Solo clientes"], ["especialistas", "Solo especialistas"]];
const opts = (list, val) => list.map(([v, l]) => `<option value="${v}"${v === val ? " selected" : ""}>${l}</option>`).join("");

// Vista previa: igual que el pop-up de la app (la foto se ve entera, el texto es opcional).
function previewHTML() {
  const kind = (KINDS.find(([k]) => k === ann.type) || KINDS[0])[1].replace(" (necesita bases legales)", "");
  return `
    <div class="pv">
      ${annPhoto ? `<div class="pv-img"><img src="${annPhoto}" alt="Foto del anuncio"></div>` : ""}
      <div class="pv-body">
        <span class="pv-pill">${esc(kind)}</span>
        <h3>${esc(ann.title) || "Título del anuncio"}</h3>
        ${ann.text.trim() ? `<p>${esc(ann.text)}</p>` : ""}
        ${ann.link.trim() ? `<div class="pv-btn">Ver más</div>` : ""}
        <div class="pv-btn ${ann.link.trim() ? "alt" : ""}">Cerrar</div>
      </div>
    </div>`;
}
function syncAnn() {
  const g = (id) => document.getElementById(id);
  if (!g("ann-form")) return;
  ann = { type: g("a-type").value, title: g("a-title").value, text: g("a-text").value, audience: g("a-audience").value,
    nuevos: g("a-nuevos").checked, dur: document.querySelector('input[name="a-dur"]:checked').value, fin: g("a-fin").value, link: g("a-link").value };
}

function anunciosView() {
  const list = (anuncios || []).filter((a) => a.active);
  const cuando = (a) => (a.ends_at ? `hasta ${new Date(a.ends_at).toLocaleDateString("es-ES")}` : "permanente");
  const kindName = (t) => (KINDS.find(([k]) => k === t) || [t, t])[1].replace(" (necesita bases legales)", "");
  const audName = (t) => (AUDS.find(([k]) => k === t) || [t, t])[1];
  return `
    <div class="cols2 start">
      <form id="ann-form" class="card form" novalidate>
        <h3>Nuevo anuncio</h3>
        <label>Tipo <select id="a-type">${opts(KINDS, ann.type)}</select></label>
        <label>Título <input id="a-title" maxlength="100" value="${esc(ann.title)}" autocomplete="off"></label>
        <label><span>Texto <span class="opt">(opcional)</span></span><textarea id="a-text" rows="3" maxlength="500">${esc(ann.text)}</textarea></label>
        <label>Para <select id="a-audience">${opts(AUDS, ann.audience)}</select></label>
        <label class="check"><input type="checkbox" id="a-nuevos" ${ann.nuevos ? "checked" : ""}> Solo personas nuevas (registradas en los últimos 30 días)</label>
        <fieldset>
          <legend>Duración</legend>
          <label class="check"><input type="radio" name="a-dur" value="perm" ${ann.dur === "perm" ? "checked" : ""}> Permanente (hasta que lo quites)</label>
          <label class="check"><input type="radio" name="a-dur" value="temp" ${ann.dur === "temp" ? "checked" : ""}> Temporal, hasta
            <input type="datetime-local" id="a-fin" value="${esc(ann.fin)}" ${ann.dur === "perm" ? "disabled" : ""}></label>
        </fieldset>
        <label><span>Enlace <span class="opt">(opcional, https://)</span></span><input id="a-link" placeholder="https://..." value="${esc(ann.link)}" autocomplete="off"></label>
        <div class="field">
          <label for="a-foto">Foto <span class="opt">(opcional, JPEG o PNG; se ve entera)</span></label>
          <input type="file" id="a-foto" accept="image/jpeg,image/png">
          ${annPhoto ? `<button type="button" class="link" id="a-quitar-foto" style="margin:0;justify-self:start">Quitar la foto</button>` : ""}
        </div>
        <p class="note">El anuncio sale como pop-up cada vez que alguien abre la app, mientras siga activo (máximo 3 a la vez).</p>
        <button type="submit" class="btn" id="a-enviar" ${annBusy ? "disabled" : ""}>${annBusy ? "Publicando…" : "Publicar anuncio"}</button>
        ${annMsg ? `<p class="${annErr ? "error" : "note"}" role="status">${esc(annMsg)}</p>` : ""}
      </form>
      <div class="stack">
        <section class="card"><h3>Así se verá en la app</h3><div id="pv-host">${previewHTML()}</div></section>
        <section class="card">
          <h3>Publicados ahora (${list.length})</h3>
          ${list.length ? `<ul class="pubs">${list.map((a) => `
            <li><div><strong>${esc(a.title)}</strong><div class="meta">${esc(kindName(a.type))} · ${esc(audName(a.audience))}${a.solo_nuevos ? " · solo nuevos" : ""} · ${cuando(a)}</div></div>
              <button class="link" data-desactivar="${esc(a.announcement_id)}">Quitar</button></li>`).join("")}</ul>` : `<p class="muted">No hay anuncios activos.</p>`}
        </section>
      </div>
    </div>`;
}

// Foto: se reduce en el navegador (máx. 1280 px, JPEG) para que pese poco.
function fotoComprimida(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("No se pudo leer la foto")); };
    img.src = url;
  });
}

async function refrescarAnuncios() {
  try {
    const r = await fetch("/api/admin/anuncios", { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (r.ok) anuncios = (await r.json()).items;
  } catch { /* sin conexión: queda la lista anterior */ }
}

async function publicarAnuncio(e) {
  e.preventDefault();
  syncAnn();
  const body = {
    type: ann.type, title: ann.title.trim(), text: ann.text.trim(), audience: ann.audience,
    solo_nuevos: ann.nuevos, permanente: ann.dur === "perm",
  };
  const fail = (m) => { annMsg = m; annErr = true; render(); };
  if (!body.title) return fail("Escribe un título.");
  if (!body.permanente) {
    if (!ann.fin) return fail("Pon la fecha de fin o elige permanente.");
    body.ends_at = new Date(ann.fin).toISOString();
  }
  if (ann.link.trim()) body.link = ann.link.trim();
  if (annPhoto) body.imagen_base64 = annPhoto;
  if (body.type === "sorteo" && !body.link) return fail("Un sorteo necesita el enlace a sus bases legales.");
  if (!confirm(`¿Publicar «${body.title}» para ${body.audience}${body.permanente ? " (permanente)" : ""}?`)) return;
  annBusy = true; annMsg = ""; render();
  try {
    const res = await fetch("/api/admin/anuncios", {
      method: "POST", headers: { "X-Admin-Token": token, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join(". ") : (j.detail || `No se pudo publicar (${res.status})`));
    annMsg = "Anuncio publicado. Aparecerá en la app a quien corresponda."; annErr = false;
    ann = blankAnn(); annPhoto = ""; // borrador limpio solo si se publicó
    await refrescarAnuncios();
  } catch (err) {
    annMsg = err.message === "Failed to fetch" ? "Sin conexión con el servidor" : err.message; annErr = true;
  } finally {
    annBusy = false;
    render();
  }
}

async function quitarAnuncio(aid) {
  if (!confirm("¿Quitar este anuncio? Deja de aparecer en la app.")) return;
  try {
    const res = await fetch(`/api/admin/anuncios/${encodeURIComponent(aid)}/desactivar`, { method: "POST", headers: { "X-Admin-Token": token } });
    if (!res.ok) throw new Error(`No se pudo quitar (${res.status})`);
    annMsg = "Anuncio quitado."; annErr = false;
    await refrescarAnuncios();
  } catch (err) {
    annMsg = err.message; annErr = true;
  }
  render();
}

function render() {
  app.innerHTML = token && (data || error !== "Clave incorrecta") ? dashboardView() : loginView();
  // La barra de menús se desplaza sola para dejar a la vista la sección activa.
  const on = app.querySelector('.tabs [aria-selected="true"]');
  if (on) { const bar = on.parentElement; bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2; }
}

function setTab(k, focus) {
  if (!TABS.some(([t]) => t === k)) return;
  if (k !== tab) {
    tab = k;
    try { history.replaceState(null, "", "#" + k); } catch { /* sin historial */ }
    render();
    scrollTo(0, 0);
  }
  if (focus) document.getElementById("tab-" + k)?.focus();
}
addEventListener("hashchange", () => { const k = fromHash(); if (k !== tab) { tab = k; render(); } });

// --- events ---
app.addEventListener("keydown", (e) => {
  const t = e.target.closest?.('[role="tab"]');
  if (!t) return;
  const keys = TABS.map(([k]) => k), i = keys.indexOf(t.dataset.tab);
  const to = { ArrowRight: keys[(i + 1) % keys.length], ArrowLeft: keys[(i - 1 + keys.length) % keys.length], Home: keys[0], End: keys[keys.length - 1] }[e.key];
  if (to) { e.preventDefault(); setTab(to, true); }
});
// El borrador del anuncio se guarda al escribir y la vista previa se actualiza al momento.
app.addEventListener("input", (e) => {
  if (!e.target.closest("#ann-form") || e.target.id === "a-foto") return;
  syncAnn();
  const host = document.getElementById("pv-host");
  if (host) host.innerHTML = previewHTML();
});
app.addEventListener("change", async (e) => {
  if (e.target.name === "a-dur") { document.getElementById("a-fin").disabled = e.target.value === "perm"; syncAnn(); }
  if (e.target.id === "a-foto") {
    const file = e.target.files[0];
    if (!file) return;
    syncAnn();
    try { annPhoto = await fotoComprimida(file); annMsg = ""; }
    catch (err) { annMsg = err.message; annErr = true; }
    render();
  }
});
app.addEventListener("submit", async (e) => {
  if (e.target.id === "notice-form") return sendNotice(e);
  if (e.target.id === "ann-form") return publicarAnuncio(e);
  if (e.target.id !== "login") return;
  e.preventDefault();
  const t = document.getElementById("key").value.trim();
  if (!t) return;
  if (await load(t)) {
    token = t;
    save(t);
    render();
  }
});
async function sendNotice(e) {
  e.preventDefault();
  const sid = e.target.dataset.sid;
  const p = (people || []).find((x) => x.specialist_id === sid);
  const subject = document.getElementById("n-subject").value.trim();
  const text = document.getElementById("n-text").value.trim();
  const channels = [document.getElementById("n-email").checked && "email", document.getElementById("n-push").checked && "push"].filter(Boolean);
  if (!subject || !text) return;
  if (!channels.length) { notice = { ...notice, msg: "Elige correo, notificación o ambos.", err: true }; return render(); }
  const to = p?.name || "este especialista";
  if (!confirm(`¿Enviar este aviso a ${to}${channels.includes("email") && p?.email ? ` (${p.email})` : ""}?`)) return;
  notice = { ...notice, subject, text, email: channels.includes("email"), push: channels.includes("push"), busy: true, msg: "", err: false };
  render();
  try {
    const res = await fetch(`/api/admin/specialists/${encodeURIComponent(sid)}/notice`, {
      method: "POST", headers: { "X-Admin-Token": token, "Content-Type": "application/json" }, body: JSON.stringify({ subject, text, channels }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.detail || `No se pudo enviar (${res.status})`);
    const note = j.email === false && channels.includes("email") ? " Sin correo: no tiene email registrado." : "";
    notice = { sid, subject: "", text: "", email: true, push: true, busy: false, msg: `Aviso enviado.${note}`, err: false };
    await loadNotices(sid);
  } catch (err) {
    notice = { ...notice, busy: false, msg: err.message === "Failed to fetch" ? "Sin conexión con el servidor" : err.message, err: true };
    render();
  }
}

app.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) return setTab(b.dataset.tab);
  if (b.id === "a-quitar-foto") { syncAnn(); annPhoto = ""; return render(); }
  if (b.dataset.desactivar) return quitarAnuncio(b.dataset.desactivar);
  if (b.dataset.notice) {
    const sid = b.dataset.notice;
    if (notice?.sid === sid) notice = null;
    else { notice = { sid, subject: "", text: "", email: true, push: true, busy: false, msg: "", err: false }; loadNotices(sid); }
    render();
  }
  else if (b.id === "n-cancel") { notice = null; render(); }
  else if (b.dataset.chart) { selected[b.dataset.chart] = Number(b.dataset.i); render(); }
  else if (b.id === "refresh") load(token);
  else if (b.id === "logout") { token = ""; data = null; error = ""; save(""); render(); }
  else if (b.id === "table") { showTable = !showTable; render(); }
  else if (b.id === "install" && installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; render(); }
});
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; render(); });
addEventListener("appinstalled", () => { installEvent = null; render(); });
// No se recarga mientras se escribe un aviso, para no borrar lo escrito.
// Tampoco mientras hay un anuncio a medio escribir.
const escribiendo = () => !!notice || !!document.getElementById("ann-form");
setInterval(() => { if (token && !escribiendo() && document.visibilityState === "visible") load(token); }, 60_000);
document.addEventListener("visibilitychange", () => { if (token && document.visibilityState === "visible" && data && !escribiendo()) load(token); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
if (token) load(token); else render();
