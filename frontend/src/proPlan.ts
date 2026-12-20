// BeHappy Pro para clientes (5,99 €/mes, 20 escaneos, informe PDF y coste por material). Las pantallas se ocultan
// hasta que el cobro con Stripe este listo en Render: EXPO_PUBLIC_PRO_PLAN=1 las enseña.
import { Linking, Platform } from "react-native";
import { api, API } from "@/src/api";
import type { User } from "@/src/auth";

export const PRO_PLAN_ENABLED = process.env.EXPO_PUBLIC_PRO_PLAN === "1";
export const isProClient = (u: User | null | undefined) => u?.plan === "pro";
// Solo se paga desde la web (Stripe Checkout). En la app nativa de las tiendas no se ofrece el pago.
export const CAN_PAY_HERE = Platform.OS === "web";

function go(url: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
  else Linking.openURL(url);
}

/** Abre Stripe Checkout; al terminar Stripe vuelve a /profile?pro=ok&session_id=... */
export async function startProCheckout(lang: string) {
  const { url } = await api<{ url: string }>("/pro/checkout", { method: "POST", body: { lang } });
  go(url);
}

/** Portal de Stripe: cambiar tarjeta, ver facturas o cancelar. */
export async function openProPortal() {
  const { url } = await api<{ url: string }>("/pro/portal", { method: "POST" });
  go(url);
}

/** Al volver del pago: activa Pro sin esperar al aviso de Stripe. */
export const confirmPro = (sessionId: string) =>
  api<{ plan: "free" | "pro" }>("/pro/confirm", { method: "POST", body: { session_id: sessionId } });

/** Descarga el informe PDF de un diagnostico (enlace firmado que dura unos minutos). */
export async function downloadReport(diagnosisId: string, lang: string) {
  const { url } = await api<{ url: string }>(`/diagnoses/${diagnosisId}/pdf-link?lang=${lang}`, { method: "POST" });
  go(API.replace(/\/api$/, "") + url);
}

// Guias con fotos (fase 2): la IA elige para cada paso una foto real de un banco comun que crece solo.
export type GuideState = {
  guide: null | { status: "processing" | "done" | "failed"; steps: { img_id: string | null }[] };
};
export const getGuide = (id: string) => api<GuideState>(`/diagnoses/${id}/guide`);
export const startGuide = (id: string) => api<GuideState>(`/diagnoses/${id}/guide`, { method: "POST" });
/** Las fotos del banco son genericas y publicas: se piden sin sesion y se guardan en cache. */
export const bankImage = (imgId: string) => ({ uri: `${API}/bank/${imgId}`, cacheKey: `bank-${imgId}` });

/** El historial es de Pro: si el servidor dice «pro_required» no tiene sentido reintentar. */
export const retryUnlessPro = (failures: number, e: unknown) => (e as Error)?.message !== "pro_required" && failures < 2;
export const isProRequired = (e: unknown) => (e as Error)?.message === "pro_required";
