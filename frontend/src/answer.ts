// Lo que comparten la respuesta, los pasos, el logro y la otra solucion.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { CATEGORIES, useI18n } from "@/src/i18n";
import { queryClient } from "@/src/query-client";
import { setSignupReason } from "@/src/postLogin";

export type Light = "go" | "care" | "stop";
/** El semaforo: lo decide la dificultad. Lo que no se reconoce cuenta como peligroso. */
export const lightOf = (difficulty: string | undefined): Light => (difficulty === "easy" ? "go" : difficulty === "medium" || difficulty === "hard" ? "care" : "stop");

export type Step = { title: string; detail: string };
/** Lo que es de un profesional no lleva pasos, aunque el servidor los mandara. */
export const stepsOf = (d: any): Step[] => (d && lightOf(d.difficulty) !== "stop" ? d.steps || [] : []);

export const eur = (v: number, lang: string) => {
  const n = Number.isInteger(v) ? String(v) : v.toFixed(2);
  return lang === "en" ? `€${n}` : `${n.replace(".", ",")} €`;
};

export function useDiagnosis(id: string) {
  const { lang } = useI18n();
  return useQuery({
    queryKey: ["diagnosis", id, lang],
    queryFn: () => api<any>(`/diagnoses/${id}?lang=${lang}`),
    // El servidor analiza por detras: se vuelve a preguntar mientras siga en ello.
    refetchInterval: (query) => ((query.state.data as any)?.status === "processing" ? 1500 : false),
  });
}

export async function sendHelped(id: string, helped: "yes" | "no") {
  await api(`/diagnoses/${id}/feedback`, { body: { helped } });
  queryClient.invalidateQueries({ queryKey: ["diagnosis", id] });
  queryClient.invalidateQueries({ queryKey: ["diagnoses"] });
}

/** «Que venga alguien»: con cuenta, a los expertos de su zona; sin cuenta, primero la cuenta. Sin oficio, no hay a quien llamar. */
export function useHire(d: any): (() => void) | null {
  const router = useRouter();
  const { user } = useAuth();
  if (!d || !(CATEGORIES as readonly string[]).includes(d.category)) return null;
  return () => {
    if (user) return router.push({ pathname: "/specialists", params: { category: d.category, diag: d.diagnosis_id } });
    setSignupReason("pro", `/specialists?category=${encodeURIComponent(d.category)}&diag=${encodeURIComponent(d.diagnosis_id)}`);
    router.push("/login");
  };
}
