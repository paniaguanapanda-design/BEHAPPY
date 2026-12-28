# BE HAPPY

App web que diagnostica problemas del hogar con una foto usando IA.

## Tecnologia
- App web: Expo / React Native para web (carpeta `frontend`), desplegada en Vercel (`behappy-app`). `/api` se reenvia al servidor en Render.
- Panel de administracion: `admin-web`, app web instalable aparte.
- Redes sociales: `redes-web`, app web instalable aparte (pedidos de ayuda, anuncios de la app, cifras, tareas y textos).
- Servidor: FastAPI + MongoDB (carpeta `backend`), desplegado en Render.
- IA: Grok (xAI) como proveedor principal y Google Gemini como reserva.
- Fotos y documentos: S3 o Cloudflare R2 en produccion; carpeta local en desarrollo.
- Membresia: Stripe (en la web). Los pagos se pasan a mano a la cuenta del titular.
- Errores: Sentry, activo solo si esta definido `SENTRY_DSN`.

## Seguridad
Los archivos .env nunca se suben a Git.

## Pruebas del backend
Desde `backend`, instala las dependencias de desarrollo y ejecuta la suite:

```bash
python -m pip install -r requirements-test.txt
python -m pytest
```

Las pruebas usan una base MongoDB separada (`MONGO_URL` y `DB_NAME`).

La promocion de registro web requiere que `WEB_PROXY_KEY` este configurada de forma privada tanto en el backend como en el proxy web.
