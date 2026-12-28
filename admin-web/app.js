// BE HAPPY Admin: panel privado e instalable. Lee /api/admin/* con el ADMIN_TOKEN del servidor.
"use strict";

const KEY = "bh-admin-token";
const CAT = { plumbing: "Fontanería", electrical: "Electricidad", hvac: "Climatización", masonry: "Obra", carpentry: "Carpintería" };
const STATUS = { verified: ["ok", "check", "Verificado"], in_review: ["warn", "alert", "En revisión"], rejected: ["bad", "x", "Rechazado"], none: ["", "alert", "Sin verificar"] };
const KINDS = [["novedad", "Novedad"], ["promocion", "Promoción"], ["evento", "Evento"], ["sorteo", "Sorteo"]];
const AUDS = [["todos", "Todos"], ["clientes", "Solo clientes"], ["especialistas", "Solo especialistas"]];
const IDIOMAS = [["todos", "Todos los idiomas"], ["es", "Solo español"], ["it", "Solo italiano"]];

// Un solo menú: abajo en el móvil y a la izquierda en el ordenador.
const NAV = [
  { k: "hoy", label: "Hoy", icon: "home" },
  { k: "clientes", label: "Clientes", icon: "users" },
  { k: "especialistas", label: "Especialistas", icon: "badge" },
  { k: "dinero", label: "Dinero e IA", icon: "euro" },
  { k: "difusion", label: "Difusión", icon: "megaphone" },
];
const TITLE = { hoy: "Hoy", clientes: "Clientes", especialistas: "Especialistas", dinero: "Dinero e IA", difusion: "Difusión" };
// Direcciones antiguas (#resumen, #personas…) siguen abriendo la sección equivalente.
const OLD = { resumen: "hoy", mas: "hoy", personas: "clientes", diagnosticos: "hoy", ia: "dinero", solicitudes: "especialistas", ferreterias: "especialistas", anuncios: "difusion", redes: "difusion", pedidos: "difusion" };

const app = document.getElementById("app");
let token = read();
let data = null;          // /api/admin/stats
let people = null;        // /api/admin/specialists
let anuncios = null;      // /api/admin/anuncios
let loading = false;
let error = "";
let installEvent = null;
let difView = "avisos";   // pestaña de Difusión: avisos en la app, redes o pedidos
let section = fromHash();
let range = 30;           // días en los gráficos del resumen y personas
let reviewMsg = ""; // fallo al marcar como revisado
let diagFilter = "todos"; // lista de diagnósticos en Hoy
let diagList = null;      // /api/admin/diagnoses?f=… (null: se usan los últimos de stats)
let report = null;        // ficha abierta: { id, data, photo, err }
let showTable = false;
let espFilter = "todos";
const selected = {};      // gráfico -> día seleccionado
const noticeHistory = {}; // especialista -> avisos enviados
let notice = null;        // aviso abierto: { sid, subject, text, email, push, busy, msg, err }
let annMsg = "", annErr = false, annBusy = false;
const blankAnn = () => ({ type: "novedad", title: "", text: "", audience: "todos", idioma: "todos", nuevos: false, push: false, dur: "perm", fin: "", link: "" });
let ann = blankAnn();
let annPhoto = "";        // foto ya reducida (data URL JPEG)

function fromHash() {
  const h = location.hash.slice(1);
  if (h === "redes" || h === "pedidos") difView = h; else if (h === "anuncios" || h === "difusion") difView = "avisos";
  return TITLE[h] ? h : OLD[h] || "hoy";
}
const hashOf = (k) => (k === "difusion" ? (difView === "avisos" ? "anuncios" : difView) : k);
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
    const res = await fetch("/api/admin/stats?days=90", { headers: { "X-Admin-Token": t }, cache: "no-store" });
    if (res.status === 403) throw new Error("Clave incorrecta");
    if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
    data = await res.json();
    // Listas aparte: si fallan, el resto del panel sigue funcionando.
    try { const r = await fetch("/api/admin/specialists", { headers: { "X-Admin-Token": t }, cache: "no-store" }); if (r.ok) people = await r.json(); } catch { /* sin lista */ }
    try { const r = await fetch("/api/admin/anuncios", { headers: { "X-Admin-Token": t }, cache: "no-store" }); if (r.ok) anuncios = (await r.json()).items; } catch { /* sin anuncios */ }
    try { const r = await fetch(`/api/admin/users/new?days=${newDays}`, { headers: { "X-Admin-Token": t }, cache: "no-store" }); if (r.ok) newUsers = (await r.json()).items; } catch { /* sin lista */ }
    return true;
  } catch (e) {
    error = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message;
    return false;
  } finally {
    loading = false; render();
    if (token && section === "difusion") loadDif();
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
    <button type="button" data-range="30" aria-pressed="${range === 30}">30 días</button>
    <button type="button" data-range="90" aria-pressed="${range === 90}">90 días</button></div>`;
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
// Panel principal: pestañas por orden de importancia (Hoy, Clientes, Especialistas, Dinero e IA).
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const eur = (v) => Number(v || 0).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
const CAT_IC = { plumbing: "🚰", electrical: "⚡", hvac: "❄️", masonry: "🧱", carpentry: "🪵" };
function delta(now, before, unit = "%") {
  if (!before && !now) return `<span class="dl flat">igual que ayer</span>`;
  if (!before) return `<span class="dl up">▲ nuevo hoy</span>`;
  const d = unit === "%" ? Math.round(((now - before) / before) * 100) : now - before;
  const cls = d > 0 ? "up" : d < 0 ? "down" : "flat";
  return `<span class="dl ${cls}">${d > 0 ? "▲" : d < 0 ? "▼" : "="} ${Math.abs(d)}${unit === "%" ? " %" : ""} vs ayer</span>`;
}
function bigKpi(label, value, foot, to, hero = false, extra = "") {
  const inner = `<span class="bk-l">${esc(label)}</span><span class="bk-v">${value}</span><span class="bk-f">${foot}</span>`;
  return to ? `<button type="button" class="bk${hero ? " hero" : ""}" data-go="${to}"${extra}>${inner}</button>` : `<div class="bk${hero ? " hero" : ""}">${inner}</div>`;
}
const box = (v, l, tone = "") => `<div class="sbox ${tone}"><b>${v}</b><span>${esc(l)}</span></div>`;
function hbar(label, v, max, right, tone = "") {
  return `<div class="hb"><span class="hb-l">${label}</span><div class="track"><i class="${tone}" style="width:${max ? Math.max(v ? 3 : 0, (v / max) * 100) : 0}%"></i></div><b>${right}</b></div>`;
}
// Gráfico de áreas de varias series (personas sin cuenta, con cuenta y diagnósticos).
function areaChart(series, lines) {
  const W = 1000, H = 260, P = 6;
  const max = niceMax(Math.max(1, ...series.flatMap((d) => lines.map((l) => d[l.key]))));
  const x = (i) => (series.length < 2 ? 0 : (i / (series.length - 1)) * W);
  const y = (v) => H - P - (v / max) * (H - 2 * P);
  const paths = lines.map((l) => {
    const pts = series.map((d, i) => `${x(i).toFixed(1)},${y(d[l.key]).toFixed(1)}`);
    return `<path d="M0,${H} L${pts.join(" L")} L${W},${H} Z" fill="${l.color}" fill-opacity=".16"/><polyline points="${pts.join(" ")}" fill="none" stroke="${l.color}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
  }).join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round((series.length - 1) * f)).filter((v, i, a) => a.indexOf(v) === i);
  const last = series[series.length - 1];
  return `
    <div class="legend">${lines.map((l) => `<span><i style="background:${l.color}"></i>${esc(l.label)} <b>${n(sum(series.map((d) => d[l.key])))}</b></span>`).join("")}</div>
    <div class="area">
      <div class="yaxis2"><span>${n(max)}</span><span>${n(Math.round(max / 2))}</span><span>0</span></div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Actividad: ${lines.map((l) => `${l.label} hoy ${n(last[l.key])}`).join(", ")}">
        <line x1="0" x2="${W}" y1="${P}" y2="${P}" class="gl"/><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" class="gl"/><line x1="0" x2="${W}" y1="${H - 1}" y2="${H - 1}" class="gl"/>
        ${paths}
      </svg>
    </div>
    <div class="xaxis2">${ticks.map((i) => `<span>${fmtDay(series[i].day)}</span>`).join("")}</div>`;
}
function attentionItems(s) {
  const d = s.dash, out = [];
  const b = d.blocked_today;
  if (b.ip) out.push({ to: "clientes", ic: "🌐", tone: "bad", text: `${n(b.ip)} escaneos frenados hoy por el tope de red`, cta: "Ver" });
  if (b.anon) out.push({ to: "clientes", ic: "⛔", tone: "warn", text: `${n(b.anon)} personas sin cuenta llegaron hoy a su tope`, cta: "Ver" });
  if (s.specialists.in_review) out.push({ to: "especialistas", ic: "🪪", tone: "warn", text: `${n(s.specialists.in_review)} ${s.specialists.in_review === 1 ? "especialista por verificar" : "especialistas por verificar"}`, cta: "Revisar" });
  if (s.diagnoses.failed_7d) out.push({ to: "hoy", filter: "fallidos", ic: "🩺", tone: "bad", text: s.diagnoses.failed_7d === 1 ? "1 diagnóstico falló en los últimos 7 días" : `${n(s.diagnoses.failed_7d)} diagnósticos fallaron en los últimos 7 días`, cta: "Ver y solucionar" });
  for (const [k, name] of [["grok", "Grok"], ["gemini", "Gemini"]]) {
    const p = pct(s.ai[`${k}_today`], s.ai[`${k}_daily_cap`]);
    if (p >= 80) out.push({ to: "dinero", ic: "🤖", tone: "warn", text: `${name} al ${p} % del tope diario`, cta: "IA" });
  }
  if (d.response_7d.unanswered_24h) out.push({ to: "especialistas", ic: "💬", tone: "warn", text: `${n(d.response_7d.unanswered_24h)} clientes sin respuesta de especialista > 24 h`, cta: "Avisar" });
  if (d.specialists_now.no_zone) out.push({ to: "especialistas", ic: "📍", tone: "", text: `${n(d.specialists_now.no_zone)} especialistas sin zona`, cta: "Avisar" });
  if (s.stores.pending) out.push({ to: "especialistas", ic: "🏪", tone: "warn", text: `${n(s.stores.pending)} ferreterías por revisar`, cta: "Revisar" });
  return out;
}
function attentionCard(s) {
  const items = attentionItems(s);
  return `<section class="card dc att"><header class="card-h"><h3>Necesita atención</h3><span class="muted">${items.length || ""}</span></header>
    ${items.length ? `<ul class="rows">${items.map((a) => `<li><button class="row-btn" data-go="${a.to}"${a.filter ? ` data-dfilter="${a.filter}"` : ""}><span class="tone ${a.tone}" aria-hidden="true">${a.ic}</span><span class="grow">${esc(a.text)}</span><span class="cta">${a.cta} ›</span></button></li>`).join("")}</ul>`
      : `<div class="empty">${icon("check")}<b>Todo en orden</b><span>No hay nada que revisar ahora.</span></div>`}</section>`;
}
function dHoy(s) {
  const u = s.users, d = s.dash, f = d.feedback_30d;
  const people = u.active_today + u.anon_today, before = u.active_yesterday + u.anon_yesterday;
  const series = s.series.slice(-range);
  return `
    <div class="bks">
      ${bigKpi("👀 Personas hoy", n(people), delta(people, before), "clientes", true)}
      ${bigKpi("📷 Sin cuenta hoy", n(u.anon_today), `<span class="dl up">${pct(u.anon_today, people)} % del total</span>`, "clientes")}
      ${bigKpi("🩺 Diagnósticos hoy", n(s.diagnoses.today), delta(s.diagnoses.today, s.diagnoses.yesterday, "n"), null)}
      ${bigKpi("✨ Cuentas nuevas", n(u.new_today), `<span class="dl up">${n(u.new_7d)} en 7 días · ver quiénes</span>`, "clientes", false, ` data-ndays="1"`)}
      ${bigKpi("✅ Les sirvió", f.answered ? `${pct(f.yes, f.answered)} %` : "—", `<span class="dl flat">${n(f.answered)} opiniones · 30 días</span>`, null)}
      ${bigKpi("💶 Ingresos mes", eur(d.revenue.mrr), `<span class="dl flat">estimado al mes</span>`, null)}
    </div>
    <div class="g21">
      <section class="card dc"><header class="card-h"><h3>Actividad · ${range} días</h3>${rangeSeg()}</header>
        ${areaChart(series, [{ key: "anon_users", label: "Sin cuenta", color: "#FFD23F" }, { key: "active_users", label: "Con cuenta", color: "#5FC2B3" }, { key: "diagnoses", label: "Diagnósticos", color: "#8FA8FF" }])}
      </section>
      ${attentionCard(s)}
    </div>
    ${diagCard(s)}
    ${installHint()}`;
}
// ¿Vuelven a usar la app? Con cuenta: entran otro día tras registrarse. Sin cuenta: escanean en dos días distintos.
function retentionCard(r, fu) {
  const back = fu.came_back || 0;
  return `<section class="card dc ret-card"><header class="card-h"><h3>¿Vuelven a usar la app?</h3><span class="muted">30 días</span></header>
    <div class="ret"><b>${r.cohort ? `${r.pct} %` : "—"}</b><span>de las cuentas nuevas volvieron otro día</span></div>
    ${hbar("Con cuenta", r.returned, r.cohort, `${n(r.returned)} de ${n(r.cohort)}`, "teal")}
    ${hbar("Sin cuenta", back, fu.scanned, `${n(back)} de ${n(fu.scanned)}`, "teal")}
    <p class="note" style="margin-top:10px">Con cuenta: entraron algún día después del de su registro. Sin cuenta: escanearon en dos días distintos o más.</p>
  </section>`;
}
// Camino de quien llega sin cuenta, paso a paso, y cuantos pasan de un paso al siguiente. Son visitas, no personas.
function pathCard(p) {
  if (!p) return "";
  const line = (list, base) => list.map(([ic, l, k]) => {
    const v = p.now[k], b = p.now[base], share = b ? Math.min(100, pct(v, b)) : 0, old = p.prev[base] ? Math.min(100, pct(p.prev[k], p.prev[base])) : null;
    const d = p.comparable && old !== null && k !== base ? share - old : null;
    const chip = d === null ? "" : ` <span class="dl ${d > 0 ? "up" : d < 0 ? "down" : "flat"}" style="white-space:nowrap">${d > 0 ? "▲" : d < 0 ? "▼" : "="} ${Math.abs(d)}</span>`;
    return `<div class="fs"><div class="fs-h"><span>${ic} <b>${l}</b></span><span>${n(v)}${k !== base && b ? ` · ${share} %` : ""}${chip}</span></div><div class="track big"><i class="teal" style="width:${b ? Math.max(v ? 3 : 0, share) : 0}%"></i></div></div>`;
  }).join("");
  const none = !p.since;
  return `<section class="card dc" id="path-card"><header class="card-h"><h3>Dónde se va la gente</h3><span class="muted">visitas sin cuenta · 7 días</span></header>
    ${none ? `<p class="muted">Aún no hay datos. Empieza a contar con la próxima visita.</p>` : `<div class="g3">
      <div><h3 class="sub-h" style="margin-top:0">De la portada a la solución</h3>${line([["🏠", "Ven la portada", "front"], ["📷", "Cámara o escribir", "ask"], ["📤", "Mandan su problema", "sent"], ["🤖", "Ven la respuesta", "answer"], ["🛠️", "Abren los pasos", "steps"]], "front")}</div>
      <div><h3 class="sub-h" style="margin-top:0">Crear la cuenta</h3>${line([["🚪", "Abren «Entrar»", "login"], ["✉️", "Piden el código", "code"], ["✨", "Crean la cuenta", "account"]], "login")}</div>
      <div><h3 class="sub-h" style="margin-top:0">Correo de la semana</h3>${line([["📬", "Abren el enlace", "week_open"], ["👍", "Contestan", "week_answer"]], "week_open")}</div>
    </div>`}
    <p class="note" style="margin-top:12px">Cada paso cuenta una vez por visita: quien entra dos días cuenta dos veces. No se guarda quién es.${p.comparable ? " Las flechas dicen cuántos puntos sube o baja el porcentaje frente a la semana anterior." : ""}${p.since && !p.comparable ? ` Se cuenta desde el ${fmtDay(p.since)}; la comparación con la semana anterior sale a los 14 días.` : ""}</p>
  </section>`;
}
function dClientes(s) {
  const d = s.dash, fu = d.funnel_30d, f = d.feedback_30d, a = d.after_30d;
  const steps = [["📷", "Escanean sin cuenta", fu.scanned, ""], ["🤖", "Ven la respuesta", fu.saw_answer, ""], ["✨", "Crean cuenta", fu.created_account, "teal"]];
  const yes = pct(f.yes, f.answered), part = pct(f.partly, f.answered), no = f.answered ? 100 - yes - part : 0;
  const top = s.diagnoses.top_categories_30d || [];
  const hmax = Math.max(1, ...d.hours_30d), hpeak = d.hours_30d.indexOf(Math.max(...d.hours_30d));
  const g = s.geo || {}, prov = (g.clients_by_province || []).slice(0, 6);
  const langs = Object.entries(d.languages_30d).sort((x, y) => y[1] - x[1]), ltot = sum(langs.map((x) => x[1]));
  const LN = { it: "🇮🇹 Italiano", es: "🇪🇸 Español", fr: "🇫🇷 Francés", pt: "🇵🇹 Portugués", en: "🇬🇧 Inglés" };
  const weeks = (s.diagnoses.by_week_country || []).slice().reverse();
  return `
    ${pathCard(d.path_7d)}
    <div class="g3">
      <section class="card dc"><header class="card-h"><h3>Escaneos sin cuenta · 30 días</h3><span class="muted">dispositivos</span></header>
        ${steps.map(([ic, l, v, tone]) => `<div class="fs"><div class="fs-h"><span>${ic} <b>${l}</b></span><span>${n(v)}${fu.scanned && v !== fu.scanned ? ` · ${pct(v, fu.scanned)} %` : ""}</span></div><div class="track big"><i class="${tone}" style="width:${fu.scanned ? Math.max(v ? 3 : 0, pct(v, fu.scanned)) : 0}%"></i></div></div>`).join("")}
        <div class="fs"><div class="fs-h"><span>⭐ <b>Pasan a Pro</b></span><span>${fu.pro ? n(fu.pro) : "pronto"}</span></div></div>
      </section>
      <section class="card dc"><header class="card-h"><h3>¿Les sirvió el diagnóstico?</h3><span class="muted">${n(f.answered)} respuestas</span></header>
        <div class="donut-row">
          <div class="donut" style="--a:${yes}%;--b:${yes + part}%" role="img" aria-label="Sí ${yes} %, en parte ${part} %, no ${no} %"><span>${f.answered ? `${yes} %` : "—"}</span></div>
          <ul class="dleg"><li><i class="ok"></i>Sí · ${yes} %</li><li><i class="warn"></i>En parte · ${part} %</li><li><i class="bad"></i>No · ${no} %</li>
            <li class="muted">Responde el ${pct(f.answered, f.ready)} %</li></ul>
        </div>
        <h3 class="sub-h">Qué hacen después <span class="muted">con cuenta</span></h3>
        ${hbar("Escriben a técnico", a.chat, a.with_account, `${pct(a.chat, a.with_account)} %`, "teal")}
        ${hbar("Piden presupuesto", a.request, a.with_account, `${pct(a.request, a.with_account)} %`, "teal")}
      </section>
      <section class="card dc"><header class="card-h"><h3>Oficios más pedidos</h3><span class="muted">30 días</span></header>
        ${top.length ? top.map((c) => hbar(`${CAT_IC[c.category] || "🔧"} ${esc(CAT[c.category] || c.category)}`, c.count, top[0].count, n(c.count))).join("") : `<p class="muted">Sin diagnósticos en 30 días.</p>`}
        <h3 class="sub-h">Diagnósticos por hora <span class="muted">pico ${hpeak}:00</span></h3>
        <div class="hours" role="img" aria-label="Más diagnósticos a las ${hpeak}:00">${d.hours_30d.map((v, h) => `<i class="${h === hpeak ? "on" : ""}" style="height:${Math.max(4, (v / hmax) * 100)}%" title="${h}:00 · ${n(v)}"></i>`).join("")}</div>
        <div class="xaxis2"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div>
      </section>
    </div>
    <div class="g3">
      <section class="card dc"><header class="card-h"><h3>De dónde son</h3><span class="muted">clientes</span></header>
        ${prov.length ? `<div class="pgrid">${prov.map((p) => `<div><span>${esc(p.name)}</span><b>${n(p.count)}</b></div>`).join("")}</div>` : `<p class="muted">Todavía no hay datos.</p>`}
        <p class="note" style="margin-top:10px">Solo cuenta quien dio su ubicación (GPS en un diagnóstico o provincia elegida).</p>
      </section>
      <section class="card dc"><header class="card-h"><h3>Idioma de los diagnósticos</h3><span class="muted">30 días</span></header>
        ${langs.length ? langs.map(([k, v]) => hbar(LN[k] || esc(k), v, ltot, `${pct(v, ltot)} %`)).join("") : `<p class="muted">Sin datos.</p>`}
      </section>
      <section class="card dc"><header class="card-h"><h3>Diagnósticos por semana y país</h3><span class="muted">8 semanas</span></header>
        ${weeks.length ? weeks.map((w) => `<div class="fs"><div class="fs-h"><span>Semana del ${fmtDay(w.week_start)}</span><span><b>${n(w.total)}</b> · 🇮🇹 ${n(w.by_country.IT)} · 🇪🇸 ${n(w.by_country.ES)} · 🇫🇷 ${n(w.by_country.FR)} · 🇵🇹 ${n(w.by_country.PT)}${w.by_country.other ? ` · otros ${n(w.by_country.other)}` : ""}</span></div></div>`).join("") : `<p class="muted">Sin datos.</p>`}
        <p class="note" style="margin-top:10px">País según el idioma del diagnóstico. Solo conteos, sin datos personales.</p>
      </section>
      ${retentionCard(g.retention_30d || { cohort: 0, returned: 0, pct: 0 }, fu)}
    </div>`;
}
function dEquipo(s) {
  const m = s.marketplace;
  const sp = s.dash.specialists_now, r = s.dash.response_7d;
  const mx = Math.max(1, sp.total);
  return `
    <div class="g3">
      <section class="card dc"><header class="card-h"><h3>Especialistas</h3><span class="muted">ahora</span></header>
        <div class="sboxes">${box(n(sp.total), "registrados")}${box(n(sp.available_now), "disponibles", "ok")}${box(n(sp.paused), "en pausa", "warn")}</div>
        <div class="sboxes" style="margin-top:10px">${box(n(s.specialists.verified), "verificados")}${box(n(s.specialists.active_membership), "con membresía")}${box(n(s.specialists.in_review), "por verificar", s.specialists.in_review ? "warn" : "")}</div>
      </section>
      <section class="card dc"><header class="card-h"><h3>Perfiles por completar</h3><span class="muted">de ${n(sp.total)}</span></header>
        ${hbar("Menos de 3 fotos", sp.no_photos, mx, n(sp.no_photos), "amber")}
        ${hbar("Sin verificar", sp.not_verified, mx, n(sp.not_verified), "amber")}
        ${hbar("Sin zona", sp.no_zone, mx, n(sp.no_zone), "amber")}
        <button class="btn ghost sm" data-go="especialistas" style="margin-top:14px">${icon("mail")}Enviarles un aviso</button>
      </section>
      <section class="card dc"><header class="card-h"><h3>Respuesta a clientes</h3><span class="muted">7 días</span></header>
        <div class="sboxes">${box(r.avg_min == null ? "—" : r.avg_min >= 90 ? `${Math.round(r.avg_min / 60)} h` : `${r.avg_min} min`, "media")}${box(r.within_hour_pct == null ? "—" : `${r.within_hour_pct} %`, "en < 1 hora", "ok")}${box(n(r.unanswered_24h), "sin respuesta 24 h", r.unanswered_24h ? "bad" : "")}</div>
        <p class="note" style="margin-top:12px">${n(r.count)} primeras respuestas medidas.</p>
      </section>
    </div>
    <div class="g2">
      <section class="card dc"><header class="card-h"><h3>Gratis hasta el primer cliente</h3></header>
        <div class="sboxes two-b">${box(n(s.specialists.waiting_first_client), "esperando su primer cliente", "warn")}${box(n(s.specialists.got_first_client), "ya recibieron uno", "ok")}</div>
      </section>
      <section class="card dc"><header class="card-h"><h3>Solicitudes y chats</h3><span class="muted">30 días</span></header>
        <div class="sboxes">${box(n(m.requests_open), "abiertas", m.requests_open ? "warn" : "")}${box(n(m.requests_30d), "solicitudes")}${box(n(m.conversations_30d), "chats")}</div>
        <div class="sboxes" style="margin-top:8px">${box(n(m.quotes_30d), "presupuestos")}${box(n(m.quotes_accepted_30d), "aceptados", "ok")}${box(n(m.conversations_total), "chats en total")}</div>
      </section>
    </div>`;
}
function dDinero(s) {
  const rv = s.dash.revenue, ai = s.ai;
  const meter = (label, v, cap) => `<div class="meter"><div class="row"><span>${label}</span><b>${n(v)} / ${n(cap)}</b></div>
    <div class="track"><i class="${pct(v, cap) >= 80 ? "hi" : ""}" style="width:${Math.min(100, pct(v, cap))}%"></i></div></div>`;
  return `
    <div class="g3">
      <section class="card dc"><header class="card-h"><h3>Ingresos</h3><span class="muted">al mes, estimado</span></header>
        <div class="money">${eur(rv.mrr)}</div>
        <p class="note">${n(rv.paid_monthly)} mensuales y ${n(rv.paid_yearly)} anuales pagadas con Stripe (la anual, repartida en 12 meses).</p>
        <div class="sboxes" style="margin-top:12px">${box(n(rv.paid_monthly + rv.paid_yearly), "pagan con Stripe")}${box(n(s.dash.funnel_30d.pro), "clientes Pro")}${box(n(rv.ended_30d), "bajas 30 días", rv.ended_30d ? "warn" : "")}</div>
      </section>
      <section class="card dc"><header class="card-h"><h3>Uso de IA hoy</h3><span class="pill">Principal: ${ai.primary === "grok" ? "Grok" : "Gemini"}</span></header>
        ${meter("Grok", ai.grok_today, ai.grok_daily_cap)}${meter("Gemini (reserva)", ai.gemini_today, ai.gemini_daily_cap)}
        <p class="note" style="margin-top:12px">Incluye diagnósticos y traducciones. Al 80 % la barra se pone ámbar.</p>
      </section>
      <section class="card dc"><header class="card-h"><h3>App y avisos</h3></header>
        ${hbar("Activan notificaciones", s.dash.push_pct, 100, `${s.dash.push_pct} %`, "teal")}
        <p class="note" style="margin-top:12px">${n(s.dash.push_users)} cuentas reciben notificaciones de anuncios.</p>
        <button class="btn ghost sm" data-go="difusion" data-dif="avisos" style="margin-top:12px">${icon("megaphone")}Publicar un anuncio</button>
      </section>
    </div>
    <div class="g2">
      ${chart("grok", "Grok por día", (x) => x.ai_grok, 30)}
      ${chart("gemini", "Gemini por día", (x) => x.ai_gemini, 30)}
    </div>`;
}
const needDash = (s) => (s.dash ? "" : `<p class="muted">El servidor aún no envía los datos del panel nuevo. Vuelve a cargar en unos minutos.</p>`);
function vHoy(s) { return needDash(s) || dHoy(s); }
function vClientes(s) {
  return `${newUsersCard()}
    ${needDash(s) || dClientes(s)}
    <h2 class="sec-title">Personas con cuenta</h2>
    ${vPersonas(s)}`;
}
function vEspecialistasTab(s) {
  return `${needDash(s) || dEquipo(s)}
    <h2 class="sec-title">Lista de especialistas</h2>
    ${vEspecialistas(s)}
    <div class="g2">
      <section class="card dc"><header class="card-h"><h3>Ferreterías</h3></header>
        <div class="sboxes two-b">${box(n(s.stores.on_map), "en el mapa")}${box(n(s.stores.pending), "por revisar", s.stores.pending ? "warn" : "")}</div>
        <p class="note" style="margin-top:10px">Las ferreterías nuevas aparecen en el mapa cuando se aprueban.</p>
      </section>
      ${vSpecProvinces(s.geo)}
    </div>`;
}
function vDinero(s) { return needDash(s) || dDinero(s); }


// ---------- cuentas nuevas: quién es, de dónde y cómo llegó ----------
let newDays = 1;          // 1 = hoy, 7, 30
let newUsers = null;      // /api/admin/users/new
let person = null;        // ficha de una cuenta abierta: { id, data, err }
async function loadNewUsers() {
  const days = newDays;
  try {
    const r = await fetch(`/api/admin/users/new?days=${days}`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (days === newDays) newUsers = r.ok ? (await r.json()).items : [];
  } catch { if (days === newDays) newUsers = []; }
  render();
}
const VIA = { correo: "con correo", Google: "con Google" };
function newUsersCard() {
  const items = newUsers;
  const label = newDays === 1 ? "hoy" : `en ${newDays} días`;
  return `<section class="card dc"><header class="card-h"><h3>Cuentas nuevas ${label}</h3><span class="muted">${items ? n(items.length) : ""} · toca una para ver sus escaneos</span></header>
    <div class="chips" role="group" aria-label="Periodo" style="margin-bottom:6px">${[[1, "Hoy"], [7, "7 días"], [30, "30 días"]].map(([k, l]) => `<button type="button" class="chip" data-ndays="${k}" aria-pressed="${newDays === k}">${l}</button>`).join("")}</div>
    ${items === null ? `<p class="muted">Cargando…</p>` : items.length ? `<ul class="dlist">${items.map((u) => `<li><button type="button" class="drow prow" data-person="${esc(u.user_id)}">
        <span class="avatar sm" aria-hidden="true">${initials(u.name)}</span>
        <span class="grow"><b>${esc(u.name || "(sin nombre)")}</b><span class="em">${esc(u.email)}</span>
          <span>${when(u.created_at)} · ${esc(u.province || "sin ubicación")} · ${VIA[u.via] || esc(u.via)}${u.referral ? ` · código ${esc(u.referral)}` : ""}</span>
          <span class="pills">${u.role === "especialista" ? `<span class="pill">especialista</span>` : u.from_scan ? `<span class="pill ok">venía de escanear</span>` : ""}<span class="pill">${n(u.scans)} escaneo${u.scans === 1 ? "" : "s"}</span></span></span>${icon("chev")}</button></li>`).join("")}</ul>`
      : `<div class="empty">${icon("users")}<b>Nadie ${label}</b><span>Prueba con un periodo más largo.</span></div>`}
  </section>`;
}
async function openPerson(id) {
  if (report?.photo) URL.revokeObjectURL(report.photo);
  report = null;
  person = { id, data: null, err: "" }; render();
  try {
    const r = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (!r.ok) throw new Error(`No se pudo abrir (${r.status})`);
    const data = await r.json();
    if (person?.id === id) { person.data = data; render(); }
  } catch (e) { if (person?.id === id) { person.err = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message; render(); } }
}
function personBody() {
  const d = person.data;
  if (person.err) return `<p class="error">${esc(person.err)}</p>`;
  if (!d) return `<div class="skel" style="height:22px;width:70%"></div><div class="skel big" style="margin-top:14px"></div>`;
  return `
    <div class="phead"><span class="avatar lg" aria-hidden="true">${initials(d.name)}</span>
      <div style="min-width:0"><h2 id="rep-t" style="margin:0">${esc(d.name || "(sin nombre)")}</h2>
        <a class="mail" href="mailto:${esc(d.email)}">${esc(d.email)}</a></div></div>
    <div class="sboxes" style="margin-top:12px">${box(esc(d.province || "—"), "provincia")}${box(n(d.diagnoses.length), "escaneos")}${box(n(d.active_days), "días que entró")}</div>
    <p class="rmeta" style="margin-top:10px">${d.role === "especialista" ? "Especialista" : "Cliente"} · cuenta creada ${when(d.created_at).toLowerCase()} ${VIA[d.via] || ""}${d.referral ? ` · código de referido ${esc(d.referral)}` : ""}${d.origin ? ` · llegó por ${esc([d.origin.source, d.origin.campaign, d.origin.content].filter(Boolean).join(", "))}` : ""}</p>
    <div class="rsec"><b class="h">Sus escaneos</b>
      ${d.diagnoses.length ? `<ul class="dlist">${d.diagnoses.map((x) => `<li><button type="button" class="drow" data-diag="${esc(x.diagnosis_id)}">
        <span class="grow"><b>${esc(x.title || "(sin título)")}</b><span>${when(x.created_at)} · ${esc(CAT[x.category] || "sin oficio")}${x.claimed ? " · antes de crear cuenta" : ""}</span></span>
        ${resultPill(x)}${icon("chev")}</button></li>`).join("")}</ul>` : `<p class="muted">Todavía no ha escaneado nada.</p>`}
    </div>`;
}

// ---------- diagnósticos: lista con filtro y ficha ----------
const DFILTERS = [["todos", "Todos"], ["no_sirvio", "No sirvió"], ["fallidos", "Fallidos"], ["sin_casa", "No era de casa"]];
const ACTION = { reposition: "Recolocar", repair: "Reparar", replace: "Sustituir", inspect: "Inspeccionar" };
const DIFF = { easy: ["ok", "Fácil"], medium: ["warn", "Media"], expert: ["bad", "Técnico"] };
const LANG = { it: "italiano", es: "español", en: "inglés" };
const hhmm = (iso) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
const when = (iso) => {
  const d = new Date(iso), today = new Date().toLocaleDateString("es-ES", { timeZone: "Europe/Rome" });
  const day = d.toLocaleDateString("es-ES", { timeZone: "Europe/Rome" });
  return day === today ? `Hoy ${hhmm(iso)}` : `${d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "Europe/Rome" })} ${hhmm(iso)}`;
};
const resultPill = (x) => x.status === "failed" ? (x.reviewed ? `<span class="pill">Revisado</span>` : `<span class="pill bad">Falló</span>`) : x.status === "processing" ? `<span class="pill">Analizando</span>`
  : x.helped === "yes" ? `<span class="pill ok">Les sirvió</span>` : x.helped === "partly" ? `<span class="pill warn">En parte</span>` : x.helped === "no" ? `<span class="pill bad">No sirvió</span>` : `<span class="pill">sin opinión</span>`;
const whoText = (x) => (x.anon ? "sin cuenta" : x.claimed ? "creó cuenta" : "con cuenta");
const diagTitle = (x) => x.title || (x.note || x.user_note ? `«${x.note || x.user_note}»` : x.status === "failed" ? "Solo foto, sin texto" : "(sin título)");
function diagCard(s) {
  const rows = diagFilter === "todos" && diagList === null ? s.dash.latest : diagList;
  const pend = diagFilter === "fallidos" ? (rows || []).filter((x) => x.status === "failed" && !x.reviewed) : [];
  return `<section class="card dc" id="diag-card"><header class="card-h"><h3>Últimos diagnósticos</h3><span class="muted">toca uno para ver la ficha</span></header>
    <div class="chips" role="group" aria-label="Filtrar diagnósticos" style="margin-bottom:6px">${DFILTERS.map(([k, l]) => `<button type="button" class="chip" data-dfilter="${k}" aria-pressed="${diagFilter === k}">${l}</button>`).join("")}</div>
    ${rows === null ? `<p class="muted">Cargando…</p>` : rows.length ? `<ul class="dlist">${rows.map((x) => `<li><button type="button" class="drow" data-diag="${esc(x.diagnosis_id)}">
        <span class="grow"><b>${esc(diagTitle(x))}</b>${x.failure ? `<span class="why">${esc(x.failure.cause)}</span>` : ""}<span>${when(x.created_at)} · ${esc(CAT[x.category] || "sin oficio")} · ${whoText(x)}</span></span>
        ${resultPill(x)}${icon("chev")}</button></li>`).join("")}</ul>`
      : `<div class="empty">${icon("check")}<b>Nada en este filtro</b><span>Prueba con otro.</span></div>`}
    ${pend.length > 1 ? `<button type="button" class="btn ghost sm" data-reviewed="${esc(pend.map((x) => x.diagnosis_id).join(","))}" style="margin-top:12px">${icon("check")}Marcar los ${pend.length} como revisados</button>` : ""}
    ${reviewMsg ? `<p class="error" role="alert">${esc(reviewMsg)}</p>` : ""}
  </section>`;
}
async function loadDiagList(f) {
  diagFilter = f; diagList = f === "todos" ? null : null; render();
  if (f === "todos") return;
  try {
    const r = await fetch(`/api/admin/diagnoses?f=${encodeURIComponent(f)}&limit=20`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
    diagList = r.ok ? (await r.json()).items : [];
  } catch { diagList = []; }
  if (diagFilter === f) render();
}
// Marca fallos como revisados y refresca los avisos sin recargar todo el panel.
async function markReviewed(ids) {
  reviewMsg = "";
  try {
    const r = await fetch("/api/admin/diagnoses/reviewed", { method: "POST", headers: { "X-Admin-Token": token, "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
    if (!r.ok) throw new Error(`No se pudo marcar (${r.status})`);
    if (report) closeReport();
    const s = await fetch("/api/admin/stats?days=90", { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (s.ok) data = await s.json();
    await loadDiagList(diagFilter);
  } catch (e) { reviewMsg = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message; render(); }
}
async function openReport(id) {
  if (report?.photo) URL.revokeObjectURL(report.photo);
  person = null; reviewMsg = "";
  report = { id, data: null, photo: "", err: "" }; render();
  try {
    const r = await fetch(`/api/admin/diagnoses/${encodeURIComponent(id)}`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (!r.ok) throw new Error(`No se pudo abrir (${r.status})`);
    const data = await r.json();
    if (report?.id !== id) return;
    report.data = data; render();
    if (data.has_photo) {
      const p = await fetch(`/api/admin/diagnoses/${encodeURIComponent(id)}/photo`, { headers: { "X-Admin-Token": token } });
      if (p.ok && report?.id === id) { report.photo = URL.createObjectURL(await p.blob()); render(); }
    }
  } catch (e) { if (report?.id === id) { report.err = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message; render(); } }
}
function closeReport() { if (report?.photo) URL.revokeObjectURL(report.photo); report = null; person = null; render(); }
function reportView() {
  if (!report && !person) return "";
  const d = report?.data;
  let body;
  if (!report) body = personBody();
  else if (report.err) body = `<p class="error">${esc(report.err)}</p>`;
  else if (!d) body = `<div class="skel" style="height:22px;width:70%"></div><div class="skel big" style="margin-top:14px"></div>`;
  else {
    const [dt, dl] = DIFF[d.difficulty] || ["", ""];
    const timeline = [
      `<div><em>${hhmm(d.created_at)}</em>Escaneó ${d.has_photo ? (d.user_note ? "con foto y texto" : "solo con foto") : "solo con texto"}</div>`,
      d.status === "ready" ? `<div><em>—</em>La IA respondió</div>` : d.status === "failed" ? `<div><em>—</em><span class="pill bad">La IA falló</span></div>` : `<div><em>—</em>Analizando…</div>`,
      d.claimed ? `<div><em>—</em>Creó cuenta y se llevó el diagnóstico</div>` : "",
      ...(d.followups || []).map((f) => `<div><em>${f === "d3" ? "día 3" : "día 7"}</em>Se le mandó el seguimiento</div>`),
      d.helped ? `<div><em>${d.feedback_at ? when(d.feedback_at).replace("Hoy ", "") : "—"}</em>Opinión: ${resultPill(d)}</div>` : `<div><em>—</em>No dio su opinión</div>`,
      d.chats || d.requests ? `<div><em>—</em>${d.chats ? `Escribió a ${d.chats} técnico${d.chats > 1 ? "s" : ""}` : ""}${d.chats && d.requests ? " · " : ""}${d.requests ? `${d.requests} solicitud${d.requests > 1 ? "es" : ""}` : ""}</div>` : `<div><em>—</em>No escribió a ningún técnico</div>`,
    ].join("");
    body = `
      <h2 id="rep-t">${esc(diagTitle(d))}</h2>
      <p class="rmeta">${when(d.created_at)} · ${esc(LANG[d.language] || d.language || "—")} · ${esc(CAT[d.category] || "sin oficio")} · ${whoText(d)}</p>
      <div class="rq">
        ${d.has_photo ? (report.photo ? `<img class="rimg" src="${esc(report.photo)}" alt="Foto del diagnóstico">` : `<div class="rimg ph">foto…</div>`) : `<div class="rimg ph">sin foto</div>`}
        <div class="rbox"><b>Qué quería</b>${d.user_note ? `«${esc(d.user_note)}»` : `<span class="muted">No escribió nada${d.object ? `. La IA vio: ${esc(d.object)}` : ""}.</span>`}</div>
      </div>
      <div class="rsec"><b class="h">${d.failure ? "Qué falló" : "Qué respondió la IA"}</b>
        ${d.failure ? `<p><strong>${esc(d.failure.cause)}.</strong> ${esc(d.failure.why)}</p>
            <p style="margin-top:6px">La persona no recibió respuesta, pero no perdió el escaneo: se le devolvió.</p>
            <div class="fix"><b>🔧 Cómo solucionarlo</b><ol>${d.failure.fix.map((f) => `<li>${esc(f)}</li>`).join("")}</ol></div>
            ${d.reviewed ? `<p class="note" style="margin-top:12px">Ya está marcado como revisado.</p>` : `<button type="button" class="btn sm" data-reviewed="${esc(d.diagnosis_id)}" style="margin-top:12px">${icon("check")}Marcar como revisado</button>`}
            ${reviewMsg ? `<p class="error" role="alert">${esc(reviewMsg)}</p>` : ""}
            <p class="muted" style="margin-top:10px;font-size:12px">Detalle técnico: ${esc([d.error_detail, d.error].filter(Boolean).join(" · ") || "sin detalle")}</p>`
          : `<p>${esc(d.description || d.observed || "Sin respuesta todavía.")}</p>
            ${d.action_reason ? `<p class="muted" style="margin-top:4px">${esc(d.action_reason)}</p>` : ""}
            <div class="chips" style="margin-top:8px">${d.recommended_action ? `<span class="pill">${ACTION[d.recommended_action] || esc(d.recommended_action)}</span>` : ""}${dl ? `<span class="pill ${dt}">${dl}</span>` : ""}${d.urgent ? `<span class="pill bad">Urgente</span>` : ""}${d.is_home_problem === false ? `<span class="pill warn">No era de casa</span>` : ""}<span class="pill">${n(d.steps)} pasos · ${n(d.materials)} materiales</span></div>`}
      </div>
      ${d.owner ? `<button type="button" class="owner" data-person="${esc(d.owner.user_id)}"><span class="avatar sm" aria-hidden="true">${initials(d.owner.name)}</span>
        <span class="grow"><b>${esc(d.owner.name || "(sin nombre)")}</b><span>${esc(d.owner.email)} · ${esc(d.owner.province || "sin ubicación")}</span></span><span class="cta">Ver sus escaneos ›</span></button>`
        : `<p class="note" style="margin-top:10px">Sin cuenta: solo se sabe que es un móvil anónimo.</p>`}
      <div class="rsec"><b class="h">Qué pasó después</b><div class="tl">${timeline}</div></div>
      ${(d.hints || []).length ? `<div class="fix"><b>💡 Cómo mejorarlo</b>${d.hints.map((h) => `<p>${esc(h)}</p>`).join("")}</div>` : ""}`;
  }
  return `<div class="rback" data-close-report></div>
    <div class="rsheet" role="dialog" aria-modal="true" aria-labelledby="rep-t">
      <div class="rhead"><span class="grab"></span><button type="button" class="icon-btn" id="rep-close" aria-label="Cerrar">${icon("x")}</button></div>
      ${body}
    </div>`;
}

function vPersonas(s) {
  return `
    <div class="kpis">
      ${kpi("Activas 7 días", s.users.active_7d, "users")}
      ${kpi("Activas 30 días", s.users.active_30d, "users")}
      ${kpi("Nuevas 30 días", s.users.new_30d, "plus")}
      ${kpi("Cuentas en total", s.users.total, "users")}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">${rangeSeg()}${viewTableBtn()}</div>
    ${showTable ? tableCard() : chart("new", "Cuentas nuevas por día", (d) => d.new_users, range)}
    <p class="note">«Activa» = abrió la app con sesión ese día. Se cuenta desde el 23/11/2026. La actividad diaria está en Hoy.</p>
    ${s.geo ? vOrigen(s.geo) : ""}`;
}

// Origen de las altas (códigos de referido). Provincias y retención ya están arriba, en «De dónde son».
function vOrigen(g) {
  const o = g.origin_new_30d;
  const refs = (o.top_referrals || []).length
    ? o.top_referrals.map((x) => `<div class="rank"><span>${esc(x.code)}</span><div class="track"><i style="width:${Math.max(3, (x.count / o.top_referrals[0].count) * 100)}%"></i></div><b>${n(x.count)}</b></div>`).join("")
    : `<p class="muted">Ningún código de referido en los últimos 30 días.</p>`;
  return `
    <section class="card dc"><header class="card-h"><h3>Origen de las altas · 30 días</h3><span class="muted">${n(g.clients_new_30d)} nuevos</span></header>
      <div class="sboxes two-b" style="margin-bottom:12px">${box(n(o.with_referral), "con código de referido", "ok")}${box(n(o.without_referral), "sin código")}</div>
      <p class="muted" style="margin:0 0 6px">Códigos más usados</p>${refs}</section>`;
}
// Especialistas por provincia (solo aparece en la pestaña Especialistas).
function vSpecProvinces(g) {
  const rows = g?.specialists_by_province || [];
  if (!rows.length) return "";
  const max = Math.max(1, ...rows.map((r) => r.count));
  return `<section class="card dc"><header class="card-h"><h3>Especialistas por provincia</h3><span class="muted">${n(sum(rows.map((x) => x.count)))} en total</span></header>
    ${rows.map((r) => hbar(esc(r.name), r.count, max, n(r.count))).join("")}</section>`;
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
const SECTION = { hoy: vHoy, clientes: vClientes, especialistas: vEspecialistasTab, dinero: vDinero, difusion: vDifusion };
// Difusión reúne los avisos dentro de la app, las páginas de las redes y los pedidos de ayuda encontrados.
const loadDif = () => { if (difView === "redes") Redes.load(); else if (difView === "pedidos") Pedidos.load(); };
function vDifusion() {
  return `<div class="seg r-self" role="group" aria-label="Tipo de difusión">
      <button type="button" data-dif="avisos" aria-pressed="${difView === "avisos"}">Avisos en la app</button>
      <button type="button" data-dif="redes" aria-pressed="${difView === "redes"}">Redes</button>
      <button type="button" data-dif="pedidos" aria-pressed="${difView === "pedidos"}">Pedidos</button></div>
    ${difView === "redes" ? Redes.html() : difView === "pedidos" ? Pedidos.html() : vAnuncios()}`;
}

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
  const on = section === x.k;
  const count = x.k === "especialistas" ? pend : x.k === "hoy" && data?.dash ? attentionItems(data).length : 0;
  const badge = count ? `<span class="dot" aria-label="${count} pendientes">${count}</span>` : "";
  return `<button type="button" class="${cls}${on ? " on" : ""}" data-go="${x.k}" ${on ? `aria-current="page"` : ""}>
    ${cls === "tab" ? `<span class="pill-ic">${icon(x.icon)}</span><span>${x.label}</span>` : `${icon(x.icon)}<span>${x.label}</span>`}${badge}</button>`;
};
function skeleton() {
  return `<div class="kpis">${Array(4).fill('<div class="card"><div class="skel w40"></div><div class="skel" style="height:26px;margin:12px 0 6px;width:50%"></div><div class="skel w60"></div></div>').join("")}</div>
    <div class="skel big"></div>`;
}
function shell() {
  const pend = data ? data.specialists.in_review : 0;
  const updated = data ? new Date(data.generated_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
  const msgs = error ? `<p class="error" role="alert">${esc(error)}</p>` : "";
  // Difusión no depende de los números: se puede usar aunque /stats falle.
  const bodyFinal = section === "difusion" ? vDifusion() : data ? SECTION[section](data) : skeleton();
  return `
    <div class="shell">
      <aside class="rail" aria-label="Secciones">
        <div class="brand"><img src="/icons/icon-192.png" alt=""><b>BE HAPPY</b></div>
        ${NAV.map((x) => navBtn(x, pend, "nav-i")).join("")}
        <button class="rail-out" id="logout">${icon("logout")}Salir</button>
      </aside>
      <div class="main">
        <header class="top">
          <div class="grow">
            <div class="sub">${data ? `Actualizado ${updated} · cada minuto` : "Cargando…"}</div>
            <h1 id="title">${TITLE[section]}</h1>
          </div>
          <button class="icon-btn ${loading ? "spin" : ""}" id="refresh" aria-label="Actualizar datos" title="Actualizar">${icon("refresh")}</button>
          <button class="icon-btn only-m" id="logout-m" aria-label="Salir del panel" title="Salir">${icon("logout")}</button>
        </header>
        <main class="content" id="panel" tabindex="-1">
          ${msgs}
          ${bodyFinal}
        </main>
      </div>
      <nav class="bottom" aria-label="Secciones">${NAV.map((x) => navBtn(x, pend, "tab")).join("")}</nav>
    </div>
    ${reportView()}`;
}
function render() {
  if (!(token && (data || error !== "Clave incorrecta"))) { app.innerHTML = loginView(); return; }
  app.innerHTML = shell();
}
function go(k) {
  if (!TITLE[k] || k === section) { if (k === section) document.getElementById("panel")?.scrollTo?.({ top: 0 }); return; }
  section = k; notice = null; showTable = false;
  try { history.replaceState(null, "", "#" + hashOf(k)); } catch { /* sin historial */ }
  render();
  if (k === "difusion") loadDif();
  scrollTo({ top: 0, behavior: "instant" });
}
addEventListener("hashchange", () => {
  const before = section + difView;
  section = fromHash();
  if (section + difView === before) return;
  render();
  if (section === "difusion") loadDif();
});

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
  if (e.target.closest("[data-close-report]")) return closeReport();
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.dif) {
    if (document.getElementById("ann-form")) syncAnn();
    difView = d.dif;
    if (d.go) return go(d.go);
    try { history.replaceState(null, "", "#" + hashOf(section)); } catch { /* sin historial */ }
    render();
    loadDif();
    return;
  }
  if (d.go && !d.dfilter) return go(d.go);
  if (d.range) { range = Number(d.range); return render(); }
  if (d.diag) return openReport(d.diag);
  if (d.person) return openPerson(d.person);
  if (d.ndays) { newDays = Number(d.ndays); newUsers = null; loadNewUsers(); if (d.go) go(d.go); else render(); return; }
  if (b.id === "rep-close") return closeReport();
  if (d.reviewed) { b.disabled = true; return markReviewed(d.reviewed.split(",")); }
  if (d.dfilter) {
    reviewMsg = "";
    if (d.go && d.go !== section) go(d.go);
    await loadDiagList(d.dfilter);
    // Desde un aviso, la lista queda más abajo: sin bajar hasta ella parece que el botón no hace nada.
    if (d.go) document.getElementById("diag-card")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    return;
  }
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
  if (b.id === "logout" || b.id === "logout-m") { token = ""; data = null; error = ""; notice = null; save(""); Redes.reset(); Pedidos.reset(); return render(); }
  if (b.id === "install" && installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; render(); }
});
app.addEventListener("submit", (e) => {
  if (e.target.id === "notice-form") return sendNotice(e);
  if (e.target.id === "ann-form") return publicarAnuncio(e);
  if (e.target.id !== "login") return;
  e.preventDefault();
  const t = document.getElementById("key").value.trim();
  if (!t) return;
  load(t).then((ok) => { if (ok) { token = t; save(t); render(); if (section === "difusion") loadDif(); } });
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
addEventListener("keydown", (e) => { if (e.key === "Escape" && (report || person)) closeReport(); });
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; render(); });
addEventListener("appinstalled", () => { installEvent = null; render(); });

// No se recarga mientras se escribe un aviso o un anuncio, para no perder lo escrito.
const escribiendo = () => Redes.busy() || Pedidos.busy() || !!report || !!person || !!notice?.subject || !!notice?.text || !!document.getElementById("ann-form") || !!document.getElementById("n-subject");
setInterval(() => { if (token && !escribiendo() && document.visibilityState === "visible") load(token); }, 60_000);
document.addEventListener("visibilitychange", () => { if (token && document.visibilityState === "visible" && data && !escribiendo()) load(token); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
if (token) load(token); else render();
