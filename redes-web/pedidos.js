// Pedidos: dudas encontradas en redes con la respuesta preparada. En las páginas propias de BE HAPPY el servidor
// responde solo; en lo demás se copia y se publica desde la cuenta de Be HAPPY. Datos en /api/admin/pedidos. Usa las piezas de app.js y redes.js.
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
  // La página y el grupo propios de cada país. Meta no deja leer los grupos desde un programa: se abren.
  const PROPIAS = {
    it: ["https://www.facebook.com/behappy.torino", "https://www.facebook.com/groups/1146194744909707"],
    es: ["https://www.facebook.com/behappy.espana", "https://www.facebook.com/groups/1202635745717174"],
    fr: ["https://www.facebook.com/profile.php?id=61597908533673", "https://www.facebook.com/groups/4610772182496265"],
    pt: ["https://www.facebook.com/profile.php?id=61597950741183", "https://www.facebook.com/groups/2548144005589287"],
  };
  // Cómo conseguir cada clave. Se pega aquí mismo y el servidor la comprueba antes de guardarla.
  const CLAVES = {
    meta: { titulo: "Conectar las páginas", campo: "Clave de Meta", hecho: "Páginas conectadas",
      pasos: [`Abre <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noopener">Usuarios del sistema</a> y elige el negocio BE HAPPY.`,
        "En «Behappy Redes», pulsa «Generar token» («Genera token» en italiano) y elige la aplicación BE HAPPY Redes.",
        "En caducidad, elige «Nunca» («Mai»).",
        "Marca estos permisos: <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>pages_read_user_content</code>, <code>pages_manage_engagement</code>, <code>instagram_basic</code>, <code>instagram_manage_comments</code> y <code>business_management</code>.",
        "Copia la clave y pégala aquí. Meta solo la enseña una vez."] },
    youtube: { titulo: "Conectar YouTube", campo: "Clave de YouTube", hecho: "YouTube conectado",
      pasos: [`Abre <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">YouTube Data API v3</a> en Google Cloud y pulsa «Habilitar».`,
        `En <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Credenciales</a>, pulsa «Crear credenciales» y «Clave de API».`,
        "Copia la clave y pégala aquí."] },
  };
  let tema = "casa", ultimaRed = "facebook";

  let data = null, loadError = "", loading = false, view = "nuevos", country = "all", timer = 0;
  let actual = "", editando = "", paisBuscar = "it", nueva = false; // pedido en pantalla, el que se corrige y si la tarjeta acaba de salir
  const luego = [];      // pedidos dejados para el final
  const copiados = {};   // ya copiados: el botón pasa a «Ya la publiqué»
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

  // Los pendientes del país elegido, con los que se dejaron para luego al final.
  const cola = () => {
    const l = data.nuevos.filter((p) => country === "all" || p.pais === country);
    return [...l.filter((p) => !luego.includes(p.id)), ...luego.map((id) => l.find((p) => p.id === id)).filter(Boolean)];
  };
  const enPantalla = () => { const l = cola(); return l.find((p) => p.id === actual) || l[0]; };
  const hace = (s) => {
    const m = Math.max(0, (Date.now() - new Date(s)) / 60000);
    return m < 60 ? "hace un momento" : m < 1440 ? `hace ${Math.floor(m / 60)} h` : m < 2880 ? "ayer" : dia(s);
  };
  const siguiente = () => { const l = cola(), i = l.findIndex((p) => p.id === enPantalla()?.id); actual = l[i + 1]?.id || ""; editando = ""; nueva = true; };

  function tarjetaHTML(p) {
    const edita = editando === p.id;
    return `<article class="p-card${nueva ? " nueva" : ""}" aria-label="Pedido de ${esc(RED[p.red] || p.red)}">
      <div class="p-meta"><span class="pill acc">${esc(RED[p.red] || p.red)}</span><span>${esc([PAIS[p.pais] || p.pais, p.publicado && hace(p.publicado)].filter(Boolean).join(", "))}</span></div>
      <p class="p-q${p.texto.length > 170 ? " largo" : ""}" lang="${esc(p.idioma)}">${esc(p.texto)}</p>
      ${p.autor || p.contexto ? `<p class="p-de">${[p.autor, p.contexto && `en «${p.contexto}»`].filter(Boolean).map(esc).join(" ")}</p>` : ""}
      ${p.dudoso ? `<p class="error">Puede que ya esté publicada. Míralo antes de publicarla.</p>` : ""}
      ${edita ? `<label class="resp"><span>Tu respuesta</span><textarea id="p-t-${esc(p.id)}" data-p-text="${esc(p.id)}" maxlength="3000" lang="${esc(p.idioma)}">${esc(texto(p))}</textarea></label>`
        : `<div class="resp"><span>Tu respuesta</span><div lang="${esc(p.idioma)}">${esc(texto(p))}</div></div>`}
      ${p.via === "paginas" && !p.dudoso ? `<p class="p-de">Se publica con el enlace a la web.</p></article>` : `<label class="check p-enlace"><input type="checkbox" id="p-l-${esc(p.id)}" data-p-link="${esc(p.id)}"${sinEnlaces[p.id] ? "" : " checked"}> Con ${p.via === "paginas" ? "la web" : "la web y Facebook"}</label></article>`}`;
  }
  function responderHTML() {
    const l = cola(), p = enPantalla();
    const paises = Object.keys(PAIS).filter((c) => c === country || data.nuevos.some((x) => x.pais === c));
    const filtroPais = paises.length > 1 || country !== "all" ? `<select class="selec" id="p-pais" aria-label="País">${["all", ...paises].map((c) => `<option value="${c}"${c === country ? " selected" : ""}>${c === "all" ? "Todos los países" : esc(PAIS[c])}</option>`).join("")}</select>` : "";
    if (!p) return `<div class="empty"><b>No hay pedidos pendientes</b><span>Busca personas que piden ayuda o pega un pedido.</span></div>
      <div class="r-acts">${filtroPais}<button type="button" class="btn" data-p-view="buscar">Buscar pedidos</button></div>`;
    const id = esc(p.id), quedan = l.length - 1, publicada = copiados[p.id], url = web(p.url), directa = data.paginas?.conectadas && p.via === "paginas" && !p.dudoso;
    return `<div class="duo"><div class="col">${tarjetaHTML(p)}
        <div class="p-acc">${publicada ? `<button type="button" class="btn" data-p="hecho" data-id="${id}">${icon("check")}Ya la publiqué</button>` : directa ? `<button type="button" class="btn" data-p="publicar" data-id="${id}">Publicar</button>` : `<button type="button" class="btn" data-p="copiar" data-id="${id}">${url ? "Copiar y abrir" : "Copiar"}</button>`}
          <button type="button" class="link" data-p="editar" data-id="${id}" aria-pressed="${editando === p.id}">${editando === p.id ? "Listo" : "Editar"}</button>
          <button type="button" class="link" data-p="descartar" data-id="${id}">Descartar</button></div>
        <div class="p-pie">${publicada ? `<button type="button" class="link" data-p="copiar" data-id="${id}">Copiar otra vez</button>` : `<button type="button" class="link" data-p="hecho" data-id="${id}">Ya la publiqué</button>`}
          ${quedan ? `<button type="button" class="link" data-p="luego" data-id="${id}">Dejar para luego</button>` : ""}</div></div>
      <div class="col">${filtroPais ? `<div>${filtroPais}</div>` : ""}${quedan ? `<section><h2 class="h3">Después</h2>${l.filter((x) => x.id !== p.id).slice(0, 6).map((x) => `<button type="button" class="fila-lista" data-p="abrir" data-id="${esc(x.id)}"><b lang="${esc(x.idioma)}">${esc(x.texto)}</b><span>${esc(RED[x.red] || x.red)}</span></button>`).join("")}</section>` : ""}</div></div>`;
  }
  function paginasHTML() {
    const g = data.paginas, mias = g.cuentas.filter((c) => c.pais === paisBuscar), [pagina, grupo] = PROPIAS[paisBuscar];
    const linea = !g.conectadas ? "Sin conectar. Falta la clave gratuita de Meta."
      : !g.ultima ? "Conectadas. La primera revisión sale en menos de una hora."
        : mias.length ? `Leo los comentarios de ${mias.map((c) => c.nombre + (c.instagram ? ` y @${c.instagram} en Instagram` : "")).join(", ")}. Última revisión: ${cuando(g.ultima)}.`
          : `La clave no llega a la página de ${PAIS[paisBuscar]}.`;
    return `<section class="col"><header><h2 class="h3">Páginas de BE HAPPY</h2><p class="muted">${esc(PAIS[paisBuscar])}</p></header>
        <p role="status">${esc(linea)}</p>
        ${g.avisos.length ? `<p class="error">${g.avisos.map(esc).join(". ")}.</p>` : ""}
        <label class="check"><input type="checkbox" id="p-auto"${g.auto ? " checked" : ""}> Responder solo, en el idioma de cada persona</label>
        <div class="redes"><a href="${pagina}" target="_blank" rel="noopener">Página${icon("chev")}</a><a href="${grupo}" target="_blank" rel="noopener">Grupo${icon("chev")}</a></div>
        ${g.conectadas ? `<button type="button" class="btn" data-p="revisar">Revisar ahora</button>
          <button type="button" class="link" data-p="clave" data-id="meta">Cambiar la clave</button>` : `<button type="button" class="btn" data-p="clave" data-id="meta">Conectar las páginas</button>`}</section>`;
  }
  function buscarHTML() {
    const { fuentes, busqueda: b } = data, activas = Object.keys(fuentes).filter((k) => fuentes[k]), q = data.busquedas[paisBuscar][tema];
    const linea = b.en_marcha ? "Buscando ahora. Suele tardar un par de minutos."
      : b.ultima ? `Última búsqueda: ${cuando(b.ultima)}, ${b.nuevos === 1 ? "1 pedido nuevo" : `${b.nuevos} pedidos nuevos`}. Se repite sola cada día.`
        : activas.length ? "Todavía no se ha buscado." : "Falta la clave gratuita de YouTube.";
    return `<div class="duo"><section class="col"><div>${filtro("data-p-tema", Object.entries(TEMA), tema, "Tema de la búsqueda", "dentro")}
        ${filtro("data-p-country", Object.keys(PAIS).map((c) => [c, esc(PAIS[c])]), paisBuscar, "País de la búsqueda", "dentro")}</div>
        <div><p class="frase" lang="${paisBuscar}">${esc(q)}</p><p class="muted">Abre una red con esta búsqueda</p></div>
        <div class="redes">${Object.entries(BUSCAR).map(([k, f]) => `<a data-p-red="${k}" href="${esc(f(encodeURIComponent(q)))}" target="_blank" rel="noopener">${RED[k]}${icon("chev")}</a>`).join("")}</div>
        <button type="button" class="btn ghost" data-p="pegar">${icon("plus")}Pegar un pedido</button></section>
      <div class="col">${data.paginas ? paginasHTML() : ""}<section class="col"><header><h2 class="h3">Búsqueda en otras publicaciones</h2><p class="muted">${activas.length ? esc(activas.map((k) => RED[k]).join(", ")) : "Sin conectar"}</p></header>
        <p role="status">${esc(linea)}</p>
        ${b.avisos.length && !b.en_marcha ? `<p class="error">${b.avisos.map(esc).join(". ")}.</p>` : ""}
        ${activas.length ? `<button type="button" class="btn" data-p="buscar"${b.en_marcha ? " disabled" : ""}>${b.en_marcha ? "Buscando…" : "Buscar ahora"}</button>` : ""}
        ${fuentes.youtube ? `<button type="button" class="link" data-p="clave" data-id="youtube">Cambiar la clave de YouTube</button>` : `<button type="button" class="btn${activas.length ? " ghost" : ""}" data-p="clave" data-id="youtube">Conectar YouTube</button>`}</section></div></div>`;
  }
  function hechosHTML() {
    if (!data.respondidos.length) return `<div class="empty"><b>Todavía ninguno</b><span>Aquí salen las respuestas publicadas. Se borran a los 30 días.</span></div>`;
    return `<div class="duo">${data.respondidos.map((p) => { const url = web(p.url); return `<article class="hecho"><div class="p-meta"><span class="pill acc">${esc(RED[p.red] || p.red)}</span><span>${esc(PAIS[p.pais] || p.pais)}, ${dia(p.respondido)}${p.automatico ? ", respondido solo" : ""}</span></div>
      <p lang="${esc(p.idioma)}">${esc(p.texto)}</p><div class="resp"><div lang="${esc(p.idioma)}">${esc(p.respuesta)}</div></div>
      <div class="r-acts">${url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener">Abrir publicación</a>` : ""}${p.via === "paginas" ? "" : `<button type="button" class="link" data-p="volver" data-id="${esc(p.id)}">Volver a pendientes</button>`}</div></article>`; }).join("")}</div>`;
  }
  function body() {
    const fallo = loadError ? `<div class="banner" role="alert"><span>${esc(loadError)}</span><button type="button" class="btn sm" data-p="reintentar">Reintentar</button></div>` : "";
    if (!data) return fallo || `<div class="skel big"></div>`;
    return `${fallo}${filtro("data-p-view", [["nuevos", "Por responder", data.nuevos.length], ["buscar", "Buscar"], ["respondidos", "Respondidos", data.respondidos.length]], view, "Qué ver")}
      ${{ nuevos: responderHTML, buscar: buscarHTML, respondidos: hechosHTML }[view]()}`;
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
    h.classList.remove("entra");
    const corridas = [...h.querySelectorAll(".tira")].map((t) => t.scrollLeft);
    h.innerHTML = body(); nueva = false;
    h.querySelectorAll(".tira").forEach((t, i) => { t.scrollLeft = corridas[i] || 0; });
    centrar(h);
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
    siguiente();
    try {
      await guardarTexto(id);
      await api(`/${id}`, "PATCH", { estado });
      Redes.toast(mensaje, () => { actual = id; nueva = true; mover2(id, antes); });
      delete copiados[id];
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
    copiados[id] = true; paint();
    Redes.toast(url ? "Respuesta copiada. Pégala en la publicación y vuelve aquí." : "Respuesta copiada");
  }

  async function publicar(id) {
    try {
      await guardarTexto(id);
      await api(`/${id}/publicar`, "POST");
      siguiente(); Redes.toast("Respuesta publicada");
    } catch (e) { Redes.toast(e.message); }
    await load();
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
      <label class="field">País<select name="pais">${Object.entries(PAIS).map(([c, l]) => `<option value="${c}"${c === (view === "buscar" || country === "all" ? paisBuscar : country) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <p class="error" role="alert" hidden></p>
      <div class="r-acts"><button class="btn">Preparar respuesta</button><button type="button" class="link" data-p="cerrar">Cancelar</button></div></form>`;
    dialog.showModal();
  }
  function pedirClave(red) {
    const c = CLAVES[red];
    dialog.innerHTML = `<form class="form" id="p-clave" data-red="${red}" autocomplete="off"><h2 id="p-dt">${c.titulo}</h2>
      <ol class="pasos">${c.pasos.map((x) => `<li>${x}</li>`).join("")}</ol>
      <label class="field">${c.campo}<input type="password" name="clave" required maxlength="2000" autocomplete="off" spellcheck="false"><span class="opt">Se guarda cifrada en el servidor y no se vuelve a mostrar.</span></label>
      ${red === "meta" ? `<p class="muted">${data.paginas.auto ? "Al conectar, empieza a responder solo a las dudas de los últimos 7 días. Para revisarlas tú antes, cierra y quita la casilla «Responder solo»." : "Las respuestas quedarán en «Por responder» hasta que las publiques."}</p>` : ""}
      <p class="error" role="alert" hidden></p>
      <div class="r-acts"><button class="btn">Conectar</button><button type="button" class="link" data-p="cerrar">Cancelar</button></div></form>`;
    dialog.showModal();
  }
  async function guardarClave(form) {
    const { red } = form.dataset, boton = form.querySelector(".btn"), fallo = form.querySelector(".error");
    boton.disabled = true; boton.textContent = "Comprobando…"; fallo.hidden = true;
    try {
      const r = await api(`/claves/${red}`, "PUT", { clave: form.elements.clave.value });
      dialog.close(); dialog.innerHTML = "";
      Redes.toast(r.cuentas ? `${CLAVES[red].hecho}: ${r.cuentas.map((c) => PAIS[c.pais]).join(", ")}` : CLAVES[red].hecho);
      if (red === "meta") setTimeout(load, 30000);
      return load();
    } catch (err) { fallo.textContent = err.message; fallo.hidden = false; }
    boton.disabled = false; boton.textContent = "Conectar";
  }
  dialog.addEventListener("close", () => { if (dialog.querySelector("#p-clave")) dialog.innerHTML = ""; }); // la clave no se queda en la página
  dialog.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (e.target.id === "p-clave") return guardarClave(e.target);
    const f = e.target.elements, boton = e.target.querySelector(".btn"), fallo = e.target.querySelector(".error");
    boton.disabled = true; boton.textContent = "Preparando…"; fallo.hidden = true;
    try {
      await api("/manual", "POST", { texto: f.texto.value.trim(), url: f.url.value.trim(), red: f.red.value, pais: f.pais.value });
      dialog.close(); view = "nuevos"; country = "all"; actual = "";
      const antes = new Set((data?.nuevos || []).map((p) => p.id));
      await load();
      actual = data?.nuevos.find((p) => !antes.has(p.id))?.id || ""; nueva = true; paint();
      Redes.toast("Respuesta lista");
    } catch (err) { fallo.textContent = err.message; fallo.hidden = false; }
    boton.disabled = false; boton.textContent = "Preparar respuesta";
  });

  function dejar(id) {
    siguiente();
    if (luego.includes(id)) luego.splice(luego.indexOf(id), 1);
    luego.push(id);
    paint();
  }

  // ---------- eventos ----------
  // En el móvil, deslizar la tarjeta a un lado la deja para luego.
  let desde = null;
  document.addEventListener("touchstart", (e) => { const c = e.target.closest?.(".p-card"); desde = c && !editando && e.touches.length === 1 ? { c, x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!desde) return;
    const dx = e.touches[0].clientX - desde.x, dy = e.touches[0].clientY - desde.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) { desde.dx = dx; desde.c.style.transform = `translateX(${dx}px)`; }
  }, { passive: true });
  const soltar = () => {
    if (!desde) return;
    const { c, dx = 0 } = desde; desde = null;
    if (Math.abs(dx) > 90 && cola().length > 1) dejar(enPantalla().id); else { c.style.transition = "transform .3s"; c.style.transform = ""; }
  };
  document.addEventListener("touchend", soltar); document.addEventListener("touchcancel", soltar);
  document.addEventListener("click", async (e) => {
    const red = e.target.closest("a[data-p-red]");
    if (red) { ultimaRed = red.dataset.pRed; return; }
    const b = e.target.closest("button");
    if (!b) return;
    const { p, id, pView, pCountry, pTema } = b.dataset;
    if (pTema) { tema = pTema; return paint(); }
    if (pView) { view = pView; nueva = true; return paint(); }
    if (pCountry) { paisBuscar = pCountry; return paint(); }
    if (p === "pegar") pegar();
    else if (p === "clave") pedirClave(id);
    else if (p === "cerrar") dialog.close();
    else if (p === "reintentar") load();
    else if (p === "copiar") copiar(id);
    else if (p === "abrir") { actual = id; editando = ""; nueva = true; paint(); }
    else if (p === "publicar") { b.disabled = true; b.textContent = "Publicando…"; publicar(id); }
    else if (p === "revisar") {
      b.disabled = true;
      try { await api("/paginas/revisar", "POST"); Redes.toast("Revisando las páginas. Tarda un minuto."); setTimeout(load, 20000); setTimeout(load, 60000); }
      catch (err) { Redes.toast(err.message); b.disabled = false; }
    }
    else if (p === "luego") dejar(id);
    else if (p === "editar") {
      if (editando === id) { editando = ""; try { await guardarTexto(id); } catch (err) { Redes.toast(`La respuesta no se ha guardado: ${err.message}`); } return paint(); }
      editando = id; paint();
      document.getElementById(`p-t-${id}`)?.focus();
    }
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
    if (e.target.id === "p-pais") { country = e.target.value; actual = ""; nueva = true; return paint(); }
    if (e.target.id === "p-auto") {
      const activo = e.target.checked;
      try { await api("/paginas/auto", "PUT", { activo }); data.paginas.auto = activo; Redes.toast(activo ? "Respuestas automáticas encendidas" : "Respuestas automáticas apagadas"); }
      catch (err) { Redes.toast(err.message); paint(); }
    }
    if (pLink) sinEnlaces[pLink] = !e.target.checked;
    if (pText) {
      try { await guardarTexto(pText); } catch (err) { Redes.toast(`La respuesta no se ha guardado: ${err.message}`); }
    }
  });

  const busy = () => dialog.open || !!document.activeElement?.dataset?.pText || Object.keys(borrador).length > 0 || !!desde;
  return {
    load, busy,
    html: () => `<div id="pedidos-host" class="r-host">${body()}</div>`,
    reset() { data = null; actual = ""; editando = ""; luego.length = 0; loadError = ""; clearTimeout(timer); for (const k of Object.keys(borrador)) delete borrador[k]; },
  };
})();
