import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import Head from "expo-router/head";
import { useAuth } from "@/src/auth";
import { api } from "@/src/api";
import { anonStep } from "@/src/camino";
import { useI18n } from "@/src/i18n";
import { pick } from "@/src/idioma";
import { useToast } from "@/src/toast";
import { Button } from "@/src/ui";
import { PageTitle, TextLink } from "@/src/answerUi";
import { makeStyles, useTheme } from "@/src/theme";
import { LangToggle } from "@/src/LangToggle";
import { isInApp } from "@/src/InstallPrompt";
import { setAfterLogin, takeProIntent, takeSignupReason, type SignupReason } from "@/src/postLogin";
import { GoogleWebButton } from "@/src/GoogleWebButton";
import { getReferral, setReferral } from "@/src/referral";

const GOOGLE_G = require("@/assets/images/google-g.png");
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Entrar: el correo, un codigo de 6 numeros y dentro. Si no habia cuenta, se crea sola. La contraseña de siempre sigue
// valiendo (abajo, en pequeño). Funciona tambien dentro de Facebook o Instagram, donde Google no deja entrar.
export default function Login() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { t, lang } = useI18n();
  const { login, loginWithCode, loginWithGoogle, loginWithGoogleIdToken, resetPassword } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [mode, setMode] = useState<"email" | "code" | "password" | "forgot" | "reset">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [gBusy, setGBusy] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const [refCode, setRefCode] = useState(""); // quien le recomendo la app: del enlace (?ref=) o escrito a mano
  const [pro, setPro] = useState<"up" | "in" | null>(null); // viene de la pagina de especialistas: despues, a su ficha
  const [wall, setWall] = useState<{ reason: SignupReason; next: string | null } | null>(null); // por que se le pide cuenta
  const inApp = Platform.OS === "web" && isInApp();

  useEffect(() => anonStep("login"), []);
  useEffect(() => {
    getReferral().then((r) => r && setRefCode((v) => v || r));
  }, []);
  useFocusEffect(
    useCallback(() => {
      const intent = takeProIntent();
      if (intent) setPro(intent);
      const reason = takeSignupReason();
      if (reason) setWall(reason);
    }, []),
  );
  // Lo lee la puerta de entrada (_layout) justo despues de entrar.
  setAfterLogin(pro ? "/specialist-form" : wall?.next ?? null);

  const heading = pro
    ? { title: t(pro === "up" ? "pro_signup_title" : "pro_signin_title"), sub: t(pro === "up" ? "pro_signup_sub" : "pro_signin_sub") }
    : wall
      ? {
          title: t({ quota: "signup_quota_title", pro: "signup_pro_title", save: "signup_save_title", mail: "why_mail", week: "win_week", again: "why_again" }[wall.reason]),
          sub: t(wall.reason === "pro" ? "signup_pro_sub" : wall.reason === "again" ? "in_sub" : "why_sub"),
        }
      : { title: t("in_title"), sub: t("in_sub") };

  const go = (next: typeof mode) => {
    setError("");
    setMode(next);
  };
  const problem = (e: any) => {
    const known: Record<string, string> = { invalid_email: "in_bad", email_not_sent: "ans_mail_fail", code_wrong: "cod_wrong", code_expired: "cod_old" };
    const m = String(e?.message || "");
    if (known[m]) setError(t(known[m]));
    else if (/^Demasiad/.test(m)) setError(t("cod_many"));
    else toast(m || t("error_generic"), "error");
  };
  const attempt = async (work: () => Promise<unknown>) => {
    setError("");
    setBusy(true);
    try {
      await work();
    } catch (e) {
      problem(e);
    } finally {
      setBusy(false);
    }
  };
  const mail = email.trim();
  const validEmail = () => {
    if (EMAIL_RE.test(mail)) return true;
    setError(t("in_bad"));
    return false;
  };

  const sendCode = () =>
    validEmail() &&
    attempt(async () => {
      if (refCode.trim()) await setReferral(refCode);
      await api("/auth/code/start", { body: { email: mail, language: lang } });
      anonStep("code");
      if (mode === "code") toast(t("cod_sent"));
      setCode("");
      setMode("code");
    });
  const confirmCode = (value: string) => !busy && attempt(() => loginWithCode(mail, value));
  const typeCode = (v: string) => {
    const digits = v.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    setError("");
    if (digits.length === 6) void confirmCode(digits); // el ultimo numero ya entra, sin buscar el boton
  };
  const withPassword = () => validEmail() && (password ? attempt(() => login(mail, password)) : setError(t("required")));
  const forgot = () =>
    validEmail() &&
    attempt(async () => {
      await api("/auth/forgot-password", { body: { email: mail, language: lang } });
      setCode("");
      setPassword("");
      setMode("reset");
    });
  const reset = () =>
    code.length !== 6 || password.length < 8
      ? setError(t("required"))
      : attempt(async () => {
          await resetPassword(mail, code, password);
          toast(t("password_changed"));
        });
  const google = async (work: () => Promise<void>) => {
    setGBusy(true);
    try {
      await work();
    } catch (e: any) {
      toast(e.message || t("error_generic"), "error");
    } finally {
      setGBusy(false);
    }
  };

  const back = () => {
    if (mode === "code" || mode === "password") return go("email");
    if (mode === "forgot" || mode === "reset") return go("password");
    // Sin cuenta tambien se puede seguir usando la app: siempre se puede volver
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  const web = `https://www.be-happyapp.com${lang === "it" || lang === "en" ? "" : `/${lang}`}`;

  const emailInput = (onSubmit: () => void) => (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{t("email")}</Text>
      <TextInput
        testID="login-email-input"
        style={[styles.input, !!error && mode === "email" && styles.inputBad]}
        accessibilityLabel={t("email")}
        placeholder="nome@email.com"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setError("");
        }}
        onSubmitEditing={onSubmit}
      />
    </View>
  );
  const codeInput = (onChange: (v: string) => void) => (
    <TextInput
      testID="login-code-input"
      style={[styles.input, styles.code, !!error && styles.inputBad]}
      accessibilityLabel={t("code")}
      placeholder="000000"
      placeholderTextColor={colors.borderStrong}
      keyboardType="number-pad"
      inputMode="numeric"
      autoComplete="one-time-code"
      textContentType="oneTimeCode"
      autoFocus
      value={code}
      onChangeText={onChange}
    />
  );
  const passwordInput = (kind: "current-password" | "new-password", onSubmit: () => void) => (
    <View>
      <TextInput
        testID="login-password-input"
        style={[styles.input, { paddingRight: 52 }]}
        accessibilityLabel={t(kind === "new-password" ? "new_password" : "password")}
        placeholder={t(kind === "new-password" ? "new_password" : "password")}
        placeholderTextColor={colors.muted}
        secureTextEntry={!showPw}
        autoCapitalize="none"
        autoComplete={kind}
        value={password}
        onChangeText={setPassword}
        onSubmitEditing={onSubmit}
      />
      <Pressable testID="toggle-password-visibility" onPress={() => setShowPw((v) => !v)} style={styles.eye} hitSlop={8} accessibilityRole="button" accessibilityLabel={t(showPw ? "hide_password" : "show_password")}>
        <Ionicons name={showPw ? "eye-off-outline" : "eye-outline"} size={22} color={colors.muted} />
      </Pressable>
    </View>
  );
  const problemLine = error ? (
    <Text style={styles.error} testID="login-error" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;

  return (
    <View style={styles.root}>
      <Head>
        <title>{pick(lang, { it: "Accedi | BE HAPPY", es: "Entrar | BE HAPPY", fr: "Connexion | BE HAPPY", pt: "Entrar | BE HAPPY", en: "Sign in | BE HAPPY" })}</title>
        <meta
          name="description"
          content={pick(lang, {
            it: "Accedi a BE HAPPY per diagnosticare i guasti di casa con una foto e metterti in contatto con specialisti vicino a te.",
            es: "Entra en BE HAPPY para diagnosticar problemas del hogar con una foto y conectar con especialistas cerca de ti.",
            fr: "Connectez-vous à BE HAPPY pour diagnostiquer les pannes de la maison avec une photo et contacter des professionnels près de chez vous.",
            pt: "Entre na BE HAPPY para diagnosticar avarias em casa com uma foto e contactar profissionais perto de si.",
            en: "Sign in to BE HAPPY to diagnose household problems from a photo and connect with nearby specialists.",
          })}
        />
        <link rel="canonical" href="https://app.be-happyapp.com/login" />
      </Head>
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[styles.body, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <View style={styles.top}>
          <Pressable testID="login-back" accessibilityRole="button" accessibilityLabel={t("back")} hitSlop={8} onPress={back} style={styles.round}>
            <Ionicons name={mode === "email" ? "close" : "chevron-back"} size={24} color={colors.onSurface} />
          </Pressable>
          <LangToggle />
        </View>

        {mode === "email" ? (
          <>
            <PageTitle sub={heading.sub}>{heading.title}</PageTitle>
            {emailInput(sendCode)}
            {problemLine}
            <Button testID="send-code-button" title={t("in_send")} icon="mail-outline" onPress={sendCode} loading={busy} />
            {/* Google no deja entrar desde el navegador de Facebook, Instagram o TikTok: alli solo sale el codigo */}
            {inApp ? null : gBusy ? (
              <ActivityIndicator color={colors.brandPrimary} style={{ minHeight: 44 }} />
            ) : Platform.OS === "web" ? (
              <GoogleWebButton onToken={(idToken) => google(() => loginWithGoogleIdToken(idToken))} onError={(e) => toast(e.message || t("error_generic"), "error")} />
            ) : (
              <Pressable testID="google-login-button" onPress={() => google(loginWithGoogle)} style={styles.google} accessibilityRole="button">
                <Image source={GOOGLE_G} style={{ width: 20, height: 20 }} contentFit="contain" />
                <Text style={styles.googleText}>{t("continue_google")}</Text>
              </Pressable>
            )}
            {refOpen ? (
              <TextInput
                testID="register-ref-input"
                style={styles.input}
                accessibilityLabel={t("ref_code")}
                placeholder={t("ref_code")}
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={40}
                value={refCode}
                onChangeText={setRefCode}
              />
            ) : null}
            <View style={styles.small}>
              <TextLink testID="use-password" title={t("in_pw")} onPress={() => go("password")} />
              {refOpen ? null : <TextLink testID="have-ref" title={t("in_ref")} onPress={() => setRefOpen(true)} />}
              {pro ? null : <TextLink testID="pro-card" title={t("pr_spec")} onPress={() => router.push("/pro")} />}
            </View>
            <Text style={styles.legal}>
              {t("in_legal")}{" "}
              <Text style={styles.legalLink} accessibilityRole="link" onPress={() => Linking.openURL(`${web}/termini`)}>
                {pick(lang, { it: "Termini", es: "Condiciones", fr: "Conditions", pt: "Termos", en: "Terms" })}
              </Text>
              {" · "}
              <Text style={styles.legalLink} accessibilityRole="link" onPress={() => Linking.openURL(`${web}/privacy`)}>
                {pick(lang, { it: "Privacy", es: "Privacidad", fr: "Confidentialité", pt: "Privacidade", en: "Privacy" })}
              </Text>
            </Text>
          </>
        ) : mode === "code" ? (
          <>
            <PageTitle sub={t("cod_sub").replace("{e}", mail)}>{t("cod_title")}</PageTitle>
            {codeInput(typeCode)}
            {problemLine}
            <Button testID="confirm-code-button" title={t("cod_go")} onPress={() => confirmCode(code)} loading={busy} disabled={code.length !== 6} />
            <Text style={styles.help}>{t("cod_help")}</Text>
            <View style={styles.small}>
              <TextLink testID="resend-code-button" title={t("cod_again")} onPress={sendCode} disabled={busy} />
              <TextLink testID="change-email" title={t("cod_change")} onPress={() => go("email")} />
            </View>
          </>
        ) : mode === "password" ? (
          <>
            <PageTitle>{t("in_pw")}</PageTitle>
            {emailInput(withPassword)}
            {passwordInput("current-password", withPassword)}
            {problemLine}
            <Button testID="login-submit-button" title={t("cod_go")} onPress={withPassword} loading={busy} />
            <View style={styles.small}>
              <TextLink testID="use-code" title={t("in_code")} onPress={() => go("email")} />
              <TextLink testID="forgot-password-link" title={t("forgot_password")} onPress={() => go("forgot")} />
            </View>
          </>
        ) : mode === "forgot" ? (
          <>
            <PageTitle sub={t("forgot_text")}>{t("forgot_title")}</PageTitle>
            {emailInput(forgot)}
            {problemLine}
            <Button testID="forgot-send-button" title={t("send_code")} onPress={forgot} loading={busy} />
          </>
        ) : (
          <>
            <PageTitle sub={t("code_sent")}>{t("forgot_title")}</PageTitle>
            {codeInput((v) => setCode(v.replace(/\D/g, "").slice(0, 6)))}
            {passwordInput("new-password", reset)}
            {problemLine}
            <Button testID="change-password-button" title={t("change_password")} onPress={reset} loading={busy} />
            <TextLink testID="reset-resend" title={t("resend_code")} onPress={forgot} disabled={busy} />
          </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  body: { paddingHorizontal: 20, gap: 16, width: "100%", maxWidth: 480, alignSelf: "center" },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 14, fontWeight: "700", color: c.onSurface },
  input: { height: 54, borderRadius: 16, borderWidth: 1.5, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary, paddingHorizontal: 16, fontSize: 17, color: c.onSurface },
  inputBad: { borderColor: c.error },
  code: { height: 68, fontSize: 30, letterSpacing: 10, textAlign: "center", fontWeight: "700" },
  eye: { position: "absolute", right: 6, top: 5, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  error: { color: c.error, fontSize: 15, fontWeight: "700", lineHeight: 21 },
  google: { height: 54, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  googleText: { color: c.onSurface, fontSize: 16, fontWeight: "700" },
  small: { alignItems: "center", gap: 0 },
  help: { fontSize: 14, lineHeight: 20, color: c.muted },
  legal: { fontSize: 13, lineHeight: 19, color: c.muted, textAlign: "center" },
  legalLink: { textDecorationLine: "underline" },
}));
