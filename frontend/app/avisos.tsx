import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { queryClient } from "@/src/query-client";
import { enablePush, pushAllowed } from "@/src/push";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { fmtDate } from "@/src/time";

// Seguimientos de tus diagnosticos (a la semana). Al abrir la pantalla quedan leidos.
export default function Avisos() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t, lang } = useI18n();
  const q = useQuery({ queryKey: ["avisos"], queryFn: () => api<any>("/me/avisos") });
  const [push, setPush] = useState<boolean | null>(null);
  const [pushFail, setPushFail] = useState(false);

  useEffect(() => {
    pushAllowed().then(setPush);
    api("/me/avisos/read", { method: "POST" })
      .then(() => queryClient.invalidateQueries({ queryKey: ["avisos"] }))
      .catch(() => {});
  }, []);

  const items: any[] = q.data?.items || [];

  return (
    <View style={styles.root}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="avisos-back" onPress={() => router.back()} style={styles.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>{t("avisos_title")}</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}>
        {push === false ? (
          <Pressable
            testID="avisos-enable-push"
            onPress={async () => {
              const ok = await enablePush(lang);
              setPush(ok);
              setPushFail(!ok);
            }}
            style={styles.card}
          >
            <Text style={styles.subject}>{t("avisos_push_ask")}</Text>
            <Text style={styles.text}>{t("avisos_push_sub")}</Text>
          </Pressable>
        ) : null}
        {pushFail ? <Text style={styles.note}>{t("avisos_push_fail")}</Text> : null}
        {q.data && !items.length ? <Text style={styles.note}>{t("avisos_empty")}</Text> : null}
        {items.map((n) => (
          <Pressable key={n.notice_id} testID={`aviso-${n.notice_id}`} style={styles.card} disabled={!n.diagnosis_id} onPress={() => router.push(`/diagnosis/${n.diagnosis_id}` as Href)}>
            <Text style={styles.date}>{fmtDate(n.created_at, lang)}</Text>
            <Text style={styles.subject}>{n.subject}</Text>
            <Text style={styles.text}>{n.text}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  top: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 4 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 20, fontFamily: fonts.display, color: c.onSurface },
  body: { padding: 16, gap: 12 },
  note: { fontSize: 14, color: c.muted, lineHeight: 20 },
  card: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, gap: 6 },
  date: { fontSize: 12, color: c.muted },
  subject: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  text: { fontSize: 15, color: c.onSurface, lineHeight: 22 },
}));
