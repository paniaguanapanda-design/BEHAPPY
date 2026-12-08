// Expo "output: single" (SPA) genera un index.html con <head> minimo y no usa app/+html.tsx.
// Este paso, despues de "expo export", mete en dist/index.html el titulo, las metaetiquetas para
// buscadores y redes, el manifiesto de la app instalable, el script que capta la instalacion, el registro del service worker y
// translate="no" (para que Chrome no traduzca la app y pise el idioma elegido dentro de ella).
import { readFileSync, writeFileSync } from "node:fs";

// Script que capta el anuncio de instalacion del navegador (se queda en un archivo para poder probarlo).
const INSTALL_CAPTURE = readFileSync("scripts/install-capture.js", "utf8").trim();

const file = "dist/index.html";
let html = readFileSync(file, "utf8");

const TITLE = "BE HAPPY: diagnosi dei guasti di casa con una foto";
const DESC = "Fotografa un guasto di casa e l'IA ti dice cosa succede e come ripararlo. Ti mette in contatto con specialisti vicino a te.";
const URL = "https://app.be-happyapp.com/";
const IMG = "https://app.be-happyapp.com/icons/icon-512.png";

const head = `
    <title>${TITLE}</title>
    <meta name="description" content="${DESC}" />
    <meta name="robots" content="index, follow" />
    <meta name="google" content="notranslate" />
    <meta name="msvalidate.01" content="77AC020623A559189F1D198736241F57" />
    <link rel="canonical" href="${URL}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="BE HAPPY" />
    <meta property="og:locale" content="it_IT" />
    <meta property="og:title" content="${TITLE}" />
    <meta property="og:description" content="${DESC}" />
    <meta property="og:url" content="${URL}" />
    <meta property="og:image" content="${IMG}" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${TITLE}" />
    <meta name="twitter:description" content="${DESC}" />
    <meta name="twitter:image" content="${IMG}" />
    <script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "MobileApplication",
      name: "BE HAPPY",
      description: DESC,
      applicationCategory: "LifestyleApplication",
      operatingSystem: "Android, Web",
      inLanguage: "es",
      url: URL,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    })}</script>
    <link rel="manifest" href="/manifest.webmanifest" />
    <meta name="theme-color" content="#0B5C55" />
    <link rel="icon" type="image/png" sizes="48x48" href="/icons/favicon-48.png" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="BE HAPPY" />
    <script>${INSTALL_CAPTURE}</script>
    <script>window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script>
    <script defer src="/_vercel/insights/script.js"></script>
    <script type="text/javascript">
        (function(c,l,a,r,i,t,y){
            c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
            t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
            y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
        })(window, document, "clarity", "script", "zoitq6l08i");
    </script>
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-P2L091S8CJ"></script>
    <script>
        window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        gtag("js", new Date());
        gtag("config", "G-P2L091S8CJ");
    </script>
    <script>if ("serviceWorker" in navigator && location.hostname !== "localhost") { window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); }); }</script>
`;

// Quita lo que Expo ya puso (titulo viejo) para no duplicar etiquetas
html = html.replace(/<title>[\s\S]*?<\/title>/, "");
html = html.replace(/<html lang="[^"]*"/, '<html lang="it" translate="no"');
if (!html.includes("</head>")) throw new Error("dist/index.html sin </head>");
html = html.replace("</head>", `${head}  </head>`);

// Texto legible sin JavaScript: la app se pinta con JS, y muchos buscadores y asistentes de IA
// solo leen el HTML inicial. Va oculto visualmente (no tapa la app) y dice lo mismo que la web.
const AEO_INTRO = `
<div id="aeo-intro" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">
  <h1>BE HAPPY: diagnosi dei guasti di casa con una foto</h1>
  <p>BE HAPPY è una app web. Carica una foto di un guasto di casa (un rubinetto che perde, una infiltrazione nel soffitto, muffa, una caldaia in blocco, un termosifone freddo o uno scarico lento) e l'IA spiega cosa può essere, quanto è urgente e i passi da seguire se puoi risolverlo da solo.</p>
  <p>Se non è sicuro farlo da soli (gas, caldaie o impianto elettrico complesso), la app lo indica e consiglia uno specialista della tua provincia. Disponibile in italiano, spagnolo e inglese.</p>
  <ul>
    <li><a href="/it/ayuda/">Aiuto</a></li>
    <li><a href="/it/ayuda/domande-frequenti.html">Domande frequenti</a></li>
    <li><a href="/guide/">Guide</a></li>
  </ul>
</div>`;
if (!html.includes("<body>")) throw new Error("dist/index.html sin <body>");
html = html.replace("<body>", `<body>${AEO_INTRO}`);
writeFileSync(file, html);
console.log("inject-head: OK");
