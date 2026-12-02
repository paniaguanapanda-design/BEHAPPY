import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { enablePush, pushAllowed } from "@/src/push";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { Button } from "@/src/ui";

// Tarjeta al final del diagnostico: es el momento en que la persona mas quiere saber como sigue.
// Solo sale si aun no hay permiso de notificaciones. La X la aplaza 7 dias.
const SNOOZE_KEY = "push_ask_snooze_until";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export function PushAskCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = useI18n();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"ask" | "done" | "fail">("ask");

  useEffect(() => {
    let alive = true;
    Promise.all([pushAllowed(), storage.getItem(SNOOZE_KEY, 0)]).then(([allowed, until]) => {
      if (alive) setShow(!allowed && !(Number(until) > Date.now()));
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!show) return null;

  const later = () => {
    setShow(false);
    storage.setItem(SNOOZE_KEY, Date.now() + SNOOZE_MS);
  };

  const enable = async () => {
    setBusy(true);
    const ok = await enablePush(lang);
    setBusy(false);
    setState(ok ? "done" : "fail");
  };

  return (
    <View style={styles.card} testID="push-ask-card">
      <View style={styles.head}>
        <View style={styles.icon}>
          <Ionicons name="notifications" size={18} color={colors.onBrandPrimary} />
        </View>
        <Text style={styles.title}>{t("diag_push_title")}</Text>
        {state !== "done" ? (
          <Pressable onPress={later} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("not_now")} testID="push-ask-close">
            <Ionicons name="close" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {state === "done" ? (
        <Text style={styles.text}>{t("diag_push_done")}</Text>
      ) : (
        <>
          <Text style={styles.text}>{t("diag_push_text")}</Text>
          {state === "fail" ? <Text style={styles.fail}>{t("avisos_push_fail")}</Text> : null}
          <Button title={t("diag_push_btn")} icon="notifications-outline" onPress={enable} loading={busy} testID="push-ask-enable" />
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border, borderRadius: 16, padding: 14, gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 16, fontFamily: fonts.display, color: c.onSurface },
  text: { fontSize: 14, color: c.muted, lineHeight: 20 },
  fail: { fontSize: 14, color: c.error, fontWeight: "600" },
}));
