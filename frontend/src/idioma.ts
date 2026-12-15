import { useEffect } from "react";
import { api } from "@/src/api";

// Avisa al servidor en que idioma usa la app la persona, para mostrarle los pop-ups en su idioma.
export function useLanguageSync(userId: string | null, lang: string) {
  useEffect(() => {
    if (!userId) return;
    api("/me/idioma", { method: "POST", body: { lang } }).catch(() => {});
  }, [userId, lang]);
}

// Texto por idioma: it/es/fr/pt (y en si se da; si no, cae a es). Para pantallas con pocos textos propios.
export type Tx = { it: string; es: string; fr: string; pt: string; en?: string };
export const pick = (lang: string, o: Tx): string => (o as Record<string, string | undefined>)[lang] ?? o.es;
