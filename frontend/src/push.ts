import { useEffect } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { api } from "@/src/api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

// ---- App nativa (Expo) ----
async function sendToken(lang: string) {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "BeHappy",
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: "#0B5C55",
    });
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  await api("/push/token", { body: { token: data, lang } });
}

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
export async function enablePush(lang: string): Promise<boolean> {
  try {
    if (Platform.OS === "web") return await enableWeb();
    let p = await Notifications.getPermissionsAsync();
    if (!p.granted && p.canAskAgain) p = await Notifications.requestPermissionsAsync();
    if (!p.granted) return false;
    await sendToken(lang);
    return true;
  } catch {
    return false;
  }
}

// Estado del permiso para el banner: "ask" = se puede pedir; "blocked" = ya lo nego y solo se cambia en los ajustes.
export async function pushPermissionState(): Promise<"ask" | "blocked" | "granted" | "unsupported"> {
  try {
    if (Platform.OS === "web") {
      if (!webSupported()) return "unsupported";
      if (Notification.permission === "granted") return "granted";
      return Notification.permission === "denied" ? "blocked" : "ask";
    }
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return "granted";
    return p.canAskAgain ? "ask" : "blocked";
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
    if (Platform.OS === "web") return webSupported() && Notification.permission === "granted";
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

// Con sesion iniciada: refresca el registro si ya habia permiso, y abre el chat o el aviso al tocar la notificacion.
export function usePushSetup(userId: string | null, lang: string) {
  useEffect(() => {
    if (!userId) return;
    if (Platform.OS === "web") {
      // Solo refresca la suscripcion si el permiso ya estaba dado; nunca pide permiso sin que la persona lo pida.
      if (webSupported() && Notification.permission === "granted") enableWeb().catch(() => {});
      return;
    }
    pushAllowed().then((ok) => {
      if (ok) sendToken(lang).catch(() => {});
    });
    const open = (data: any) => {
      if (data?.conversation_id) router.push({ pathname: "/chat/[id]", params: { id: String(data.conversation_id) } });
      else if (data?.type === "nearby") router.push("/pro-stats");
      else if (data?.type === "notice") router.push("/avisos" as any);
    };
    // Opened from a notification while closed: wait for the welcome screen to finish first.
    const first = setTimeout(
      () => Notifications.getLastNotificationResponseAsync().then((r) => r && open(r.notification.request.content.data)),
      1800,
    );
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data));
    return () => {
      clearTimeout(first);
      sub.remove();
    };
  }, [userId, lang]);
}
