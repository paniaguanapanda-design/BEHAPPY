import { storage } from "@/src/utils/storage";

// Id aleatorio del dispositivo: deja escanear sin cuenta (3 al mes) y, al crear cuenta, pasar esos diagnosticos a ella.
// No es una huella del navegador: si se borran los datos se crea otro (el servidor limita tambien por red).
const KEY = "device_id";
let cached: string | null = null;
let pending: Promise<string> | null = null;

function randomHex32(): string {
  const bytes = new Uint8Array(16);
  const c: Crypto | undefined = (globalThis as any).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getDeviceId(): Promise<string> {
  if (cached) return Promise.resolve(cached);
  pending ??= (async () => {
    const stored = await storage.getItem(KEY, null);
    const id = typeof stored === "string" && /^[a-f0-9]{32}$/.test(stored) ? stored : randomHex32();
    if (id !== stored) await storage.setItem(KEY, id);
    cached = id;
    return id;
  })();
  return pending;
}
