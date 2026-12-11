import React, { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n, type TKey } from "@/src/i18n";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { InstallPrompt } from "@/src/InstallPrompt";
import { LangToggle } from "@/src/LangToggle";
import { Button } from "@/src/ui";

// «Guida»: que puede y que no puede hacer la app, como hacer una buena foto, escaneos, notificaciones e instalacion.
// Sin cuenta ocupa el sitio de Home en la barra (Home era la unica pantalla y el boton no hacia nada).
type IconName = React.ComponentProps<typeof Ionicons>["name"];
const SECTIONS: { key: string; icon: IconName }[] = [
  { key: "what", icon: "sparkles-outline" },
  { key: "not", icon: "hand-left-outline" },
  { key: "cam", icon: "camera-outline" },
  { key: "scans", icon: "scan-outline" },
  { key: "push", icon: "notifications-outline" },
  { key: "install", icon: "download-outline" },
  { key: "account", icon: "person-circle-outline" },
];

export default function Guide() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>("what");

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: 140, paddingHorizontal: 16, gap: 12 }}>
      <View style={styles.head}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.title}>{t("guide_title")}</Text>
          <Text style={styles.sub}>{t("guide_sub")}</Text>
        </View>
        <LangToggle />
      </View>
      {SECTIONS.map((s) => {
        const on = open === s.key;
        return (
          <View key={s.key} style={styles.card} testID={`guide-${s.key}`}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: on }}
              onPress={() => setOpen(on ? null : s.key)}
              style={styles.cardHead}
              testID={`guide-${s.key}-toggle`}
            >
              <View style={[styles.icon, s.key === "not" && { backgroundColor: colors.surfaceTertiary }]}>
                <Ionicons name={s.icon} size={20} color={s.key === "not" ? colors.onSurface : colors.onSun} />
              </View>
              <Text style={styles.cardTitle}>{t(`guide_${s.key}_t` as TKey)}</Text>
              <Ionicons name={on ? "chevron-up" : "chevron-down"} size={20} color={colors.muted} />
            </Pressable>
            {on ? (
              <View style={styles.body}>
                {t(`guide_${s.key}_b` as TKey)
                  .split("\n")
                  .map((line, i) => (
                    <View key={i} style={styles.line}>
                      <Text style={styles.dot}>•</Text>
                      <Text style={styles.text}>{line}</Text>
                    </View>
                  ))}
                {s.key === "install" ? <InstallPrompt compact /> : null}
              </View>
            ) : null}
          </View>
        );
      })}
      <Button title={t("guide_cta")} icon="camera" onPress={() => router.push("/scan")} testID="guide-scan" />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 4 },
  title: { fontSize: 26, lineHeight: 30, fontFamily: fonts.display, color: c.onSurface },
  sub: { fontSize: 15, color: c.muted, lineHeight: 21 },
  card: { borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, overflow: "hidden" },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  icon: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.sun, alignItems: "center", justifyContent: "center" },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: "800", color: c.onSurface },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
  line: { flexDirection: "row", gap: 8 },
  dot: { fontSize: 15, lineHeight: 22, color: c.brandPrimary, fontWeight: "900" },
  text: { flex: 1, fontSize: 15, lineHeight: 22, color: c.onSurfaceTertiary },
}));
