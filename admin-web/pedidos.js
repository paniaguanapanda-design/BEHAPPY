// Difusión → Pedidos: dudas encontradas en redes con la respuesta preparada. Nada se publica solo: se copia y se
// publica desde la cuenta de Be HAPPY. Datos en /api/admin/pedidos. Usa las piezas de app.js y redes.js.
const Pedidos = (() => {
  const RED = { youtube: "YouTube", bluesky: "Bluesky", facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", threads: "Threads", x: "X", linkedin: "LinkedIn", otra: "Otra red" };
  const TEMA = { casa: "Casa", auto: "Auto", jardin: "Jardín", hogar: "Hogar" };
  const PAIS = Object.fromEntries(REDES_PAISES.map((p) => [p.code, p.country]));

  // Redes que no dejan buscar desde un programa: se abre su propia búsqueda, con la sesión de quien usa el panel.
  const BUSCAR = {
    facebook: (q) => `https://www.facebook.com/search/posts/?q=${q}`,
    instagram: (q) => `https://www.instagram.com/explore/search/keyword/?q=${q}`,
    x: (q) => `https://x.com/search?q=${q}&f=live`,
    threads: (q) => `https://www.threads.com/search?q=${q}`,
    linkedin: (q) => `https://www.linkedin.com/search/results/content/?keywords=${q}`,
    tiktok: (q) => `https://www.tiktok.com/search?q=${q}`,
  };
  let tema = "casa", ultimaRed = "facebook";

  let data = null, loadError = "", loading = false, view = "nuevos", country = "all", timer = 0;
  const sinEnlaces = {}; // pedidos en los que se ha quitado la casilla de enlaces
  const borrador = {};   // respuestas corregidas que aún no se han guardado

  async function api(path = "", method = "GET", body) {
    let r;
    try {
      r = await fetch(`/api/admin/pedidos${path}`, { method, cache: "no-store", headers: { "X-Admin-Token": token, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
    } catch { throw new Error("Sin conexión con el servidor"); }
    if (r.ok) return r.json();
    if (r.status === 404 && !path) throw new Error("El servidor todavía no tiene esta sección. Vuelve a probar en unos minutos.");
    const detail = (await r.json().catch(() => ({}))).detail;
    throw new Error(typeof detail === "string" ? detail : `El servidor respondió ${r.status}`);
  }
  async function load() {
    if (!token || loading) return;
    loading = true;
    try { data = await api(); loadError = ""; }
    catch (e) { loadError = e.message; }
    finally { loading = false; }
    clearTimeout(timer);
    if (data?.busqueda.en_marcha && host()) timer = setTimeout(load, 4000);
    if (!busy()) paint();
  }

  const host = () => document.getElementById("pedidos-host");
  const find = (id) => [...(data?.nuevos || []), ...(data?.respondidos || [])].find((p) => p.id === id);
  const texto = (p) => borrador[p.id] ?? p.respuesta;
  const completo = (p) => (sinEnlaces[p.id] ? texto(p) : `${texto(p)}\n\n${p.enlaces}`);
  const cuando = (s) => new Date(s).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const dia = (s) => new Date(s).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  // Solo direcciones web: lo que llega de fuera nunca se abre como otra cosa.
  const web = (u) => (/^https?:\/\//i.test(u || "") ? u : "");

  function estadoHTML() {
    const { fuentes, busqueda: b } = data;
    const activas = Object.keys(fuentes).filter((k) => fuentes[k]);
    const falta = !activas.length
      ? `<p class="muted r-gap">La búsqueda automática está sin conectar: falta la clave gratuita de YouTube en Render (YOUTUBE_API_KEY).</p>` : "";
    const linea = b.en_marcha ? "Buscando ahora. Suele tardar un par de minutos."
      : b.ultima ? `Última búsqueda: ${cuando(b.ultima)}, ${b.nuevos === 1 ? "1 pedido nuevo" : `${b.nuevos} pedidos nuevos`}. Se repite sola cada día.`
        : activas.length ? "Todavía no se ha buscado." : "";
    return `<section class="card dc"><header class="card-h"><h3>Buscar personas que piden ayuda</h3><span class="muted">${activas.map((k) => RED[k]).join(", ")}</span></header>
      ${linea ? `<p class="p-line" role="status">${esc(linea)}</p>` : ""}${falta}
      ${b.avisos.length && !b.en_marcha ? `<p class="error r-gap">${b.avisos.map(esc).join(". ")}.</p>` : ""}
      <div class="r-acts">${activas.length ? `<button type="button" class="btn sm" data-p="buscar"${b.en_marcha ? " disabled" : ""}>${b.en_marcha ? "Buscando…" : "Buscar ahora"}</button>` : ""}
</div></section>${redesHTML()}`;
  }
  const paisBusqueda = () => (country === "all" ? "it" : country);
  function redesHTML() {
    const pais = paisBusqueda(), q = data.busquedas[pais][tema];
    return `<section class="card dc"><header class="card-h"><h3>Buscar en tus redes</h3></header>
      <p class="p-line">Elige país y tema, y abre la red. Cuando veas una duda, cópiala y pégala aquí: tendrás la respuesta lista.</p>
      <div class="p-pick"><div class="seg" role="group" aria-label="País de la búsqueda">${Object.keys(PAIS).map((c) => `<button type="button" data-p-country="${c}" aria-pressed="${pais === c}">${esc(PAIS[c])}</button>`).join("")}</div>
        <div class="seg" role="group" aria-label="Tema de la búsqueda">${Object.entries(TEMA).map(([k, l]) => `<button type="button" data-p-tema="${k}" aria-pressed="${tema === k}">${l}</button>`).join("")}</div></div>
      <p class="p-line">Hoy toca: <b lang="${pais}">${esc(q)}</b></p>
      <div class="r-acts">${Object.entries(BUSCAR).map(([k, f]) => `<a class="btn ghost sm" data-p-red="${k}" href="${esc(f(encodeURIComponent(q)))}" target="_blank" rel="noopener">${RED[k]}</a>`).join("")}</div>
      <div class="r-acts"><button type="button" class="btn sm" data-p="pegar">Pegar un pedido</button></div></section>`;
  }
  function cardHTML(p) {
    const url = web(p.url), hecho = p.estado === "respondido";
    return `<article class="card dc p-card"><header class="card-h"><div class="p-pills"><span class="pill">${esc(RED[p.red] || p.red)}</span><span class="pill">${esc(TEMA[p.tema] || p.tema)}</span><span class="pill">${esc(PAIS[p.pais] || p.pais)}</span></div>
        <span class="muted">${hecho ? `Respondido el ${dia(p.respondido)}` : p.publicado ? dia(p.publicado) : ""}</span></header>
      <blockquote class="p-q" lang="${esc(p.idioma)}">${esc(p.texto)}</blockquote>
      ${p.autor || p.contexto ? `<p class="muted">${[p.autor, p.contexto && `en «${p.contexto}»`].filter(Boolean).map(esc).join(" ")}</p>` : ""}
      ${hecho ? `<details><summary>Ver la respuesta</summary><div class="r-final" lang="${esc(p.idioma)}">${esc(p.respuesta)}</div></details>
        <div class="r-acts">${url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener">Abrir publicación</a>` : ""}<button type="button" class="link" data-p="volver" data-id="${esc(p.id)}">Volver a pendientes</button></div>`
      : `<label class="field r-gap">Tu respuesta<textarea id="p-t-${esc(p.id)}" data-p-text="${esc(p.id)}" rows="7" maxlength="3000" lang="${esc(p.idioma)}">${esc(texto(p))}</textarea></label>
        <label class="r-check"><input type="checkbox" id="p-l-${esc(p.id)}" data-p-link="${esc(p.id)}"${sinEnlaces[p.id] ? "" : " checked"}> Añadir la web y la página de Facebook</label>
        <div class="r-acts"><button type="button" class="btn sm" data-p="copiar" data-id="${esc(p.id)}">${url ? "Copiar y abrir" : "Copiar"}</button>
          <button type="button" class="btn ghost sm" data-p="hecho" data-id="${esc(p.id)}">Ya la publiqué</button>
          <button type="button" class="link r-bad" data-p="descartar" data-id="${esc(p.id)}">Descartar</button></div>`}</article>`;
  }
  function body() {
    const fallo = loadError ? `<div class="banner" role="alert"><span>${esc(loadError)}</span><button type="button" class="btn sm" data-p="reintentar">Reintentar</button></div>` : "";
    if (!data) return fallo || `<div class="skel big"></div>`;
    const lista = data[view].filter((p) => country === "all" || p.pais === country);
    const tabs = [["nuevos", "Pendientes"], ["respondidos", "Respondidos"]];
    return `${fallo}${estadoHTML()}
      <div class="seg r-self" role="group" aria-label="Lista de pedidos">${tabs.map(([k, l]) => `<button type="button" data-p-view="${k}" aria-pressed="${view === k}">${l} (${data[k].length})</button>`).join("")}</div>
      <div class="chips" role="group" aria-label="País">${["all", ...Object.keys(PAIS)].map((c) => `<button type="button" class="chip" data-p-country="${c}" aria-pressed="${country === c}">${c === "all" ? "Todos" : `<span class="flag flag-${c}" aria-hidden="true"></span>${esc(PAIS[c])}`}</button>`).join("")}</div>
      ${lista.length ? `<div class="g2">${lista.map(cardHTML).join("")}</div>` : `<p class="muted">${view === "nuevos" ? "No hay pedidos pendientes." : "Aquí aparecen los pedidos que marques como publicados. Se borran a los 30 días."}</p>`}`;
  }
  function paint() {
    const h = host();
    if (!h) return;
    const f = document.activeElement;
    let sel = "";
    if (f && h.contains(f)) { // conserva el foco del teclado al repintar
      if (f.id) sel = `#${CSS.escape(f.id)}`;
      else for (const a of ["data-p-view", "data-p-tema", "data-p-red", "data-p-country", "data-p"]) if (f.getAttribute(a)) { sel = `[${a}="${f.getAttribute(a)}"]${f.dataset.id ? `[data-id="${f.dataset.id}"]` : ""}`; break; }
    }
    h.innerHTML = body();
    if (sel) h.querySelector(sel)?.focus({ preventScroll: true });
  }

  // ---------- cambios ----------
  async function guardarTexto(id) {
    const p = find(id), v = borrador[id]?.trim();
    if (!p || !v || v === p.respuesta) { delete borrador[id]; return; }
    await api(`/${id}`, "PATCH", { respuesta: v });
    p.respuesta = v; delete borrador[id];
  }
  async function mover(id, estado, mensaje) {
    const antes = find(id).estado;
    try {
      await guardarTexto(id);
      await api(`/${id}`, "PATCH", { estado });
      Redes.toast(mensaje, () => mover2(id, antes));
    } catch (e) { Redes.toast(e.message); }
    await load();
  }
  async function mover2(id, estado) {
    try { await api(`/${id}`, "PATCH", { estado }); } catch (e) { Redes.toast(e.message); }
    await load();
  }
  async function copiar(id) {
    const p = find(id), url = web(p.url), t = completo(p);
    let ok = true;
    // Primero se copia: al abrir la otra pestaña esta pierde el foco y el navegador ya no deja copiar.
    try { await navigator.clipboard.writeText(t); } catch { ok = false; }
    if (!ok) return Redes.toast("No se ha podido copiar. Selecciona el texto y cópialo a mano.");
    if (url) window.open(url, "_blank", "noopener");
    Redes.toast(url ? "Respuesta copiada. Pégala en la publicación y vuelve aquí para marcarla." : "Respuesta copiada");
  }

  // ---------- pegar un pedido ----------
  const dialog = document.createElement("dialog");
  dialog.className = "r-dialog"; dialog.setAttribute("aria-labelledby", "p-dt");
  document.body.append(dialog);
  function pegar() {
    dialog.innerHTML = `<form class="form" id="p-form"><h2 id="p-dt">Pegar un pedido</h2>
      <label class="field">Qué pregunta la persona<textarea name="texto" rows="5" minlength="5" maxlength="3000" required></textarea></label>
      <label class="field">Enlace de la publicación<input type="url" name="url" maxlength="600" placeholder="https://"><span class="opt">Si no lo tienes, déjalo vacío.</span></label>
      <label class="field">Red<select name="red">${["facebook", "instagram", "tiktok", "threads", "x", "linkedin", "youtube", "otra"].map((k) => `<option value="${k}"${k === ultimaRed ? " selected" : ""}>${RED[k]}</option>`).join("")}</select></label>
      <label class="field">País<select name="pais">${Object.entries(PAIS).map(([c, l]) => `<option value="${c}"${c === paisBusqueda() ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <p class="error" role="alert" hidden></p>
      <div class="r-acts"><button class="btn sm">Preparar respuesta</button><button type="button" class="btn ghost sm" data-p="cerrar">Cancelar</button></div></form>`;
    dialog.showModal();
  }
  dialog.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements, boton = e.target.querySelector(".btn"), fallo = e.target.querySelector(".error");
    boton.disabled = true; boton.textContent = "Preparando…"; fallo.hidden = true;
    try {
      await api("/manual", "POST", { texto: f.texto.value.trim(), url: f.url.value.trim(), red: f.red.value, pais: f.pais.value });
      dialog.close(); view = "nuevos"; country = "all";
      await load();
      Redes.toast("Respuesta lista");
    } catch (err) { fallo.textContent = err.message; fallo.hidden = false; }
    boton.disabled = false; boton.textContent = "Preparar respuesta";
  });

  // ---------- eventos ----------
  document.addEventListener("click", async (e) => {
    const red = e.target.closest("a[data-p-red]");
    if (red) { ultimaRed = red.dataset.pRed; return; }
    const b = e.target.closest("button");
    if (!b) return;
    const { p, id, pView, pCountry, pTema } = b.dataset;
    if (pTema) { tema = pTema; return paint(); }
    if (pView) { view = pView; return paint(); }
    if (pCountry) { country = pCountry; return paint(); }
    if (p === "pegar") pegar();
    else if (p === "cerrar") dialog.close();
    else if (p === "reintentar") load();
    else if (p === "copiar") copiar(id);
    else if (p === "hecho") mover(id, "respondido", "Marcada como publicada");
    else if (p === "descartar") mover(id, "descartado", "Pedido descartado");
    else if (p === "volver") mover2(id, "nuevo");
    else if (p === "buscar") {
      b.disabled = true;
      try { await api("/buscar", "POST"); } catch (err) { Redes.toast(err.message); }
      load();
    }
  });
  document.addEventListener("input", (e) => { const id = e.target.dataset?.pText; if (id) borrador[id] = e.target.value; });
  document.addEventListener("change", async (e) => {
    const { pText, pLink } = e.target.dataset || {};
    if (pLink) sinEnlaces[pLink] = !e.target.checked;
    if (pText) {
      try { await guardarTexto(pText); } catch (err) { Redes.toast(`La respuesta no se ha guardado: ${err.message}`); }
    }
  });

  const busy = () => dialog.open || !!document.activeElement?.dataset?.pText || Object.keys(borrador).length > 0;
  return {
    load, busy,
    html: () => `<div id="pedidos-host" class="r-host">${body()}</div>`,
    reset() { data = null; loadError = ""; clearTimeout(timer); for (const k of Object.keys(borrador)) delete borrador[k]; },
  };
})();
