import React, { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button } from "@/src/ui";

// Pantalla que ve una cuenta recien creada hasta confirmar su correo. Solo aparece una vez, al registrarse.
export default function VerifyEmail() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const toast = useToast();
  const { user, verifyEmail, resendVerificationCode, logout } = useAuth();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);

  const confirm = async () => {
    if (code.length !== 6) return;
    setBusy(true);
    try {
      await verifyEmail(code);
    } catch {
      toast(t("verify_wrong"), "error");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setResending(true);
    try {
      await resendVerificationCode();
      toast(t("verify_resent"));
    } catch {
      toast(t("verify_wrong"), "error");
    } finally {
      setResending(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]} testID="verify-email-screen">
      <View style={styles.icon}>
        <Ionicons name="mail-outline" size={32} color={colors.onBrandPrimary} />
      </View>
      <Text style={styles.title}>{t("verify_title")}</Text>
      <Text style={styles.text}>{t("email_code_sent_to")}</Text>
      <Text style={styles.email} testID="verify-email-address">{user?.email}</Text>
      <TextInput
        testID="verify-code-input"
        style={styles.input}
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
        keyboardType="number-pad"
        maxLength={6}
        placeholder={t("verify_code")}
        placeholderTextColor={colors.muted}
        accessibilityLabel={t("verify_code")}
        textAlign="center"
        autoComplete="one-time-code"
      />
      <Button testID="verify-confirm-button" title={t("verify_button")} onPress={confirm} loading={busy} disabled={code.length !== 6} />
      <Button testID="verify-resend-button" variant="ghost" title={t("verify_resend")} onPress={resend} loading={resending} />
      <Button testID="verify-logout-button" variant="ghost" title={t("verify_logout")} onPress={() => void logout()} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface, paddingHorizontal: 24, gap: 14, alignItems: "stretch" },
  icon: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  title: { fontSize: 24, fontFamily: fonts.display, color: c.onSurface, textAlign: "center" },
  text: { fontSize: 15, color: c.muted, textAlign: "center", lineHeight: 22 },
  email: { fontSize: 16, fontWeight: "700", color: c.onSurface, textAlign: "center", marginBottom: 8 },
  input: {
    minHeight: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    color: c.onSurface,
    fontSize: 24,
    letterSpacing: 6,
    fontWeight: "700",
  },
}));
