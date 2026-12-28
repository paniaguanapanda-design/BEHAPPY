// BE HAPPY Admin: panel privado e instalable. Lee /api/admin/* con el ADMIN_TOKEN del servidor.
"use strict";

const KEY = "bh-admin-token";
const CAT = { plumbing: "Fontanería", electrical: "Electricidad", hvac: "Climatización", masonry: "Obra", carpentry: "Carpintería" };
const STATUS = { verified: ["ok", "check", "Verificado"], in_review: ["warn", "alert", "En revisión"], rejected: ["bad", "x", "Rechazado"], none: ["", "alert", "Sin verificar"] };

// Un solo menú: abajo en el móvil y a la izquierda en el ordenador.
const NAV = [
  { k: "hoy", label: "Hoy", icon: "home" },
  { k: "clientes", label: "Clientes", icon: "users" },
  { k: "especialistas", label: "Equipo", icon: "tool" },
  { k: "dinero", label: "Dinero", icon: "coin" },
];
const TITLE = { hoy: "Hoy", clientes: "Clientes", especialistas: "Especialistas", dinero: "Dinero e IA" };
// Direcciones antiguas (#resumen, #personas…) siguen abriendo la sección equivalente.
const OLD = { resumen: "hoy", mas: "hoy", personas: "clientes", diagnosticos: "hoy", ia: "dinero", solicitudes: "especialistas", ferreterias: "especialistas" };

const app = document.getElementById("app");
let token = read();
let data = null;          // /api/admin/stats
let people = null;        // /api/admin/specialists
let loading = false;
let error = "";
let installEvent = null;
let section = fromHash();
let range = 7;            // días en los gráficos de Hoy y Personas
let todosAvisos = false;  // Hoy: ver todos los avisos
let pais = "IT";          // Clientes, Países
let ia = "";              // Dinero, IA: gráfico que se ve
let entra = true;         // la pantalla es nueva: aparece con movimiento
let todosDiags = false;   // Hoy: ver la lista entera de diagnósticos
let reviewMsg = ""; // fallo al marcar como revisado
let diagFilter = "todos"; // lista de diagnósticos en Hoy
let diagList = null;      // /api/admin/diagnoses?f=… (null: se usan los últimos de stats)
let report = null;        // ficha abierta: { id, data, photo, err }
let espFilter = "todos";
const selected = {};      // gráfico -> día seleccionado
const noticeHistory = {}; // especialista -> avisos enviados
let notice = null;        // aviso abierto: { sid, subject, text, email, push, busy, msg, err }

function fromHash() {
  const h = location.hash.slice(1);
  return TITLE[h] ? h : OLD[h] || "hoy";
}
function read() { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } }
function save(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* modo privado */ } }
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDay = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const n = (v) => Number(v || 0).toLocaleString("es-ES");
const sum = (a) => a.reduce((x, y) => x + y, 0);
const icon = (name, cls = "") => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const initials = (name) => esc((name || "?").split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase());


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
    try { const r = await fetch(`/api/admin/users/new?days=${newDays}`, { headers: { "X-Admin-Token": t }, cache: "no-store" }); if (r.ok) newUsers = (await r.json()).items; } catch { /* sin lista */ }
    return true;
  } catch (e) {
    error = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message;
    return false;
  } finally {
    loading = false; render();
  }
}
async function loadNotices(sid) {
  try {
    const res = await fetch(`/api/admin/specialists/${encodeURIComponent(sid)}/notices`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
    if (res.ok) { noticeHistory[sid] = await res.json(); render(); }
  } catch { /* sin historial */ }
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

// ---------- piezas ----------
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const eur = (v) => Number(v || 0).toLocaleString("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: Number(v || 0) % 1 ? 2 : 0 });
const datos = (filas) => `<dl class="datos">${filas.filter(Boolean).map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const hbar = (label, v, max, right) => `<div class="hb"><span class="hb-l">${label}</span><b>${right}</b><div class="track"><i style="width:${max ? Math.max(v ? 3 : 0, Math.min(100, (v / max) * 100)) : 0}%"></i></div></div>`;
const filtro = (attr, items, on, label, cls = "") => `<div class="chips tira ${cls}" role="group" aria-label="${label}">${items.map(([k, l, c]) => `<button type="button" class="chip" ${attr}="${k}" aria-pressed="${String(k) === String(on)}">${l}${c == null ? "" : `<span class="n">${n(c)}</span>`}</button>`).join("")}</div>`;
const RANGOS = [[7, "7 días"], [30, "30 días"], [84, "12 semanas"]];
const rangeSeg = () => filtro("data-range", RANGOS, range, "Periodo");

// Agrupa la serie en barras: un día por barra o, en 12 semanas, una semana por barra.
const fecha = (d) => new Date(`${d}T12:00:00Z`);
const DIA = (d, o) => fecha(d).toLocaleDateString("es-ES", { timeZone: "UTC", ...o });
function tramos(dias) {
  const s = data.series.slice(-dias);
  if (dias <= 31) return s.map((d, i) => ({ dias: [d], corto: "DLMXJVS"[fecha(d.day).getUTCDay()], largo: i === s.length - 1 ? "Hoy" : DIA(d.day, { weekday: "long", day: "numeric" }) }));
  const out = [];
  for (let i = 0; i < s.length; i += 7) out.push({ dias: s.slice(i, i + 7), corto: "", largo: `Semana del ${DIA(s[i].day, { day: "numeric", month: "long" })}` });
  return out;
}
// Barras que se tocan. La elegida cambia sin volver a pintar la pantalla (ver elegirDia).
function barras(id, valores, grupos) {
  const max = Math.max(1, ...valores), i = Math.min(selected[id] ?? valores.length - 1, valores.length - 1), pocos = valores.length <= 7;
  return `<div><div class="dias${pocos ? "" : " muchos"}" role="group" aria-label="${grupos.length > 12 || pocos ? "Días" : "Semanas"}">${valores.map((v, k) => `<button type="button" class="dia" data-chart="${id}" data-i="${k}" aria-pressed="${k === i}" aria-label="${esc(grupos[k].largo)}: ${n(v)}"><i style="height:${Math.round((v / max) * (pocos ? 112 : 104))}px"></i>${pocos ? `<span>${grupos[k].corto}</span>` : ""}</button>`).join("")}</div>
    ${pocos ? "" : `<div class="eje"><span>${DIA(grupos[0].dias[0].day, { day: "numeric", month: "short" })}</span><span>${grupos.length > 12 ? "hoy" : "esta semana"}</span></div>`}</div>`;
}
// Gráfico de una serie: lectura del tramo elegido y total.
const GRAF = { new: (d) => d.new_users, grok: (d) => d.ai_grok, gemini: (d) => d.ai_gemini };
const totales = (id, grupos) => grupos.map((g) => sum(g.dias.map(GRAF[id])));
function lectura(id, dias) {
  const g = tramos(dias), v = totales(id, g), i = Math.min(selected[id] ?? v.length - 1, v.length - 1);
  return `<b>${n(v[i])}</b> ${esc(g[i].largo)}, de ${n(sum(v))} en total`;
}
function chart(id, title, dias) {
  const g = tramos(dias);
  return `<section class="col" aria-label="${esc(title)}"><div><h2 class="h3">${esc(title)}</h2><p class="lectura" id="lec-${id}" data-dias="${dias}" aria-live="polite">${lectura(id, dias)}</p></div>${barras(id, totales(id, g), g)}</section>`;
}
function tableCard() {
  const cols = [["Día", (d) => fmtDay(d.day)], ["Activas", (d) => n(d.active_users)], ["Nuevas", (d) => n(d.new_users)], ["Diagnósticos", (d) => n(d.diagnoses)],
    ["Solicitudes", (d) => n(d.requests)], ["Grok", (d) => n(d.ai_grok)], ["Gemini", (d) => n(d.ai_gemini)]];
  const rows = [...data.series].reverse().map((d) => `<tr>${cols.map(([, f]) => `<td>${f(d)}</td>`).join("")}</tr>`).join("");
  return `<div class="tablewrap"><table><thead><tr>${cols.map(([h]) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ---------- Hoy ----------
function attentionItems(s) {
  const d = s.dash, out = [], b = d.blocked_today, r = d.response_7d.unanswered_24h;
  const uno = (v, a, z) => `${n(v)} ${v === 1 ? a : z}`;
  if (s.diagnoses.failed_7d) out.push({ to: "hoy", attr: `data-dfilter="fallidos"`, tone: "bad", text: uno(s.diagnoses.failed_7d, "diagnóstico falló esta semana", "diagnósticos fallaron esta semana") });
  if (b.ip) out.push({ to: "clientes", tone: "bad", text: uno(b.ip, "escaneo frenado hoy por el tope de red", "escaneos frenados hoy por el tope de red") });
  if (s.specialists.in_review) out.push({ to: "especialistas", attr: `data-ver="lista" data-esp="in_review"`, text: uno(s.specialists.in_review, "especialista por verificar", "especialistas por verificar") });
  if (r) out.push({ to: "especialistas", attr: `data-ver="trabajos"`, text: uno(r, "cliente sin respuesta en 24 horas", "clientes sin respuesta en 24 horas") });
  if (b.anon) out.push({ to: "clientes", text: uno(b.anon, "persona sin cuenta llegó hoy a su tope", "personas sin cuenta llegaron hoy a su tope") });
  for (const [k, name] of [["grok", "Grok"], ["gemini", "Gemini"]]) {
    const p = pct(s.ai[`${k}_today`], s.ai[`${k}_daily_cap`]);
    if (p >= 80) out.push({ to: "dinero", attr: `data-ver="ia"`, text: `${name}, al ${p} % del tope de hoy` });
  }
  if (s.stores.pending) out.push({ to: "especialistas", attr: `data-ver="zonas"`, text: uno(s.stores.pending, "ferretería por revisar", "ferreterías por revisar") });
  if (d.specialists_now.no_zone) out.push({ to: "especialistas", attr: `data-ver="lista"`, text: uno(d.specialists_now.no_zone, "especialista sin zona", "especialistas sin zona") });
  return out;
}
function avisos(s) {
  const items = attentionItems(s), ver = todosAvisos ? items : items.slice(0, 1);
  if (!items.length) return `<div class="aviso"><span class="p ok"></span><span class="g">Todo en orden</span></div>`;
  return `<section class="avisos" aria-label="Necesita atención">${ver.map((a) => `<button type="button" class="aviso" data-go="${a.to}" ${a.attr || ""}><span class="p ${a.tone || ""}"></span><span class="g">${esc(a.text)}</span>${icon("chev")}</button>`).join("")}
    ${items.length > 1 ? `<button type="button" class="link" id="mas-avisos" aria-expanded="${todosAvisos}" style="justify-self:center">${todosAvisos ? "Ver menos" : `Ver ${items.length - 1} más`}</button>` : ""}</section>`;
}
// Personas por tramo: en las semanas, la media por día, porque una misma persona puede entrar varios días.
const personasDe = (g) => Math.round(sum(g.dias.map((d) => d.active_users + d.anon_users)) / g.dias.length);
function diaElegido() {
  const g = tramos(range), v = g.map(personasDe), i = Math.min(selected.dia ?? g.length - 1, g.length - 1), t = g[i];
  const de = (k) => sum(t.dias.map((d) => d[k]));
  const semana = t.dias.length > 1, con = Math.round(de("active_users") / t.dias.length), sin = v[i] - con;
  return { g, v, i, k: (0.84 + (v[i] / Math.max(1, ...v)) * 0.16).toFixed(3), personas: n(v[i]), cuentas: n(de("new_users")), diags: n(de("diagnoses")),
    texto: v[i] === 1 ? "persona" : semana ? "personas al día" : "personas",
    pie: `${t.largo[0].toUpperCase()}${t.largo.slice(1)}: ${n(sin)} sin cuenta y ${n(con)} con cuenta` };
}
function vHoy(s) {
  const d = diaElegido();
  return `<div class="duo hoy"><div class="col">
      <div id="dia">${mancha(d.personas, d.texto, { n: d.cuentas, l: "cuentas", attr: `data-go="clientes" data-ver="personas"` }, { n: d.diags, l: "diagnósticos", attr: `id="ir-diag"` }, d.k)}</div>
      ${barras("dia", d.v, d.g)}
      <p class="muted" id="dia-pie" aria-live="polite" style="text-align:center">${esc(d.pie)}</p>
      ${rangeSeg()}</div>
    <div class="col">${avisos(s)}${diagCard(s)}</div></div>${installHint()}`;
}
// Al tocar una barra solo cambian los números, la mancha y el color de las barras: así se ve el movimiento.
function elegirDia(id, i) {
  selected[id] = i;
  for (const b of app.querySelectorAll(`[data-chart="${id}"]`)) b.setAttribute("aria-pressed", String(Number(b.dataset.i) === i));
  if (id !== "dia") { const l = document.getElementById(`lec-${id}`); l.innerHTML = lectura(id, Number(l.dataset.dias)); return; }
  const d = diaElegido(), h = document.getElementById("dia"), [a, b] = h.querySelectorAll(".gota b");
  h.querySelector(".centro b").textContent = d.personas; h.querySelector(".centro span").textContent = d.texto;
  a.textContent = d.cuentas; b.textContent = d.diags;
  h.querySelector(".forma").style.setProperty("--k", d.k);
  document.getElementById("dia-pie").textContent = d.pie;
}

// ---------- Clientes ----------
const VISTAS = {
  clientes: [["recorrido", "Recorrido"], ["personas", "Personas"], ["opiniones", "Opiniones"], ["paises", "Países"], ["oficios", "Oficios"]],
  especialistas: [["resumen", "Resumen"], ["lista", "Lista"], ["trabajos", "Trabajos"], ["zonas", "Zonas"]],
  dinero: [["ingresos", "Ingresos"], ["ia", "IA"], ["avisos", "Notificaciones"]],
};
const vista = { clientes: "recorrido", especialistas: "resumen", dinero: "ingresos" };
const chipsVista = () => filtro("data-ver", VISTAS[section], vista[section], "Qué ver");

// Dibuja el embudo con el ancho real de cada paso.
function embudo(pasos) {
  const base = pasos[0].v || 1, X = 110, ys = [0, 118, 236, 354], fin = 420;
  const anchos = pasos.map((p) => 8 + 88 * Math.min(1, p.v / base));
  const forma = (extra) => {
    const w = [...anchos.map((a) => a + extra), anchos.at(-1) + extra - 4], y = [...ys, fin];
    const lado = (s, de, a) => `C${X + s * w[de]} ${(y[de] + y[a]) / 2} ${X + s * w[a]} ${(y[de] + y[a]) / 2} ${X + s * w[a]} ${y[a]}`;
    const idx = y.map((_, i) => i), r = Math.min(20, w[0]);
    return `M${X - w[0]} ${r}Q${X - w[0]} 0 ${X - w[0] + r} 0H${X + w[0] - r}Q${X + w[0]} 0 ${X + w[0]} ${r}${idx.slice(1).map((i) => lado(1, i - 1, i)).join("")}A${w.at(-1)} ${w.at(-1)} 0 0 1 ${X - w.at(-1)} ${fin}${idx.slice(1).reverse().map((i) => lado(-1, i, i - 1)).join("")}Z`;
  };
  return `<div class="embudo"><svg viewBox="0 0 342 ${fin + 24}" preserveAspectRatio="none" aria-hidden="true"><path d="${forma(12)}" fill="var(--soft)"/><path d="${forma(0)}" fill="var(--main)"/></svg>
    ${pasos.map((p, i) => `<div style="left:${((X + anchos[i] + 28) / 342) * 100}%;top:${((ys[i] + 14) / (fin + 24)) * 100}%"><b>${n(p.v)}</b>${esc(p.l)}</div>`).join("")}</div>`;
}
// Camino de quien llega sin cuenta. Son visitas, no personas.
function vRecorrido(s) {
  const p = s.dash.path_7d, fu = s.dash.funnel_30d;
  const treinta = hbar("Ven la respuesta", fu.saw_answer, fu.scanned, `${n(fu.saw_answer)} de ${n(fu.scanned)}`) + hbar("Crean cuenta", fu.created_account, fu.scanned, `${n(fu.created_account)} de ${n(fu.scanned)}`);
  const mes = mas("treinta", "Quien escanea sin cuenta, en 30 días", `<div>${treinta}</div>${datos([["Pasan a Pro", fu.pro ? n(fu.pro) : "pronto"]])}`);
  if (!p?.since) return `<div class="empty">${dibujo("camino")}<b>Aún no hay visitas</b><span>Empieza a contar con la próxima.</span></div>${mes}`;
  const c = p.now, por = p.now.front ? (100 * c.account) / c.front : 0;
  const de100 = !c.front ? "Esta semana nadie ha visto la portada" : !c.account ? "Esta semana ninguna visita ha creado su cuenta" : por < 1 ? "Menos de 1 de cada 100 visitas crea su cuenta" : `De cada 100 visitas, ${n(Math.min(100, Math.round(por)))} ${Math.round(por) === 1 ? "crea" : "crean"} su cuenta`;
  const pasos = (list, base) => list.map(([l, k]) => {
    const v = c[k], share = c[base] ? Math.min(100, pct(v, c[base])) : 0;
    const d = p.comparable && k !== base && p.prev[base] ? share - Math.min(100, pct(p.prev[k], p.prev[base])) : null;
    return hbar(l, v, c[base], `${n(v)}${k !== base && c[base] ? ` · ${share} %` : ""}${d ? ` <span class="dl ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : "−"}${Math.abs(d)}</span>` : ""}`);
  }).join("");
  return `<p class="frase">${de100}</p>
    <div class="duo"><div class="col">${embudo([{ v: c.front, l: "llegan" }, { v: c.ask, l: "preguntan" }, { v: c.answer, l: "ven la respuesta" }, { v: c.account, l: "crean su cuenta" }])}
      <p class="muted" style="text-align:center">Visitas sin cuenta, últimos 7 días</p></div>
    <div class="col">${mas("pasos", "Todos los pasos", `
      <div>${pasos([["Ven la portada", "front"], ["Abren cámara o escriben", "ask"], ["Mandan su problema", "sent"], ["Ven la respuesta", "answer"], ["Abren los pasos", "steps"]], "front")}</div>
      <div>${pasos([["Abren «Entrar»", "login"], ["Piden el código", "code"], ["Crean la cuenta", "account"]], "login")}</div>
      <p class="note">Cada paso cuenta una vez por visita. No se guarda quién es.${p.comparable ? " El número pequeño dice cuántos puntos cambia frente a la semana anterior." : ` Se cuenta desde el ${fmtDay(p.since)}; la comparación sale a los 14 días.`}</p>`)}
      ${mas("correo", "Correo de la semana", `<div>${pasos([["Abren el enlace", "week_open"], ["Contestan", "week_answer"]], "week_open")}</div>`)}${mes}</div></div>`;
}
function vOpiniones(s) {
  const f = s.dash.feedback_30d, a = s.dash.after_30d;
  const yes = pct(f.yes, f.answered), part = pct(f.partly, f.answered), no = f.answered ? 100 - yes - part : 0;
  return `<p class="frase">${f.answered ? `A ${n(yes)} de cada 100 les sirvió` : "Todavía no hay opiniones"}</p>
    <div class="duo"><div class="col">${f.answered ? burbujas([{ k: "si", n: "Sí", v: yes, t: `${yes} %` }, { k: "parte", n: "En parte", v: part, t: `${part} %` }, { k: "no", n: "No", v: no, t: `${no} %` }]) : `<div class="empty">${dibujo("hoja")}</div>`}
      <p class="muted" style="text-align:center">${n(f.answered)} opiniones en 30 días. Contesta el ${pct(f.answered, f.ready)} %.</p></div>
    <div class="col">${mas("despues", "Qué hacen después", `<div>${hbar("Escriben a un especialista", a.chat, a.with_account, `${pct(a.chat, a.with_account)} %`)}${hbar("Piden presupuesto", a.request, a.with_account, `${pct(a.request, a.with_account)} %`)}</div><p class="note">De quienes tienen cuenta, en 30 días.</p>`)}
      <button type="button" class="aviso" data-go="hoy" data-dfilter="no_sirvio"><span class="p"></span><span class="g">Ver los que no sirvieron</span>${icon("chev")}</button></div></div>`;
}
const PAISES = { IT: "Italia", ES: "España", FR: "Francia", PT: "Portugal", other: "Otros" };
const LN = { it: "Italiano", es: "Español", fr: "Francés", pt: "Portugués", en: "Inglés" };
function vPaises(s) {
  const d = s.dash, weeks = s.diagnoses.by_week_country || [], g = s.geo || {};
  const items = Object.entries(PAISES).map(([k, l]) => ({ k, n: l, v: sum(weeks.map((w) => w.by_country[k] || 0)) })).filter((x) => x.k !== "other" || x.v);
  if (!items.some((x) => x.k === pais)) pais = "IT";
  const una = items.find((x) => x.k === pais), v = weeks.map((w) => w.by_country[pais] || 0), max = Math.max(1, ...v);
  const prov = (g.clients_by_province || []).slice(0, 8), langs = Object.entries(d.languages_30d).sort((x, y) => y[1] - x[1]), ltot = sum(langs.map((x) => x[1]));
  return `<div class="duo"><div class="col">${burbujas(items, pais, "data-pais")}</div>
    <div class="col"><section class="card"><header class="card-h"><h3>${una.n}</h3><span class="muted">${n(una.v)} diagnósticos en ${weeks.length} semanas</span></header>
        <div class="dias" role="img" aria-label="Diagnósticos por semana en ${una.n}: ${v.map(n).join(", ")}">${v.map((x, i) => `<span class="dia"><span>${n(x)}</span><i style="height:${Math.round((x / max) * 80)}px"></i><span class="muted" style="font-size:12px">${fmtDay(weeks[i].week_start)}</span></span>`).join("")}</div></section>
      ${mas("provincias", "Provincias de los clientes", prov.length ? `${datos(prov.map((p) => [p.name, n(p.count)]))}<p class="note">Solo cuenta quien dio su ubicación.</p>` : `<p class="muted">Todavía no hay datos.</p>`)}
      ${mas("idiomas", "Idiomas", langs.length ? `<div>${langs.map(([k, x]) => hbar(LN[k] || esc(k), x, ltot, `${pct(x, ltot)} %`)).join("")}</div><p class="note">El país se saca del idioma del diagnóstico. 30 días.</p>` : `<p class="muted">Sin datos.</p>`)}</div></div>`;
}
function vOficios(s) {
  const top = s.diagnoses.top_categories_30d || [], h = s.dash.hours_30d, max = Math.max(1, ...h), pico = h.indexOf(Math.max(...h));
  return `<p class="frase">${top.length ? `Lo que más piden es ${esc((CAT[top[0].category] || top[0].category).toLowerCase())}` : "Sin diagnósticos en 30 días"}</p>
    <div class="duo"><div class="col">${top.length ? burbujas(top.slice(0, 6).map((c) => ({ k: c.category, n: CAT[c.category] || c.category, v: c.count, t: n(c.count) }))) : `<div class="empty">${dibujo("grifo")}</div>`}
      <p class="muted" style="text-align:center">Diagnósticos en 30 días</p></div>
    <section class="card"><header class="card-h"><h3>A qué hora</h3><span class="muted">${h[pico] ? `más a las ${pico}:00` : ""}</span></header>
      <div class="dias muchos" role="img" aria-label="${h[pico] ? `Más diagnósticos a las ${pico}:00` : "Sin diagnósticos"}">${h.map((v, i) => `<span class="dia" aria-hidden="true" title="${i}:00, ${n(v)}"><i style="height:${Math.round((v / max) * 104)}px${i === pico ? ";background:var(--deep)" : ""}"></i></span>`).join("")}</div>
      <div class="eje"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div></section></div>`;
}
function vPersonas(s) {
  const u = s.users, g = s.geo, r = g?.retention_30d || { cohort: 0, returned: 0, pct: 0 }, fu = s.dash.funnel_30d, back = fu.came_back || 0, o = g?.origin_new_30d;
  return `<div class="duo"><div class="col">${newUsersCard()}</div>
    <div class="col">${mancha(n(u.total), "cuentas en total", { n: n(u.active_7d), l: "activas 7 días" }, { n: n(u.active_30d), l: "activas 30 días" })}
      ${chart("new", "Cuentas nuevas", range)}${rangeSeg()}
      ${mas("vuelven", "¿Vuelven a usar la app?", `<p class="frase">${r.cohort ? `El ${r.pct} % volvió otro día` : "Aún no hay datos"}</p><div>${hbar("Con cuenta", r.returned, r.cohort, `${n(r.returned)} de ${n(r.cohort)}`)}${hbar("Sin cuenta", back, fu.scanned, `${n(back)} de ${n(fu.scanned)}`)}</div><p class="note">Con cuenta: entraron algún día después de registrarse. Sin cuenta: escanearon en dos días distintos o más. 30 días.</p>`)}
      ${o ? mas("codigos", "Códigos de referido", `${datos([["Con código, 30 días", n(o.with_referral)], ["Sin código", n(o.without_referral)]])}${(o.top_referrals || []).length ? `<div>${o.top_referrals.map((x) => hbar(esc(x.code), x.count, o.top_referrals[0].count, n(x.count))).join("")}</div>` : ""}`) : ""}
      ${mas("tabla", "Todos los números por día", tableCard())}</div></div>`;
}
function vClientes(s) {
  return chipsVista() + { recorrido: vRecorrido, personas: vPersonas, opiniones: vOpiniones, paises: vPaises, oficios: vOficios }[vista.clientes](s);
}

// ---------- Especialistas ----------
function vEquipo(s) {
  const sp = s.dash.specialists_now, x = s.specialists;
  return `<div class="duo"><div class="col">${mancha(n(sp.total), sp.total === 1 ? "especialista" : "especialistas", { n: n(sp.available_now), l: "disponibles" }, { n: n(x.in_review), l: "por verificar", attr: `data-ver="lista" data-esp="in_review"` })}</div>
    <div class="col"><section class="card"><header class="card-h"><h3>Perfiles por completar</h3></header>
        ${hbar("Menos de 3 fotos", sp.no_photos, sp.total, n(sp.no_photos))}${hbar("Sin verificar", sp.not_verified, sp.total, n(sp.not_verified))}${hbar("Sin zona", sp.no_zone, sp.total, n(sp.no_zone))}
        <button type="button" class="btn ghost sm" data-ver="lista" style="margin-top:20px">${icon("mail")}Enviar un aviso</button></section>
      ${mas("equipo", "Más datos", datos([["En pausa", n(sp.paused)], ["Verificados", n(x.verified)], ["Con membresía", n(x.active_membership)], ["Esperan su primer cliente", n(x.waiting_first_client)], ["Ya recibieron uno", n(x.got_first_client)]]))}</div></div>`;
}
function vTrabajos(s) {
  const m = s.marketplace, r = s.dash.response_7d;
  const media = r.avg_min == null ? "Todavía no hay respuestas medidas" : `Contestan en ${r.avg_min >= 90 ? `${Math.round(r.avg_min / 60)} horas` : `${r.avg_min} minutos`} de media`;
  return `<p class="frase">${media}</p><div class="duo"><div class="col">${mancha(n(m.conversations_30d), "chats en 30 días", { n: n(m.requests_30d), l: "solicitudes" }, { n: n(m.quotes_30d), l: "presupuestos" })}</div>
    <div class="col"><section class="card">${datos([["Solicitudes abiertas", n(m.requests_open)], ["Presupuestos aceptados", n(m.quotes_accepted_30d)], ["Sin respuesta en 24 horas", n(r.unanswered_24h)]])}</section>
      ${mas("respuesta", "Más datos", datos([["Contestan en menos de 1 hora", r.within_hour_pct == null ? "—" : `${r.within_hour_pct} %`], ["Respuestas medidas, 7 días", n(r.count)], ["Chats en total", n(m.conversations_total)]]))}</div></div>`;
}
function vZonas(s) {
  const rows = s.geo?.specialists_by_province || [];
  return `<div class="duo"><div class="col">${rows.length ? burbujas(rows.slice(0, 7).map((r) => ({ k: r.name, n: r.name, v: r.count, t: n(r.count) }))) : `<div class="empty">${dibujo("camino")}<b>Aún no hay zonas</b></div>`}<p class="muted" style="text-align:center">Especialistas por provincia</p></div>
    <div class="col"><section class="card"><header class="card-h"><h3>Ferreterías</h3></header>${datos([["En el mapa", n(s.stores.on_map)], ["Por revisar", n(s.stores.pending)]])}<p class="note" style="margin-top:12px">Las nuevas salen en el mapa cuando se aprueban.</p></section>
      ${rows.length > 7 ? mas("todas-zonas", "Todas las provincias", datos(rows.map((r) => [r.name, n(r.count)]))) : ""}</div></div>`;
}
const vEspecialistasTab = (s) => chipsVista() + { resumen: vEquipo, lista: vEspecialistas, trabajos: vTrabajos, zonas: vZonas }[vista.especialistas](s);

// ---------- Dinero e IA ----------
function vIngresos(s) {
  const rv = s.dash.revenue;
  return `<div class="duo">${mancha(eur(rv.mrr), "al mes", { n: n(rv.paid_monthly + rv.paid_yearly), l: "pagan" }, { n: n(rv.ended_30d), l: "bajas en 30 días" })}
    <section class="card">${datos([["Suscripciones mensuales", n(rv.paid_monthly)], ["Suscripciones anuales", n(rv.paid_yearly)], ["Clientes Pro", n(s.dash.funnel_30d.pro)]])}<p class="note" style="margin-top:16px">Estimado con lo que se paga por Stripe. La anual se reparte en 12 meses.</p></section></div>`;
}
function vIA(s) {
  const ai = s.ai;
  ia ||= ai.primary === "grok" ? "grok" : "gemini";
  const tanque = (k, l) => { const v = ai[`${k}_today`], cap = ai[`${k}_daily_cap`], p = pct(v, cap);
    return `<button type="button" class="tanque${p >= 80 ? " hi" : ""}" data-ia="${k}" aria-pressed="${ia === k}"><svg viewBox="0 0 200 230" preserveAspectRatio="none" style="--v:${Math.min(96, Math.max(v ? 6 : 0, p))}%" aria-hidden="true"><path d="M0 10C40-6 66 0 100 8s66 12 100-2V230H0z"/></svg><b>${p} %</b><span>${l}</span><span class="muted">${n(v)} de ${n(cap)}</span></button>`; };
  return `<p class="frase">Hoy la IA principal es ${ai.primary === "grok" ? "Grok" : "Gemini"}</p>
    <div class="duo"><div class="col"><div class="tanques">${tanque("grok", "Grok")}${tanque("gemini", "Gemini")}</div><p class="muted" style="text-align:center">Uso de hoy sobre el tope del día, con traducciones</p></div>
    ${chart(ia, ia === "grok" ? "Grok, 30 días" : "Gemini, 30 días", 30)}</div>`;
}
function vAvisosApp(s) {
  return `<div class="duo">${mancha(`${s.dash.push_pct} %`, "las tiene activas", null, { n: n(s.dash.push_users), l: "cuentas" })}
    <div class="col"><p class="frase">Los anuncios se publican desde BE HAPPY Redes</p><a class="btn" href="https://redes.be-happyapp.com/#difusion" target="_blank" rel="noopener">${icon("megaphone")}Publicar un anuncio</a></div></div>`;
}
const vDinero = (s) => chipsVista() + { ingresos: vIngresos, ia: vIA, avisos: vAvisosApp }[vista.dinero](s);

// Dibujos de las pantallas vacías.
const DIBUJO = {
  grifo: `<path class="m" d="M30 50H62V40H54V30H92V40H84V50H92C110 50 116 62 116 78H98C98 72 96 68 90 68H30Z"/><path class="a" d="M107 88C113 96 116 100 116 105A9 9 0 0 1 98 105C98 100 101 96 107 88Z"/>`,
  hoja: `<path class="m" d="M40 100C30 60 60 28 114 28 118 78 90 110 40 100Z"/><path class="l" d="M32 110C52 88 70 70 94 50"/>`,
  camino: `<path class="l" d="M34 104c40 0 4-44 44-44s8-30 34-30"/><circle class="a" cx="34" cy="104" r="9"/><path class="m" d="M112 44c-9-8-14-14-14-21a14 14 0 0 1 28 0c0 7-5 13-14 21z"/>`,
};
const dibujo = (k) => `<svg class="dibujo" viewBox="0 0 150 130" aria-hidden="true"><path class="f" d="M78 4c36-3 64 20 66 54s-24 66-66 68S6 104 6 66 42 7 78 4z"/>${DIBUJO[k]}</svg>`;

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
  return `<section class="card"><header class="card-h"><h3>Cuentas nuevas</h3><span class="muted">${items ? n(items.length) : ""}</span></header>
    ${filtro("data-ndays", [[1, "Hoy"], [7, "7 días"], [30, "30 días"]], newDays, "Periodo", "dentro")}
    ${items === null ? `<div class="skel big" style="margin-top:14px"></div>` : items.length ? `<ul class="dlist">${items.map((u) => `<li><button type="button" class="drow" data-person="${esc(u.user_id)}">
        <span class="avatar" aria-hidden="true">${initials(u.name)}</span>
        <span class="grow"><b>${esc(u.name || "(sin nombre)")}</b><span>${esc(u.email)}</span>
          <span>${esc([when(u.created_at), u.province || "sin ubicación", VIA[u.via] || u.via, u.referral && `código ${u.referral}`].filter(Boolean).join(", "))}</span>
          <span>${u.role === "especialista" ? "especialista, " : u.from_scan ? "venía de escanear, " : ""}${n(u.scans)} escaneo${u.scans === 1 ? "" : "s"}</span></span>${icon("chev")}</button></li>`).join("")}</ul>`
      : `<div class="empty">${dibujo("camino")}<b>Nadie ${newDays === 1 ? "hoy" : `en ${newDays} días`}</b><span>Prueba con un periodo más largo.</span></div>`}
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
    <div style="margin-top:22px">${datos([["Provincia", esc(d.province || "—")], ["Escaneos", n(d.diagnoses.length)], ["Días que entró", n(d.active_days)]])}</div>
    <p class="rmeta" style="margin-top:14px">${d.role === "especialista" ? "Especialista" : "Cliente"}. Cuenta creada ${when(d.created_at).toLowerCase()} ${VIA[d.via] || ""}${d.referral ? `, código de referido ${esc(d.referral)}` : ""}${d.origin ? `, llegó por ${esc([d.origin.source, d.origin.campaign, d.origin.content].filter(Boolean).join(", "))}` : ""}.</p>
    <div class="rsec"><b class="h">Sus escaneos</b>
      ${d.diagnoses.length ? `<ul class="dlist">${d.diagnoses.map((x) => `<li><button type="button" class="drow" data-diag="${esc(x.diagnosis_id)}">
        <span class="grow"><b>${esc(x.title || "(sin título)")}</b><span>${when(x.created_at)}, ${esc(CAT[x.category] || "sin oficio")}${x.claimed ? ", antes de crear cuenta" : ""}</span></span>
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
  const largo = todosDiags || !rows ? rows : rows.slice(0, 4);
  return `<section class="card" id="diag-card"><header class="card-h"><h3>Últimos diagnósticos</h3></header>
    ${filtro("data-dfilter", DFILTERS, diagFilter, "Filtrar diagnósticos", "dentro")}
    ${rows === null ? `<div class="skel big" style="margin-top:14px"></div>` : rows.length ? `<ul class="dlist">${largo.map((x) => `<li><button type="button" class="drow" data-diag="${esc(x.diagnosis_id)}">
        <span class="grow"><b>${esc(diagTitle(x))}</b>${x.failure ? `<span class="why">${esc(x.failure.cause)}</span>` : ""}<span>${when(x.created_at)}, ${esc(CAT[x.category] || "sin oficio")}, ${whoText(x)}</span></span>
        ${resultPill(x)}</button></li>`).join("")}</ul>`
      : `<div class="empty">${dibujo("hoja")}<b>Nada en este filtro</b></div>`}
    <div class="fila">${rows?.length > 4 ? `<button type="button" class="link" id="mas-diags" aria-expanded="${todosDiags}">${todosDiags ? "Ver menos" : `Ver ${rows.length - 4} más`}</button>` : ""}
      ${pend.length > 1 ? `<button type="button" class="btn ghost sm" data-reviewed="${esc(pend.map((x) => x.diagnosis_id).join(","))}">${icon("check")}Marcar los ${pend.length} como revisados</button>` : ""}</div>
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
      <p class="rmeta">${when(d.created_at)}, ${esc(LANG[d.language] || d.language || "—")}, ${esc(CAT[d.category] || "sin oficio")}, ${whoText(d)}</p>
      <div class="rq">
        ${d.has_photo ? (report.photo ? `<img class="rimg" src="${esc(report.photo)}" alt="Foto del diagnóstico">` : `<div class="rimg ph">foto…</div>`) : `<div class="rimg ph">sin foto</div>`}
        <div class="rbox"><b>Qué quería</b>${d.user_note ? `«${esc(d.user_note)}»` : `<span class="muted">No escribió nada${d.object ? `. La IA vio: ${esc(d.object)}` : ""}.</span>`}</div>
      </div>
      <div class="rsec"><b class="h">${d.failure ? "Qué falló" : "Qué respondió la IA"}</b>
        ${d.failure ? `<p><strong>${esc(d.failure.cause)}.</strong> ${esc(d.failure.why)}</p>
            <p style="margin-top:6px">La persona no recibió respuesta, pero no perdió el escaneo: se le devolvió.</p>
            <div class="fix"><b>Cómo solucionarlo</b><ol>${d.failure.fix.map((f) => `<li>${esc(f)}</li>`).join("")}</ol></div>
            ${d.reviewed ? `<p class="note" style="margin-top:12px">Ya está marcado como revisado.</p>` : `<button type="button" class="btn sm" data-reviewed="${esc(d.diagnosis_id)}" style="margin-top:12px">${icon("check")}Marcar como revisado</button>`}
            ${reviewMsg ? `<p class="error" role="alert">${esc(reviewMsg)}</p>` : ""}
            <p class="muted" style="margin-top:10px;font-size:13px">Detalle técnico: ${esc([d.error_detail, d.error].filter(Boolean).join(" · ") || "sin detalle")}</p>`
          : `<p>${esc(d.description || d.observed || "Sin respuesta todavía.")}</p>
            ${d.action_reason ? `<p class="muted" style="margin-top:4px">${esc(d.action_reason)}</p>` : ""}
            <div class="pills">${d.recommended_action ? `<span class="pill">${ACTION[d.recommended_action] || esc(d.recommended_action)}</span>` : ""}${dl ? `<span class="pill ${dt}">${dl}</span>` : ""}${d.urgent ? `<span class="pill bad">Urgente</span>` : ""}${d.is_home_problem === false ? `<span class="pill warn">No era de casa</span>` : ""}<span class="pill">${n(d.steps)} pasos, ${n(d.materials)} materiales</span></div>`}
      </div>
      ${d.owner ? `<button type="button" class="owner" data-person="${esc(d.owner.user_id)}"><span class="avatar" aria-hidden="true">${initials(d.owner.name)}</span>
        <span class="grow"><b>${esc(d.owner.name || "(sin nombre)")}</b><span>${esc(d.owner.email)} · ${esc(d.owner.province || "sin ubicación")}</span></span>${icon("chev")}</button>`
        : `<p class="note" style="margin-top:10px">Sin cuenta: solo se sabe que es un móvil anónimo.</p>`}
      <div class="rsec"><b class="h">Qué pasó después</b><div class="tl">${timeline}</div></div>
      ${(d.hints || []).length ? `<div class="fix"><b>Cómo mejorarlo</b>${d.hints.map((h) => `<p>${esc(h)}</p>`).join("")}</div>` : ""}`;
  }
  return `<div class="rback" data-close-report></div>
    <div class="rsheet" role="dialog" aria-modal="true" aria-labelledby="rep-t">
      <div class="rhead"><button type="button" class="rnd" id="rep-close" aria-label="Cerrar">${icon("x")}</button></div>
      ${body}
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
        <div class="sub">${esc((p.categories || []).map((c) => CAT[c] || c).join(", ")) || "Sin oficios"}, alta el ${esc(fmtDay(p.created_at || "0000-00-00"))}</div>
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
    ${filtro("data-esp", chips.map(([k, l]) => [k, l, count(k)]), espFilter, "Filtrar por estado")}
    <section class="card">
      ${people === null ? `<p class="muted">No se pudo cargar la lista. Pulsa actualizar para intentarlo.</p>`
        : shown.length ? shown.map(personCard).join("")
        : `<div class="empty">${dibujo("camino")}<b>Nadie en este filtro</b></div>`}
    </section>`;
}
function noticeForm(p) {
  const d = notice;
  const hist = noticeHistory[p.specialist_id] || [];
  const list = hist.length
    ? `<ul class="hist">${hist.slice(0, 5).map((x) => `<li>${esc(fmtDay(x.created_at))}, ${esc(x.subject)}${x.read_at ? ", leído" : ""}</li>`).join("")}</ul>`
    : `<p class="note">Todavía no se le ha enviado ningún aviso.</p>`;
  return `
    <form class="notice" id="notice-form" data-sid="${esc(p.specialist_id)}" novalidate>
      <div class="field"><label for="n-subject">Asunto</label><input id="n-subject" maxlength="120" value="${esc(d.subject)}" placeholder="Por ejemplo: documentación pendiente"></div>
      <div class="field"><label for="n-text">Mensaje</label><textarea id="n-text" rows="4" maxlength="2000" placeholder="Escribe el mensaje">${esc(d.text)}</textarea></div>
      <label class="check"><input type="checkbox" id="n-email" ${d.email ? "checked" : ""}> Enviar por correo</label>
      <label class="check"><input type="checkbox" id="n-push" ${d.push ? "checked" : ""}> Notificación en el móvil</label>
      ${d.msg ? `<p class="${d.err ? "error" : "note"}" role="status">${esc(d.msg)}</p>` : ""}
      <div class="fila">
        <button class="btn sm" ${d.busy ? "disabled" : ""}>${d.busy ? "Enviando…" : "Enviar aviso"}</button>
        <button type="button" class="link" id="n-cancel">Cancelar</button>
      </div>
      <div><b>Últimos avisos</b>${list}</div>
    </form>`;
}

const SECTION = { hoy: vHoy, clientes: vClientes, especialistas: vEspecialistasTab, dinero: vDinero };

function installHint() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone) return "";
  if (installEvent) return `<div class="banner"><span>Instala el panel para abrirlo como una app.</span><button class="btn sm" id="install">Instalar</button></div>`;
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
        <p class="muted">Entra con la clave de administrador, la ADMIN_TOKEN de Render.</p>
        <label class="sr" for="key">Clave de administrador</label>
        <input id="key" type="password" autocomplete="current-password" placeholder="Clave" required>
        ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
        <button class="btn block" ${loading ? "disabled" : ""}>${loading ? "Comprobando…" : "Entrar"}</button>
      </form>
      ${installHint()}
    </div>`;
}
const navBtn = (x) => {
  const count = !data?.dash ? 0 : x.k === "especialistas" ? data.specialists.in_review : x.k === "hoy" ? attentionItems(data).length : 0;
  return `<button type="button" data-go="${x.k}" aria-label="${x.label}${count ? `, ${count} por revisar` : ""}"${section === x.k ? ` aria-current="page"` : ""}>${icon(x.icon)}<span class="lb">${x.label}</span>${count ? `<span class="dot"></span>` : ""}</button>`;
};
function shell() {
  const hora = data ? new Date(data.generated_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "";
  const cuerpo = !data ? `<div class="skel redondo"></div><div class="skel big"></div>` : data.dash ? SECTION[section](data) : `<p class="muted">El servidor aún no envía los datos del panel nuevo. Vuelve a cargar en unos minutos.</p>`;
  return `
    <div class="shell">
      <nav class="nav" aria-label="Secciones">
        <div class="marca"><img src="/icons/icon-192.png" alt="">BE HAPPY</div>
        ${NAV.map(navBtn).join("")}
        <button type="button" class="fuera" id="logout">${icon("logout")}Salir</button>
      </nav>
      <div class="main">
        <header class="top"><h1 id="title">${TITLE[section]}</h1>
          <button type="button" class="rnd${loading ? " spin" : ""}" id="refresh" aria-label="Actualizar datos" title="Actualizar">${icon("refresh")}</button></header>
        <main class="content${entra ? " entra" : ""}" id="panel" tabindex="-1">
          ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}${cuerpo}
          <div class="pie">${data ? `<span>Actualizado a las ${hora}</span>` : ""}<button type="button" class="link solo-m" id="logout-m">Salir</button></div>
        </main>
      </div>
    </div>
    ${reportView()}`;
}
let fichaAntes = "";
function render() {
  if (!(token && (data || error !== "Clave incorrecta"))) { app.innerHTML = loginView(); return; }
  const f = document.activeElement, ficha = report?.id || person?.id || "";
  const foco = f && app.contains(f) ? ["id", "data-go", "data-ver", "data-pais", "data-ia", "data-range", "data-ndays", "data-dfilter", "data-esp", "data-notice"].filter((a) => f.getAttribute(a)).slice(0, 1).map((a) => `${f.closest(".nav") ? ".nav " : ""}[${a}="${CSS.escape(f.getAttribute(a))}"]`)[0] : "";
  const corridas = [...app.querySelectorAll(".tira")].map((t) => t.scrollLeft), alto = app.querySelector(".rsheet")?.scrollTop;
  app.innerHTML = shell();
  // Lo que se pierde al volver a pintar: el desplazamiento de los filtros, el de la ficha y el foco del teclado.
  if (!entra) app.querySelectorAll(".tira").forEach((t, i) => { t.scrollLeft = corridas[i] || 0; });
  for (const c of app.querySelectorAll('.tira [aria-pressed="true"]')) { const t = c.parentNode; if (c.offsetLeft + c.offsetWidth > t.scrollLeft + t.clientWidth || c.offsetLeft < t.scrollLeft) t.scrollLeft = c.offsetLeft - 24; }
  if (ficha && ficha === fichaAntes && alto) app.querySelector(".rsheet").scrollTop = alto;
  app.classList.toggle("sube", !!ficha && ficha !== fichaAntes);
  fichaAntes = ficha;
  if (foco) app.querySelector(foco)?.focus({ preventScroll: true });
  if (data) entra = false;
}
function go(k, ver) {
  const igual = k === section && (!ver || ver === vista[k]);
  if (ver) vista[k] = ver;
  if (!TITLE[k] || igual) return scrollTo({ top: 0, behavior: "smooth" });
  if (k !== section) { selected.dia = undefined; range = 7; }
  section = k; notice = null; entra = true;
  try { history.replaceState(null, "", "#" + k); } catch { /* sin historial */ }
  render();
  scrollTo({ top: 0, behavior: "instant" });
}
addEventListener("hashchange", () => {
  const before = section;
  section = fromHash();
  if (section === before) return;
  entra = true;
  render();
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

const bajar = () => document.getElementById("diag-card")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

// ---------- eventos ----------
app.addEventListener("click", async (e) => {
  if (e.target.closest("[data-close-report]")) return closeReport();
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.esp) espFilter = d.esp;
  if ((d.go || d.ver) && !d.dfilter) return go(d.go || section, d.ver);
  if (d.range) { range = Number(d.range); for (const k of ["dia", "new"]) delete selected[k]; return render(); }
  if (d.pais) { pais = d.pais; return render(); }
  if (d.ia) { ia = d.ia; return render(); }
  if (b.id === "mas-avisos") { todosAvisos = !todosAvisos; return render(); }
  if (b.id === "mas-diags") { todosDiags = !todosDiags; return render(); }
  if (b.id === "ir-diag") return bajar();
  if (d.diag) return openReport(d.diag);
  if (d.person) return openPerson(d.person);
  if (d.ndays) { newDays = Number(d.ndays); newUsers = null; loadNewUsers(); render(); return; }
  if (b.id === "rep-close") return closeReport();
  if (d.reviewed) { b.disabled = true; return markReviewed(d.reviewed.split(",")); }
  if (d.dfilter) {
    reviewMsg = "";
    todosDiags = false;
    if (d.go && d.go !== section) go(d.go);
    await loadDiagList(d.dfilter);
    // Desde un aviso, la lista queda más abajo: sin bajar hasta ella parece que el botón no hace nada.
    if (d.go) bajar();
    return;
  }
  if (d.chart) return elegirDia(d.chart, Number(d.i));
  if (d.esp) return render();
  if (d.notice) {
    const sid = d.notice;
    if (notice?.sid === sid) notice = null;
    else { notice = { sid, subject: "", text: "", email: true, push: true, busy: false, msg: "", err: false }; loadNotices(sid); }
    return render();
  }
  if (b.id === "n-cancel") { notice = null; return render(); }
  if (b.id === "refresh") return load(token);
  if (b.id === "logout" || b.id === "logout-m") { token = ""; data = null; error = ""; notice = null; save(""); return render(); }
  if (b.id === "install" && installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; render(); }
});
app.addEventListener("submit", (e) => {
  if (e.target.id === "notice-form") return sendNotice(e);
  if (e.target.id !== "login") return;
  e.preventDefault();
  const t = document.getElementById("key").value.trim();
  if (!t) return;
  load(t).then((ok) => { if (ok) { token = t; save(t); render(); } });
});
// Escribir no vuelve a pintar la pantalla: solo se actualiza lo necesario.
app.addEventListener("input", (e) => {
  const id = e.target.id;
  if (id === "n-subject" || id === "n-text") { notice = { ...notice, [id === "n-subject" ? "subject" : "text"]: e.target.value }; }
});
addEventListener("keydown", (e) => { if (e.key === "Escape" && (report || person)) closeReport(); });
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; render(); });
addEventListener("appinstalled", () => { installEvent = null; render(); });

// No se recarga mientras se escribe un aviso, para no perder lo escrito.
const escribiendo = () => !!report || !!person || !!notice?.subject || !!notice?.text || !!document.getElementById("n-subject");
setInterval(() => { if (token && !escribiendo() && document.visibilityState === "visible") load(token); }, 60_000);
document.addEventListener("visibilitychange", () => { if (token && document.visibilityState === "visible" && data && !escribiendo()) load(token); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
if (token) load(token); else render();
