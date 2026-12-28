// Cifras, tareas y textos: cifras de las páginas por país, tareas, textos y altas que llegan de cada red.
// Los datos se guardan en /api/admin/redes. Usa las piezas de app.js (esc, icon, box, token, render).
const Redes = (() => {
  const CODES = REDES_PAISES.map((p) => p.code);
  const INFO = Object.fromEntries(REDES_PAISES.map((p) => [p.code, p]));
  const RED = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", threads: "Threads", bluesky: "Bluesky", x: "X", linkedin: "LinkedIn" };
  const SIN_ENLACE = { it: true }; // Facebook limita los enlaces mensuales de la página italiana

  let state = null, rev = 0, loadError = "", loadingNow = false;
  let saving = false, dirty = false, saveError = "";
  let altas = null;
  let view = "cifras", country = "it", metric = "followers", red = "", showDone = false, textId = "app", days = 30;
  const link = {};
  let undoFn = null, toastTimer = 0, onSubmit = null;

  // ---------- utilidades ----------
  const num = (v) => (v == null ? "—" : v.toLocaleString("es-ES", { useGrouping: "always" }));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const toDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const day = (s, year) => toDate(s).toLocaleDateString("es-ES", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const flag = (c) => `<span class="flag flag-${c}" aria-hidden="true"></span>`;
  const plural = (v, one, many) => `${num(v)} ${v === 1 ? one : many}`;
  const validDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDate(s).getMonth() + 1 === +s.slice(5, 7);
  const validCount = (v) => Number.isInteger(v) && v >= 0;

  const empty = () => ({ version: 2, pages: Object.fromEntries(CODES.map((c) => [c, { note: "", history: [], tasks: [] }])), customTexts: [], edits: {}, published: {} });

  // Limpia una copia cargada. Lanza un error si no es de este panel.
  function normalize(raw) {
    if (raw?.version !== 2 || !raw.pages) throw new Error("formato");
    const s = empty();
    for (const c of CODES) {
      const p = raw.pages[c];
      if (!Array.isArray(p?.history) || !Array.isArray(p?.tasks)) throw new Error("formato");
      const byDate = {};
      for (const h of p.history) if (h && validDate(h.date) && validCount(h.followers)) byDate[h.date] = { date: h.date, followers: h.followers, views: validCount(h.views) ? h.views : null };
      s.pages[c] = {
        note: typeof p.note === "string" ? p.note.slice(0, 1000) : "",
        history: Object.keys(byDate).sort().map((d) => byDate[d]),
        tasks: p.tasks.filter((t) => typeof t?.text === "string" && t.text.trim()).map((t) => ({ id: String(t.id || uid()).slice(0, 80), text: t.text.trim().slice(0, 300), done: t.done === true })),
      };
    }
    for (const t of Array.isArray(raw.customTexts) ? raw.customTexts : []) {
      if (typeof t?.title === "string" && t.title && typeof t.text === "string" && t.text && CODES.includes(t.code)) s.customTexts.push({ id: String(t.id || uid()).slice(0, 80), code: t.code, title: t.title.slice(0, 80), text: t.text.slice(0, 5000) });
    }
    for (const [k, v] of Object.entries(raw.edits || {})) if (typeof v === "string" && v) s.edits[k] = v.slice(0, 5000);
    for (const [k, v] of Object.entries(raw.published || {})) if (validDate(v)) s.published[k] = v;
    return s;
  }

  // ---------- servidor ----------
  const unsaved = () => saving || dirty || !!saveError;
  async function load() {
    if (!token || loadingNow || unsaved()) return;
    loadingNow = true;
    try {
      const r = await fetch("/api/admin/redes", { headers: { "X-Admin-Token": token }, cache: "no-store" });
      if (r.status === 404) throw new Error("El servidor todavía no tiene esta sección. Vuelve a probar en unos minutos.");
      if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
      const j = await r.json();
      if (!unsaved()) { rev = j.rev; state = j.state || empty(); loadError = ""; }
    } catch (e) {
      loadError = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message;
    } finally { loadingNow = false; }
    await loadAltas();
    paint();
  }
  async function loadAltas() {
    const asked = days;
    try {
      const r = await fetch(`/api/admin/altas-origen?days=${asked}`, { headers: { "X-Admin-Token": token }, cache: "no-store" });
      if (r.ok && asked === days) altas = await r.json();
    } catch { /* el resto de la sección funciona igual */ }
  }
  async function save() {
    dirty = true;
    if (saving) return; // al terminar el guardado en curso se manda lo último
    saving = true; saveError = "";
    try {
      while (dirty) {
        dirty = false;
        const r = await fetch("/api/admin/redes", { method: "PUT", headers: { "X-Admin-Token": token, "Content-Type": "application/json" }, body: JSON.stringify({ rev, state }) });
        if (r.status === 409) {
          saving = false; dirty = false;
          await load();
          toast("Otro dispositivo había guardado cambios. Ya los ves aquí: repite el tuyo.");
          return;
        }
        if (!r.ok) throw new Error(`el servidor respondió ${r.status}`);
        rev = (await r.json()).rev;
      }
    } catch (e) {
      saveError = e.message === "Failed to fetch" ? "no hay conexión" : e.message;
    } finally { saving = false; }
    paint();
  }
  function change(fn, message) {
    const before = JSON.stringify(state);
    fn(); paint(); save();
    if (message) toast(message, () => { state = JSON.parse(before); paint(); save(); });
  }

  // ---------- consultas ----------
  const page = (c) => state.pages[c];
  const last = (c) => page(c).history.at(-1) || null;
  const lastViews = (c) => page(c).history.filter((h) => h.views != null).at(-1) || null;
  const pending = (c) => page(c).tasks.filter((t) => !t.done);
  const chipsPais = (cuenta) => filtro("data-r-country", CODES.map((c) => [c, flag(c) + esc(INFO[c].country), cuenta?.(c)]), country, "País");
  const socialRows = () => (altas?.filas || []).filter((f) => RED[f.source]);
  const rowTotal = (f) => f.clientes + f.especialistas;

  // ---------- cifras ----------
  function cambio(history, key) {
    const pts = history.filter((h) => h[key] != null);
    if (pts.length < 2) return pts.length ? `Dato del ${day(pts[0].date)}` : "Sin datos todavía";
    const [a, b] = pts.slice(-2), d = b[key] - a[key];
    return d === 0 ? `Igual que el ${day(a.date)}` : `<span class="dl ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : "−"}${num(Math.abs(d))}</span> desde el ${day(a.date)}`;
  }
  function lineChart(c) {
    const pts = page(c).history.filter((h) => h[metric] != null);
    if (pts.length < 2) return `<p class="muted r-gap">${pts.length ? "La curva aparece con la segunda medición." : "Apunta las cifras para empezar."}</p>`;
    const W = 320, H = 128, L = 6, R = 8, T = 14, B = 24;
    const t0 = +toDate(pts[0].date), t1 = +toDate(pts.at(-1).date), max = Math.max(...pts.map((p) => p[metric])) || 1;
    const xy = pts.map((p) => [L + ((toDate(p.date) - t0) / (t1 - t0)) * (W - L - R), T + (1 - p[metric] / max) * (H - T - B)]);
    const curva = xy.map(([x, y], i) => { if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`; const [a, b] = xy[i - 1], m = ((a + x) / 2).toFixed(1); return `C${m} ${b.toFixed(1)} ${m} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`; }).join("");
    const label = `${metric === "followers" ? "Seguidores" : "Vistas en 28 días"} de ${INFO[c].country}: de ${num(pts[0][metric])} a ${num(pts.at(-1)[metric])}`;
    return `<div class="r-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
      <path class="ar" d="${curva}V${H - B}H${L}Z"/><path class="ln" d="${curva}"/>
      <line class="cr" y1="${T}" y2="${H - B}" visibility="hidden"/>
      ${xy.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === xy.length - 1 ? 5 : 0}" data-tip="${esc(`${day(pts[i].date)}: ${num(pts[i][metric])}`)}"/>`).join("")}
      <text x="${L}" y="${H - 5}">${day(pts[0].date)}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${day(pts.at(-1).date)}</text>
    </svg><div class="r-tip" hidden></div></div>`;
  }
  function historyTable(c) {
    const h = page(c).history.slice().reverse();
    if (!h.length) return "";
    return mas("historial", `Historial (${h.length})`, `<div class="tablewrap"><table>
      <thead><tr><th scope="col">Fecha</th><th scope="col">Seguidores</th><th scope="col">Vistas</th><th><span class="sr">Acciones</span></th></tr></thead>
      <tbody>${h.map((r) => `<tr><td>${day(r.date, true)}</td><td>${num(r.followers)}</td><td>${num(r.views)}</td><td>
        <button type="button" class="link" data-r="measure" data-c="${c}" data-date="${r.date}" aria-label="Editar la medición del ${day(r.date, true)}">Editar</button>
        <button type="button" class="link r-bad" data-r="del-measure" data-c="${c}" data-date="${r.date}" aria-label="Borrar la medición del ${day(r.date, true)}">Borrar</button></td></tr>`).join("")}</tbody></table></div>`);
  }
  const chipsCifras = () => filtro("data-r-metric", [["followers", "Seguidores"], ["views", "Vistas"], ["altas", "Altas"]], metric, "Qué cifra");
  // Cuentas creadas por quien llega desde un enlace de las redes.
  function vAltas() {
    const periodo = filtro("data-r-days", [[7, "7 días"], [30, "30 días"], [90, "90 días"]], days, "Periodo");
    if (!altas) return `<div class="skel redondo"></div>`;
    const rows = socialRows(), suma = (l) => l.reduce((a, f) => a + rowTotal(f), 0), total = suma(rows);
    const nets = Object.keys(RED).map((s) => ({ k: s, n: RED[s], v: suma(rows.filter((f) => f.source === s)) })).filter((x) => x.v).sort((a, b) => b.v - a.v);
    if (!nets.some((x) => x.k === red)) red = nets[0]?.k || "";
    const mias = rows.filter((f) => f.source === red), sinPais = suma(mias.filter((f) => !CODES.includes(f.country)));
    const texts = altas.textos || [];
    const title = (t) => REDES_TEXTOS.find((x) => x.id === t.content)?.title || state.customTexts.find((x) => x.id === t.content)?.title || t.content;
    return `<p class="frase">${total ? `${plural(total, "cuenta nueva ha llegado", "cuentas nuevas han llegado")} de las redes` : "Aún no ha llegado ninguna cuenta de las redes"}</p>
      <div class="duo"><div class="col">${nets.length ? burbujas(nets.map((x) => ({ ...x, t: num(x.v) })), red, "data-r-red") : `<div class="empty">${dibujo("jardin")}</div>`}${periodo}</div>
      <div class="col">${red ? `<section class="card"><header class="card-h"><h3>${RED[red]}</h3></header>${datos([...CODES.map((c) => [INFO[c].country, num(suma(mias.filter((f) => f.country === c)))]), sinPais && ["Sin país", num(sinPais)]])}</section>` : ""}
        ${texts.length ? mas("textos-altas", "Textos que más cuentas traen", `<div>${texts.slice(0, 5).map((t) => `<div class="hb"><span class="hb-l">${esc(title(t))}${t.country && INFO[t.country] ? `, ${esc(INFO[t.country].country)}` : ""}</span><b>${num(t.altas)}</b><div class="track"><i style="width:${Math.max(3, (100 * t.altas) / texts[0].altas)}%"></i></div></div>`).join("")}</div>`) : ""}
        <p class="note">De ${plural(altas.total, "cuenta", "cuentas")} en total, ${num(altas.con_origen)} con origen conocido. Se cuenta a quien llega por un enlace medible y crea la cuenta desde la web.</p></div></div>`;
  }
  function vCifras() {
    if (metric === "altas") return chipsCifras() + vAltas();
    const dato = (c) => (metric === "followers" ? last(c)?.followers : lastViews(c)?.views);
    const nothing = CODES.every((c) => !page(c).history.length && !page(c).tasks.length), con = CODES.filter((c) => dato(c) != null), total = con.reduce((a, c) => a + dato(c), 0);
    const c = country, i = INFO[c], p = page(c);
    return `${chipsCifras()}${nothing ? `<div class="banner"><span>Todavía no hay cifras. Si ya usabas el panel de redes, carga tu copia.</span><button type="button" class="btn sm" data-r="import">Cargar copia</button></div>` : ""}
      ${con.length ? `<p class="frase">${metric === "followers" ? `${plural(total, "seguidor", "seguidores")} en total` : `${plural(total, "vista", "vistas")} en 28 días`}</p>` : ""}
      <div class="duo"><div class="col">${burbujas(CODES.map((x) => ({ k: x, n: INFO[x].country, v: dato(x) || 0, t: num(dato(x)) })), c, "data-r-country")}</div>
      <div class="col"><article class="card"><header class="card-h"><h3>${esc(i.country)}</h3><span class="muted">${cambio(p.history, metric)}</span></header>${lineChart(c)}</article>
        <button type="button" class="btn" data-r="measure" data-c="${c}">Apuntar cifras</button>
        ${historyTable(c)}
        ${mas("pagina", "Página y nota", `<p><b>${esc(i.name)}</b><br><span class="muted">${esc(i.handle || "Sin usuario de página")}</span></p><p class="r-note">${p.note ? esc(p.note) : `<span class="muted">Sin nota.</span>`}</p>
          <div class="r-acts">${i.url ? `<a class="btn ghost sm" href="${esc(i.url)}" target="_blank" rel="noopener">Facebook</a>` : ""}<a class="btn ghost sm" href="${esc(i.site)}" target="_blank" rel="noopener">Web</a><button type="button" class="link" data-r="note" data-c="${c}">Editar nota</button></div>`)}</div></div>
      <div class="pie"><button type="button" class="link" data-r="export">Guardar copia</button><button type="button" class="link" data-r="import">Cargar copia</button></div>`;
  }

  // ---------- tareas ----------
  function vTareas() {
    const c = country, all = page(c).tasks, todo = pending(c), done = all.filter((t) => t.done), list = showDone ? [...todo, ...done] : todo;
    const LARGO = 516, hecho = all.length ? done.length / all.length : 0;
    return `${chipsPais((x) => pending(x).length)}
      <div class="duo"><div class="progreso" role="img" aria-label="${done.length} de ${all.length} tareas hechas"><svg viewBox="0 0 210 210" aria-hidden="true"><path stroke="var(--soft)" d="M105 24c50-2 82 34 81 82s-36 82-84 80-80-36-78-84 34-76 81-78z"/>${hecho ? `<path class="v" pathLength="${LARGO}" stroke-dasharray="${LARGO}" stroke-dashoffset="${LARGO * (1 - hecho)}" d="M105 24c50-2 82 34 81 82s-36 82-84 80-80-36-78-84 34-76 81-78z"/>` : ""}</svg>
        <b>${todo.length}</b><span>${todo.length === 1 ? "pendiente" : "pendientes"}</span></div>
      <div class="col"><form class="r-add" data-r-form="task" data-c="${c}"><input class="in" name="text" id="r-new-${c}" maxlength="300" required autocomplete="off" placeholder="Nueva tarea" aria-label="Nueva tarea para ${esc(INFO[c].country)}"><button class="rnd" aria-label="Añadir">${icon("plus")}</button></form>
        ${list.length ? `<ul class="r-tasks">${list.map((t) => `<li class="${t.done ? "done" : ""}"><label><input type="checkbox" data-r-task="${esc(t.id)}" data-c="${c}"${t.done ? " checked" : ""}><span>${esc(t.text)}</span></label>
            <button type="button" class="rnd" data-r="edit-task" data-c="${c}" data-id="${esc(t.id)}" aria-label="Editar o borrar: ${esc(t.text)}">${icon("pen")}</button></li>`).join("")}</ul>` : ""}
        ${done.length ? `<button type="button" class="link" data-r="done" aria-expanded="${showDone}" style="justify-self:center">${showDone ? "Ocultar las hechas" : done.length === 1 ? "Ver la hecha" : `Ver las ${done.length} hechas`}</button>` : ""}</div></div>`;
  }

  // ---------- textos ----------
  const textCountry = () => country;
  const library = (c) => [
    ...REDES_TEXTOS.map((t) => ({ id: t.id, title: t.title, use: t.use, original: t.text[c], image: t.image[c] })),
    ...state.customTexts.filter((t) => t.code === c).map((t) => ({ id: t.id, title: t.title, use: "pagina", original: t.text, custom: true })),
  ];
  function currentText() {
    const code = textCountry(), list = library(code);
    const t = list.find((x) => x.id === textId) || list[0];
    const key = `${code}:${t.id}`, edited = !t.custom && state.edits[key] != null;
    const raw = edited ? state.edits[key] : t.original;
    const hasLink = raw.includes("{enlace}"), canDrop = hasLink && t.use === "pagina" && !t.custom;
    return { ...t, code, key, edited, raw, canDrop, withLink: hasLink && (!canDrop || (link[code] ?? !SIN_ENLACE[code])) };
  }
  const tracked = (t) => `${INFO[t.code].site}?utm_source=facebook&utm_medium=${t.use === "grupo" ? "grupo" : "post"}&utm_campaign=panel-${t.code}&utm_content=${encodeURIComponent(t.id)}`;
  const finalText = (t) => (t.withLink ? t.raw.replaceAll("{enlace}", tracked(t)) : t.raw.split("\n").filter((l) => !l.includes("{enlace}")).join("\n").replace(/\n{3,}/g, "\n\n").trim());
  function vTextos() {
    const t = currentText(), i = INFO[t.code], ya = state.published[t.key];
    return `${chipsPais()}<div class="duo"><div class="col"><ul class="r-list">${library(t.code).map((x) => { const d = state.published[`${t.code}:${x.id}`]; return `<li><button type="button" data-r-text="${esc(x.id)}" aria-pressed="${x.id === t.id}">${esc(x.title)}${d ? `<small>Publicado el ${day(d)}</small>` : ""}</button></li>`; }).join("")}</ul>
        <div><button type="button" class="link" data-r="new-text">${icon("plus")}Escribir uno nuevo</button></div></div>
      <div class="col"><section class="card col" id="r-preview"><header><h2 class="h3">${esc(t.title)}</h2>
        <p class="muted">${ya ? `Publicado el ${day(ya)}. ` : ""}${t.use === "grupo" ? "Para grupos de Facebook. Lee antes las normas de cada grupo." : `Para la página ${esc(i.name)}.`}</p></header>
        <div class="r-final" lang="${t.code}">${esc(finalText(t))}</div>
        ${t.canDrop ? `<div><label class="check"><input type="checkbox" id="r-link"${t.withLink ? " checked" : ""}> Incluir el enlace</label>${SIN_ENLACE[t.code] ? `<p class="note">Facebook limita a 8 al mes los enlaces de la página italiana.</p>` : ""}</div>` : ""}
        ${t.image ? `<p class="note">Imagen: be-happy-posts/${esc(t.image)}</p>` : ""}</section>
        <div class="p-acc"><button type="button" class="rnd" data-r="published" aria-pressed="${!!ya}" aria-label="${ya ? "Quitar «publicado»" : "Marcar como publicado"}" title="${ya ? "Quitar «publicado»" : "Marcar como publicado"}">${icon("check")}</button>
          <button type="button" class="btn" data-r="copy">Copiar texto</button>
          <button type="button" class="rnd" data-r="edit-text" aria-label="Editar texto" title="Editar texto">${icon("pen")}</button></div>
        <div class="p-pie">${t.use === "pagina" ? `<a class="link" target="_blank" rel="noopener" href="https://business.facebook.com/latest/composer/?asset_id=${esc(i.businessId)}">Abrir en Meta</a>` : ""}
          ${t.edited ? `<button type="button" class="link" data-r="restore-text">Volver al original</button>` : ""}${t.custom ? `<button type="button" class="link r-bad" data-r="del-text">Borrar texto</button>` : ""}</div></div></div>`;
  }

  // ---------- pintado ----------
  function body() {
    if (!state) return loadError ? `<div class="banner"><span>${esc(loadError)}</span><button type="button" class="btn sm" data-r="retry">Reintentar</button></div>` : `<div class="skel redondo"></div>`;
    return `${saveError ? `<div class="banner" role="alert"><span class="error">El último cambio no se ha guardado: ${esc(saveError)}.</span><button type="button" class="btn sm" data-r="save">Reintentar</button></div>` : ""}
      ${{ cifras: vCifras, tareas: vTareas, textos: vTextos }[view]()}`;
  }
  function paint() {
    const host = document.getElementById("redes-host");
    if (!host) return;
    const f = document.activeElement;
    let sel = "";
    if (f && host.contains(f)) { // conserva el foco del teclado al repintar
      for (const a of ["id", "data-r-task", "data-r-text", "data-r-country", "data-r-metric", "data-r-days", "data-r-red"]) if (f.getAttribute(a)) { sel = `[${a}="${CSS.escape(f.getAttribute(a))}"]`; break; }
      if (!sel && f.dataset.r) sel = `[data-r="${f.dataset.r}"]${f.dataset.c ? `[data-c="${f.dataset.c}"]` : ""}`;
    }
    const drafts = [...host.querySelectorAll(".r-add input")].filter((i) => i.value).map((i) => [i.id, i.value]);
    host.classList.remove("entra");
    const corridas = [...host.querySelectorAll(".tira, .r-list")].map((t) => t.scrollLeft);
    host.innerHTML = body();
    host.querySelectorAll(".tira, .r-list").forEach((t, i) => { t.scrollLeft = corridas[i] || 0; });
    centrar(host);
    for (const [id, v] of drafts) { const i = document.getElementById(id); if (i) i.value = v; }
    if (sel) host.querySelector(sel)?.focus({ preventScroll: true });
  }

  // ---------- ventanas y avisos (fuera de #app, para que el repintado no las cierre) ----------
  const dialog = document.createElement("dialog");
  dialog.className = "r-dialog"; dialog.setAttribute("aria-labelledby", "r-dt");
  const toastEl = document.createElement("div");
  toastEl.className = "r-toast"; toastEl.setAttribute("role", "status"); toastEl.hidden = true;
  const file = document.createElement("input");
  file.type = "file"; file.accept = "application/json,.json"; file.hidden = true;
  document.body.append(dialog, toastEl, file);

  function toast(message, undo) {
    clearTimeout(toastTimer);
    undoFn = undo || null;
    toastEl.innerHTML = `<span>${esc(message)}</span>${undo ? `<button type="button" data-r="undo">Deshacer</button>` : ""}`;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.hidden = true; undoFn = null; }, undo ? 8000 : 5000);
  }
  function ask(title, fields, submit, extra = "") {
    onSubmit = submit;
    dialog.innerHTML = `<form class="form" data-r-form="dialog"><h2 id="r-dt">${esc(title)}</h2>${fields}<div class="r-acts"><button class="btn">Guardar</button><button type="button" class="link" data-r="close">Cancelar</button>${extra}</div></form>`;
    dialog.showModal();
  }
  function measure({ c, date }) {
    const row = date ? page(c).history.find((h) => h.date === date) : null;
    ask(`${row ? "Editar" : "Apuntar"} cifras de ${INFO[c].country}`,
      `<label class="field">Fecha<input type="date" name="date" required max="${today()}" value="${row ? row.date : today()}"></label>
       <label class="field">Seguidores<input type="number" name="followers" inputmode="numeric" min="0" step="1" required value="${row ? row.followers : ""}"></label>
       <label class="field">Vistas en 28 días<input type="number" name="views" inputmode="numeric" min="0" step="1" value="${row?.views ?? ""}"><span class="opt">Déjalo vacío si no tienes el dato.</span></label>`,
      (f) => {
        const entry = { date: f.date.value, followers: +f.followers.value, views: f.views.value === "" ? null : +f.views.value };
        change(() => { page(c).history = page(c).history.filter((h) => h.date !== entry.date && h.date !== date).concat(entry).sort((a, b) => (a.date < b.date ? -1 : 1)); }, `Cifras de ${INFO[c].country} guardadas`);
      });
  }
  async function copyText() {
    const text = finalText(currentText());
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch { ok = false; }
    toast(ok ? "Texto copiado" : "No se ha podido copiar. Selecciona el texto y cópialo a mano.");
  }
  function exportCopy() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }));
    a.download = `panel-redes-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("Copia guardada en tus descargas");
  }

  const ACTIONS = {
    undo() { const f = undoFn; toastEl.hidden = true; undoFn = null; f?.(); },
    close() { dialog.close(); },
    retry() { loadError = ""; paint(); load(); },
    save() { save(); },
    export: exportCopy,
    import() { file.click(); },
    measure,
    "del-measure"({ c, date }) { change(() => { page(c).history = page(c).history.filter((h) => h.date !== date); }, "Medición borrada"); },
    note({ c }) { ask(`Nota de ${INFO[c].country}`, `<label class="field">Nota<textarea name="note" rows="6" maxlength="1000">${esc(page(c).note)}</textarea></label>`, (f) => change(() => { page(c).note = f.note.value.trim(); }, "Nota guardada")); },
    "edit-task"({ c, id }) {
      const t = page(c).tasks.find((x) => x.id === id);
      ask("Editar tarea", `<label class="field">Tarea<textarea name="text" rows="3" maxlength="300" required>${esc(t.text)}</textarea></label>`, (f) => {
        const v = f.text.value.trim();
        if (v) change(() => { page(c).tasks.find((x) => x.id === id).text = v; }, "Tarea guardada");
      }, `<button type="button" class="link r-bad" data-r="del-task" data-c="${c}" data-id="${esc(id)}">Borrar</button>`);
    },
    "del-task"({ c, id }) { dialog.close(); change(() => { page(c).tasks = page(c).tasks.filter((x) => x.id !== id); }, "Tarea borrada"); },
    done() { showDone = !showDone; paint(); },
    copy: copyText,
    published() {
      const { key } = currentText(), was = state.published[key];
      change(() => { if (was) delete state.published[key]; else state.published[key] = today(); }, was ? "Marca de publicado quitada" : "Marcado como publicado hoy");
    },
    "new-text"() {
      const code = textCountry();
      ask(`Nuevo texto para ${INFO[code].country}`, `<label class="field">Título<input name="title" maxlength="80" required></label>
        <label class="field">Texto<textarea name="text" rows="9" maxlength="5000" required></textarea><span class="opt">Escribe {enlace} donde quieras el enlace del país.</span></label>`, (f) => {
        const title = f.title.value.trim(), text = f.text.value.trim();
        if (!title || !text) return;
        textId = `propio-${uid()}`;
        const id = textId;
        change(() => state.customTexts.push({ id, code, title, text }), "Texto guardado");
      });
    },
    "edit-text"() {
      const t = currentText();
      ask(`Editar «${t.title}»`, `<label class="field">Texto<textarea name="text" rows="12" maxlength="5000" required lang="${t.code}">${esc(t.raw)}</textarea><span class="opt">{enlace} se cambia solo por el enlace del país.</span></label>`, (f) => {
        const v = f.text.value.trim();
        if (!v) return;
        change(() => {
          if (t.custom) state.customTexts.find((x) => x.id === t.id).text = v;
          else if (v === t.original) delete state.edits[t.key];
          else state.edits[t.key] = v;
        }, "Texto guardado");
      });
    },
    "restore-text"() { const { key } = currentText(); change(() => { delete state.edits[key]; }, "Texto original recuperado"); },
    "del-text"() { const { id, key } = currentText(); change(() => { state.customTexts = state.customTexts.filter((x) => x.id !== id); delete state.published[key]; }, "Texto borrado"); },
  };

  // ---------- eventos ----------
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.r) return void ACTIONS[d.r](d);
    if (d.rCountry) country = d.rCountry;
    else if (d.rMetric) metric = d.rMetric;
    else if (d.rRed) red = d.rRed;
    else if (d.rText) textId = d.rText;
    else if (d.rDays) { days = Number(d.rDays); altas = null; loadAltas().then(paint); }
    else return;
    paint();
  });
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset?.rTask) change(() => { page(el.dataset.c).tasks.find((t) => t.id === el.dataset.rTask).done = el.checked; }, el.checked ? "Tarea hecha" : "Tarea pendiente otra vez");
    else if (el.id === "r-link") { link[textCountry()] = el.checked; paint(); }
  });
  file.addEventListener("change", async () => {
    const f = file.files[0];
    if (!f) return;
    try { const next = normalize(JSON.parse(await f.text())); change(() => { state = next; }, "Copia cargada"); }
    catch { toast("Ese archivo no es una copia de este panel. No se ha cambiado nada."); }
    file.value = "";
  });
  document.addEventListener("submit", (e) => {
    const kind = e.target.dataset.rForm;
    if (!kind) return;
    e.preventDefault();
    if (kind === "dialog") { dialog.close(); onSubmit(e.target.elements); return; }
    const c = e.target.dataset.c, input = e.target.elements.text, v = input.value.trim();
    if (!v) return;
    input.value = "";
    change(() => page(c).tasks.push({ id: uid(), text: v, done: false }));
    document.getElementById(`r-new-${c}`)?.focus();
  });
  document.addEventListener("pointermove", (e) => {
    const host = e.target.closest?.(".r-chart");
    for (const t of document.querySelectorAll(".r-tip:not([hidden])")) if (t.parentNode !== host) { t.hidden = true; t.parentNode.querySelector(".cr").setAttribute("visibility", "hidden"); }
    if (!host) return;
    const r = host.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 320;
    const best = [...host.querySelectorAll("circle")].reduce((a, c) => (Math.abs(c.getAttribute("cx") - x) < Math.abs(a.getAttribute("cx") - x) ? c : a));
    const cx = best.getAttribute("cx"), cr = host.querySelector(".cr"), tip = host.querySelector(".r-tip");
    cr.setAttribute("x1", cx); cr.setAttribute("x2", cx); cr.setAttribute("visibility", "visible");
    tip.textContent = best.dataset.tip; tip.hidden = false;
    tip.style.left = `${Math.min(Math.max((cx / 320) * r.width, tip.offsetWidth / 2), r.width - tip.offsetWidth / 2)}px`;
  });
  addEventListener("beforeunload", (e) => { if (unsaved()) e.preventDefault(); });

  return {
    load, toast,
    show(v) { view = v; },
    html: () => `<div id="redes-host" class="r-host">${body()}</div>`,
    busy: () => dialog.open || unsaved() || !!document.activeElement?.closest?.(".r-add") || [...document.querySelectorAll(".r-add input")].some((i) => i.value),
    reset() { state = null; altas = null; rev = 0; saveError = ""; dirty = false; toastEl.hidden = true; },
  };
})();
