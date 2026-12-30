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
prepara una respuesta con la IA (Gemini, no Grok, para no gastar créditos). En publicaciones de otras personas nada se publica solo: «Copiar y abrir» copia el texto y abre la publicación.

### Páginas de BE HAPPY: respuestas automáticas

Cada hora lee los comentarios y las publicaciones de los últimos 7 días en la página de Facebook de cada país, y en el
Instagram unido a ella. Si es una duda, responde solo, en el idioma de la persona, con la web y la línea «Respuesta
automática de BE HAPPY». Como mucho 40 al día, y nunca donde ya hay una respuesta. Se apaga en «Buscar».

Necesita una clave gratuita de Meta, que se pega en **Pedidos > Buscar > Conectar las páginas**. El servidor la comprueba
con Meta y la guarda cifrada (`backend/behappy/claves.py`). `META_ACCESS_TOKEN` en Render también vale; manda la del panel.

1. En developers.facebook.com, crear una aplicación de tipo empresa con la cuenta que administra las páginas.
2. En business.facebook.com > Configuración > Usuarios del sistema, crear uno y asignarle la aplicación y las cuatro páginas
   (y sus cuentas de Instagram) con control total.
3. Generar su clave, sin caducidad, con `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`,
   `pages_manage_engagement`, `instagram_basic`, `instagram_manage_comments` y `business_management`.
4. Pegarla en el panel.

Meta no deja leer desde un programa los grupos ni las publicaciones de otras personas: el panel abre el grupo de cada país.

### Búsqueda en otras publicaciones

- **YouTube:** clave gratuita de Google Cloud con «YouTube Data API v3». Se pega en «Conectar YouTube» (o `YOUTUBE_API_KEY` en Render).
  Italia busca más que los demás países (`YOUTUBE_POR_TEMA`). Se descartan las dudas confusas y las de fuera de Europa: por el país
  público del canal y, si no lo dice, por cómo escribe la persona.
- **Bluesky (opcional):** `BLUESKY_HANDLE` y `BLUESKY_APP_PASSWORD`, una contraseña de aplicación.
- **Threads:** `THREADS_ACCESS_TOKEN` con el permiso `threads_keyword_search` aprobado por Meta. Caduca a los 60 días.
- **Facebook, Instagram, X, LinkedIn y TikTok:** no dejan buscar gratis desde un programa. La pestaña «Buscar» abre la búsqueda
  del día en cada red con tu sesión; la duda se copia y se pega en «Pegar un pedido».
- Los textos de otras personas se borran a los 30 días.
