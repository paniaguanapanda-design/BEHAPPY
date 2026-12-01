import { useEffect } from "react";
import { api } from "@/src/api";

// Avisa al servidor en que idioma usa la app la persona, para mostrarle los pop-ups en su idioma.
export function useLanguageSync(userId: string | null, lang: string) {
  useEffect(() => {
    if (!userId) return;
    api("/me/idioma", { method: "POST", body: { lang } }).catch(() => {});
  }, [userId, lang]);
}
