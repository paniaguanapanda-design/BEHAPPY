// BE HAPPY Admin: panel privado e instalable. Lee /api/admin/* con el ADMIN_TOKEN del servidor.
"use strict";

const KEY = "bh-admin-token";
const CAT = { plumbing: "Fontanería", electrical: "Electricidad", hvac: "Climatización", masonry: "Obra", carpentry: "Carpintería" };
const STATUS = { verified: ["ok", "check", "Verificado"], in_review: ["warn", "alert", "En revisión"], rejected: ["bad", "x", "Rechazado"], none: ["", "alert", "Sin verificar"] };
const KINDS = [["novedad", "Novedad"], ["promocion", "Promoción"], ["evento", "Evento"], ["sorteo", "Sorteo"]];
const AUDS = [["todos", "Todos"], ["clientes", "Solo clientes"], ["especialistas", "Solo especialistas"]];
const IDIOMAS = [["todos", "Todos los idiomas"], ["es", "Solo español"], ["it", "Solo italiano"]];

// Barra inferior (móvil): 4 secciones y «Más». En escritorio, la barra lateral muestra todas.
const NAV = [
  { k: "resumen", label: "Resumen", icon: "home" },
  { k: "personas", label: "Personas", icon: "users" },
  { k: "especialistas", label: "Especialistas", icon: "badge" },
  { k: "anuncios", label: "Anuncios", icon: "megaphone" },
  { k: "mas", label: "Más", icon: "grid" },
];
const MORE = [
  { k: "diagnosticos", label: "Diagnósticos", icon: "pulse", desc: "Uso diario y oficios más pedidos" },
  { k: "ia", label: "Inteligencia artificial", icon: "spark", desc: "Consumo de Grok y Gemini" },
  { k: "solicitudes", label: "Solicitudes y chats", icon: "inbox", desc: "Presupuestos y conversaciones" },
  { k: "ferreterias", label: "Ferreterías", icon: "store", desc: "Mapa y revisiones pendientes" },
];
const TITLE = { resumen: "Resumen", personas: "Personas", especialistas: "Especialistas", anuncios: "Anuncios", mas: "Más",
  diagnosticos: "Diagnósticos", ia: "Inteligencia artificial", solicitudes: "Solicitudes y chats", ferreterias: "Ferreterías" };

const app = document.getElementById("app");
let token = read();
let data = null;          // /api/admin/stats
let people = null;        // /api/admin/specialists
let anuncios = null;      // /api/admin/anuncios
let loading = false;
let error = "";
let installEvent = null;
let section = fromHash();
let range = 30;           // días en los gráficos del resumen y personas
let showTable = false;
let espFilter = "todos";
const selected = {};      // gráfico -> día seleccionado
const noticeHistory = {}; // especialista -> avisos enviados
let notice = null;        // aviso abierto: { sid, subject, text, email, push, busy, msg, err }
let annMsg = "", annErr = false, annBusy = false;
const blankAnn = () => ({ type: "novedad", title: "", text: "", audience: "todos", idioma: "todos", nuevos: false, push: false, dur: "perm", fin: "", link: "" });
let ann = blankAnn();
let annPhoto = "";        // foto ya reducida (data URL JPEG)

function fromHash() { const h = location.hash.slice(1); return TITLE[h] ? h : "resumen"; }
function read() { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } }
function save(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* modo privado */ } }
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDay = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const n = (v) => Number(v || 0).toLocaleString("es-ES");
const sum = (a) => a.reduce((x, y) => x + y, 0);
const icon = (name, cls = "") => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const initials = (name) => esc((name || "?").split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase());
const niceMax = (m) => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, m)))); const f = m / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };

// ---------- datos ----------
async function load(t) {
  loading = true; error = ""; render();
  try {
    const res = await fetch("/api/admin/stats?days=30", { headers: { "X-Admin-Token": t }, cache: "no-store" });
    if (res.status === 403) throw new Error("Clave incorrecta");
    if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
    data = await res.json();
    // Listas aparte: si fallan, el resto del panel sigue funcionando.
    try { const r = await fetch("/api/admin/specialists", { headers: { "X-Admin-Token": t }, cache: "no-store" }); if (r.ok) people = await r.json(); } catch { /* sin lista */ }
    try { const r = await fetch("/api/admin/anuncios", { headers: { "X-Admin-Token": t }, cache: "no-store" }); if (r.ok) anuncios = (await r.json()).items; } catch { /* sin anuncios */ }
    return true;
  } catch (e) {
    error = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message;
    return false;
  } finally {
    loading = false; render();
  }
}
async function refrescarAnuncios() {
  try { const r = await fetch("/api/admin/anuncios", { headers: { "X-Admin-Token": token }, cache: "no-store" }); if (r.ok) anuncios = (await r.json()).items; } catch { /* queda la lista anterior */ }
}
async function loadNotices(sid) {
  try {
    const res = await fetch(`/api/admin/specialists/${encodeURIComponent(sid)}/notices`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (res.ok) { noticeHistory[sid] = await res.json(); render(); }
  } catch { /* sin historial */ }
}

// ---------- piezas ----------
function kpi(label, value, ic, to, warn = false) {
  const inner = `<span class="kpi-ic">${icon(ic)}</span><span class="kpi-v">${n(value)}</span><span class="kpi-l">${esc(label)}</span>`;
  return to
    ? `<button type="button" class="kpi${warn ? " warn" : ""}" data-go="${to}" aria-label="${esc(label)}: ${n(value)}. Abrir">${inner}</button>`
    : `<div class="kpi${warn ? " warn" : ""}">${inner}</div>`;
}
function rangeSeg(id) {
  return `<div class="seg" role="group" aria-label="Periodo">
    <button type="button" data-range="7" aria-pressed="${range === 7}">7 días</button>
    <button type="button" data-range="30" aria-pressed="${range === 30}">30 días</button></div>`;
}
// Gráfico de una serie: un tono, eje con valores reales, día seleccionado al tocar, total del periodo.
function chart(id, title, pick, days = 30, sub = "") {
  const series = data.series.slice(-days);
  const values = series.map(pick);
  const max = niceMax(Math.max(...values, 1));
  const last = values.length - 1;
  const i = Math.min(selected[id] ?? last, last);
  const bars = values.map((v, k) => `<button type="button" class="bar${k === i ? " on" : ""}" data-chart="${id}" data-i="${k}" aria-pressed="${k === i}" aria-label="${fmtDay(series[k].day)}: ${n(v)}">
      <span class="col"><i class="${v ? "" : "zero"}" style="height:${v ? Math.max(4, (v / max) * 100) : 2}%"></i></span></button>`).join("");
  return `
    <section class="card chart" aria-labelledby="c-${id}">
      <header class="card-h"><h3 id="c-${id}">${esc(title)}</h3>${sub}</header>
      <p class="readout"><b>${n(values[i])}</b><span>${fmtDay(series[i].day)} · total ${days} días: ${n(sum(values))}</span></p>
      <div class="plotbox">
        <div class="yaxis" aria-hidden="true"><span>${n(max)}</span><span>${n(Math.round(max / 2))}</span><span>0</span></div>
        <div class="plot" role="group" aria-label="${esc(title)}: ${n(sum(values))} en ${days} días">
          <div class="grid" aria-hidden="true"><i></i><i></i><i></i></div>${bars}
        </div>
      </div>
      <div class="xaxis"><span>${fmtDay(series[0].day)}</span><span>${fmtDay(series[last].day)}</span></div>
    </section>`;
}
function tableCard() {
  const cols = [["Día", (d) => fmtDay(d.day)], ["Activas", (d) => n(d.active_users)], ["Nuevas", (d) => n(d.new_users)], ["Diagnósticos", (d) => n(d.diagnoses)],
    ["Solicitudes", (d) => n(d.requests)], ["Grok", (d) => n(d.ai_grok)], ["Gemini", (d) => n(d.ai_gemini)]];
  const rows = [...data.series].reverse().map((d) => `<tr>${cols.map(([, f]) => `<td>${f(d)}</td>`).join("")}</tr>`).join("");
  return `<section class="card"><div class="tablewrap"><table><thead><tr>${cols.map(([h]) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
const viewTableBtn = () => `<button class="btn ghost sm" data-table aria-pressed="${showTable}">${icon(showTable ? "chart" : "table")}${showTable ? "Ver gráficos" : "Ver como tabla"}</button>`;

// ---------- secciones ----------
function vResumen(s) {
  const attention = [];
  if (s.specialists.in_review) attention.push({ to: "especialistas", ic: "badge", tone: "warn", text: `${n(s.specialists.in_review)} ${s.specialists.in_review === 1 ? "verificación pendiente" : "verificaciones pendientes"}` });
  const gem = s.ai.gemini_daily_cap ? s.ai.gemini_today / s.ai.gemini_daily_cap : 0;
  if (gem >= 0.8) attention.push({ to: "ia", ic: "spark", tone: "warn", text: `Gemini al ${Math.round(gem * 100)} % del tope de hoy` });
  if (s.diagnoses.failed_7d) attention.push({ to: "diagnosticos", ic: "alert", tone: "bad", text: `${n(s.diagnoses.failed_7d)} diagnósticos fallidos en 7 días` });
  if (s.stores.pending) attention.push({ to: "ferreterias", ic: "store", tone: "warn", text: `${n(s.stores.pending)} ferreterías por revisar` });
  return `
    <div class="kpis">
      ${kpi("Activas hoy", s.users.active_today, "users", "personas")}
      ${kpi("Cuentas nuevas hoy", s.users.new_today, "plus", "personas")}
      ${kpi("Diagnósticos hoy", s.diagnoses.today, "pulse", "diagnosticos")}
      ${kpi("Solicitudes abiertas", s.marketplace.requests_open, "inbox", "solicitudes")}
    </div>
    <section class="card" aria-labelledby="h-att">
      <header class="card-h"><h3 id="h-att">Necesita atención</h3></header>
      ${attention.length
        ? `<ul class="rows">${attention.map((a) => `<li><button class="row-btn" data-go="${a.to}"><span class="tone ${a.tone}">${icon(a.ic)}</span><span class="grow">${esc(a.text)}</span>${icon("chev")}</button></li>`).join("")}</ul>`
        : `<div class="empty">${icon("check")}<b>Todo en orden</b><span>No hay nada que revisar ahora.</span></div>`}
    </section>
    <div class="range-row" style="display:flex;justify-content:flex-end">${rangeSeg()}</div>
    ${chart("active", "Personas activas", (d) => d.active_users, range)}`;
}

function vPersonas(s) {
  return `
    <div class="kpis six">
      ${kpi("Activas hoy", s.users.active_today, "users")}
      ${kpi("Activas 7 días", s.users.active_7d, "users")}
      ${kpi("Activas 30 días", s.users.active_30d, "users")}
      ${kpi("Cuentas en total", s.users.total, "users")}
      ${kpi("Nuevas hoy", s.users.new_today, "plus")}
      ${kpi("Nuevas 7 días", s.users.new_7d, "plus")}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">${rangeSeg()}${viewTableBtn()}</div>
    ${showTable ? tableCard() : `${chart("active", "Personas activas por día", (d) => d.active_users, range)}${chart("new", "Cuentas nuevas por día", (d) => d.new_users, range)}`}
    <p class="note">«Activa» = abrió la app con sesión ese día. Se cuenta desde el 23/11/2026.</p>
    ${s.geo ? vGeo(s.geo) : ""}`;
}

// De donde son: provincias, origen de las altas y retencion. La ubicacion solo existe si la persona la dio.
function vGeo(g) {
  const bars = (rows) => {
    if (!rows || !rows.length) return `<p class="muted">Todavía no hay datos.</p>`;
    const max = Math.max(1, ...rows.map((r) => r.count));
    return rows.map((r) => `<div class="rank"><span>${esc(r.name)}</span><div class="track"><i style="width:${Math.max(3, (r.count / max) * 100)}%"></i></div><b>${n(r.count)}</b></div>`).join("");
  };
  const o = g.origin_new_30d, r = g.retention_30d;
  const refs = (o.top_referrals || []).length
    ? o.top_referrals.map((x) => `<div class="rank"><span>${esc(x.code)}</span><div class="track"><i style="width:${Math.max(3, (x.count / o.top_referrals[0].count) * 100)}%"></i></div><b>${n(x.count)}</b></div>`).join("")
    : `<p class="muted">Ningún código de referido en los últimos 30 días.</p>`;
  return `
    <h2 class="sec-title">De dónde son</h2>
    <div class="two">
      <section class="card"><header class="card-h"><h3>Clientes por provincia</h3><span class="muted">${n(sum((g.clients_by_province || []).map((x) => x.count)))} en total</span></header>${bars(g.clients_by_province)}</section>
      <section class="card"><header class="card-h"><h3>Especialistas por provincia</h3><span class="muted">${n(sum((g.specialists_by_province || []).map((x) => x.count)))} en total</span></header>${bars(g.specialists_by_province)}</section>
    </div>
    <div class="two">
      <section class="card"><header class="card-h"><h3>Origen de las altas · 30 días</h3><span class="muted">${n(g.clients_new_30d)} nuevos</span></header>
        <div class="kpis" style="margin-bottom:12px"><div class="kpi"><span class="kpi-v">${n(o.with_referral)}</span><span class="kpi-l">Con código de referido</span></div>
        <div class="kpi"><span class="kpi-v">${n(o.without_referral)}</span><span class="kpi-l">Sin código</span></div></div>
        <p class="muted" style="margin:0 0 6px">Códigos más usados</p>${refs}</section>
      <section class="card"><header class="card-h"><h3>Retención a 30 días</h3></header>
        <div class="kpi" style="margin-bottom:10px"><span class="kpi-v">${r.pct} %</span>
        <span class="kpi-l">${n(r.returned)} de ${n(r.cohort)} personas registradas en los últimos 30 días han vuelto a abrir la app después del día de su registro.</span></div>
        <p class="note">La ubicación solo existe para quien la dio (GPS en un diagnóstico o provincia elegida). Por eso «Sin ubicación» suele ser la mayor parte.</p></section>
    </div>`;
}

function vDiagnosticos(s) {
  return `
    <div class="kpis">
      ${kpi("Hoy", s.diagnoses.today, "pulse")}
      ${kpi("Últimos 7 días", s.diagnoses.last_7d, "pulse")}
      ${kpi("Fallidos 7 días", s.diagnoses.failed_7d, "alert", null, s.diagnoses.failed_7d > 0)}
      ${kpi("En total", s.diagnoses.total, "pulse")}
    </div>
    ${chart("diag", "Diagnósticos por día", (d) => d.diagnoses, 30)}
    <section class="card"><header class="card-h"><h3>Oficios más pedidos · 30 días</h3></header>
      ${(s.diagnoses.top_categories_30d || []).length
        ? (s.diagnoses.top_categories_30d.map((c) => `<div class="rank"><span>${esc(CAT[c.category] || c.category)}</span><div class="track"><i style="width:${Math.max(4, (c.count / s.diagnoses.top_categories_30d[0].count) * 100)}%"></i></div><b>${n(c.count)}</b></div>`).join(""))
        : `<p class="muted">Sin diagnósticos en los últimos 30 días.</p>`}
    </section>`;
}

function vIA(s) {
  const pct = (v, cap) => (cap ? Math.min(100, Math.round((v / cap) * 100)) : 0);
  const meter = (label, v, cap) => `<div class="meter"><div class="row"><span>${label}</span><b>${n(v)} / ${n(cap)}</b></div>
    <div class="track" role="img" aria-label="${label}: ${pct(v, cap)} % del tope"><i class="${pct(v, cap) >= 80 ? "hi" : ""}" style="width:${pct(v, cap)}%"></i></div></div>`;
  return `
    <section class="card"><header class="card-h"><h3>Uso de hoy</h3><span class="pill">Principal: ${s.ai.primary === "grok" ? "Grok" : "Gemini"}</span></header>
      ${meter("Grok", s.ai.grok_today, s.ai.grok_daily_cap)}${meter("Gemini (reserva)", s.ai.gemini_today, s.ai.gemini_daily_cap)}
      <p class="note" style="margin-top:14px">Incluye diagnósticos y traducciones. Al 80 % del tope la barra se pone en ámbar.</p>
    </section>
    <div class="two">
      ${chart("grok", "Grok por día", (d) => d.ai_grok, 30)}
      ${chart("gemini", "Gemini por día", (d) => d.ai_gemini, 30)}
    </div>`;
}

function personCard(p) {
  const [tone, ic, label] = STATUS[p.verification_status] || ["", "alert", p.verification_status || "Sin estado"];
  const open = notice?.sid === p.specialist_id;
  return `
    <article class="person">
      <div class="avatar" aria-hidden="true">${initials(p.name)}</div>
      <div style="min-width:0">
        <div class="name">${esc(p.name || "(sin nombre)")}</div>
        <div class="sub">${esc((p.categories || []).map((c) => CAT[c] || c).join(", ")) || "Sin oficios"} · alta ${esc(fmtDay(p.created_at || "0000-00-00"))}</div>
        <div class="pills"><span class="pill ${tone}">${icon(ic)}${esc(label)}</span><span class="pill ${p.membership_active ? "ok" : ""}">${p.membership_active ? "Membresía activa" : "Sin membresía"}</span></div>
        <div class="contact">${p.phone ? `<a href="tel:${esc(p.phone)}">${esc(p.phone)}</a>` : ""}${p.email ? `<span>${esc(p.email)}</span>` : `<span>Sin correo registrado</span>`}</div>
        <div class="acts"><button class="btn ghost sm" data-notice="${esc(p.specialist_id)}" aria-expanded="${open}">${icon("mail")}${open ? "Cerrar" : "Enviar aviso"}</button></div>
        ${open ? noticeForm(p) : ""}
      </div>
    </article>`;
}
function vEspecialistas(s) {
  const list = people || [];
  const count = (k) => (k === "todos" ? list.length : list.filter((p) => (k === "sinmembresia" ? !p.membership_active : p.verification_status === k)).length);
  const chips = [["todos", "Todos"], ["in_review", "En revisión"], ["sinmembresia", "Sin membresía"], ["verified", "Verificados"], ["rejected", "Rechazados"]];
  const shown = list.filter((p) => espFilter === "todos" || (espFilter === "sinmembresia" ? !p.membership_active : p.verification_status === espFilter));
  return `
    <div class="kpis">
      ${kpi("Registrados", s.specialists.total, "badge")}
      ${kpi("Membresía activa", s.specialists.active_membership, "badge")}
      ${kpi("Verificados", s.specialists.verified, "check")}
      ${kpi("Por verificar", s.specialists.in_review, "alert", null, s.specialists.in_review > 0)}
    </div>
    <div class="chips" role="group" aria-label="Filtrar por estado">${chips.map(([k, l]) => `<button type="button" class="chip" data-esp="${k}" aria-pressed="${espFilter === k}">${l}<span class="n">${count(k)}</span></button>`).join("")}</div>
    <section class="card">
      ${people === null ? `<p class="muted">No se pudo cargar la lista. Pulsa ↻ para intentarlo.</p>`
        : shown.length ? shown.map(personCard).join("")
        : `<div class="empty">${icon("search")}<b>Nadie en este filtro</b><span>Cambia el filtro o revisa más tarde.</span></div>`}
    </section>`;
}
function noticeForm(p) {
  const d = notice;
  const hist = noticeHistory[p.specialist_id] || [];
  const list = hist.length
    ? `<ul class="hist">${hist.slice(0, 5).map((x) => `<li>${esc(fmtDay(x.created_at))} · ${esc(x.subject)}${x.read_at ? " · leído" : ""}</li>`).join("")}</ul>`
    : `<p class="note">Todavía no se le ha enviado ningún aviso.</p>`;
  return `
    <form class="notice" id="notice-form" data-sid="${esc(p.specialist_id)}" novalidate>
      <div class="field"><label for="n-subject">Asunto</label><input id="n-subject" maxlength="120" value="${esc(d.subject)}" placeholder="Por ejemplo: documentación pendiente"></div>
      <div class="field"><label for="n-text">Mensaje</label><textarea id="n-text" rows="4" maxlength="2000" placeholder="Escribe el mensaje">${esc(d.text)}</textarea></div>
      <label class="check"><input type="checkbox" id="n-email" ${d.email ? "checked" : ""}> Enviar por correo</label>
      <label class="check"><input type="checkbox" id="n-push" ${d.push ? "checked" : ""}> Notificación en el móvil</label>
      ${d.msg ? `<p class="${d.err ? "error" : "note"}" role="status">${esc(d.msg)}</p>` : ""}
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button class="btn sm" ${d.busy ? "disabled" : ""}>${d.busy ? "Enviando…" : "Enviar aviso"}</button>
        <button type="button" class="link" id="n-cancel">Cancelar</button>
      </div>
      <div><b style="font-size:13px">Últimos avisos</b>${list}</div>
    </form>`;
}
function vSolicitudes(s) {
  const m = s.marketplace;
  return `
    <div class="kpis six">
      ${kpi("Abiertas", m.requests_open, "inbox", null, false)}
      ${kpi("Solicitudes 30 días", m.requests_30d, "inbox")}
      ${kpi("Presupuestos 30 días", m.quotes_30d, "inbox")}
      ${kpi("Aceptados 30 días", m.quotes_accepted_30d, "check")}
      ${kpi("Chats 30 días", m.conversations_30d, "mail")}
      ${kpi("Chats en total", m.conversations_total, "mail")}
    </div>
    ${chart("req", "Solicitudes por día", (d) => d.requests, 30)}`;
}
function vFerreterias(s) {
  return `
    <div class="kpis">
      ${kpi("En el mapa", s.stores.on_map, "store-pin")}
      ${kpi("Pendientes de revisión", s.stores.pending, "alert", null, s.stores.pending > 0)}
    </div>
    <section class="card"><div class="empty">${icon("store")}<b>${n(s.stores.pending)} por revisar</b><span>Las ferreterías nuevas aparecen en el mapa cuando se aprueban.</span></div></section>`;
}

// Anuncios: formulario + vista previa igual que el pop-up de la app.
function previewHTML() {
  const kind = (KINDS.find(([k]) => k === ann.type) || KINDS[0])[1];
  return `
    <div class="pv">
      ${annPhoto ? `<div class="pv-img"><img src="${esc(annPhoto)}" alt="Foto del anuncio"></div>` : ""}
      <div class="pv-body">
        <span class="pv-pill">${esc(kind)}</span>
        <h3>${esc(ann.title) || "Título del anuncio"}</h3>
        ${ann.text.trim() ? `<p>${esc(ann.text)}</p>` : ""}
        ${ann.link.trim() ? `<div class="pv-btn">Ver más</div>` : ""}
        <div class="pv-btn ${ann.link.trim() ? "alt" : ""}">${ann.link.trim() ? "Cerrar" : "Siguiente"}</div>
      </div>
    </div>`;
}
function syncAnn() {
  const g = (id) => document.getElementById(id);
  if (!g("ann-form")) return;
  ann = { type: g("a-type").value, title: g("a-title").value, text: g("a-text").value, audience: g("a-audience").value, idioma: g("a-idioma").value,
    nuevos: g("a-nuevos").checked, push: g("a-push").checked, dur: document.querySelector('input[name="a-dur"]:checked').value, fin: g("a-fin").value, link: g("a-link").value };
}
function vAnuncios() {
  const list = (anuncios || []).filter((a) => a.active);
  const kindName = (t) => (KINDS.find(([k]) => k === t) || [t, t])[1];
  const audName = (t) => (AUDS.find(([k]) => k === t) || [t, t])[1];
  const cuando = (a) => (a.ends_at ? `hasta ${new Date(a.ends_at).toLocaleDateString("es-ES")}` : "permanente");
  const opts = (items, val) => items.map(([v, l]) => `<option value="${v}"${v === val ? " selected" : ""}>${l}</option>`).join("");
  return `
    <div class="adsplit">
      <section class="card">
        <header class="card-h"><h3>Nuevo anuncio</h3></header>
        <form id="ann-form" class="form" novalidate>
          <div class="field"><label for="a-type">Tipo</label><select class="in" id="a-type">${opts(KINDS, ann.type)}</select></div>
          <div class="field"><label for="a-title">Título</label><input class="in" id="a-title" maxlength="100" value="${esc(ann.title)}" autocomplete="off"></div>
          <div class="field"><label for="a-text">Texto <span class="opt">(opcional)</span></label><textarea class="in" id="a-text" rows="3" maxlength="500">${esc(ann.text)}</textarea></div>
          <div class="field"><label for="a-audience">Para</label><select class="in" id="a-audience">${opts(AUDS, ann.audience)}</select></div>
          <div class="field"><label for="a-idioma">Idioma</label><select class="in" id="a-idioma">${opts(IDIOMAS, ann.idioma)}</select></div>
          <label class="check"><input type="checkbox" id="a-nuevos" ${ann.nuevos ? "checked" : ""}> Solo personas nuevas (registradas en los últimos 30 días)</label>
          <label class="check"><input type="checkbox" id="a-push" ${ann.push ? "checked" : ""}> Enviar también una notificación al celular (una sola vez, a quien tiene las notificaciones activadas)</label>
          <fieldset>
            <legend>Duración</legend>
            <label class="check"><input type="radio" name="a-dur" value="perm" ${ann.dur === "perm" ? "checked" : ""}> Permanente (hasta que lo quites)</label>
            <label class="check"><input type="radio" name="a-dur" value="temp" ${ann.dur === "temp" ? "checked" : ""}> Hasta una fecha
              <input type="datetime-local" id="a-fin" value="${esc(ann.fin)}" ${ann.dur === "perm" ? "disabled" : ""}></label>
          </fieldset>
          <div class="field"><label for="a-link">Enlace <span class="opt">(opcional, https://)</span></label><input class="in" id="a-link" placeholder="https://..." value="${esc(ann.link)}" autocomplete="off"></div>
          <div class="field"><label for="a-foto">Foto <span class="opt">(opcional, se ve entera)</span></label>
            <input type="file" id="a-foto" accept="image/jpeg,image/png">
            ${annPhoto ? `<button type="button" class="link" id="a-quitar-foto" style="justify-self:start">Quitar la foto</button>` : ""}</div>
          <p class="note">Sale como pop-up cada vez que alguien abre la app, mientras siga activo (máximo 3 a la vez).</p>
          <button type="submit" class="btn" ${annBusy ? "disabled" : ""}>${annBusy ? "Publicando…" : "Publicar anuncio"}</button>
          ${annMsg ? `<p class="${annErr ? "error" : "note"}" role="status">${esc(annMsg)}</p>` : ""}
        </form>
      </section>
      <div style="display:grid;gap:14px">
        <section class="card"><header class="card-h"><h3>Así se verá en la app</h3></header><div id="pv-host">${previewHTML()}</div></section>
        <section class="card">
          <header class="card-h"><h3>Publicados ahora (${list.length})</h3></header>
          ${list.length ? `<ul class="pubs">${list.map((a) => `<li><div style="min-width:0"><strong>${esc(a.title)}</strong>
              <div class="meta">${esc(kindName(a.type))} · ${esc(audName(a.audience))}${a.idioma && a.idioma !== "todos" ? " · " + (a.idioma === "es" ? "español" : "italiano") : ""}${a.solo_nuevos ? " · solo nuevos" : ""}${a.push_sent_at ? " · notificación enviada" + (a.push_enviados != null ? " a " + a.push_enviados : "") : ""} · ${cuando(a)}</div></div>
              <span style="display:flex;gap:12px;flex:none">${!a.push_sent_at || a.push_enviados === 0 ? `<button class="link" data-push="${esc(a.announcement_id)}">${a.push_sent_at ? "Reenviar notificación" : "Enviar notificación"}</button>` : ""}<button class="link" data-desactivar="${esc(a.announcement_id)}">Quitar</button></span></li>`).join("")}</ul>`
            : `<div class="empty">${icon("megaphone")}<b>No hay anuncios activos</b><span>Publica el primero con el formulario.</span></div>`}
        </section>
      </div>
    </div>`;
}
function vMas() {
  return `
    <div class="more-grid">${MORE.map((m) => `<button class="more-item" data-go="${m.k}">${icon(m.icon)}<span class="t"><b>${m.label}</b><span>${m.desc}</span></span>${icon("chev")}</button>`).join("")}</div>
    <div style="display:grid;gap:10px;margin-top:6px">
      ${installHint()}
      <button class="btn ghost block" id="logout">${icon("logout")}Salir del panel</button>
    </div>`;
}
const SECTION = { resumen: vResumen, personas: vPersonas, diagnosticos: vDiagnosticos, ia: vIA, especialistas: vEspecialistas,
  solicitudes: vSolicitudes, ferreterias: vFerreterias, anuncios: vAnuncios, mas: vMas };

function installHint() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone) return "";
  if (installEvent) return `<div class="banner">${icon("store")}<span>Instala el panel en tu móvil para abrirlo como una app.</span><button class="btn sm" id="install">Instalar</button></div>`;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return `<div class="banner"><span>Para instalarlo: botón <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>.</span></div>`;
  return "";
}

// ---------- pantallas ----------
function loginView() {
  return `
    <div class="login">
      <form class="lcard" id="login">
        <img src="/icons/icon-192.png" alt="">
        <h1>BE HAPPY Admin</h1>
        <p class="muted">Introduce la clave de administrador (ADMIN_TOKEN de Render).</p>
        <label class="sr" for="key">Clave de administrador</label>
        <input id="key" type="password" autocomplete="current-password" placeholder="Clave de administrador" required>
        ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
        <button class="btn block" ${loading ? "disabled" : ""}>${loading ? "Comprobando…" : "Entrar"}</button>
      </form>
      ${installHint()}
    </div>`;
}
const navBtn = (x, pend, cls) => {
  const on = section === x.k || (x.k === "mas" && MORE.some((m) => m.k === section));
  const badge = x.k === "especialistas" && pend ? `<span class="dot" aria-label="${pend} pendientes">${pend}</span>` : "";
  return `<button type="button" class="${cls}${on ? " on" : ""}" data-go="${x.k}" ${on ? `aria-current="page"` : ""}>
    ${cls === "tab" ? `<span class="pill-ic">${icon(x.icon)}</span><span>${x.label}</span>` : `${icon(x.icon)}<span>${x.label}</span>`}${badge}</button>`;
};
function skeleton() {
  return `<div class="kpis">${Array(4).fill('<div class="card"><div class="skel w40"></div><div class="skel" style="height:26px;margin:12px 0 6px;width:50%"></div><div class="skel w60"></div></div>').join("")}</div>
    <div class="skel big"></div>`;
}
function shell() {
  const pend = data ? data.specialists.in_review : 0;
  const railItems = [...NAV.filter((x) => x.k !== "mas"), ...MORE];
  const updated = data ? new Date(data.generated_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
  const msgs = [error ? `<p class="error" role="alert">${esc(error)}</p>` : "", !MORE.some((m) => m.k === section) && section !== "mas" ? "" : ""].join("");
  const body = data ? (SECTION[section] ? SECTION[section](data) : "") : skeleton();
  const bodyFinal = section === "anuncios" || section === "mas" ? (section === "anuncios" ? vAnuncios() : vMas()) : body;
  return `
    <div class="shell">
      <aside class="rail" aria-label="Secciones">
        <div class="brand"><img src="/icons/icon-192.png" alt=""><b>BE HAPPY</b></div>
        ${railItems.map((x) => navBtn(x, pend, "nav-i")).join("")}
        <button class="rail-out" id="logout">${icon("logout")}Salir</button>
      </aside>
      <div class="main">
        <header class="top">
          <div class="grow">
            <div class="sub">${data ? `Actualizado ${updated} · cada minuto` : "Cargando…"}</div>
            <h1 id="title">${TITLE[section]}</h1>
          </div>
          <button class="icon-btn ${loading ? "spin" : ""}" id="refresh" aria-label="Actualizar datos" title="Actualizar">${icon("refresh")}</button>
        </header>
        <main class="content" id="panel" tabindex="-1">
          ${msgs}
          ${bodyFinal}
        </main>
      </div>
      <nav class="bottom" aria-label="Secciones">${NAV.map((x) => navBtn(x, pend, "tab")).join("")}</nav>
    </div>`;
}
function render() {
  if (!(token && (data || error !== "Clave incorrecta"))) { app.innerHTML = loginView(); return; }
  app.innerHTML = shell();
}
function go(k) {
  if (!TITLE[k] || k === section) { if (k === section) document.getElementById("panel")?.scrollTo?.({ top: 0 }); return; }
  section = k; notice = null; showTable = false;
  try { history.replaceState(null, "", "#" + k); } catch { /* sin historial */ }
  render();
  scrollTo({ top: 0, behavior: "instant" });
}
addEventListener("hashchange", () => { const k = fromHash(); if (k !== section) { section = k; render(); } });

// ---------- avisos a especialistas ----------
async function sendNotice(e) {
  e.preventDefault();
  const sid = e.target.dataset.sid;
  const p = (people || []).find((x) => x.specialist_id === sid);
  const subject = document.getElementById("n-subject").value.trim();
  const text = document.getElementById("n-text").value.trim();
  const channels = [document.getElementById("n-email").checked && "email", document.getElementById("n-push").checked && "push"].filter(Boolean);
  if (!subject || !text) { notice = { ...notice, subject, text, msg: "Escribe el asunto y el mensaje.", err: true }; return render(); }
  if (!channels.length) { notice = { ...notice, subject, text, msg: "Elige correo, notificación o ambos.", err: true }; return render(); }
  const to = p?.name || "este especialista";
  if (!confirm(`¿Enviar este aviso a ${to}${channels.includes("email") && p?.email ? ` (${p.email})` : ""}?`)) return;
  notice = { ...notice, sid, subject, text, email: channels.includes("email"), push: channels.includes("push"), busy: true, msg: "", err: false };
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

// ---------- anuncios ----------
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
async function publicarAnuncio(e) {
  e.preventDefault();
  syncAnn();
  const body = { type: ann.type, title: ann.title.trim(), text: ann.text.trim(), audience: ann.audience, idioma: ann.idioma, solo_nuevos: ann.nuevos, enviar_push: ann.push, permanente: ann.dur === "perm" };
  const fail = (m) => { annMsg = m; annErr = true; render(); };
  if (!body.title) return fail("Escribe un título.");
  if (!body.permanente) {
    if (!ann.fin) return fail("Pon la fecha de fin o elige permanente.");
    body.ends_at = new Date(ann.fin).toISOString();
  }
  if (ann.link.trim()) body.link = ann.link.trim();
  if (annPhoto) body.imagen_base64 = annPhoto;
  if (body.type === "sorteo" && !body.link) return fail("Un sorteo necesita el enlace a sus bases legales.");
  if (!confirm(`¿Publicar «${body.title}» para ${body.audience}${body.permanente ? " (permanente)" : ""}${body.enviar_push ? " y mandar la notificación al celular" : ""}?`)) return;
  annBusy = true; annMsg = ""; render();
  try {
    const res = await fetch("/api/admin/anuncios", { method: "POST", headers: { "X-Admin-Token": token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join(". ") : (j.detail || `No se pudo publicar (${res.status})`));
    annMsg = "Anuncio publicado. Aparecerá en la app a quien corresponda." + (j.push ? ` Notificación enviada a ${j.push.enviados} personas.` : ""); annErr = false;
    ann = blankAnn(); annPhoto = "";
    await refrescarAnuncios();
  } catch (err) {
    annMsg = err.message === "Failed to fetch" ? "Sin conexión con el servidor" : err.message; annErr = true;
  } finally {
    annBusy = false; render();
  }
}
async function enviarPushAnuncio(aid) {
  if (!confirm("¿Mandar la notificación de este anuncio al celular? Llega una sola vez a quien tiene las notificaciones activadas.")) return;
  try {
    const res = await fetch(`/api/admin/anuncios/${encodeURIComponent(aid)}/push`, { method: "POST", headers: { "X-Admin-Token": token } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.detail || `No se pudo enviar (${res.status})`);
    annMsg = j.enviados ? `Notificación enviada a ${j.enviados} personas.` : "Todavía nadie tiene las notificaciones activadas. Puedes volver a intentarlo más adelante.";
    annErr = false;
    await refrescarAnuncios();
  } catch (err) {
    annMsg = err.message === "Failed to fetch" ? "Sin conexión con el servidor" : err.message; annErr = true;
  }
  render();
}
async function quitarAnuncio(aid) {
  if (!confirm("¿Quitar este anuncio? Deja de aparecer en la app.")) return;
  try {
    const res = await fetch(`/api/admin/anuncios/${encodeURIComponent(aid)}/desactivar`, { method: "POST", headers: { "X-Admin-Token": token } });
    if (!res.ok) throw new Error(`No se pudo quitar (${res.status})`);
    annMsg = "Anuncio quitado."; annErr = false;
    await refrescarAnuncios();
  } catch (err) { annMsg = err.message; annErr = true; }
  render();
}

// ---------- eventos ----------
app.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.go) return go(d.go);
  if (d.range) { range = Number(d.range); return render(); }
  if (d.chart) { selected[d.chart] = Number(d.i); return render(); }
  if ("table" in d) { showTable = !showTable; return render(); }
  if (d.esp) { espFilter = d.esp; return render(); }
  if (d.notice) {
    const sid = d.notice;
    if (notice?.sid === sid) notice = null;
    else { notice = { sid, subject: "", text: "", email: true, push: true, busy: false, msg: "", err: false }; loadNotices(sid); }
    return render();
  }
  if (d.push) return enviarPushAnuncio(d.push);
  if (d.desactivar) return quitarAnuncio(d.desactivar);
  if (b.id === "n-cancel") { notice = null; return render(); }
  if (b.id === "a-quitar-foto") { syncAnn(); annPhoto = ""; return render(); }
  if (b.id === "refresh") return load(token);
  if (b.id === "logout") { token = ""; data = null; error = ""; notice = null; save(""); return render(); }
  if (b.id === "install" && installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; render(); }
});
app.addEventListener("submit", (e) => {
  if (e.target.id === "notice-form") return sendNotice(e);
  if (e.target.id === "ann-form") return publicarAnuncio(e);
  if (e.target.id !== "login") return;
  e.preventDefault();
  const t = document.getElementById("key").value.trim();
  if (!t) return;
  load(t).then((ok) => { if (ok) { token = t; save(t); render(); } });
});
// Escribir no vuelve a pintar la pantalla: solo se actualiza lo necesario.
app.addEventListener("input", (e) => {
  const id = e.target.id;
  if (id === "n-subject" || id === "n-text") { notice = { ...notice, [id === "n-subject" ? "subject" : "text"]: e.target.value }; return; }
  if (!e.target.closest("#ann-form") || id === "a-foto") return;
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
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; render(); });
addEventListener("appinstalled", () => { installEvent = null; render(); });

// No se recarga mientras se escribe un aviso o un anuncio, para no perder lo escrito.
const escribiendo = () => !!notice?.subject || !!notice?.text || !!document.getElementById("ann-form") || !!document.getElementById("n-subject");
setInterval(() => { if (token && !escribiendo() && document.visibilityState === "visible") load(token); }, 60_000);
document.addEventListener("visibilitychange", () => { if (token && document.visibilityState === "visible" && data && !escribiendo()) load(token); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
if (token) load(token); else render();
