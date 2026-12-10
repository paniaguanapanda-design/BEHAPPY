import React from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { useToast } from "@/src/toast";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const BENEFITS = [
  { emoji: "📷", t: "pp_b1", s: "pp_b1s" },
  { emoji: "🧰", t: "pp_b2", s: "pp_b2s" },
  { emoji: "📄", t: "pp_b3", s: "pp_b3s" },
  { emoji: "💶", t: "pp_b4", s: "pp_b4s" },
] as const;

const ROWS: { k: string; free: string; pro: string }[] = [
  { k: "pp_row_scans", free: "10", pro: "20" },
  { k: "pp_row_materials", free: "✓", pro: "✓" },
  { k: "pp_row_chat", free: "✓", pro: "✓" },
  { k: "pp_row_guides", free: "–", pro: "✓" },
  { k: "pp_row_pdf", free: "–", pro: "✓" },
];

// BeHappy Pro para clientes. El boton de pago se conecta a Stripe en la fase 1; hasta entonces avisa que llega pronto.
export default function PianoPro() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useI18n();
  const toast = useToast();
  const close = () => (router.canGoBack() ? router.back() : router.replace("/profile"));

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        <LinearGradient colors={["#FFD23F", "#FFB800"]} style={[styles.hero, { paddingTop: insets.top + 16 }]}>
          <Pressable testID="pro-plan-close" onPress={close} style={[styles.close, { top: insets.top + 12 }]} hitSlop={8} accessibilityRole="button">
            <Ionicons name="close" size={20} color={colors.onSun} />
          </Pressable>
          <Text style={styles.star}>⭐</Text>
          <Text style={styles.title}>{t("pp_title")}</Text>
          <Text style={styles.price}>
            <Text style={styles.priceBig}>{t("pp_price")}</Text> {t("pp_per")}
          </Text>
          <Text style={styles.nolock}>{t("pp_nolock")}</Text>
        </LinearGradient>

        <View style={styles.card}>
          {BENEFITS.map((b, i) => (
            <View key={b.t} style={[styles.ben, i > 0 && styles.sep]}>
              <View style={styles.benIcon}>
                <Text style={{ fontSize: 18 }}>{b.emoji}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.benTitle}>{t(b.t)}</Text>
                <Text style={styles.benSub}>{t(b.s)}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <View style={styles.cmpRow}>
            <Text style={styles.cmpLabel} />
            <Text style={[styles.cmpCol, styles.cmpHead]}>{t("pp_free")}</Text>
            <Text style={[styles.cmpCol, styles.cmpHead]}>PRO</Text>
          </View>
          {ROWS.map((r) => (
            <View key={r.k} style={[styles.cmpRow, styles.sep]}>
              <Text style={styles.cmpLabel}>{t(r.k)}</Text>
              <Text style={styles.cmpCol}>{r.free}</Text>
              <Text style={styles.cmpCol}>{r.pro}</Text>
            </View>
          ))}
        </View>

        <Pressable testID="pro-plan-activate" onPress={() => toast(t("pp_soon"))} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.9 }]} accessibilityRole="button">
          <Text style={styles.ctaText}>{t("pp_cta")}</Text>
        </Pressable>
        <Text style={styles.fine}>{t("pp_fine")}</Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: "#FFF8DD" },
  hero: { alignItems: "center", paddingHorizontal: 20, paddingBottom: 26, borderBottomLeftRadius: 36, borderBottomRightRadius: 36 },
  close: { position: "absolute", left: 16, width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(14,42,39,0.1)", alignItems: "center", justifyContent: "center" },
  star: { fontSize: 46, marginTop: 8 },
  title: { fontSize: 28, fontFamily: fonts.display, color: c.onSun, marginTop: 4 },
  price: { fontSize: 16, fontWeight: "700", color: c.onSun, marginTop: 4 },
  priceBig: { fontSize: 30, fontFamily: fonts.display },
  nolock: { fontSize: 13, color: c.onSun, marginTop: 4 },
  card: { marginHorizontal: 16, marginTop: 14, backgroundColor: "#FFFFFF", borderRadius: 22, borderWidth: 1, borderColor: "#F0E3B0", overflow: "hidden" },
  sep: { borderTopWidth: 1, borderTopColor: "#F6EED0" },
  ben: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  benIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: c.sunSoft, alignItems: "center", justifyContent: "center" },
  benTitle: { fontSize: 15, fontWeight: "700", color: "#0E2A27" },
  benSub: { fontSize: 12, color: "#4A6662", marginTop: 1 },
  cmpRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 10 },
  cmpLabel: { flex: 1, fontSize: 13, color: "#0E2A27" },
  cmpCol: { width: 64, textAlign: "center", fontSize: 13, fontWeight: "800", color: "#0E2A27" },
  cmpHead: { fontSize: 11, color: "#5E7A75", letterSpacing: 0.6 },
  cta: { marginHorizontal: 16, marginTop: 18, minHeight: 54, borderRadius: 999, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  ctaText: { color: c.onBrandPrimary, fontSize: 16, fontWeight: "900" },
  fine: { textAlign: "center", fontSize: 12, color: "#6B6B4A", marginTop: 10, paddingHorizontal: 24, lineHeight: 17 },
}));
