import React, { useMemo, useState } from "react";
import { Pressable, RefreshControl, SectionList, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api, imageSource } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { localPhotos } from "@/src/localPhotos";
import { diagTag, isFixed } from "@/src/diagStatus";
import { isProRequired, retryUnlessPro } from "@/src/proPlan";
import { Button } from "@/src/ui";
import { fmtDate } from "@/src/time";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type Filter = "all" | "open" | "fixed";
const LOCALE = { it: "it-IT", es: "es-ES", en: "en-GB", fr: "fr-FR", pt: "pt-PT" } as const;

// Perfil > Mis diagnosticos: todo el historial por meses, con filtro y estado. Sustituye a la pestaña Historial.
export default function Diagnoses() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ["diagnoses"], queryFn: () => api<any[]>("/diagnoses"), retry: retryUnlessPro });
  // El historial es de Pro: sin Pro el servidor lo cierra (los diagnosticos no se borran, vuelven al hacerse Pro).
  const locked = isProRequired(q.error);
  const [filter, setFilter] = useState<Filter>("all");

  const all = useMemo(() => q.data || [], [q.data]);
  const fixed = all.filter(isFixed).length;
  const sections = useMemo(() => {
    const shown = all.filter((d) => (filter === "all" ? true : filter === "fixed" ? isFixed(d) : !isFixed(d)));
    const byMonth = new Map<string, any[]>();
    for (const d of shown) {
      const k = String(d.created_at || "").slice(0, 7);
      byMonth.set(k, [...(byMonth.get(k) || []), d]);
    }
    return [...byMonth.entries()].map(([k, data]) => {
      const date = new Date(`${k}-01T12:00:00`);
      const title = isNaN(date.getTime()) ? k : date.toLocaleDateString(LOCALE[lang], { month: "long", year: "numeric" });
      return { title, data };
    });
  }, [all, filter, lang]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/profile"));
  const chips: { k: Filter; label: string; n: number }[] = [
    { k: "all", label: t("hist_all"), n: all.length },
    { k: "open", label: t("hist_open"), n: all.length - fixed },
    { k: "fixed", label: t("hist_fixed"), n: fixed },
  ];

  return (
    <View style={styles.root}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="diagnoses-back" onPress={back} style={styles.back} hitSlop={8} accessibilityRole="button">
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>{t("pf_my_diag")}</Text>
      </View>
      {locked ? (
        <View style={styles.lock} testID="history-locked">
          <Ionicons name="lock-closed-outline" size={30} color={colors.brandPrimary} />
          <Text style={styles.lockTitle}>{t("hist_pro_title")}</Text>
          <Text style={styles.lockText}>{t("hist_pro_text")}</Text>
          <Button testID="history-go-pro" title={t("hist_pro_cta")} icon="star" onPress={() => router.push("/piano-pro" as Href)} />
        </View>
      ) : null}
      <View style={[styles.chips, locked && { display: "none" }]}>
        {chips.map((c) => (
          <Pressable key={c.k} testID={`diagnoses-filter-${c.k}`} onPress={() => setFilter(c.k)} style={[styles.chip, filter === c.k && styles.chipOn]}>
            <Text style={[styles.chipText, filter === c.k && styles.chipTextOn]}>
              {c.label} {c.n}
            </Text>
          </Pressable>
        ))}
      </View>
      <SectionList
        testID="history-list"
        style={locked ? { display: "none" } : undefined}
        sections={sections}
        keyExtractor={(d) => d.diagnosis_id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={q.refetch} tintColor={colors.brandPrimary} />}
        ListEmptyComponent={
          q.isLoading ? null : (
            <Text style={styles.empty} testID="history-empty">
              {all.length ? t("hist_empty_filter") : t("no_recent")}
            </Text>
          )
        }
        renderSectionHeader={({ section }) => <Text style={styles.month}>{section.title}</Text>}
        renderItem={({ item: d }) => {
          const photo = localPhotos[d.diagnosis_id] ? { uri: localPhotos[d.diagnosis_id] } : imageSource(d.image_path);
          const ok = isFixed(d);
          return (
            <Pressable
              testID={`history-item-${d.diagnosis_id}`}
              onPress={() => router.push({ pathname: "/diagnosis/[id]", params: { id: d.diagnosis_id } })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
            >
              {photo ? <Image source={photo} style={styles.thumb} contentFit="cover" /> : <View style={styles.thumb} />}
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.rowTitle} numberOfLines={2}>
                  {d[`title_${lang}`] || d.title}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {diagTag(d, t)} · {fmtDate(d.created_at, lang)}
                </Text>
                <View style={[styles.state, ok ? styles.stateOk : styles.stateOpen]}>
                  <Text style={[styles.stateText, { color: ok ? colors.success : "#8A6A00" }]}>{ok ? t("hist_state_fixed") : t("hist_state_open")}</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 8 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 24, fontFamily: fonts.display, color: c.onSurface },
  chips: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 6, flexWrap: "wrap" },
  chip: { paddingHorizontal: 14, minHeight: 38, justifyContent: "center", borderRadius: 999, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  chipOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontSize: 14, fontWeight: "700", color: c.onSurface },
  chipTextOn: { color: c.onBrandPrimary },
  month: { fontSize: 12, fontWeight: "800", letterSpacing: 1, textTransform: "uppercase", color: c.muted, marginTop: 16, marginBottom: 8, marginLeft: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, marginBottom: 10, borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  thumb: { width: 64, height: 64, borderRadius: 14, backgroundColor: c.surfaceTertiary },
  rowTitle: { fontSize: 15, fontWeight: "700", color: c.onSurface },
  rowSub: { fontSize: 12, color: c.muted },
  state: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  stateOk: { backgroundColor: "#DDF3E6" },
  stateOpen: { backgroundColor: c.sunSoft },
  stateText: { fontSize: 11, fontWeight: "800" },
  empty: { fontSize: 15, color: c.muted, textAlign: "center", padding: 24, lineHeight: 22 },
  lock: { margin: 16, padding: 20, gap: 12, alignItems: "center", borderRadius: 24, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  lockTitle: { fontSize: 20, fontFamily: fonts.display, color: c.onSurface, textAlign: "center" },
  lockText: { fontSize: 15, color: c.muted, textAlign: "center", lineHeight: 22 },
}));
