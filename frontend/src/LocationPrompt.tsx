import React, { useEffect, useState } from "react";
import { Linking, Modal, Pressable, Text, View } from "react-native";
import * as Location from "expo-location";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { saveMyProvince, useMyProvince } from "@/src/province";
import { useToast } from "@/src/toast";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { Button } from "@/src/ui";
import { signedInThisVisit } from "@/src/postLogin";

// Pedir la ubicacion en el primer uso, con el motivo delante. Sin ella, el muro de especialistas
// y el diagnostico cercano no saben de donde habla la persona.
// «Ahora no» aplaza el aviso 3 dias (el banner de inicio tambien se oculta). Sin permiso, se puede elegir la ciudad.

const SNOOZE_KEY = "loc_snooze_until";
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;
let closedThisLaunch = false; // el aviso emergente sale una vez por apertura de la app

type Outcome = "ok" | "denied" | "blocked" | "error";

/** Pide el permiso y guarda la zona con el GPS. Devuelve el resultado para mostrar el mensaje adecuado. */
export async function askLocation(): Promise<Outcome> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return perm.canAskAgain === false ? "blocked" : "denied";
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 30 * 60 * 1000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    await saveMyProvince(pos.coords.latitude, pos.coords.longitude);
    return "ok";
  } catch {
    return "error";
  }
}

function useLocationNeeded() {
  const { user } = useAuth();
  const zone = useMyProvince();
  // Aplazado = hay una fecha guardada que aun no ha pasado. Se lee una vez al montar (sin Date.now en el render).
  const [snoozed, setSnoozed] = useState(true); // true mientras se lee, asi no sale el aviso antes de tiempo
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    storage.getItem(SNOOZE_KEY, 0).then((v) => {
      setSnoozed(Number(v) > Date.now());
      setLoaded(true);
    });
  }, []);

  const snooze = () => {
    const until = Date.now() + SNOOZE_MS;
    setSnoozed(true);
    storage.setItem(SNOOZE_KEY, until);
  };

  const needed = !!user && loaded && zone.isSuccess && !zone.data?.province && !snoozed;
  return { needed, snooze };
}

/** Ventana de permiso la primera vez que se abre la app sin zona. */
export function LocationPrompt() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const toast = useToast();
  const { needed, snooze } = useLocationNeeded();
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const later = () => {
    closedThisLaunch = true;
    setClosed(true);
    snooze();
  };

  const allow = async () => {
    if (outcome === "blocked") {
      Linking.openSettings();
      return;
    }
    setBusy(true);
    const r = await askLocation();
    setBusy(false);
    setOutcome(r);
    if (r === "ok") toast(t("loc_done"));
  };

  // Just signed in: the install reminder goes first; this waits for the next visit.
  const visible = needed && !closed && !closedThisLaunch && !signedInThisVisit();
  const message =
    outcome === "blocked" ? t("loc_blocked_text") : outcome === "denied" ? t("loc_denied") : outcome === "error" ? t("prov_location_failed") : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={later}>
      <Pressable style={styles.backdrop} onPress={later} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} testID="location-prompt">
        <View style={styles.handle} />
        <View style={styles.icon}>
          <Ionicons name="location" size={32} color={colors.onBrandPrimary} />
        </View>
        <Text style={styles.title}>{t("loc_title")}</Text>
        <Text style={styles.text}>{t("loc_text")}</Text>
        <Text style={styles.privacy}>{t("loc_privacy")}</Text>
        {message ? <Text style={styles.error} testID="location-message">{message}</Text> : null}
        <Button
          title={outcome === "blocked" ? t("open_settings") : t("loc_allow")}
          icon={outcome === "blocked" ? "settings-outline" : "location"}
          onPress={allow}
          loading={busy}
          testID="location-allow-button"
        />
        <Button variant="ghost" title={t("not_now")} onPress={later} testID="location-later-button" />
      </View>
    </Modal>
  );
}

/** Banner discreto en el inicio mientras no haya zona. Un toque pide el permiso; la X lo aplaza. */
export function LocationBanner() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const toast = useToast();
  const { needed, snooze } = useLocationNeeded();
  const [busy, setBusy] = useState(false);

  if (!needed) return null;

  const tap = async () => {
    setBusy(true);
    const r = await askLocation();
    setBusy(false);
    if (r === "ok") toast(t("loc_done"));
    else if (r === "blocked") Linking.openSettings();
    else if (r === "denied") toast(t("loc_denied"), "error");
    else toast(t("prov_location_failed"), "error");
  };

  return (
    <View style={styles.banner} testID="location-banner">
      <Pressable onPress={tap} disabled={busy} style={styles.bannerMain} accessibilityRole="button">
        <View style={styles.bannerIcon}>
          <Ionicons name="location" size={18} color={colors.onBrandPrimary} />
        </View>
        <Text style={styles.bannerText}>{t("loc_banner")}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable onPress={snooze} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("not_now")} testID="location-banner-close">
        <Ionicons name="close" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: c.scrim },
  sheet: { backgroundColor: c.surfaceSecondary, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24, gap: 12, alignItems: "stretch" },
  handle: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: c.borderStrong },
  icon: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginTop: 8 },
  title: { fontSize: 22, fontFamily: fonts.display, color: c.onSurface, textAlign: "center" },
  text: { fontSize: 15, color: c.muted, textAlign: "center", lineHeight: 22 },
  privacy: { fontSize: 13, color: c.muted, textAlign: "center", lineHeight: 18, marginBottom: 8 },
  error: { fontSize: 14, color: c.error, textAlign: "center", fontWeight: "600" },
  banner: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginBottom: 12, padding: 12, borderRadius: 16, backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border },
  bannerMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  bannerIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  bannerText: { flex: 1, fontSize: 14, fontWeight: "600", color: c.onSurface },
}));
