import { uploadForm } from "@/src/utils/upload";
import { shrinkForUpload } from "@/src/compressImage";
import { getDeviceId } from "@/src/device";

// The web app (app.be-happyapp.com) calls the backend through its own domain: Vercel forwards /api/* to the
// server (see vercel.json), so the browser never makes a cross-origin request.
const SAME_ORIGIN_API = process.env.EXPO_PUBLIC_API_SAME_ORIGIN === "1" && typeof window !== "undefined";
export const API = SAME_ORIGIN_API ? "/api" : `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export const setToken = (t: string | null) => {
  token = t;
};
export const getToken = () => token;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

// Render (plan gratis) duerme el servidor: el primer acceso puede tardar 30-60 s y, sin limite, la app se quedaba
// cargando sin fin. Pasado el tiempo se corta con un mensaje claro; las lecturas (GET) se reintentan una vez porque
// repetirlas no cambia nada. Las escrituras no se reintentan solas: podrian duplicarse.
export const REQUEST_TIMEOUT_MS = 45_000;
const RETRY_DELAY_MS = 1_500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchOnce(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e: any) {
    // Codigos que la app traduce al mostrarlos (ver toast.tsx)
    throw new Error(e?.name === "AbortError" ? "network_timeout" : "network_error");
  } finally {
    clearTimeout(timer);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = opts.method ?? (opts.body ? "POST" : "GET");
  const device = await getDeviceId();
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-BeHappy-Client": "app",
      "X-BeHappy-Device": device, // sin cuenta: el servidor cuenta los escaneos gratis de este dispositivo
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  };
  let res: Response;
  try {
    res = await fetchOnce(`${API}${path}`, init);
    if (method === "GET" && [502, 503, 504].includes(res.status)) throw new Error("network_error"); // servidor despertando
  } catch (e) {
    if (method !== "GET") throw e;
    await sleep(RETRY_DELAY_MS);
    res = await fetchOnce(`${API}${path}`, init);
  }
  if (res.status === 401 && token) onUnauthorized?.();
  if (!res.ok) {
    let msg: unknown;
    try {
      msg = (await res.json()).detail;
    } catch {}
    throw new Error(typeof msg === "string" ? msg : `Error ${res.status}`);
  }
  return res.json();
}

export type ImageSrc = { uri: string; headers?: Record<string, string>; cacheKey?: string };

// The session token travels in the Authorization header, never inside the image address.
export function imageSource(p?: string | null): ImageSrc | undefined {
  if (!p) return undefined;
  if (/^(https?:|data:|file:|content:|blob:)/.test(p)) return { uri: p };
  return { uri: `${API}/files/${p}`, headers: token ? { Authorization: `Bearer ${token}` } : undefined, cacheKey: p };
}

export async function uploadImage(uri: string, mimeType?: string | null): Promise<string> {
  const small = await shrinkForUpload(uri);
  const res = await uploadForm(`${API}/upload`, {
    headers: { "X-BeHappy-Client": "app", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    files: { file: { uri: small, name: "photo.jpg", mimeType: small === uri ? (mimeType ?? "image/jpeg") : "image/jpeg" } },
  });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  return (await res.json()).path;
}

export async function uploadRequestPhoto(uri: string, mimeType?: string | null): Promise<string> {
  const headers: Record<string, string> = { "X-BeHappy-Client": "app" };
  if (token) headers.Authorization = "Bearer " + token;
  const res = await uploadForm(`${API}/requests/photos`, {
    headers,
    files: { file: { uri, name: "request-photo.jpg", mimeType: mimeType ?? "image/jpeg" } },
  });
  if (!res.ok) {
    let message = `Photo upload failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") message = body.detail;
    } catch {}
    throw new Error(message);
  }
  return (await res.json()).path;
}
