# BE HAPPY Redes

Aplicación privada para las redes sociales de BE HAPPY, separada del panel de administración. Instalable en el móvil,
sin dependencias ni compilación (HTML, CSS y JS).

- **Secciones:** Pedidos, Difusión (anuncios dentro de la app), Cifras, Tareas y Textos.
- **Dirección:** https://redes.be-happyapp.com (proyecto `behappy-redes` en Vercel, carpeta raíz `redes-web`).
- **Acceso:** la misma clave `ADMIN_TOKEN` del servidor en Render. Se guarda solo en el dispositivo donde la escribes.
- **Datos:** `/api/admin/redes`, `/api/admin/altas-origen`, `/api/admin/pedidos` y `/api/admin/anuncios`; Vercel reenvía `/api/*` a Render.
- No la indexan los buscadores.

## Pedidos de ayuda

Busca una vez al día, en italiano, español, francés y portugués, dudas recientes de casa, auto, jardín y hogar, y
prepara una respuesta con la IA (Gemini, no Grok, para no gastar créditos). Nada se publica solo: «Copiar y abrir» copia el texto y abre la publicación.

- **YouTube:** clave gratuita de Google Cloud con «YouTube Data API v3» en `YOUTUBE_API_KEY` (Render).
- **Bluesky (opcional):** `BLUESKY_HANDLE` y `BLUESKY_APP_PASSWORD`, una contraseña de aplicación.
- **Threads:** `THREADS_ACCESS_TOKEN` con el permiso `threads_keyword_search` aprobado por Meta. Caduca a los 60 días.
- **Facebook, Instagram, X, LinkedIn y TikTok:** no dejan buscar gratis desde un programa. «Buscar en tus redes» abre la búsqueda
  del día en cada red con tu sesión; la duda se copia y se pega en «Pegar un pedido».
- Los textos de otras personas se borran a los 30 días.
