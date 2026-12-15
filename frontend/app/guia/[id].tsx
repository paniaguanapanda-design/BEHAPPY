import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api, imageSource } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { makeStyles, fonts } from "@/src/theme";
import { getGuide, startGuide, type GuideState } from "@/src/proPlan";
import { Loading } from "@/src/ui";

// Guia paso a paso con imagenes (BeHappy Pro). Al entrar se pide la guia: la primera vez la IA dibuja los pasos
// (unos 20 s) y mientras tanto ya se pueden leer; despues se abre al momento y no gasta otra guia del mes.
export default function Guia() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { t, lang } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const diag = useQuery({ queryKey: ["diagnosis", id, lang], queryFn: () => api<any>(`/diagnoses/${id}?lang=${lang}`) });
  const guide = useQuery({
    queryKey: ["guide", id],
    queryFn: () => getGuide(String(id)),
    refetchInterval: (q) => ((q.state.data as GuideState | undefined)?.guide?.status === "processing" ? 2000 : false),
  });
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const started = useRef(false);

  const start = async () => {
    setErr(null);
    try {
      qc.setQueryData(["guide", id], await startGuide(String(id)));
    } catch (e: any) {
      const m = e?.message;
      const limit = String(qc.getQueryData<GuideState>(["guide", id])?.limit ?? 5);
      setErr(m === "guide_limit" ? t("pg_none_left").replace("{m}", limit) : m === "pro_required" ? t("pp_title") : m || t("error_generic"));
    }
  };
  // Primera vez: si aun no existe la guia, se prepara al entrar
  useEffect(() => {
    if (!guide.data || started.current) return;
    started.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- arranca la peticion una sola vez al entrar
    if (!guide.data.guide) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guide.data]);

  if (diag.isLoading || guide.isLoading) return <Loading />;
  const d = diag.data || {};
  const steps: { title: string; detail: string }[] = (d.steps || []).slice(0, 8);
  const g = guide.data?.guide;
  const n = steps.length;
  const drawn = g ? g.steps.filter((s) => s.image_path).length : 0;
  const processing = !g || g.status === "processing";
  const missing = g && g.status !== "processing" && g.steps.some((s) => !s.image_path);
  const s = steps[i] || { title: "", detail: "" };
  const img = g?.steps[i]?.image_path;
  const last = i === n - 1;

  return (
    <View style={styles.root}>
      <View style={[styles.head, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headRow}>
          <Pressable testID="guide-back" onPress={() => (router.canGoBack() ? router.back() : router.replace(`/diagnosis/${id}`))} style={styles.back} hitSlop={8}>
            <Ionicons name="chevron-back" size={20} color="#fff" />
          </Pressable>
          <Text style={styles.headTitle} testID="guide-step-label">
            {t("pg_step").replace("{i}", String(i + 1)).replace("{n}", String(n))}
          </Text>
          <View style={{ width: 36 }} />
        </View>
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${n ? ((i + 1) / n) * 100 : 0}%` }]} />
        </View>
        {processing && !err ? (
          <Text style={styles.drawing} testID="guide-drawing">
            {t("pg_drawing").replace("{k}", String(drawn)).replace("{n}", String(n))}
          </Text>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 140 }}>
        {err ? (
          <View style={styles.errBox} testID="guide-error">
            <Text style={styles.errText}>{err}</Text>
          </View>
        ) : null}
        <View style={styles.card}>
          <View style={styles.imgBox}>
            {img ? (
              <Image source={imageSource(img)} style={styles.img} contentFit="cover" testID={`guide-image-${i}`} />
            ) : processing && !err ? (
              <View style={styles.center}>
                <ActivityIndicator color="#0E4A43" />
                <Text style={styles.wait}>{t("pg_wait")}</Text>
              </View>
            ) : (
              <View style={styles.center}>
                <Ionicons name="image-outline" size={34} color="#8AA39D" />
                <Text style={styles.wait}>{t("pg_img_failed")}</Text>
              </View>
            )}
            <View style={styles.num}>
              <Text style={styles.numText}>{i + 1}</Text>
            </View>
          </View>
          <View style={{ padding: 16 }}>
            <Text style={styles.title}>{s.title}</Text>
            {s.detail ? <Text style={styles.detail}>{s.detail}</Text> : null}
          </View>
        </View>
        {i === 0 && (d.safety_warnings || []).length > 0 ? (
          <View style={styles.warn}>
            <Text style={{ fontSize: 16 }}>⚠️</Text>
            <Text style={styles.warnText}>{d.safety_warnings[0]}</Text>
          </View>
        ) : null}
        {missing ? (
          <Pressable testID="guide-retry" onPress={start} style={styles.retry}>
            <Ionicons name="refresh" size={16} color="#0E4A43" />
            <Text style={styles.retryText}>{t("pg_retry")}</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={[styles.nav, { paddingBottom: insets.bottom + 16 }]}>
        <Pressable testID="guide-prev" disabled={i === 0} onPress={() => setI(i - 1)} style={[styles.navBtn, styles.prev, i === 0 && { opacity: 0.4 }]}>
          <Text style={styles.prevText}>‹ {t("pg_prev")}</Text>
        </Pressable>
        <Pressable
          testID="guide-next"
          onPress={() => (last ? (router.canGoBack() ? router.back() : router.replace(`/diagnosis/${id}`)) : setI(i + 1))}
          style={[styles.navBtn, styles.next]}
        >
          <Text style={styles.nextText} numberOfLines={1}>
            {last ? t("pg_finish") : `${t("pg_next")} ›`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: "#F7F8F5" },
  head: { backgroundColor: "#0E4A43", paddingHorizontal: 16, paddingBottom: 14 },
  headRow: { flexDirection: "row", alignItems: "center" },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
  headTitle: { flex: 1, textAlign: "center", color: "#fff", fontWeight: "800", fontSize: 16 },
  bar: { height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.2)", marginTop: 14, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: "#FFD23F", borderRadius: 4 },
  drawing: { color: "rgba(255,255,255,0.85)", fontSize: 12, marginTop: 8 },
  card: { backgroundColor: "#fff", borderRadius: 24, borderWidth: 1, borderColor: "#E3E8E4", overflow: "hidden" },
  imgBox: { aspectRatio: 1, backgroundColor: "#DDE9E6" },
  img: { width: "100%", height: "100%" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  wait: { color: "#4A6662", fontSize: 13, textAlign: "center" },
  num: { position: "absolute", left: 12, top: 12, width: 34, height: 34, borderRadius: 17, backgroundColor: "#FFD23F", alignItems: "center", justifyContent: "center" },
  numText: { fontWeight: "900", color: "#0E2A27", fontSize: 16 },
  title: { fontSize: 20, fontFamily: fonts.display, color: "#0E2A27" },
  detail: { fontSize: 15, color: "#4A6662", marginTop: 6, lineHeight: 21 },
  warn: { flexDirection: "row", gap: 10, alignItems: "center", backgroundColor: "#FFF3F0", borderColor: "#F6D2C8", borderWidth: 1, borderRadius: 18, padding: 14, marginTop: 12 },
  warnText: { flex: 1, fontSize: 13, color: "#0E2A27" },
  retry: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", marginTop: 14, padding: 12, borderRadius: 999, borderWidth: 1, borderColor: "#0E4A43" },
  retryText: { color: "#0E4A43", fontWeight: "800" },
  errBox: { backgroundColor: "#FFF3F0", borderRadius: 16, padding: 14, marginBottom: 12 },
  errText: { color: c.error, fontWeight: "700" },
  nav: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingTop: 12, backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E3E8E4" },
  navBtn: { flex: 1, minHeight: 52, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  prev: { backgroundColor: "#EEF2EF" },
  prevText: { fontWeight: "900", color: "#0E2A27", fontSize: 15 },
  next: { backgroundColor: "#FFD23F", flex: 1.4 },
  nextText: { fontWeight: "900", color: "#0E2A27", fontSize: 15 },
}));
