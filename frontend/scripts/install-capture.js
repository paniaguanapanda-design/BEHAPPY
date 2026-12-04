// Se mete inline en el <head> de dist/index.html (ver inject-head.mjs), antes de que cargue la app.
// Chrome lanza "beforeinstallprompt" muy pronto: si nadie lo escucha en ese momento se pierde y la tarjeta
// «Instalar» no puede abrir el dialogo de instalacion del navegador (solo le quedan los pasos manuales).
// Aqui se guarda en window.__bip; "bip-change" avisa a la tarjeta (src/InstallPrompt.tsx) cuando llega el
// anuncio o cuando el navegador confirma con "appinstalled" que la app ya esta instalada.
window.__bip = null;
window.addEventListener("beforeinstallprompt", function (e) {
  e.preventDefault();
  window.__bip = e;
  window.dispatchEvent(new Event("bip-change"));
});
window.addEventListener("appinstalled", function () {
  window.__bip = null;
  window.__bipInstalled = true;
  window.dispatchEvent(new Event("bip-change"));
});
