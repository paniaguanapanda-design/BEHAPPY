// Difusión: anuncios que salen dentro de la app y su notificación al móvil. Datos en /api/admin/anuncios.
// Usa las piezas de app.js.
const Difusion = (() => {
  const KINDS = [["novedad", "Novedad"], ["promocion", "Promoción"], ["evento", "Evento"], ["sorteo", "Sorteo"]];
  const AUDS = [["todos", "Todos"], ["clientes", "Solo clientes"], ["especialistas", "Solo especialistas"]];
  const IDIOMAS = [["todos", "Todos los idiomas"], ["es", "Solo español"], ["it", "Solo italiano"]];
  const blankAnn = () => ({ type: "novedad", title: "", text: "", audience: "todos", idioma: "todos", nuevos: false, push: false, dur: "perm", fin: "", link: "" });
  let ann = blankAnn(), annPhoto = "", annBusy = false, annMsg = "", annErr = false;
  let anuncios = null, loadError = "";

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
  }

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
  function listHTML() {
    if (!anuncios) return `<header class="card-h"><h3>Publicados ahora</h3></header>${loadError ? `<p class="error" role="alert">${esc(loadError)}</p>` : `<div class="skel big"></div>`}`;
    const list = anuncios.filter((a) => a.active);
    const kindName = (t) => (KINDS.find(([k]) => k === t) || [t, t])[1];
    const audName = (t) => (AUDS.find(([k]) => k === t) || [t, t])[1];
    const cuando = (a) => (a.ends_at ? `hasta ${new Date(a.ends_at).toLocaleDateString("es-ES")}` : "permanente");
    return `
            <header class="card-h"><h3>Publicados ahora (${list.length})</h3></header>
            ${list.length ? `<ul class="pubs">${list.map((a) => `<li><div style="min-width:0"><strong>${esc(a.title)}</strong>
                <div class="meta">${esc(kindName(a.type))} · ${esc(audName(a.audience))}${a.idioma && a.idioma !== "todos" ? " · " + (a.idioma === "es" ? "español" : "italiano") : ""}${a.solo_nuevos ? " · solo nuevos" : ""}${a.push_sent_at ? " · notificación enviada" + (a.push_enviados != null ? " a " + a.push_enviados : "") : ""} · ${cuando(a)}</div></div>
                <span style="display:flex;gap:12px;flex:none">${!a.push_sent_at || a.push_enviados === 0 ? `<button class="link" data-push="${esc(a.announcement_id)}">${a.push_sent_at ? "Reenviar notificación" : "Enviar notificación"}</button>` : ""}<button class="link" data-desactivar="${esc(a.announcement_id)}">Quitar</button></span></li>`).join("")}</ul>`
              : `<div class="empty">${icon("megaphone")}<b>No hay anuncios activos</b><span>Publica el primero con el formulario.</span></div>`}`;
  }
  function view() {
    const opts = (items, val) => items.map(([v, l]) => `<option value="${v}"${v === val ? " selected" : ""}>${l}</option>`).join("");
    return `
      <div class="adsplit" id="difusion-host">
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
          <section class="card" id="ann-list">
            ${listHTML()}
          </section>
        </div>
      </div>`;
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
      ann = blankAnn(); annPhoto = "";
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
    if (b.dataset.push) enviarPushAnuncio(b.dataset.push);
    else if (b.dataset.desactivar) quitarAnuncio(b.dataset.desactivar);
    else if (b.id === "a-quitar-foto") { syncAnn(); annPhoto = ""; paint(); }
  });
  document.addEventListener("submit", (e) => { if (e.target.id === "ann-form") publicarAnuncio(e); });
  // Escribir no vuelve a pintar el formulario: solo la vista previa.
  document.addEventListener("input", (e) => {
    if (!e.target.closest("#ann-form") || e.target.id === "a-foto") return;
    syncAnn();
    document.getElementById("pv-host").innerHTML = previewHTML();
  });
  document.addEventListener("change", async (e) => {
    if (e.target.name === "a-dur") { document.getElementById("a-fin").disabled = e.target.value === "perm"; syncAnn(); }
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
    reset() { ann = blankAnn(); annPhoto = ""; annMsg = ""; annErr = false; anuncios = null; loadError = ""; },
  };
})();
