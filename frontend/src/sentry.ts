import * as Sentry from "@sentry/react";

// Errores de la app web en Sentry. Sin EXPO_PUBLIC_SENTRY_DSN no hace nada (local y tests).
const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? "").trim();

if (dsn) {
  Sentry.init({
    dsn,
    environment: __DEV__ ? "development" : "production",
    tracesSampleRate: __DEV__ ? 1.0 : 0.1,
  });
}

export { Sentry };
