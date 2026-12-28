// Difusión: anuncios que salen dentro de la app y su notificación al móvil. Datos en /api/admin/anuncios.
// Usa las piezas de app.js.
const Difusion = (() => {
  const KINDS = [["novedad", "Novedad"], ["promocion", "Promoción"], ["evento", "Evento"], ["sorteo", "Sorteo"]];
  const AUDS = [["todos", "Todos"], ["clientes", "Solo clientes"], ["especialistas", "Solo especialistas"]];
  const IDIOMAS = [["todos", "Todos los idiomas"], ["es", "Solo español"], ["it", "Solo italiano"]];
  const blankAnn = () => ({ type: "novedad", title: "", text: "", audience: "todos", idioma: "todos", nuevos: false, push: false, dur: "perm", fin: "", link: "" });
  let ann = blankAnn(), annPhoto = "", annBusy = false, annMsg = "", annErr = false;
  let anuncios = null, loadError = "", vista = "nuevo";

  async function load() {
    if (!token) return;
    try {
      const r = await fetch("/api/admin/anuncios", { headers: { "X-Admin-Token": token }, cache: "no-store" });
      if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
      anuncios = (await r.json()).items; loadError = "";
    } catch (e) { loadError = e.message === "Failed to fetch" ? "Sin conexión con el servidor" : e.message; }
    // Solo la lista: el formulario puede estar a medio escribir.
    const host = document.getElementById("ann-list");
    if (host) host.innerHTML = listHTML();
    const cuantos = document.querySelector('[data-dif-vista="publicados"] .n');
    if (cuantos && anuncios) cuantos.textContent = activos().length;
  }

  const activos = () => (anuncios || []).filter((a) => a.active);
  // Los botones que verá la gente dependen de si hay enlace.
  const botones = () => (ann.link.trim() ? `<div class="pv-btn">Ver más</div><div class="pv-btn alt">Cerrar</div>` : `<div class="pv-btn">Siguiente</div>`);
  const nombre = (lista, k) => (lista.find(([x]) => x === k) || [k, k])[1];
  const resumen = () => [nombre(AUDS, ann.audience), ann.idioma !== "todos" && nombre(IDIOMAS, ann.idioma).toLowerCase(), ann.nuevos && "solo nuevos", ann.dur === "perm" ? "hasta que lo quites" : "con fecha de fin", ann.push && "con notificación"].filter(Boolean).join(", ");
  function syncAnn() {
    const g = (id) => document.getElementById(id);
    if (!g("ann-form")) return;
    ann = { type: document.querySelector('input[name="a-type"]:checked').value, title: g("a-title").value, text: g("a-text").value, audience: g("a-audience").value, idioma: g("a-idioma").value,
      nuevos: g("a-nuevos").checked, push: g("a-push").checked, dur: document.querySelector('input[name="a-dur"]:checked').value, fin: g("a-fin").value, link: g("a-link").value };
  }
  function listHTML() {
    if (!anuncios) return loadError ? `<p class="error" role="alert">${esc(loadError)}</p>` : `<div class="skel big"></div>`;
    const list = activos(), cuando = (a) => (a.ends_at ? `hasta el ${new Date(a.ends_at).toLocaleDateString("es-ES")}` : "hasta que lo quites");
    if (!list.length) return `<div class="empty">${dibujo("jardin")}<b>No hay anuncios activos</b></div>`;
    return `<ul class="pubs">${list.map((a) => `<li><span class="pill acc">${esc(nombre(KINDS, a.type))}</span><p style="margin:10px 0 4px"><strong>${esc(a.title)}</strong></p>
        <p class="meta">${esc([nombre(AUDS, a.audience), a.idioma && a.idioma !== "todos" && (a.idioma === "es" ? "español" : "italiano"), a.solo_nuevos && "solo nuevos", cuando(a), a.push_sent_at && `notificación enviada${a.push_enviados != null ? ` a ${a.push_enviados}` : ""}`].filter(Boolean).join(", "))}</p>
        <div class="r-acts r-gap">${!a.push_sent_at || a.push_enviados === 0 ? `<button type="button" class="btn ghost sm" data-push="${esc(a.announcement_id)}">${a.push_sent_at ? "Reenviar notificación" : "Enviar notificación"}</button>` : ""}<button type="button" class="link r-bad" data-desactivar="${esc(a.announcement_id)}">Quitar</button></div></li>`).join("")}</ul>`;
  }
  function view() {
    const opts = (items, val) => items.map(([v, l]) => `<option value="${v}"${v === val ? " selected" : ""}>${l}</option>`).join("");
    const aviso = annMsg ? `<p class="${annErr ? "error" : "banner"}" role="status">${esc(annMsg)}</p>` : "";
    const chips = filtro("data-dif-vista", [["nuevo", "Nuevo"], ["publicados", "Publicados", anuncios ? activos().length : 0]], vista, "Qué ver");
    if (vista === "publicados") return `<div class="r-host" id="difusion-host">${chips}${aviso}<section id="ann-list">${listHTML()}</section></div>`;
    return `<div class="r-host" id="difusion-host">${chips}
      <form id="ann-form" class="duo" novalidate>
        <section class="anuncio" aria-label="El anuncio, tal como se verá en la app">
          <label class="a-foto">${annPhoto ? `<span class="pv-img"><img src="${esc(annPhoto)}" alt="Foto del anuncio"></span>` : `<span>${icon("plus")}Añadir una foto</span>`}<input type="file" id="a-foto" accept="image/jpeg,image/png" aria-label="${annPhoto ? "Cambiar la foto" : "Añadir una foto"}"></label>
          <div class="a-caja">${annPhoto ? `<button type="button" class="link" id="a-quitar-foto" style="justify-self:start">Quitar la foto</button>` : ""}
            <div class="tipos" role="radiogroup" aria-label="Tipo">${KINDS.map(([k, l]) => `<label><input type="radio" name="a-type" value="${k}"${ann.type === k ? " checked" : ""}>${l}</label>`).join("")}</div>
            <input class="a-libre" id="a-title" maxlength="100" value="${esc(ann.title)}" placeholder="Título" aria-label="Título" autocomplete="off">
            <textarea class="a-libre" id="a-text" rows="3" maxlength="500" placeholder="Texto, si hace falta" aria-label="Texto">${esc(ann.text)}</textarea>
            <div id="pv-host" aria-hidden="true">${botones()}</div></div></section>
        <div class="col">
          ${mas("a-quien", `<span><b>A quién y hasta cuándo</b><br><span class="opt" id="a-resumen">${esc(resumen())}</span></span>`, `
            <label class="field">Para<select id="a-audience">${opts(AUDS, ann.audience)}</select></label>
            <label class="field">Idioma<select id="a-idioma">${opts(IDIOMAS, ann.idioma)}</select></label>
            <label class="check"><input type="checkbox" id="a-nuevos" ${ann.nuevos ? "checked" : ""}> Solo personas registradas en los últimos 30 días</label>
            <fieldset><legend>Duración</legend>
              <label class="check"><input type="radio" name="a-dur" value="perm" ${ann.dur === "perm" ? "checked" : ""}> Hasta que lo quites</label>
              <label class="check"><input type="radio" name="a-dur" value="temp" ${ann.dur === "temp" ? "checked" : ""}> Hasta una fecha</label>
              <input class="in" type="datetime-local" id="a-fin" aria-label="Fecha de fin" value="${esc(ann.fin)}" ${ann.dur === "perm" ? "disabled hidden" : ""}></fieldset>
            <label class="field">Enlace<input id="a-link" type="url" placeholder="https://" value="${esc(ann.link)}" autocomplete="off"><span class="opt">Opcional. Añade el botón «Ver más».</span></label>`)}
          <label class="aviso" style="cursor:pointer"><span class="g">Avisar también al móvil<br><span class="opt">Una vez, a quien tiene las notificaciones activadas</span></span><input type="checkbox" id="a-push" ${ann.push ? "checked" : ""}></label>
          <button type="submit" class="btn" ${annBusy ? "disabled" : ""}>${annBusy ? "Publicando…" : "Publicar anuncio"}</button>
          ${aviso}
          <p class="note">Sale cada vez que alguien abre la app mientras siga activo. Máximo 3 a la vez.</p></div>
      </form></div>`;
  }
  function paint() {
    const host = document.getElementById("difusion-host");
    if (host) host.outerHTML = view();
  }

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
    const fail = (m) => { annMsg = m; annErr = true; paint(); };
    if (!body.title) return fail("Escribe un título.");
    if (!body.permanente) {
      if (!ann.fin) return fail("Pon la fecha de fin o elige permanente.");
      body.ends_at = new Date(ann.fin).toISOString();
    }
    if (ann.link.trim()) body.link = ann.link.trim();
    if (annPhoto) body.imagen_base64 = annPhoto;
    if (body.type === "sorteo" && !body.link) return fail("Un sorteo necesita el enlace a sus bases legales.");
    if (!confirm(`¿Publicar «${body.title}» para ${body.audience}${body.permanente ? " (permanente)" : ""}${body.enviar_push ? " y mandar la notificación al celular" : ""}?`)) return;
    annBusy = true; annMsg = ""; paint();
    try {
      const res = await fetch("/api/admin/anuncios", { method: "POST", headers: { "X-Admin-Token": token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join(". ") : (j.detail || `No se pudo publicar (${res.status})`));
      annMsg = "Anuncio publicado. Aparecerá en la app a quien corresponda." + (j.push ? ` Notificación enviada a ${j.push.enviados} personas.` : ""); annErr = false;
      ann = blankAnn(); annPhoto = ""; vista = "publicados";
      await load();
    } catch (err) {
      annMsg = err.message === "Failed to fetch" ? "Sin conexión con el servidor" : err.message; annErr = true;
    } finally {
      annBusy = false; paint();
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
      await load();
    } catch (err) {
      annMsg = err.message === "Failed to fetch" ? "Sin conexión con el servidor" : err.message; annErr = true;
    }
    paint();
  }
  async function quitarAnuncio(aid) {
    if (!confirm("¿Quitar este anuncio? Deja de aparecer en la app.")) return;
    try {
      const res = await fetch(`/api/admin/anuncios/${encodeURIComponent(aid)}/desactivar`, { method: "POST", headers: { "X-Admin-Token": token } });
      if (!res.ok) throw new Error(`No se pudo quitar (${res.status})`);
      annMsg = "Anuncio quitado."; annErr = false;
      await load();
    } catch (err) { annMsg = err.message; annErr = true; }
    paint();
  }

  // ---------- eventos ----------
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#difusion-host button");
    if (!b) return;
    if (b.dataset.difVista) { syncAnn(); vista = b.dataset.difVista; annMsg = ""; paint(); }
    else if (b.dataset.push) enviarPushAnuncio(b.dataset.push);
    else if (b.dataset.desactivar) quitarAnuncio(b.dataset.desactivar);
    else if (b.id === "a-quitar-foto") { syncAnn(); annPhoto = ""; paint(); }
  });
  document.addEventListener("submit", (e) => { if (e.target.id === "ann-form") publicarAnuncio(e); });
  // Escribir no vuelve a pintar el formulario: solo la vista previa.
  document.addEventListener("input", (e) => {
    if (!e.target.closest("#ann-form") || e.target.id === "a-foto") return;
    syncAnn();
    document.getElementById("pv-host").innerHTML = botones();
    document.getElementById("a-resumen").textContent = resumen();
  });
  document.addEventListener("change", async (e) => {
    if (e.target.name === "a-dur") { const f = document.getElementById("a-fin"); f.disabled = f.hidden = e.target.value === "perm"; syncAnn(); }
    if (e.target.id !== "a-foto" || !e.target.files[0]) return;
    syncAnn();
    try { annPhoto = await fotoComprimida(e.target.files[0]); annMsg = ""; }
    catch (err) { annMsg = err.message; annErr = true; }
    paint();
  });

  return {
    load,
    html() { syncAnn(); return view(); },
    busy: () => annBusy || !!document.getElementById("ann-form")?.contains(document.activeElement),
    reset() { ann = blankAnn(); annPhoto = ""; annMsg = ""; annErr = false; vista = "nuevo"; anuncios = null; loadError = ""; },
  };
})();
