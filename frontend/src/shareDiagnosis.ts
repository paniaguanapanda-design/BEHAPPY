// Compartir un diagnostico (viral): enlace localizado con utm_source=share y texto listo para WhatsApp/Facebook.
// Nunca incluye datos personales: ni foto, ni nota de la persona, ni id del diagnostico.
export type ShareLang = "es" | "it" | "en" | "fr" | "pt";
// Lo que la persona cuenta al compartir: le sirvio el diagnostico o ya lo reparo.
export type ShareOutcome = "helped" | "fixed";

// La web por pais: Italia en la raiz, el resto en su carpeta. Ingles comparte la raiz italiana.
const PATH: Record<ShareLang, string> = { it: "/", en: "/", es: "/es", fr: "/fr", pt: "/pt" };

export function shareUrl(lang: string): string {
  const path = PATH[(lang as ShareLang)] ?? "/";
  return `https://be-happyapp.com${path}?utm_source=share&utm_medium=diagnosis&utm_campaign=diagnostico_compartido`;
}

export function shareText(template: string, title: string, verdict: string, lang: string, outcome = ""): string {
  return template
    .replace("{outcome}", outcome.trim())
    .replace("{title}", (title || "").trim())
    .replace("{verdict}", (verdict || "").trim())
    .replace("{url}", shareUrl(lang));
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function facebookUrl(lang: string): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl(lang))}`;
}
