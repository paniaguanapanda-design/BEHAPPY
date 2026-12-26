// Borrar la cuenta: se pide una vez confirmar y, a quien tiene contraseña, escribirla.
import React, { useState } from "react";
import { ActivityIndicator, Modal, Pressable, Text, TextInput, View } from "react-native";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { pick } from "@/src/idioma";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export function DeleteAccountModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { logout } = useAuth();
  const { lang } = useI18n();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const close = () => {
    setPw("");
    setErr("");
    onClose();
  };

  const confirmDelete = async () => {
    setBusy(true);
    setErr("");
    try {
      await api("/auth/delete-account", { method: "POST", body: { password: pw || null } });
      close();
      await logout();
    } catch (e: any) {
      setErr(e?.message || pick(lang, { it: "Errore. Riprova.", es: "Error. Inténtalo de nuevo.", fr: "Erreur. Réessayez.", pt: "Erro. Tente novamente." }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => !busy && close()}>
      <View style={styles.modalBack}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{pick(lang, { it: "Eliminare l'account?", es: "¿Eliminar tu cuenta?", fr: "Supprimer votre compte ?", pt: "Eliminar a sua conta?" })}</Text>
          <Text style={styles.modalText}>
            {pick(lang, {
              it: "Verranno eliminati in modo permanente i tuoi dati, le diagnosi, le foto, le conversazioni e, se sei uno specialista, il tuo profilo. Non si può annullare.",
              es: "Se borrarán de forma permanente tus datos, diagnósticos, fotos, conversaciones y, si eres especialista, tu perfil. No se puede deshacer.",
              fr: "Vos données, diagnostics, photos, conversations et, si vous êtes professionnel, votre profil seront supprimés définitivement. Cette action est irréversible.",
              pt: "Os seus dados, diagnósticos, fotos, conversas e, se for profissional, o seu perfil serão eliminados de forma permanente. Não pode ser anulado.",
            })}
          </Text>
          <Text style={styles.modalText}>
            {pick(lang, { it: "Se hai una password, scrivila. Se non ce l'hai, lascia vuoto.", es: "Si tienes contraseña, escríbela. Si no tienes, déjalo vacío.", fr: "Si vous avez un mot de passe, saisissez-le. Sinon, laissez vide.", pt: "Se tem palavra-passe, escreva-a. Se não tem, deixe vazio.", en: "If you have a password, enter it. If you don't, leave it empty." })}
          </Text>
          <TextInput
            testID="delete-password-input"
            value={pw}
            onChangeText={setPw}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={pick(lang, { it: "Password", es: "Contraseña", fr: "Mot de passe", pt: "Palavra-passe" })}
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          {err ? <Text style={styles.errText}>{err}</Text> : null}
          <View style={styles.btnRow}>
            <Pressable testID="delete-cancel" disabled={busy} onPress={close} style={[styles.btn, { backgroundColor: colors.surfaceTertiary }]}>
              <Text style={[styles.btnText, { color: colors.onSurface }]}>{pick(lang, { it: "Annulla", es: "Cancelar", fr: "Annuler", pt: "Cancelar" })}</Text>
            </Pressable>
            <Pressable testID="delete-confirm" disabled={busy} onPress={confirmDelete} style={[styles.btn, { backgroundColor: colors.error }]}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.btnText, { color: "#fff" }]}>{pick(lang, { it: "Elimina", es: "Eliminar", fr: "Supprimer", pt: "Eliminar" })}</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  modalBack: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 },
  modalCard: { width: "100%", maxWidth: 420, borderRadius: 20, backgroundColor: c.surfaceSecondary, padding: 20, gap: 12 },
  modalTitle: { fontSize: 20, fontFamily: fonts.display, color: c.onSurface },
  modalText: { fontSize: 14, color: c.muted, lineHeight: 20 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 14, color: c.onSurface, fontSize: 16 },
  errText: { color: c.error, fontSize: 14 },
  btnRow: { flexDirection: "row", gap: 12, marginTop: 4 },
  btn: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  btnText: { fontSize: 16, fontWeight: "700" },
}));
