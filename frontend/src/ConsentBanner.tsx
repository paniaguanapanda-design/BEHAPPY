// Aviso de cookies de analitica (solo web). Aceptar y rechazar pesan lo mismo; sin eleccion no se carga nada.
import React, { useEffect, useState } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { useI18n } from "@/src/i18n";
import { makeStyles } from "@/src/theme";
import { getConsent, isNoTrack, setConsent } from "@/src/analytics";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Una sola linea arriba: abajo tapaba la camara de la barra, que es por donde se escanea.
const COPY = {
  it: { text: "Cookie di analisi per migliorare l'app.", accept: "Sì", reject: "No", more: "Info" },
  es: { text: "Cookies de análisis para mejorar la app.", accept: "Sí", reject: "No", more: "Info" },
  en: { text: "Analytics cookies to improve the app.", accept: "Yes", reject: "No", more: "Info" },
} as const;

// Alto que ocupa el aviso arriba. Las cabeceras con el selector de idioma se bajan esto mientras se ve, para que el
// aviso no tape el mundo (se puede cambiar de idioma sin responder antes a las cookies).
export const CONSENT_BANNER_SPACE = 60;
let pending = Platform.OS === "web" && getConsent() === null && !isNoTrack();
const listeners = new Set<(v: boolean) => void>();
const setPending = (v: boolean) => {
  pending = v;
  listeners.forEach((l) => l(v));
};
export function useConsentPending() {
  const [v, setV] = useState(pending);
  useEffect(() => {
    listeners.add(setV);
    setV(pending);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}

export function ConsentBanner() {
  const styles = useStyles();
  const { lang } = useI18n();
  const insets = useSafeAreaInsets();
  const c = COPY[lang as keyof typeof COPY] ?? COPY.it;
  // La app web se genera como una sola pagina (output "single"): se lee la cookie al abrir, sin pasar por el servidor.
  const show = useConsentPending();

  if (!show) return null;
  const choose = (v: "granted" | "denied") => {
    setConsent(v);
    setPending(false);
  };

  return (
    <View style={[styles.wrap, { top: insets.top + 8 }]} testID="consent-banner" pointerEvents="box-none">
      <View style={styles.card} accessibilityRole="alert">
        <Text style={styles.text} numberOfLines={2}>
          {c.text}{" "}
          <Text style={styles.link} accessibilityRole="link" onPress={() => Linking.openURL("https://www.be-happyapp.com/privacy")}>
            {c.more}
          </Text>
        </Text>
        <Pressable testID="consent-reject" accessibilityRole="button" accessibilityLabel={`${c.text} ${c.reject}`} onPress={() => choose("denied")} hitSlop={6} style={styles.btn}>
          <Text style={styles.btnText}>{c.reject}</Text>
        </Pressable>
        <Pressable testID="consent-accept" accessibilityRole="button" accessibilityLabel={`${c.text} ${c.accept}`} onPress={() => choose("granted")} hitSlop={6} style={styles.btn}>
          <Text style={styles.btnText}>{c.accept}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// Aceptar y rechazar pesan lo mismo (mismo tamaño y color).
const useStyles = makeStyles((c) => ({
  wrap: { position: "absolute", left: 0, right: 0, paddingHorizontal: 10, zIndex: 1000 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 16,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  text: { flex: 1, fontSize: 12, lineHeight: 16, color: c.onSurface },
  link: { textDecorationLine: "underline", color: c.onSurface, fontWeight: "700" },
  btn: { minWidth: 44, minHeight: 32, paddingHorizontal: 12, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: c.brandSecondary },
  btnText: { color: c.brandPrimary, fontWeight: "800", fontSize: 13 },
}));
