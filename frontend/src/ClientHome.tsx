// Inicio con cuenta: una pregunta, un boton grande y lo que queda a medias.
import React from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { AnnouncementPopup } from "@/src/AnnouncementPopup";
import { api } from "@/src/api";
import { RowLink, TextLink } from "@/src/answerUi";
import { track } from "@/src/analytics";
import { useAuth } from "@/src/auth";
import { isFixed } from "@/src/diagStatus";
import { useI18n } from "@/src/i18n";
import { InstallPrompt } from "@/src/InstallPrompt";
import { LocationBanner, LocationPrompt } from "@/src/LocationPrompt";
import { usesNativeTabs } from "@/src/navigation";
import { isProClient } from "@/src/proPlan";
import { PushBanner } from "@/src/PushAsk";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { fmtDate } from "@/src/time";
import { setPendingScanNote, type DiagnoseQuota } from "@/src/useDiagnose";

const QUESTIONS = [
  { key: "front_q_car", img: require("@/assets/images/portada/coche.webp") },
  { key: "front_q_garden", img: require("@/assets/images/portada/jardin.webp") },
  { key: "front_q_ideas", img: require("@/assets/images/portada/ideas.webp") },
] as const;

export function ClientHome() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const quota = useQuery({ queryKey: ["diag-quota"], queryFn: () => api<DiagnoseQuota>("/diagnoses/quota") }).data;
  const unread = useQuery({ queryKey: ["avisos"], queryFn: () => api<{ unread: number }>("/me/avisos") }).data?.unread ?? 0;
  const diags = useQuery({ queryKey: ["diagnoses"], queryFn: () => api<any[]>("/diagnoses"), enabled: isProClient(user) });
  const pending = (diags.data || []).filter((d) => d.kind === "fault" && !d.photo_unclear && !isFixed(d)).slice(0, 2);
  const left = quota && !quota.anon ? quota.remaining : null;

  const go = (cta: string, open: () => void) => () => {
    track("home_cta", { cta });
    open();
  };
  // Un ejemplo abre la camara con la pregunta ya escrita: solo falta la foto.
  const example = (question: string) => {
    setPendingScanNote(question);
    router.push("/scan");
  };

  return (
    <View style={styles.root} testID="client-home">
      <AnnouncementPopup />
      <LocationPrompt />
      <ScrollView contentContainerStyle={[styles.body, { paddingTop: insets.top + 12, paddingBottom: (usesNativeTabs ? insets.bottom : 0) + 28 }]}>
        <View style={styles.bar}>
          <View style={styles.logo}>
            <Image source={require("@/assets/images/logo-house-sun.png")} style={styles.logoImg} contentFit="contain" accessible={false} />
            <Text style={styles.logoText}>BeHappy</Text>
          </View>
          <Pressable testID="home-avisos" onPress={() => router.push("/avisos" as Href)} accessibilityRole="button" accessibilityLabel={unread ? `${t("avisos_title")}: ${unread}` : t("avisos_title")} style={styles.bell}>
            <Ionicons name="notifications-outline" size={22} color={colors.brandPrimary} />
            {unread ? <View style={styles.dot} /> : null}
          </Pressable>
        </View>
        <Text style={styles.title} testID="home-greeting" accessibilityRole="header">
          {t("hm_title").replace("{n}", (user?.name || "").split(" ")[0])}
        </Text>

        <Pressable testID="scan-problem-button" accessibilityRole="button" onPress={go("photo", () => router.push("/scan"))} style={({ pressed }) => [styles.hero, pressed && { transform: [{ scale: 0.98 }] }]}>
          <View style={styles.cam}>
            <Ionicons name="camera-outline" size={34} color={colors.onBrandPrimary} />
          </View>
          <View>
            <Text style={styles.heroTitle}>{t("hm_photo")}</Text>
            <Text style={styles.heroSub}>{t("hm_photo_sub")}</Text>
          </View>
        </Pressable>
        <TextLink testID="home-write" title={t("front_write")} onPress={go("write", () => router.push("/ask"))} />

        {pending.length ? (
          <View testID="home-pending">
            <Text style={styles.section}>{t("hm_pending")}</Text>
            {pending.map((d) => (
              <RowLink key={d.diagnosis_id} testID={`pending-${d.diagnosis_id}`} icon="build-outline" title={d.short_title || d[`title_${lang}`] || d.title || d.object} onPress={() => router.push(`/diagnosis/${d.diagnosis_id}` as Href)} />
            ))}
          </View>
        ) : null}

        <Text style={styles.section}>{t("hm_ask")}</Text>
        <View style={styles.examples}>
          {QUESTIONS.map((q) => {
            const text = t(q.key).replace(/[«»“”"]/g, "").trim();
            return (
              <Pressable key={q.key} testID={`example-${q.key}`} accessibilityRole="button" onPress={go("example", () => example(text))} style={({ pressed }) => [styles.example, pressed && { opacity: 0.8 }]}>
                <Image source={q.img} style={styles.exampleImg} contentFit="cover" accessible={false} />
                <Text style={styles.exampleText}>{text}</Text>
              </Pressable>
            );
          })}
        </View>

        {left != null && quota ? (
          <RowLink
            testID="home-quota"
            icon="scan-outline"
            title={left > 1 ? t("hm_left").replace("{n}", String(left)) : left === 1 ? t("hm_left1") : t("hm_left0").replace("{d}", fmtDate(quota.resets_at, lang))}
            onPress={() => router.push("/profile")}
          />
        ) : null}
        <InstallPrompt compact title={t("install_missing")} />
        <LocationBanner />
        <PushBanner />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  body: { paddingHorizontal: 20, gap: 14, width: "100%", maxWidth: 640, alignSelf: "center" },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  logo: { flexDirection: "row", alignItems: "center", gap: 8 },
  logoImg: { width: 34, height: 34 },
  logoText: { color: c.brandPrimary, fontFamily: fonts.display, fontSize: 20 },
  bell: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 10, right: 11, width: 10, height: 10, borderRadius: 5, backgroundColor: c.error },
  title: { fontSize: 30, lineHeight: 35, fontFamily: fonts.display, color: c.onSurface },
  hero: { backgroundColor: c.sun, borderRadius: 32, padding: 20, minHeight: 190, justifyContent: "space-between", gap: 18 },
  cam: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  heroTitle: { fontSize: 26, lineHeight: 31, fontFamily: fonts.display, color: c.onSun },
  heroSub: { fontSize: 15, lineHeight: 21, color: c.onSun },
  section: { fontSize: 18, fontFamily: fonts.displayMedium, color: c.onSurface },
  examples: { flexDirection: "row", gap: 10 },
  example: { flex: 1, gap: 6 },
  exampleImg: { width: "100%", aspectRatio: 1, borderRadius: 18, backgroundColor: c.surfaceTertiary },
  exampleText: { fontSize: 14, lineHeight: 19, fontWeight: "700", color: c.onSurface },
}));
