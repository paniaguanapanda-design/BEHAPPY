import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { useAuth } from "@/src/auth";
import { useToast } from "@/src/toast";
import { enablePush, pushAllowed, pushPermissionState } from "@/src/push";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { Button } from "@/src/ui";

// Banner de inicio (igual que el de ubicacion): pide el permiso de notificaciones con un toque.
// Un toque abre la pregunta del navegador o del telefono; la X lo aplaza 3 dias.
const BANNER_SNOOZE_KEY = "push_banner_snooze_until";
const BANNER_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

export function PushBanner({ variant }: { variant?: "chat" } = {}) {
  const styles = useBannerStyles();
  const { colors } = useTheme();
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const toast = useToast();
  const [state, setState] = useState<"ask" | "blocked" | null>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([pushPermissionState(), storage.getItem(BANNER_SNOOZE_KEY, 0)]).then(([perm, until]) => {
      if (!alive) return;
      const snoozed = Number(until) > Date.now();
      setState(!snoozed && (perm === "ask" || perm === "blocked") ? perm : null);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!user || !state) return null;

  const later = () => {
    setState(null);
    storage.setItem(BANNER_SNOOZE_KEY, Date.now() + BANNER_SNOOZE_MS);
  };

  const tap = async () => {
    // Ya lo nego: el navegador no vuelve a preguntar, asi que mostramos como activarlo en los ajustes.
    if (state === "blocked") {
      setHelp(true);
      return;
    }
    setBusy(true);
    const ok = await enablePush(lang);
    setBusy(false);
    setState(null);
    if (ok) toast(t("diag_push_done"));
    else {
      storage.setItem(BANNER_SNOOZE_KEY, Date.now() + BANNER_SNOOZE_MS);
      toast(t("avisos_push_fail"), "error");
    }
  };

  const blocked = state === "blocked";
  return (
    <View style={styles.banner} testID="push-banner">
      <View style={styles.row}>
        <Pressable onPress={tap} disabled={busy} style={styles.main} accessibilityRole="button" testID="push-banner-enable">
          <View style={styles.icon}>
            <Ionicons name="notifications" size={18} color={colors.onBrandPrimary} />
          </View>
          <Text style={styles.text}>{t(blocked ? "push_blocked_banner" : variant === "chat" ? "push_banner_chat" : "push_banner")}</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>
        <Pressable onPress={later} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("not_now")} testID="push-banner-close">
          <Ionicons name="close" size={18} color={colors.muted} />
        </Pressable>
      </View>
      {blocked && help ? (
        <Text style={styles.help} testID="push-banner-help">
          {t("push_blocked_help")}
        </Text>
      ) : null}
    </View>
  );
}

const useBannerStyles = makeStyles((c) => ({
  banner: { marginHorizontal: 16, marginBottom: 12, padding: 12, borderRadius: 16, gap: 8, backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  help: { fontSize: 13, color: c.muted, lineHeight: 19 },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, fontSize: 14, fontWeight: "600", color: c.onSurface },
}));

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
