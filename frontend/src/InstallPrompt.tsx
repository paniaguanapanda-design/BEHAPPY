// "Install the app" card for the web version. Android/desktop Chrome and Edge show the browser's own install
// dialog; on iPhone/iPad (Safari has no install dialog) it explains the two taps needed.
// Hidden once the app runs installed, and on native builds.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { withOrigin } from "@/src/origin";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// The install announcement is caught by a tiny script in public/index.html (it often fires before this bundle
// loads) and kept on window.__bip; "bip-change" tells us when it arrives or the app gets installed.
const w = (typeof window !== "undefined" ? window : {}) as Window & { __bip?: BIPEvent | null; __bipInstalled?: boolean };
const getDeferred = () => (Platform.OS === "web" ? w.__bip ?? null : null);

const COPY = {
  en: {
    title: "Install BeHappy",
    sub: "Install it to follow, step by step, how your problem gets fixed.",
    button: "Install",
    iosTitle: "Install BeHappy on your iPhone",
    ios: "Tap Share and then «Add to Home Screen».",
    other: "Open the browser menu (⋮) and choose «Install app» or «Add to Home screen».",
    close: "Close",
    waiting: "Getting the install ready…",
    installing: "Installing… If your phone asks for a permission, accept it and the install continues on its own.",
    pending: "Not showing up yet? Check that Chrome may create home-screen shortcuts (on Xiaomi: Settings › Apps › Manage apps › Chrome › Other permissions) and tap Try again.",
    retry: "Try again",
    done: "Installed! Find it on your home screen.",
    inAppTitle: "Open BeHappy in your browser",
    inAppBody: "You're inside another app's browser, which can't install apps or sign in with Google. Open this link in your browser (Chrome or Safari) to continue.",
    openChrome: "Open in Chrome",
    copyLink: "Copy link",
    copied: "Link copied! Paste it in Chrome or Safari.",
  },
  es: {
    title: "Instala BeHappy",
    sub: "Instálala para seguir paso a paso cómo se resuelve tu avería.",
    button: "Instalar",
    iosTitle: "Instala BeHappy en tu iPhone",
    ios: "Pulsa Compartir y después «Añadir a pantalla de inicio».",
    other: "Abre el menú del navegador (⋮) y elige «Instalar app» o «Añadir a pantalla de inicio».",
    close: "Cerrar",
    waiting: "Preparando la instalación…",
    installing: "Instalando… Si el teléfono te pide un permiso, acéptalo y la instalación sigue sola.",
    pending: "¿Todavía no aparece? Revisa que Chrome tenga permiso para crear accesos directos (en Xiaomi: Ajustes › Aplicaciones › Administrar apps › Chrome › Otros permisos) y pulsa Reintentar.",
    retry: "Reintentar",
    done: "¡Instalada! Búscala en tu pantalla de inicio.",
    inAppTitle: "Abre BeHappy en tu navegador",
    inAppBody: "Estás dentro del navegador de otra app, que no permite instalar ni entrar con Google. Abre este enlace en tu navegador (Chrome o Safari) para seguir.",
    openChrome: "Abrir en Chrome",
    copyLink: "Copiar enlace",
    copied: "¡Enlace copiado! Pégalo en Chrome o Safari.",
  },
  it: {
    title: "Installa BeHappy",
    sub: "Installala per seguire passo dopo passo come si risolve il guasto.",
    button: "Installa",
    iosTitle: "Installa BeHappy sul tuo iPhone",
    ios: "Tocca Condividi e poi «Aggiungi alla schermata Home».",
    other: "Apri il menu del browser (⋮) e scegli «Installa app» o «Aggiungi a schermata Home».",
    close: "Chiudi",
    waiting: "Preparo l'installazione…",
    installing: "Installazione in corso… Se il telefono chiede un permesso, accettalo e l'installazione prosegue da sola.",
    pending: "Non compare ancora? Controlla che Chrome possa creare collegamenti nella schermata Home (su Xiaomi: Impostazioni › App › Gestisci app › Chrome › Altre autorizzazioni) e tocca Riprova.",
    retry: "Riprova",
    done: "Installata! La trovi nella schermata Home.",
    inAppTitle: "Apri BeHappy nel browser",
    inAppBody: "Sei dentro il browser di un'altra app, che non permette di installare né di accedere con Google. Apri questo link nel tuo browser (Chrome o Safari) per continuare.",
    openChrome: "Apri in Chrome",
    copyLink: "Copia il link",
    copied: "Link copiato! Incollalo in Chrome o Safari.",
  },
  fr: {
    title: "Installer BeHappy",
    sub: "Installez-la pour suivre, étape par étape, la résolution de votre problème.",
    button: "Installer",
    iosTitle: "Installer BeHappy sur votre iPhone",
    ios: "Touchez Partager puis « Sur l'écran d'accueil ».",
    other: "Ouvrez le menu du navigateur (⋮) et choisissez « Installer l'appli » ou « Ajouter à l'écran d'accueil ».",
    close: "Fermer",
    waiting: "Préparation de l'installation…",
    installing: "Installation en cours… Si le téléphone demande une autorisation, acceptez-la et l'installation continue toute seule.",
    pending: "Elle n'apparaît pas encore ? Vérifiez que Chrome peut créer des raccourcis sur l'écran d'accueil (sur Xiaomi : Réglages › Applications › Gérer les applications › Chrome › Autres autorisations) et touchez Réessayer.",
    retry: "Réessayer",
    done: "Installée ! Retrouvez-la sur votre écran d'accueil.",
    inAppTitle: "Ouvrez BeHappy dans votre navigateur",
    inAppBody: "Vous êtes dans le navigateur d'une autre appli, qui ne peut ni installer d'applis ni se connecter avec Google. Ouvrez ce lien dans votre navigateur (Chrome ou Safari) pour continuer.",
    openChrome: "Ouvrir dans Chrome",
    copyLink: "Copier le lien",
    copied: "Lien copié ! Collez-le dans Chrome ou Safari.",
  },
  pt: {
    title: "Instalar a BeHappy",
    sub: "Instale-a para acompanhar, passo a passo, como o seu problema fica resolvido.",
    button: "Instalar",
    iosTitle: "Instalar a BeHappy no seu iPhone",
    ios: "Toque em Partilhar e depois em «Adicionar ao ecrã principal».",
    other: "Abra o menu do navegador (⋮) e escolha «Instalar app» ou «Adicionar ao ecrã principal».",
    close: "Fechar",
    waiting: "A preparar a instalação…",
    installing: "A instalar… Se o telemóvel pedir uma permissão, aceite-a e a instalação continua sozinha.",
    pending: "Ainda não aparece? Verifique se o Chrome pode criar atalhos no ecrã principal (no Xiaomi: Definições › Aplicações › Gerir aplicações › Chrome › Outras permissões) e toque em Tentar de novo.",
    retry: "Tentar de novo",
    done: "Instalada! Encontre-a no ecrã principal.",
    inAppTitle: "Abra a BeHappy no navegador",
    inAppBody: "Está dentro do navegador de outra app, que não consegue instalar apps nem iniciar sessão com o Google. Abra esta ligação no seu navegador (Chrome ou Safari) para continuar.",
    openChrome: "Abrir no Chrome",
    copyLink: "Copiar ligação",
    copied: "Ligação copiada! Cole-a no Chrome ou no Safari.",
  },
};

// Tras aceptar el dialogo de Chrome, Android descarga e instala la app y puede pedir un permiso por el camino.
// Se espera a que el navegador lo confirme ("appinstalled"); si no llega a tiempo se explica que revisar.
const INSTALL_WAIT_MS = 45_000; // desde que se acepta el dialogo
const RETURN_WAIT_MS = 8_000; // desde que la persona vuelve a la app (por ejemplo de la pantalla de permisos)

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
}
export const isIOS = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
// Navegadores internos de Facebook, Instagram, TikTok, LINE, etc.: no ofrecen instalar la app.
export const isAndroid = () => typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
// Android: abre el mismo enlace en Chrome saltando el navegador interno (si falla, se queda aqui).
export const chromeIntentUrl = () => {
  const u = new URL(withOrigin(window.location.href));
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u.href)};end`;
};
export async function copyCurrentLink() {
  const url = withOrigin(window.location.href);
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}
export const isInApp = () =>
  typeof navigator !== "undefined" && /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|BytedanceWebview|Line\/|Snapchat|Twitter/i.test(navigator.userAgent);

// pinned: no close button and a sunny card; it stays until the app runs installed (home without an account).
// compact: one row with the install button (home with an account); it opens into the full card when it needs to
// explain something (iPhone steps, installing, another app's browser).
export function InstallPrompt({
  dark = false,
  pinned = false,
  compact = false,
  title,
}: {
  dark?: boolean;
  pinned?: boolean;
  compact?: boolean;
  title?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { lang } = useI18n();
  const c = COPY[lang];
  const [, force] = useState(0);
  const [closed, setClosed] = useState(false);
  const [help, setHelp] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [copied, setCopied] = useState(false);
  const [phase, setPhase] = useState<"idle" | "installing" | "pending">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  // Si pasado el plazo el navegador no confirmo la instalacion, se pasa a "pendiente" (ayuda + Reintentar).
  const armTimer = useCallback(
    (ms: number) => {
      clearTimer();
      timer.current = setTimeout(() => {
        if (!w.__bipInstalled) setPhase("pending");
      }, ms);
    },
    [clearTimer],
  );

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const l = () => {
      if (w.__bipInstalled) {
        clearTimer();
        setInstalled(true);
      }
      force((n) => n + 1);
    };
    window.addEventListener("bip-change", l);
    return () => {
      window.removeEventListener("bip-change", l);
      clearTimer();
    };
  }, [clearTimer]);

  // Al volver a la app mientras se instala (tipico: de la pantalla de permisos de Android), se da un ultimo margen
  // corto para la confirmacion en vez de seguir esperando el plazo completo.
  useEffect(() => {
    if (phase !== "installing" || typeof document === "undefined") return;
    const back = () => {
      if (document.visibilityState === "visible") armTimer(RETURN_WAIT_MS);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [phase, armTimer]);

  if (Platform.OS !== "web" || closed || isStandalone()) return null;

  const ios = isIOS();
  const inApp = isInApp();
  // Opens the browser's own install dialog; one more tap on its "Instalar" and the app is installed.
  const openDialog = async (ev: BIPEvent) => {
    w.__bip = null; // the browser lets each announcement be used once
    await ev.prompt();
    const choice = await ev.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") {
      // "accepted" solo dice que la persona acepto el dialogo, no que la app ya este instalada.
      if (w.__bipInstalled) setInstalled(true);
      else {
        setPhase("installing");
        armTimer(INSTALL_WAIT_MS);
      }
    } else {
      setPhase("idle"); // rechazo: la tarjeta sigue ahi
    }
    force((n) => n + 1);
  };
  const install = async () => {
    setPhase("idle");
    const ev = getDeferred();
    if (ev) return openDialog(ev);
    // Chrome may still be checking the app: wait a few seconds for it before falling back to the steps.
    setWaiting(true);
    const ready = await new Promise<BIPEvent | null>((resolve) => {
      const t = setTimeout(() => {
        window.removeEventListener("bip-change", on);
        resolve(getDeferred());
      }, 4000);
      const on = () => {
        if (getDeferred()) {
          clearTimeout(t);
          window.removeEventListener("bip-change", on);
          resolve(getDeferred());
        }
      };
      window.addEventListener("bip-change", on);
    });
    setWaiting(false);
    if (ready) return openDialog(ready);
    setHelp(true);
  };

  if (installed) {
    return (
      <View style={[styles.card, dark && styles.cardDark]} testID="install-done">
        <View style={styles.row}>
          <Ionicons name="checkmark-circle" size={28} color={colors.success} />
          <Text style={[styles.title, { flex: 1 }, dark && styles.titleDark]}>{c.done}</Text>
        </View>
      </View>
    );
  }

  const fixed = pinned || compact;
  if (compact && !inApp && !waiting && !help && phase === "idle") {
    return (
      <View style={[styles.card, styles.cardSun, styles.strip]} testID="install-strip">
        <View style={[styles.logoWrap, styles.logoSmall]}>
          <Image source={require("@/assets/images/logo-house-sun.png")} style={styles.logoImgSmall} contentFit="contain" />
        </View>
        <Text style={[styles.stripTitle]} numberOfLines={2}>
          {title ?? c.title}
        </Text>
        <Pressable
          testID="install-button"
          accessibilityRole="button"
          onPress={() => (ios ? setHelp(true) : install())}
          style={({ pressed }) => [styles.stripBtn, pressed && { transform: [{ scale: 0.96 }] }]}
        >
          <Text style={styles.stripBtnText}>{c.button}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.card, dark && styles.cardDark, fixed && !dark && styles.cardSun]} testID="install-prompt">
      <View style={styles.row}>
        <View style={styles.logoWrap}>
          <Image source={require("@/assets/images/logo-house-sun.png")} style={styles.logo} contentFit="contain" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, dark && styles.titleDark, fixed && !dark && styles.onSun]}>
            {inApp ? c.inAppTitle : ios ? c.iosTitle : (title ?? c.title)}
          </Text>
          <Text style={[styles.sub, dark && styles.subDark, fixed && !dark && styles.onSun]}>
            {inApp
              ? copied
                ? c.copied
                : c.inAppBody
              : waiting
              ? c.waiting
              : phase === "installing"
                ? c.installing
                : phase === "pending"
                  ? c.pending
                  : ios || help
                    ? ios
                      ? c.ios
                      : c.other
                    : c.sub}
          </Text>
        </View>
        {fixed ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel={c.close} hitSlop={10} onPress={() => setClosed(true)}>
            <Ionicons name="close" size={20} color={dark ? "#FFFFFF" : colors.muted} />
          </Pressable>
        )}
      </View>
      {inApp ? (
        <View style={{ gap: 8 }}>
          {isAndroid() ? (
            <Pressable
              testID="inapp-open-chrome"
              accessibilityRole="button"
              onPress={() => {
                window.location.href = chromeIntentUrl();
              }}
              style={({ pressed }) => [styles.btn, fixed && !dark && styles.btnOnSun, pressed && { transform: [{ scale: 0.97 }] }]}
            >
              <Ionicons name="open-outline" size={18} color={fixed && !dark ? "#FFFFFF" : colors.onSun} />
              <Text style={[styles.btnText, fixed && !dark && styles.btnTextOnSun]}>{c.openChrome}</Text>
            </Pressable>
          ) : null}
          <Pressable
            testID="inapp-copy-link"
            accessibilityRole="button"
            onPress={async () => setCopied(await copyCurrentLink())}
            style={({ pressed }) => [styles.btn, fixed && !dark && styles.btnOnSun, pressed && { transform: [{ scale: 0.97 }] }]}
          >
            <Ionicons name="copy-outline" size={18} color={fixed && !dark ? "#FFFFFF" : colors.onSun} />
            <Text style={[styles.btnText, fixed && !dark && styles.btnTextOnSun]}>{c.copyLink}</Text>
          </Pressable>
        </View>
      ) : !ios && phase === "installing" ? (
        <View style={styles.installing} testID="install-installing">
          <ActivityIndicator color={dark ? "#FFFFFF" : colors.brandPrimary} />
        </View>
      ) : !ios && !help ? (
        <Pressable
          testID="install-button"
          accessibilityRole="button"
          onPress={install}
          disabled={waiting}
          style={({ pressed }) => [
            styles.btn,
            fixed && !dark && styles.btnOnSun,
            (pressed || waiting) && { transform: [{ scale: 0.97 }], opacity: waiting ? 0.7 : 1 },
          ]}
        >
          <Ionicons name="download-outline" size={18} color={fixed && !dark ? "#FFFFFF" : colors.onSun} />
          <Text style={[styles.btnText, fixed && !dark && styles.btnTextOnSun]}>{phase === "pending" ? c.retry : c.button}</Text>
        </Pressable>
      ) : ios ? (
        <View style={styles.iosRow}>
          <Ionicons name="share-outline" size={22} color={dark ? "#FFFFFF" : colors.brandPrimary} />
          <Ionicons name="arrow-forward" size={16} color={dark ? "#FFFFFF" : colors.muted} />
          <Ionicons name="add-circle-outline" size={22} color={dark ? "#FFFFFF" : colors.brandPrimary} />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 24, padding: 14, gap: 12, borderWidth: 1, borderColor: c.border },
  cardDark: { backgroundColor: "rgba(255,255,255,0.12)", borderColor: "rgba(255,255,255,0.2)" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  logoWrap: { width: 48, height: 48, borderRadius: 14, backgroundColor: c.surfaceInverse, alignItems: "center", justifyContent: "center" },
  logo: { width: 36, height: 36 },
  title: { fontFamily: fonts.displayMedium, fontSize: 17, color: c.onSurface },
  titleDark: { color: "#FFFFFF" },
  sub: { fontSize: 13, color: c.muted, marginTop: 2, lineHeight: 18 },
  subDark: { color: "#E3F3EE" },
  btn: {
    minHeight: 46,
    borderRadius: 999,
    backgroundColor: c.sun,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  btnText: { color: c.onSun, fontWeight: "800", fontSize: 15 },
  installing: { minHeight: 46, alignItems: "center", justifyContent: "center" },
  iosRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  cardSun: { backgroundColor: c.sun, borderColor: c.sun },
  onSun: { color: c.onSun },
  btnOnSun: { backgroundColor: c.surfaceInverse },
  btnTextOnSun: { color: "#FFFFFF" },
  strip: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderRadius: 20 },
  logoSmall: { width: 36, height: 36, borderRadius: 11 },
  logoImgSmall: { width: 26, height: 26 },
  stripTitle: { flex: 1, fontFamily: fonts.displayMedium, fontSize: 15, color: c.onSun },
  stripBtn: { backgroundColor: c.surfaceInverse, borderRadius: 999, paddingHorizontal: 16, minHeight: 38, justifyContent: "center" },
  stripBtnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
}));
