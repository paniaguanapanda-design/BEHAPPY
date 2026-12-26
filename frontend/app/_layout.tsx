import { useEffect, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { LogBox, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useFonts } from "expo-font";
import { Fredoka_600SemiBold, Fredoka_700Bold } from "@expo-google-fonts/fredoka";
import { JetBrainsMono_500Medium } from "@expo-google-fonts/jetbrains-mono";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ErrorBoundary } from "@/src/components/error-boundary";
import { queryClient } from "@/src/query-client";
import { AuthProvider, useAuth } from "@/src/auth";
import { I18nProvider, useI18n } from "@/src/i18n";
import { ToastProvider } from "@/src/toast";
import { AppSplash } from "@/src/AppSplash";
import { CameraPermissionPrompt } from "@/src/CameraPermissionPrompt";
import { InstallNudge } from "@/src/InstallNudge";
import { takeAfterLogin } from "@/src/postLogin";
import { useTheme } from "@/src/theme";
import { usePushSetup } from "@/src/push";
import { useLanguageSync } from "@/src/idioma";
import { captureReferral } from "@/src/referral";
import { captureOrigin } from "@/src/origin";
import { ConsentBanner } from "@/src/ConsentBanner";
import { identify, initAnalytics, resetIdentity } from "@/src/analytics";
import "@/src/sentry";

LogBox.ignoreAllLogs(true);
// Antes de cualquier redireccion (que quita el ?ref= de la URL), guarda el codigo de quien recomendo la app.
captureReferral();
// Lo mismo con la red y la campana del enlace (utm_*).
captureOrigin();
// Google Analytics y Clarity solo se cargan si la persona ya acepto las cookies (y no es trafico interno).
initAnalytics();

function Gate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const [splashDone, setSplashDone] = useState(false);
  // If a font fails to load the app still opens with the system font.
  const [fontsLoaded, fontError] = useFonts({ Fredoka_600SemiBold, Fredoka_700Bold, JetBrainsMono_500Medium });
  const { lang } = useI18n();
  usePushSetup(user?.user_id ?? null, lang);
  useLanguageSync(user?.user_id ?? null, lang);

  // Liga la analitica al id interno de la persona (no al correo); al salir se quita.
  useEffect(() => {
    if (user?.user_id) identify(user.user_id, user.role);
    else resetIdentity();
  }, [user?.user_id, user?.role]);

  useEffect(() => {
    const h = setTimeout(() => setSplashDone(true), 1600);
    return () => clearTimeout(h);
  }, []);

  useEffect(() => {
    if (loading) return;
    const onLogin = segments[0] === "login";
    // Login and the specialists page: only without a session (with one, the gate sends you home).
    const isPublic = onLogin || segments[0] === "pro";
    // Without an account you can scan (1 free a month per device) and read the AI's answer. History, specialists,
    // requests, messages and the profile ask for an account.
    const seg1 = (segments as string[])[1];
    const anonOk =
      segments[0] === "scan" ||
      segments[0] === "ask" ||
      segments[0] === "diagnosis" ||
      segments[0] === "pasos" ||
      segments[0] === "logro" ||
      segments[0] === "otra" ||
      segments[0] === "seguimiento" ||
      (segments[0] === "(tabs)" && (!seg1 || seg1 === "index" || seg1 === "guida"));
    if (!user && !isPublic && !anonOk) router.replace("/login");
    else if (user && isPublic) {
      const next = takeAfterLogin();
      // Login usually opens over the home (it can be reached without an account): close it and go back to that
      // home instead of opening a second one on top (that showed every prompt twice).
      if (router.canDismiss()) router.dismissAll();
      else router.replace("/");
      if (next) router.push(next as any); // e.g. a new specialist goes straight to their profile form
    }
  }, [user, loading, segments, router]);

  if (loading || !splashDone || (!fontsLoaded && !fontError)) return <AppSplash />;
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="scan" options={{ animation: "slide_from_bottom" }} />
      </Stack>
      {user && <CameraPermissionPrompt />}
      <InstallNudge />
    </>
  );
}

function ThemedStatusBar() {
  const { scheme } = useTheme();
  return <StatusBar style={scheme === "dark" ? "light" : "dark"} />;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <I18nProvider>
              <ToastProvider>
                <AuthProvider>
                  <ThemedStatusBar />
                  <Gate />
                  <ConsentBanner />
                </AuthProvider>
              </ToastProvider>
            </I18nProvider>
          </KeyboardProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
