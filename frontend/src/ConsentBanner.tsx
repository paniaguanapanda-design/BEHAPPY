// Aviso de cookies de analitica (solo web). Aceptar y rechazar pesan lo mismo; sin eleccion no se carga nada.
import React, { useEffect, useSyncExternalStore } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { useI18n } from "@/src/i18n";
import { makeStyles } from "@/src/theme";
import { getConsent, isNoTrack, setConsent } from "@/src/analytics";
import { rememberOrigin } from "@/src/origin";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Una sola linea arriba: abajo tapaba la camara de la barra, que es por donde se escanea.
const COPY = {
  it: { text: "Cookie di analisi per migliorare l'app.", accept: "Sì", reject: "No", more: "Info" },
  es: { text: "Cookies de análisis para mejorar la app.", accept: "Sí", reject: "No", more: "Info" },
  en: { text: "Analytics cookies to improve the app.", accept: "Yes", reject: "No", more: "Info" },
  fr: { text: "Cookies d'analyse pour améliorer l'appli.", accept: "Oui", reject: "Non", more: "Info" },
  pt: { text: "Cookies de análise para melhorar a app.", accept: "Sim", reject: "Não", more: "Info" },
} as const;

// Hueco a la derecha para no tapar el mundo del idioma (esta arriba a la derecha en el inicio y el login): se puede
// cambiar de idioma sin responder antes a las cookies, y la pantalla no se mueve.
const GLOBE_SPACE = 104;
let pending = Platform.OS === "web" && getConsent() === null && !isNoTrack();
const listeners = new Set<(v: boolean) => void>();
const setPending = (v: boolean) => {
  pending = v;
  listeners.forEach((l) => l(v));
};
const subscribe = (l: (v: boolean) => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const getPending = () => pending;
export function useConsentPending() {
  return useSyncExternalStore(subscribe, getPending, getPending);
}

// El inicio sin cuenta muestra el aviso dentro de la pagina (en el sitio de la primera tarjeta). Mientras esta a la
// vista, el aviso flotante de arriba no se muestra, para que no salga dos veces.
let inlineCount = 0;
const inlineListeners = new Set<() => void>();
const subscribeInline = (l: () => void) => {
  inlineListeners.add(l);
  return () => {
    inlineListeners.delete(l);
  };
};
const getInline = () => inlineCount > 0;
function useInlineMounted(inline: boolean) {
  useEffect(() => {
    if (!inline) return;
    inlineCount += 1;
    inlineListeners.forEach((l) => l());
    return () => {
      inlineCount -= 1;
      inlineListeners.forEach((l) => l());
    };
  }, [inline]);
  return useSyncExternalStore(subscribeInline, getInline, getInline);
}

export function ConsentBanner({ inline = false }: { inline?: boolean }) {
  const styles = useStyles();
  const { lang } = useI18n();
  const insets = useSafeAreaInsets();
  const c = COPY[lang as keyof typeof COPY] ?? COPY.it;
  // La app web se genera como una sola pagina (output "single"): se lee la cookie al abrir, sin pasar por el servidor.
  const show = useConsentPending();
  const inlineShown = useInlineMounted(inline);

  if (!show || (!inline && inlineShown)) return null;
  const choose = (v: "granted" | "denied") => {
    setConsent(v);
    rememberOrigin();
    setPending(false);
  };

  return (
    <View style={inline ? null : [styles.wrap, { top: insets.top + 8 }]} testID="consent-banner" pointerEvents="box-none">
      <View style={[styles.card, inline && styles.cardInline]} accessibilityRole="alert">
        <Text style={styles.text}>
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
  wrap: { position: "absolute", left: 10, right: GLOBE_SPACE, zIndex: 1000 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: 460,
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
  cardInline: { maxWidth: undefined, minHeight: 64, paddingVertical: 12, paddingLeft: 16, borderRadius: 22 },
  text: { flex: 1, fontSize: 12, lineHeight: 16, color: c.onSurface },
  link: { textDecorationLine: "underline", color: c.onSurface, fontWeight: "700" },
  btn: { minWidth: 40, minHeight: 32, paddingHorizontal: 10, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: c.brandSecondary },
  btnText: { color: c.brandPrimary, fontWeight: "800", fontSize: 13 },
}));
