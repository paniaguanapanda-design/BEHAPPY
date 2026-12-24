// Pantalla que se muestra dentro del navegador de otra app (Facebook, Instagram, TikTok...).
// Ahi no se puede entrar ni instalar la app (Google lo bloquea y la instalacion no funciona),
// asi que no se muestra ningun metodo de ingreso: solo como abrir la pagina fuera y como instalarla.
import React, { useEffect, useState } from "react";
import { ScrollView, Pressable, Text, View } from "react-native";
import { track } from "@/src/analytics";
import { withOrigin } from "@/src/origin";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
// Mismas funciones que ya usaba el aviso de instalacion: el intent abre Chrome y, si no esta, se queda aqui;
// copiar usa el portapapeles y, si el navegador interno lo bloquea, el metodo antiguo con un textarea.
import { chromeIntentUrl, copyCurrentLink, isAndroid, isIOS } from "@/src/InstallPrompt";

const COPY = {
  it: {
    title: "Apri BeHappy nel browser",
    sub: "Qui dentro non puoi accedere né installare l'app. Continua dal browser del telefono.",
    iosTitle: "Su iPhone",
    iosOpen: "1. Tocca i tre puntini (⋯) o l'icona di condivisione.",
    iosOpen2: "2. Scegli «Apri in Safari» o «Apri nel browser esterno».",
    iosLogin: "3. Accedi con la tua email e la password.",
    iosInstall: "Per averla come app: tocca Condividi ↑ e poi «Aggiungi alla schermata Home».",
    androidOpen: "Apri in Chrome",
    androidSub: "Se non si apre, usa «Copia il link» e incollalo nel tuo browser.",
    copy: "Copia il link",
    copied: "Link copiato. Incollalo in Safari o Chrome.",
    copyFailed: "Non è stato possibile copiarlo: tieni premuto il link qui sotto e copialo.",
  },
  es: {
    title: "Abre BeHappy en tu navegador",
    sub: "Desde aquí no puedes entrar ni instalar la app. Continúa desde el navegador de tu teléfono.",
    iosTitle: "En iPhone",
    iosOpen: "1. Toca los tres puntos (⋯) o el icono de compartir.",
    iosOpen2: "2. Elige «Abrir en Safari» o «Abrir en el navegador externo».",
    iosLogin: "3. Entra con tu email y contraseña.",
    iosInstall: "Para tenerla como app: toca Compartir ↑ y luego «Añadir a pantalla de inicio».",
    androidOpen: "Abrir en Chrome",
    androidSub: "Si no se abre, usa «Copiar enlace» y pégalo en tu navegador.",
    copy: "Copiar enlace",
    copied: "Enlace copiado. Pégalo en Safari o Chrome.",
    copyFailed: "No se pudo copiar: mantén pulsado el enlace de abajo y cópialo.",
  },
  en: {
    title: "Open BeHappy in your browser",
    sub: "You can't sign in or install the app from here. Continue in your phone's browser.",
    iosTitle: "On iPhone",
    iosOpen: "1. Tap the three dots (⋯) or the share icon.",
    iosOpen2: "2. Choose «Open in Safari» or «Open in external browser».",
    iosLogin: "3. Sign in with your email and password.",
    iosInstall: "To keep it as an app: tap Share ↑ and then «Add to Home Screen».",
    androidOpen: "Open in Chrome",
    androidSub: "If it doesn't open, use «Copy link» and paste it in your browser.",
    copy: "Copy link",
    copied: "Link copied. Paste it in Safari or Chrome.",
    copyFailed: "Couldn't copy it: press and hold the link below and copy it.",
  },
} as const;

export function InAppGate() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { lang } = useI18n();
  const c = COPY[lang as keyof typeof COPY] ?? COPY.it;
  const [copy, setCopy] = useState<"idle" | "ok" | "fail">("idle");
  const android = isAndroid();
  const ios = isIOS();
  const url = typeof window !== "undefined" ? withOrigin(window.location.href) : "";
  const os = android ? "android" : ios ? "ios" : "other";

  // Cuantas personas llegan desde un navegador interno y que hacen aqui (solo se envia si aceptaron las cookies).
  useEffect(() => {
    track("inapp_gate_shown", { os });
  }, [os]);
  // En iPhone se sale con el menu «Abrir en Safari», que abre la direccion tal cual: el origen tiene que ir en ella.
  useEffect(() => {
    if (url && url !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [url]);

  return (
    <ScrollView contentContainerStyle={styles.root} testID="inapp-gate">
      <View style={styles.card}>
        <View style={styles.iconWrap}>
          <Ionicons name="open-outline" size={28} color={colors.onSun} />
        </View>
        <Text style={styles.title}>{c.title}</Text>
        <Text style={styles.sub}>{c.sub}</Text>

        {android ? (
          <>
            <Pressable testID="inapp-open-browser" accessibilityRole="button" onPress={() => { track("inapp_open_chrome", { os }); window.location.href = chromeIntentUrl(); }} style={({ pressed }) => [styles.btn, pressed && { transform: [{ scale: 0.97 }] }]}>
              <Ionicons name="open-outline" size={18} color={colors.onSun} />
              <Text style={styles.btnText}>{c.androidOpen}</Text>
            </Pressable>
            <Text style={styles.hint}>{c.androidSub}</Text>
          </>
        ) : null}

        {ios || !android ? (
          <View style={styles.steps} testID="inapp-ios-steps">
            <Text style={styles.stepsTitle}>{c.iosTitle}</Text>
            <Text style={styles.step}>{c.iosOpen}</Text>
            <Text style={styles.step}>{c.iosOpen2}</Text>
            <Text style={styles.step}>{c.iosLogin}</Text>
            <Text style={styles.hint}>{c.iosInstall}</Text>
          </View>
        ) : null}

        <Pressable
          testID="inapp-copy-link"
          accessibilityRole="button"
          onPress={async () => {
            const ok = await copyCurrentLink();
            track("inapp_copy_link", { os, ok });
            setCopy(ok ? "ok" : "fail");
          }}
          style={({ pressed }) => [styles.btnGhost, pressed && { transform: [{ scale: 0.97 }] }]}
        >
          <Ionicons name="copy-outline" size={18} color={colors.onSurface} />
          <Text style={styles.btnGhostText}>{c.copy}</Text>
        </Pressable>
        {copy === "ok" ? <Text style={styles.hint}>{c.copied}</Text> : null}
        {copy === "fail" ? (
          <>
            <Text style={styles.hint}>{c.copyFailed}</Text>
            <Text selectable style={styles.url} testID="inapp-link-text">
              {url}
            </Text>
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flexGrow: 1, justifyContent: "center", padding: 20, backgroundColor: c.surfaceInverse },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 24, padding: 22, gap: 14, borderWidth: 1, borderColor: c.border },
  iconWrap: { width: 52, height: 52, borderRadius: 16, backgroundColor: c.sun, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.displayMedium, fontSize: 22, color: c.onSurface },
  sub: { fontSize: 15, color: c.muted, lineHeight: 21 },
  btn: { minHeight: 50, borderRadius: 999, backgroundColor: c.sun, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  btnText: { color: c.onSun, fontWeight: "800", fontSize: 16 },
  btnGhost: { minHeight: 46, borderRadius: 999, borderWidth: 1, borderColor: c.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  btnGhostText: { color: c.onSurface, fontWeight: "700", fontSize: 15 },
  hint: { fontSize: 13, color: c.muted, lineHeight: 18 },
  url: { fontSize: 14, color: c.onSurface, backgroundColor: c.surfaceInverse, padding: 10, borderRadius: 10, userSelect: "all" as any },
  steps: { gap: 8 },
  stepsTitle: { fontWeight: "800", fontSize: 15, color: c.onSurface, marginTop: 4 },
  step: { fontSize: 15, color: c.onSurface, lineHeight: 21 },
}));
