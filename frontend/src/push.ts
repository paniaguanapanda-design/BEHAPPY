import { useEffect } from "react";
import { Platform } from "react-native";
import { api } from "@/src/api";

// Avisos del navegador o de la pantalla de inicio (web push). La app solo se publica como web.
// ---- App web (navegador o pantalla de inicio) ----
function webSupported(): boolean {
  return (
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function keyToBytes(base64url: string): Uint8Array {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// Suscribe este navegador a los avisos y lo guarda en el servidor. Solo se llama tras pulsar un boton.
async function enableWeb(): Promise<boolean> {
  if (!webSupported()) return false;
  if (Notification.permission !== "granted") {
    const p = await Notification.requestPermission();
    if (p !== "granted") return false;
  }
  const info = await api<{ key: string; enabled: boolean }>("/push/web/key");
  if (!info.enabled || !info.key) return false;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(info.key) as BufferSource });
  }
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
  await api("/push/web", { body: { endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth } });
  return true;
}

// Pide permiso (solo cuando tiene sentido: al activar avisos) y registra el celular o navegador.
export async function enablePush(_lang?: string): Promise<boolean> {
  try {
    return await enableWeb();
  } catch {
    return false;
  }
}

// Estado del permiso para el banner: "ask" = se puede pedir; "blocked" = ya lo nego y solo se cambia en los ajustes.
export async function pushPermissionState(): Promise<"ask" | "blocked" | "granted" | "unsupported"> {
  try {
    if (!webSupported()) return "unsupported";
    if (Notification.permission === "granted") return "granted";
    return Notification.permission === "denied" ? "blocked" : "ask";
  } catch {
    return "unsupported";
  }
}

// Vuelve a registrar este telefono si el permiso ya estaba dado. Nunca pregunta: preguntar sin un toque ni explicacion
// hace que Chrome lo oculte o lo bloquee, y luego ya no se puede activar desde la app.
export async function refreshPush(lang: string): Promise<void> {
  if (await pushAllowed()) await enablePush(lang);
}

export async function pushAllowed(): Promise<boolean> {
  try {
    return webSupported() && Notification.permission === "granted";
  } catch {
    return false;
  }
}

// Con sesion iniciada: refresca el registro si ya habia permiso. Nunca pide permiso por su cuenta: eso lo hace el
// banner (PushAsk.tsx) cuando la persona toca. Abrir la app desde un aviso lo gestiona el service worker (sw.js).
export function usePushSetup(userId: string | null, _lang: string) {
  useEffect(() => {
    if (!userId) return;
    if (webSupported() && Notification.permission === "granted") enableWeb().catch(() => {});
  }, [userId]);
}
