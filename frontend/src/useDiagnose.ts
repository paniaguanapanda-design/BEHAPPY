import { useState } from "react";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { api } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useToast } from "@/src/toast";
import { queryClient } from "@/src/query-client";
import { compressToBase64 } from "@/src/compressImage";
import { localPhotos } from "@/src/localPhotos";
import { lastPositionIfAllowed } from "@/src/position";
import { track } from "@/src/analytics";
import { setSignupReason } from "@/src/postLogin";
import type { ContextAsk } from "@/src/ContextSheet";

let pendingScanNote = "";

export function setPendingScanNote(note: string) {
  pendingScanNote = note;
}

export function takePendingScanNote() {
  const note = pendingScanNote;
  pendingScanNote = "";
  return note;
}

export type DiagnoseQuota = { limit: number; used: number; remaining: number; resets_at: string; anon?: boolean };

export function useDiagnose() {
  const [analyzing, setAnalyzing] = useState(false);
  // Foto sin descripcion: antes de analizar se pregunta «¿Que le pasa?» (ContextSheet). Quien ya escribio, pasa directo.
  const [ask, setAsk] = useState<ContextAsk | null>(null);
  const router = useRouter();
  const { lang, t } = useI18n();
  const toast = useToast();
  // Cuota mensual: cuantos diagnosticos le quedan a la persona (ver backend, /diagnoses/quota).
  const quotaQuery = useQuery({ queryKey: ["diag-quota"], queryFn: () => api<DiagnoseQuota>("/diagnoses/quota") });
  const quota = quotaQuery.data;

  const quotaReachedMessage = (q: DiagnoseQuota) => {
    const date = new Date(q.resets_at).toLocaleDateString(lang === "it" ? "it-IT" : lang === "en" ? "en-GB" : lang === "fr" ? "fr-FR" : lang === "pt" ? "pt-PT" : "es-ES", { day: "numeric", month: "long" });
    return t("quota_reached").replace("{limit}", String(q.limit)).replace("{date}", date);
  };

  // Without an account, running out of free scans opens the account wall instead of a "come back next month" toast.
  const toAccountWall = () => {
    setSignupReason("quota", "/scan");
    router.push("/login");
  };

  const run = async (uri: string | null, width?: number, height?: number, replace = false, note?: string): Promise<boolean> => {
    let description = note?.trim();
    if (!uri && !description) {
      toast(t("request_note_required"), "error");
      return false;
    }
    if (quota && quota.remaining <= 0) {
      if (quota.anon) toAccountWall();
      else toast(quotaReachedMessage(quota), "error");
      return false;
    }
    if (uri && !description) {
      const extra = await new Promise<string | null>((resolve) => setAsk({ uri, resolve }));
      setAsk(null);
      if (extra === null) return false; // cerro la pregunta: vuelve a la camara sin gastar nada
      description = extra.trim() || undefined;
    }
    setAnalyzing(true);
    try {
      const [base64, pos] = await Promise.all([
        uri ? compressToBase64(uri, width, height) : Promise.resolve(null),
        lastPositionIfAllowed(),
      ]);
      // The position (only if already allowed) lets nearby specialists of that trade get an alert; it is not shown to anyone.
      const d = await api<{ diagnosis_id: string }>("/diagnose", {
        body: { ...(base64 ? { image_base64: base64 } : {}), ...(description ? { note: description } : {}), language: lang, ...(pos ?? {}) },
      });
      track("diagnosis_submit", { has_photo: !!base64, has_note: !!description });
      if (uri) localPhotos[d.diagnosis_id] = uri;
      // The server answers at once with the id and analyses in the background; the diagnosis screen polls it.
      queryClient.invalidateQueries({ queryKey: ["diagnoses"] });
      queryClient.invalidateQueries({ queryKey: ["diag-quota"] });
      const target = { pathname: "/diagnosis/[id]" as const, params: { id: d.diagnosis_id } };
      if (replace) router.replace(target);
      else router.push(target);
      return true;
    } catch (e: any) {
      if (e?.message === "monthly_limit") {
        // El servidor ya no deja: refresca la cuota y explica cuando se renueva.
        const fresh = await quotaQuery.refetch();
        if (fresh.data?.anon) {
          toAccountWall();
          return false;
        }
        toast(fresh.data ? quotaReachedMessage(fresh.data) : t("quota_reached_short"), "error");
      } else {
        toast(e?.message || t("error_generic"), "error");
      }
      return false;
    } finally {
      setAnalyzing(false);
    }
  };

  const pickFromGallery = async (replace = false, note?: string) => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (a) return await run(a.uri, a.width, a.height, replace, note);
    return false;
  };

  return { analyzing, run, pickFromGallery, quota, ask };
}
