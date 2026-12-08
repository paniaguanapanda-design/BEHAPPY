// Aviso de cookies de analitica (solo web). Aceptar y rechazar pesan lo mismo; sin eleccion no se carga nada.
import React, { useState } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { useI18n } from "@/src/i18n";
import { makeStyles } from "@/src/theme";
import { getConsent, isNoTrack, setConsent } from "@/src/analytics";

const COPY = {
  it: {
    text: "Usiamo cookie di analisi (Google Analytics e Microsoft Clarity) per capire come viene usata l'app e migliorarla. Puoi accettare o rifiutare.",
    accept: "Accetta",
    reject: "Rifiuta",
    more: "Privacy",
  },
  es: {
    text: "Usamos cookies de análisis (Google Analytics y Microsoft Clarity) para entender cómo se usa la app y mejorarla. Puedes aceptar o rechazar.",
    accept: "Aceptar",
    reject: "Rechazar",
    more: "Privacidad",
  },
  en: {
    text: "We use analytics cookies (Google Analytics and Microsoft Clarity) to understand how the app is used and improve it. You can accept or decline.",
    accept: "Accept",
    reject: "Decline",
    more: "Privacy",
  },
} as const;

export function ConsentBanner() {
  const styles = useStyles();
  const { lang } = useI18n();
  const c = COPY[lang as keyof typeof COPY] ?? COPY.it;
  // La app web se genera como una sola pagina (output "single"): se lee la cookie al abrir, sin pasar por el servidor.
  const [show, setShow] = useState(() => Platform.OS === "web" && getConsent() === null && !isNoTrack());

  if (!show) return null;
  const choose = (v: "granted" | "denied") => {
    setConsent(v);
    setShow(false);
  };

  return (
    <View style={styles.wrap} testID="consent-banner" pointerEvents="box-none">
      <View style={styles.card}>
        <Text style={styles.text}>
          {c.text}{" "}
          <Text style={styles.link} onPress={() => Linking.openURL("https://www.be-happyapp.com/privacy")}>
            {c.more}
          </Text>
        </Text>
        <View style={styles.row}>
          <Pressable testID="consent-reject" accessibilityRole="button" onPress={() => choose("denied")} style={[styles.btn, styles.ghost]}>
            <Text style={styles.ghostText}>{c.reject}</Text>
          </Pressable>
          <Pressable testID="consent-accept" accessibilityRole="button" onPress={() => choose("granted")} style={[styles.btn, styles.ghost]}>
            <Text style={styles.ghostText}>{c.accept}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 12, zIndex: 1000 },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 18, padding: 14, gap: 10, borderWidth: 1, borderColor: c.border, maxWidth: 560, alignSelf: "center", width: "100%" },
  text: { fontSize: 13, lineHeight: 18, color: c.onSurface },
  link: { textDecorationLine: "underline", color: c.onSurface, fontWeight: "700" },
  row: { flexDirection: "row", gap: 10 },
  btn: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  ghost: { borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceInverse },
  ghostText: { color: "#FFFFFF", fontWeight: "800", fontSize: 15 },
}));
