// Pantalla que se muestra dentro del navegador de otra app (Facebook, Instagram, TikTok...).
// Ahi no se puede entrar ni instalar la app (Google lo bloquea y la instalacion no funciona),
// asi que no se muestra ningun metodo de ingreso: solo como abrir la pagina fuera y como instalarla.
import React, { useState } from "react";
import { ScrollView, Pressable, Text, View } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const isIOSDevice = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);
const isAndroidDevice = () => typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);

// Intent sin paquete: Android abre la pagina en el navegador por defecto (Chrome si es el que tiene el usuario).
const openInDefaultBrowser = () => {
  const { host, pathname, search } = window.location;
  window.location.href = `intent://${host}${pathname}${search}#Intent;scheme=https;action=android.intent.action.VIEW;end`;
};

async function copyCurrentLink(): Promise<boolean> {
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}

const COPY = {
  it: {
    title: "Apri BeHappy nel browser",
    sub: "Qui dentro non puoi accedere né installare l'app. Continua dal browser del telefono.",
    iosTitle: "Su iPhone",
    iosOpen: "1. Tocca i tre puntini (⋯) o l'icona di condivisione.",
    iosOpen2: "2. Scegli «Apri in Safari».",
    iosLogin: "3. Accedi con la tua email e la password.",
    iosInstall: "Per averla come app: tocca Condividi ↑ e poi «Aggiungi alla schermata Home».",
    androidOpen: "Apri nel browser",
    androidSub: "Si aprirà nel browser del telefono (Chrome, se è il tuo predefinito).",
    copy: "Copia il link",
    copied: "Link copiato. Incollalo in Safari o Chrome.",
  },
  es: {
    title: "Abre BeHappy en tu navegador",
    sub: "Desde aquí no puedes entrar ni instalar la app. Continúa desde el navegador de tu teléfono.",
    iosTitle: "En iPhone",
    iosOpen: "1. Toca los tres puntos (⋯) o el icono de compartir.",
    iosOpen2: "2. Elige «Abrir en Safari».",
    iosLogin: "3. Entra con tu email y contraseña.",
    iosInstall: "Para tenerla como app: toca Compartir ↑ y luego «Añadir a pantalla de inicio».",
    androidOpen: "Abrir en el navegador",
    androidSub: "Se abrirá en el navegador de tu teléfono (Chrome, si es el predeterminado).",
    copy: "Copiar enlace",
    copied: "Enlace copiado. Pégalo en Safari o Chrome.",
  },
  en: {
    title: "Open BeHappy in your browser",
    sub: "You can't sign in or install the app from here. Continue in your phone's browser.",
    iosTitle: "On iPhone",
    iosOpen: "1. Tap the three dots (⋯) or the share icon.",
    iosOpen2: "2. Choose «Open in Safari».",
    iosLogin: "3. Sign in with your email and password.",
    iosInstall: "To keep it as an app: tap Share ↑ and then «Add to Home Screen».",
    androidOpen: "Open in browser",
    androidSub: "It will open in your phone's browser (Chrome, if it's your default).",
    copy: "Copy link",
    copied: "Link copied. Paste it in Safari or Chrome.",
  },
} as const;

export function InAppGate() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { lang } = useI18n();
  const c = COPY[lang as keyof typeof COPY] ?? COPY.it;
  const [copied, setCopied] = useState(false);
  const android = isAndroidDevice();
  const ios = isIOSDevice();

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
            <Pressable testID="inapp-open-browser" accessibilityRole="button" onPress={openInDefaultBrowser} style={({ pressed }) => [styles.btn, pressed && { transform: [{ scale: 0.97 }] }]}>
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
          onPress={async () => setCopied(await copyCurrentLink())}
          style={({ pressed }) => [styles.btnGhost, pressed && { transform: [{ scale: 0.97 }] }]}
        >
          <Ionicons name="copy-outline" size={18} color={colors.onSurface} />
          <Text style={styles.btnGhostText}>{copied ? c.copied : c.copy}</Text>
        </Pressable>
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
  steps: { gap: 8 },
  stepsTitle: { fontWeight: "800", fontSize: 15, color: c.onSurface, marginTop: 4 },
  step: { fontSize: 15, color: c.onSurface, lineHeight: 21 },
}));
