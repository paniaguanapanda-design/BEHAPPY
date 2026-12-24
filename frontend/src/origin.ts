// De que red y campana llega la persona (utm_* de los enlaces que publicamos). El servidor lo guarda al crear la cuenta.
// Vale el PRIMER origen. Va en la propia direccion (parametro bh_o) al saltar entre la web y la app o al abrir el
// navegador; solo se recuerda entre visitas (cookie bh_origen, 60 dias) si la persona acepto las cookies.
// Mismo formato que lib/origin.ts de la web: red~medio~campana~texto.
import { Platform } from "react-native";
import { getConsent } from "@/src/analytics";

export type Origin = { source: string; medium?: string; campaign?: string; content?: string };

const KEYS = ["source", "medium", "campaign", "content"] as const;
const PARAM = "bh_o";
const COOKIE = "bh_origen";
const VALUE_RE = /^[a-z0-9][a-z0-9_.-]{0,59}$/;

function build(values: (string | null | undefined)[]): Origin | null {
  const out: Partial<Origin> = {};
  KEYS.forEach((k, i) => {
    const v = (values[i] || "").trim().toLowerCase();
    if (VALUE_RE.test(v)) out[k] = v;
  });
  return out.source ? (out as Origin) : null;
}

export const packOrigin = (o: Origin) => KEYS.map((k) => o[k] ?? "").join("~");
const unpack = (v: string | null | undefined) => (v ? build(v.split("~")) : null);

export function originFromSearch(search: string): Origin | null {
  const p = new URLSearchParams(search);
  return unpack(p.get(PARAM)) ?? build(KEYS.map((k) => p.get(`utm_${k}`)));
}

/** La misma direccion con el origen puesto, para no perderlo al abrirla en otro navegador. */
export function withOrigin(url: string, o: Origin | null = getOrigin()): string {
  if (!o) return url;
  const u = new URL(url);
  u.searchParams.set(PARAM, packOrigin(o));
  return u.toString();
}

let visit: Origin | null = null; // el de esta visita; no se guarda en el dispositivo

function writeCookie(value: string, maxAge: number) {
  const h = window.location.hostname;
  const domain = h === "be-happyapp.com" || h.endsWith(".be-happyapp.com") ? "; Domain=.be-happyapp.com" : "";
  document.cookie = `${COOKIE}=${value}; Max-Age=${maxAge}; Path=/; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}${domain}`;
}

function remembered(): Origin | null {
  const m = document.cookie.match(/(?:^|;\s*)bh_origen=([^;]+)/);
  return m ? unpack(decodeURIComponent(m[1])) : null;
}

/** Guarda el origen si la persona acepto las cookies; si las rechazo, lo borra. Llamar tambien al contestar el aviso. */
export function rememberOrigin() {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const consent = getConsent();
  if (consent === "denied" && remembered()) writeCookie("", 0);
  if (consent === "granted" && visit && !remembered()) writeCookie(encodeURIComponent(packOrigin(visit)), 60 * 86400);
}

/** Llamar al abrir la app, antes de cualquier redireccion (que quita los parametros de la direccion). */
export function captureOrigin() {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  try {
    visit = originFromSearch(window.location.search);
    rememberOrigin();
  } catch {
    /* sin origen, la app funciona igual */
  }
}

export function getOrigin(): Origin | null {
  if (Platform.OS !== "web" || typeof document === "undefined") return null;
  try {
    return remembered() ?? visit;
  } catch {
    return visit;
  }
}
