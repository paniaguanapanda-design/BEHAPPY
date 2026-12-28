// Difusión → Redes: cifras de las páginas por país, tareas, textos y altas que llegan de cada red.
// Los datos se guardan en /api/admin/redes. Usa las piezas de app.js (esc, icon, box, token, render).
const Redes = (() => {
  const CODES = REDES_PAISES.map((p) => p.code);
  const INFO = Object.fromEntries(REDES_PAISES.map((p) => [p.code, p]));
  const VIEWS = [["cifras", "Cifras"], ["tareas", "Tareas"], ["textos", "Textos"]];
  const RED = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", threads: "Threads", bluesky: "Bluesky", x: "X", linkedin: "LinkedIn" };
  const SIN_ENLACE = { it: true }; // Facebook limita los enlaces mensuales de la página italiana

  let state = null, rev = 0, loadError = "", loadingNow = false;
  let saving = false, dirty = false, saveError = "";
  let altas = null;
  let view = "cifras", country = "all", metric = "followers", showDone = false, textId = "app", days = 30;
  const link = {}, openHist = {};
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
  const shown = () => (country === "all" ? CODES : [country]);
  const socialRows = () => (altas?.filas || []).filter((f) => RED[f.source]);
  const rowTotal = (f) => f.clientes + f.especialistas;

  // ---------- cifras ----------
  function deltaTxt(history, key) {
    const pts = history.filter((h) => h[key] != null);
    if (pts.length < 2) return "";
    const [a, b] = pts.slice(-2), d = b[key] - a[key];
    return `<small class="dl ${d > 0 ? "up" : d < 0 ? "down" : "flat"}">${d === 0 ? "igual que el" : `${d > 0 ? "+" : "−"}${num(Math.abs(d))} desde el`} ${day(a.date)}</small>`;
  }
  function lineChart(c) {
    const pts = page(c).history.filter((h) => h[metric] != null);
    if (pts.length < 2) return `<p class="muted r-gap">${pts.length ? "La gráfica aparece con la segunda medición." : metric === "views" ? "Sin datos de vistas todavía." : "Sin mediciones todavía."}</p>`;
    const W = 320, H = 116, L = 8, R = 56, T = 14, B = 22;
    const t0 = +toDate(pts[0].date), t1 = +toDate(pts.at(-1).date), max = Math.max(...pts.map((p) => p[metric])) || 1;
    const xy = pts.map((p) => [L + ((toDate(p.date) - t0) / (t1 - t0)) * (W - L - R), T + (1 - p[metric] / max) * (H - T - B)]);
    const [ex, ey] = xy.at(-1);
    const label = `${metric === "followers" ? "Seguidores" : "Vistas en 28 días"} de ${INFO[c].country}: de ${num(pts[0][metric])} a ${num(pts.at(-1)[metric])}`;
    return `<div class="r-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
      <line class="ax" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>
      <path class="ln" d="${xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("")}"/>
      <line class="cr" y1="${T}" y2="${H - B}" visibility="hidden"/>
      ${xy.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === xy.length - 1 || pts.length <= 12 ? 4 : 0}" data-tip="${esc(`${day(pts[i].date)}: ${num(pts[i][metric])}`)}"/>`).join("")}
      <text class="en" x="${ex + 9}" y="${ey + 4}">${num(pts.at(-1)[metric])}</text>
      <text x="${L}" y="${H - 6}">${day(pts[0].date)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${day(pts.at(-1).date)}</text>
    </svg><div class="r-tip" hidden></div></div>`;
  }
  function historyTable(c) {
    const h = page(c).history.slice().reverse();
    if (!h.length) return "";
    return `<details data-r-hist="${c}"${openHist[c] ? " open" : ""}><summary>Historial (${h.length})</summary><div class="tablewrap"><table>
      <thead><tr><th scope="col">Fecha</th><th scope="col">Seguidores</th><th scope="col">Vistas</th><th><span class="sr">Acciones</span></th></tr></thead>
      <tbody>${h.map((r) => `<tr><td>${day(r.date, true)}</td><td>${num(r.followers)}</td><td>${num(r.views)}</td><td>
        <button type="button" class="link" data-r="measure" data-c="${c}" data-date="${r.date}" aria-label="Editar la medición del ${day(r.date, true)}">Editar</button>
        <button type="button" class="link r-bad" data-r="del-measure" data-c="${c}" data-date="${r.date}" aria-label="Borrar la medición del ${day(r.date, true)}">Borrar</button></td></tr>`).join("")}</tbody></table></div></details>`;
  }
  function altasCard() {
    if (!altas) return "";
    const rows = socialRows().filter((f) => country === "all" || f.country === country);
    const nets = Object.keys(RED).filter((s) => rows.some((f) => f.source === s));
    const cols = country === "all" ? [...CODES, null] : [country];
    const cell = (s, c) => rows.filter((f) => f.source === s && f.country === c).reduce((a, f) => a + rowTotal(f), 0);
    const total = (s) => cols.reduce((a, c) => a + cell(s, c), 0);
    const texts = (altas.textos || []).filter((t) => country === "all" || t.country === country);
    const title = (t) => REDES_TEXTOS.find((x) => x.id === t.content)?.title || state.customTexts.find((x) => x.id === t.content)?.title || t.content;
    return `<section class="card dc"><header class="card-h"><h3>Altas que llegan de las redes</h3>
      <div class="seg" role="group" aria-label="Periodo">${[7, 30, 90].map((d) => `<button type="button" data-r-days="${d}" aria-pressed="${days === d}">${d} días</button>`).join("")}</div></header>
      ${nets.length ? `<div class="tablewrap flat"><table><thead><tr><th scope="col">Red</th>${cols.map((c) => `<th scope="col">${c ? flag(c) + esc(INFO[c].country) : "Sin país"}</th>`).join("")}${cols.length > 1 ? `<th scope="col">Total</th>` : ""}</tr></thead>
        <tbody>${nets.sort((a, b) => total(b) - total(a)).map((s) => `<tr><td>${RED[s]}</td>${cols.map((c) => `<td>${num(cell(s, c))}</td>`).join("")}${cols.length > 1 ? `<td><b>${num(total(s))}</b></td>` : ""}</tr>`).join("")}</tbody></table></div>`
        : `<p class="muted">Ninguna alta con origen en redes en este periodo.</p>`}
      ${texts.length ? `<p class="sub-h">Textos que más altas traen</p>${texts.slice(0, 5).map((t) => `<div class="hb"><span class="hb-l">${t.country ? flag(t.country) : ""}${esc(title(t))}</span><div class="track"><i style="width:${Math.max(3, (100 * t.altas) / texts[0].altas)}%"></i></div><b>${num(t.altas)}</b></div>`).join("")}` : ""}
      <p class="note r-gap">De ${plural(altas.total, "alta", "altas")} en total, ${num(altas.con_origen)} con origen conocido. Se cuenta a quien llega por un enlace medible y crea la cuenta desde la web.</p></section>`;
  }
  function vCifras() {
    const codes = shown();
    const followers = codes.reduce((a, c) => a + (last(c)?.followers || 0), 0);
    const withViews = codes.filter(lastViews);
    const views = withViews.reduce((a, c) => a + lastViews(c).views, 0);
    const social = socialRows().filter((f) => country === "all" || f.country === country).reduce((a, f) => a + rowTotal(f), 0);
    const nothing = CODES.every((c) => !page(c).history.length && !page(c).tasks.length);
    return `${nothing ? `<div class="banner"><span>Todavía no hay cifras. Si ya usabas el panel de redes, carga tu copia para traerlo todo.</span><button type="button" class="btn sm" data-r="import">Cargar copia</button></div>` : ""}
      <div class="r-stats">${box(codes.some(last) ? num(followers) : "—", "seguidores")}
        ${box(withViews.length ? num(views) : "—", `vistas en 28 días${withViews.length && withViews.length < codes.length ? ` (${withViews.length} de ${codes.length} páginas)` : ""}`)}
        ${box(altas ? num(social) : "—", `altas desde redes, ${days} días`)}</div>
      ${altasCard()}
      <div class="seg r-self" role="group" aria-label="Dato de la gráfica"><button type="button" data-r-metric="followers" aria-pressed="${metric === "followers"}">Seguidores</button><button type="button" data-r-metric="views" aria-pressed="${metric === "views"}">Vistas</button></div>
      <div class="g2">${codes.map((c) => {
        const l = last(c), v = lastViews(c), p = page(c), i = INFO[c];
        const mine = socialRows().filter((f) => f.country === c).reduce((a, f) => a + rowTotal(f), 0);
        return `<article class="card dc"><header class="card-h"><h3>${flag(c)}${esc(i.name)}</h3><span class="muted">${esc(i.handle || "Sin usuario de página")}</span></header>
          <div class="r-nums"><div><b>${num(l?.followers)}</b><span>seguidores</span>${deltaTxt(p.history, "followers")}</div>
            <div><b>${num(v?.views)}</b><span>vistas en 28 días</span>${v && v.date !== l.date ? `<small class="muted">dato del ${day(v.date)}</small>` : deltaTxt(p.history, "views")}</div>
            <div><b>${altas ? num(mine) : "—"}</b><span>altas, ${days} días</span></div></div>
          ${lineChart(c)}
          <div class="r-acts"><button type="button" class="btn sm" data-r="measure" data-c="${c}">Apuntar cifras</button>
            ${i.url ? `<a class="link" href="${esc(i.url)}" target="_blank" rel="noopener">Facebook</a>` : ""}<a class="link" href="${esc(i.site)}" target="_blank" rel="noopener">Web</a></div>
          <p class="r-note">${p.note ? esc(p.note) : `<span class="muted">Sin nota.</span>`} <button type="button" class="link" data-r="note" data-c="${c}" aria-label="Editar la nota de ${esc(i.country)}">Editar nota</button></p>
          ${historyTable(c)}</article>`;
      }).join("")}</div>`;
  }

  // ---------- tareas ----------
  function vTareas() {
    return `<label class="r-check"><input type="checkbox" id="r-done"${showDone ? " checked" : ""}> Mostrar las hechas</label>
      <div class="g2">${shown().map((c) => {
        const all = page(c).tasks, todo = pending(c), done = all.filter((t) => t.done);
        const list = showDone ? [...todo, ...done] : todo;
        return `<article class="card dc"><header class="card-h"><h3>${flag(c)}${esc(INFO[c].country)}</h3><span class="muted">${plural(todo.length, "pendiente", "pendientes")}, ${plural(done.length, "hecha", "hechas")}</span></header>
          ${all.length ? `<div class="track" role="img" aria-label="${done.length} de ${all.length} tareas hechas"><i class="teal" style="width:${(100 * done.length) / all.length}%"></i></div>` : ""}
          ${list.length ? `<ul class="r-tasks">${list.map((t) => `<li class="${t.done ? "done" : ""}"><label><input type="checkbox" data-r-task="${esc(t.id)}" data-c="${c}"${t.done ? " checked" : ""}><span>${esc(t.text)}</span></label>
            <span class="r-row"><button type="button" class="link" data-r="edit-task" data-c="${c}" data-id="${esc(t.id)}" aria-label="Editar: ${esc(t.text)}">Editar</button><button type="button" class="link r-bad" data-r="del-task" data-c="${c}" data-id="${esc(t.id)}" aria-label="Borrar: ${esc(t.text)}">Borrar</button></span></li>`).join("")}</ul>` : `<p class="muted r-gap">Nada pendiente.</p>`}
          <form class="r-add" data-r-form="task" data-c="${c}"><input class="in" name="text" id="r-new-${c}" maxlength="300" required autocomplete="off" placeholder="Nueva tarea" aria-label="Nueva tarea para ${esc(INFO[c].country)}"><button class="btn ghost">Añadir</button></form></article>`;
      }).join("")}</div>`;
  }

  // ---------- textos ----------
  const textCountry = () => (country === "all" ? "it" : country);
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
    const t = currentText(), i = INFO[t.code];
    return `<div class="r-texts"><section class="card dc"><header class="card-h"><h3>${flag(t.code)}Textos para ${esc(i.country)}</h3><button type="button" class="link" data-r="new-text">Nuevo</button></header>
        <ul class="r-list">${library(t.code).map((x) => { const d = state.published[`${t.code}:${x.id}`]; return `<li><button type="button" data-r-text="${esc(x.id)}" aria-pressed="${x.id === t.id}">${esc(x.title)}${d ? `<small>Publicado el ${day(d)}</small>` : ""}</button></li>`; }).join("")}</ul></section>
      <section class="card dc" id="r-preview"><header class="card-h"><h3>${esc(t.title)}</h3></header>
        <p class="muted">${t.use === "grupo" ? "Para grupos de Facebook. Lee antes las normas de cada grupo." : `Para la página ${esc(i.name)}.`}</p>
        <div class="r-final" lang="${t.code}">${esc(finalText(t))}</div>
        ${t.canDrop ? `<label class="r-check"><input type="checkbox" id="r-link"${t.withLink ? " checked" : ""}> Incluir el enlace</label>${SIN_ENLACE[t.code] ? `<p class="note">Facebook limita a 8 al mes los enlaces de la página italiana. Inclúyelo solo cuando haga falta.</p>` : ""}` : ""}
        ${t.image ? `<p class="note">Imagen: be-happy-posts/${esc(t.image)}</p>` : ""}
        <div class="r-acts"><button type="button" class="btn sm" data-r="copy">Copiar texto</button>
          ${t.use === "pagina" ? `<a class="btn ghost sm" target="_blank" rel="noopener" href="https://business.facebook.com/latest/composer/?asset_id=${esc(i.businessId)}">Abrir en Meta</a>` : ""}
          <button type="button" class="btn ghost sm" data-r="published">${state.published[t.key] ? "Quitar «publicado»" : "Marcar como publicado"}</button></div>
        <div class="r-acts"><button type="button" class="link" data-r="edit-text">Editar texto</button>
          ${t.edited ? `<button type="button" class="link" data-r="restore-text">Volver al original</button>` : ""}${t.custom ? `<button type="button" class="link r-bad" data-r="del-text">Borrar texto</button>` : ""}</div></section></div>`;
  }

  // ---------- pintado ----------
  function body() {
    if (!state) return loadError ? `<div class="banner"><span>${esc(loadError)}</span><button type="button" class="btn sm" data-r="retry">Reintentar</button></div>` : `<div class="skel big"></div>`;
    const todo = CODES.reduce((a, c) => a + pending(c).length, 0);
    const selected = view === "textos" ? textCountry() : country;
    return `${saveError ? `<div class="banner" role="alert"><span class="error">El último cambio no se ha guardado: ${esc(saveError)}.</span><button type="button" class="btn sm" data-r="save">Reintentar</button></div>` : ""}
      <div class="r-bar"><div class="seg" role="group" aria-label="Sección de redes">${VIEWS.map(([k, l]) => `<button type="button" data-r-view="${k}" aria-pressed="${view === k}">${l}${k === "tareas" && todo ? ` (${todo})` : ""}</button>`).join("")}</div>
        <div class="r-copy"><button type="button" class="link" data-r="export">Guardar copia</button><button type="button" class="link" data-r="import">Cargar copia</button></div></div>
      <div class="chips" role="group" aria-label="País">${[...(view === "textos" ? [] : ["all"]), ...CODES].map((c) => `<button type="button" class="chip" data-r-country="${c}" aria-pressed="${selected === c}">${c === "all" ? "Todos" : flag(c) + esc(INFO[c].country)}</button>`).join("")}</div>
      ${{ cifras: vCifras, tareas: vTareas, textos: vTextos }[view]()}`;
  }
  function paint() {
    const host = document.getElementById("redes-host");
    if (!host) return;
    const f = document.activeElement;
    let sel = "";
    if (f && host.contains(f)) { // conserva el foco del teclado al repintar
      for (const a of ["id", "data-r-task", "data-r-text", "data-r-view", "data-r-country", "data-r-metric", "data-r-days"]) if (f.getAttribute(a)) { sel = `[${a}="${CSS.escape(f.getAttribute(a))}"]`; break; }
      if (!sel && f.dataset.r) sel = `[data-r="${f.dataset.r}"]${f.dataset.c ? `[data-c="${f.dataset.c}"]` : ""}`;
    }
    const drafts = [...host.querySelectorAll(".r-add input")].filter((i) => i.value).map((i) => [i.id, i.value]);
    host.innerHTML = body();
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
  function ask(title, fields, submit) {
    onSubmit = submit;
    dialog.innerHTML = `<form class="form" data-r-form="dialog"><h2 id="r-dt">${esc(title)}</h2>${fields}<div class="r-acts"><button class="btn sm">Guardar</button><button type="button" class="btn ghost sm" data-r="close">Cancelar</button></div></form>`;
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
      });
    },
    "del-task"({ c, id }) { change(() => { page(c).tasks = page(c).tasks.filter((x) => x.id !== id); }, "Tarea borrada"); },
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
    if (d.rView) view = d.rView;
    else if (d.rCountry) country = d.rCountry;
    else if (d.rMetric) metric = d.rMetric;
    else if (d.rText) textId = d.rText;
    else if (d.rDays) { days = Number(d.rDays); altas = null; loadAltas().then(paint); }
    else return;
    paint();
    if (d.rText && matchMedia("(max-width: 899px)").matches) document.getElementById("r-preview").scrollIntoView({ block: "start" });
  });
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset?.rTask) change(() => { page(el.dataset.c).tasks.find((t) => t.id === el.dataset.rTask).done = el.checked; }, el.checked ? "Tarea hecha" : "Tarea pendiente otra vez");
    else if (el.id === "r-done") { showDone = el.checked; paint(); }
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
  document.addEventListener("toggle", (e) => { const c = e.target.dataset?.rHist; if (c) openHist[c] = e.target.open; }, true);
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
    html: () => `<div id="redes-host" class="r-host">${body()}</div>`,
    busy: () => dialog.open || unsaved() || !!document.activeElement?.closest?.(".r-add") || [...document.querySelectorAll(".r-add input")].some((i) => i.value),
    reset() { state = null; altas = null; rev = 0; saveError = ""; dirty = false; toastEl.hidden = true; },
  };
})();
