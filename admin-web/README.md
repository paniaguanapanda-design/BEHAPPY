# BE HAPPY Admin

Panel privado de BE HAPPY: personas activas, diagnósticos, uso de la IA, especialistas, solicitudes y ferreterías.
Es una web aparte de la app pública, instalable en el móvil, sin dependencias ni compilación (HTML, CSS y JS).

- **Dirección:** https://admin.be-happyapp.com (proyecto `behappy-admin` en Vercel, carpeta raíz `admin-web`).
- **Acceso:** la clave `ADMIN_TOKEN` del servidor en Render. Se guarda solo en el dispositivo donde la escribes.
- **Datos:** `GET /api/admin/stats` del servidor; Vercel reenvía `/api/*` a Render (ver `vercel.json`).
- **Instalar:** en Android/Chrome, botón «Instalar» del panel o menú ⋮ → «Instalar aplicación».
  En iPhone/Safari: Compartir → «Añadir a pantalla de inicio».
- No la indexan los buscadores (`robots.txt`, `X-Robots-Tag` y `<meta name="robots">`).

## Pedidos de ayuda (Difusión → Pedidos)

Busca una vez al día, en italiano, español, francés y portugués, dudas recientes de casa, auto, jardín y hogar, y
prepara una respuesta con la IA. Nada se publica solo: «Copiar y abrir» copia el texto y abre la publicación.

- **YouTube:** clave gratuita de Google Cloud con «YouTube Data API v3» en `YOUTUBE_API_KEY` (Render).
- **Bluesky (opcional):** `BLUESKY_HANDLE` y `BLUESKY_APP_PASSWORD`, una contraseña de aplicación.
- **X (de pago):** `X_BEARER_TOKEN`. Lee como mucho 40 publicaciones al día (0,20 $), una vez al día.
- **Threads:** `THREADS_ACCESS_TOKEN` con el permiso `threads_keyword_search` aprobado por Meta. Caduca a los 60 días.
- **Facebook, Instagram, LinkedIn y TikTok:** no dejan buscar desde un programa. «Buscar en tus redes» abre la búsqueda
  del día en cada red con tu sesión; la duda se copia y se pega en «Pegar un pedido».
- Los textos de otras personas se borran a los 30 días.
