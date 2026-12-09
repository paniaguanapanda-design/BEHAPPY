// Analitica de la web (Google Analytics 4 + Microsoft Clarity) con consentimiento.
// - No se carga NADA hasta que la persona acepta (cookie bh_consent=granted).
// - La cookie se comparte con www.be-happyapp.com (Domain=.be-happyapp.com): una sola eleccion para los dos sitios.
// - ?no_track=1 en la URL apaga la analitica en ese navegador (para las pruebas del equipo); ?no_track=0 la vuelve a encender.
// - En la app nativa (Android/iOS) todas las funciones no hacen nada.
import { Platform } from "react-native";

const GA_ID = "G-P2L091S8CJ";
const CLARITY_ID = "zoitq6l08i";
const CONSENT_COOKIE = "bh_consent";
const NO_TRACK_KEY = "bh_no_track";

type W = Window & { dataLayer?: unknown[]; gtag?: (...a: unknown[]) => void; clarity?: (...a: unknown[]) => void };
const isWeb = Platform.OS === "web" && typeof window !== "undefined" && typeof document !== "undefined";
const w = (isWeb ? window : {}) as W;

export type Consent = "granted" | "denied" | null;

function readCookie(name: string): string | null {
  if (!isWeb) return null;
  const m = document.cookie.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}

function writeCookie(name: string, value: string, days = 180) {
  const base = `${name}=${encodeURIComponent(value)}; Max-Age=${days * 86400}; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  const h = location.hostname;
  document.cookie = h === "be-happyapp.com" || h.endsWith(".be-happyapp.com") ? `${base}; Domain=.be-happyapp.com` : base;
}

export function getConsent(): Consent {
  const v = readCookie(CONSENT_COOKIE);
  return v === "granted" || v === "denied" ? v : null;
}

/** Trafico interno: se marca una vez en el navegador con ?no_track=1 y se quita con ?no_track=0. */
export function isNoTrack(): boolean {
  if (!isWeb) return false;
  try {
    return localStorage.getItem(NO_TRACK_KEY) === "1";
  } catch {
    return false;
  }
}

function applyNoTrackParam() {
  try {
    const v = new URLSearchParams(location.search).get("no_track");
    if (v === "1") localStorage.setItem(NO_TRACK_KEY, "1");
    else if (v === "0") localStorage.removeItem(NO_TRACK_KEY);
  } catch {
    /* sin almacenamiento: se ignora */
  }
}

let loaded = false;
let pendingUser: { id: string; role?: string } | null = null;

export const analyticsLoaded = () => loaded;

/** Carga GA4 y Clarity. Solo si hay consentimiento y no es trafico interno. */
export function loadAnalytics() {
  if (!isWeb || loaded || getConsent() !== "granted" || isNoTrack()) return;
  loaded = true;

  // Microsoft Clarity
  (function (c: any, l: Document, a: string, r: string, i: string) {
    c[a] = c[a] || function (...args: unknown[]) { (c[a].q = c[a].q || []).push(args); };
    const t = l.createElement(r) as HTMLScriptElement;
    t.async = true;
    t.src = "https://www.clarity.ms/tag/" + i;
    const y = l.getElementsByTagName(r)[0];
    y.parentNode?.insertBefore(t, y);
  })(window, document, "clarity", "script", CLARITY_ID);
  // Senal de consentimiento para Clarity. En Italia (EEE) Clarity exige esta llamada: sin ella trabaja en "modo sin
  // consentimiento", asigna un id nuevo a CADA pagina vista y no guarda la sesion (por eso salen 1 pagina por sesion,
  // 0 % recurrentes y el identify() no sirve). Solo se llega aqui si la persona acepto el aviso, que habla solo de
  // analitica: por eso la publicidad va denegada. Va antes de cargar el script: la llamada queda en cola y se procesa primero.
  w.clarity?.("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });

  // Google Analytics 4
  w.dataLayer = w.dataLayer || [];
  w.gtag = function () {
    (w.dataLayer as unknown[]).push(arguments);
  };
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(s);
  w.gtag("js", new Date());
  w.gtag("config", GA_ID);

  // Etiquetas para filtrar en Clarity: navegador interno y sistema
  const ua = navigator.userAgent;
  setTag("inapp", /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|BytedanceWebview|Line\/|Snapchat|Twitter/i.test(ua) ? "yes" : "no");
  setTag("os", /android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) ? "ios" : "other");

  if (pendingUser) identify(pendingUser.id, pendingUser.role);
}

export function initAnalytics() {
  if (!isWeb) return;
  applyNoTrackParam();
  loadAnalytics();
}

export function setConsent(v: "granted" | "denied") {
  if (!isWeb) return;
  writeCookie(CONSENT_COOKIE, v);
  if (v === "granted") loadAnalytics();
  // Si ya estaba cargada y la persona rechaza, Clarity borra su cookie y deja de guardar sesiones.
  else if (loaded) w.clarity?.("consentv2", { ad_Storage: "denied", analytics_Storage: "denied" });
}

/** Evento en GA4 y en Clarity. Si no hay consentimiento o todavia no cargo, no se envia nada. */
export function track(name: string, params?: Record<string, string | number | boolean>) {
  if (!loaded) return;
  w.gtag?.("event", name, params ?? {});
  w.clarity?.("event", name);
}

export function setTag(key: string, value: string) {
  if (!loaded) return;
  w.clarity?.("set", key, value);
  w.gtag?.("set", "user_properties", { [key]: value });
}

/** Liga las visitas a una persona con el id interno (nunca el correo). */
export function identify(userId: string, role?: string) {
  pendingUser = { id: userId, role };
  if (!loaded) return;
  w.gtag?.("set", { user_id: userId });
  w.clarity?.("identify", userId);
  if (role) setTag("role", role);
}

export function resetIdentity() {
  pendingUser = null;
  if (!loaded) return;
  w.gtag?.("set", { user_id: null });
}
