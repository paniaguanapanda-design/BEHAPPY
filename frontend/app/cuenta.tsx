import React, { useState } from "react";
import { Linking, Switch, Text, TextInput, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { Page, PageTitle, RowLink, TextLink } from "@/src/answerUi";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { DeleteAccountModal } from "@/src/DeleteAccountModal";
import { AppFeedbackSheet } from "@/src/Feedback";
import { useI18n } from "@/src/i18n";
import { pick } from "@/src/idioma";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button } from "@/src/ui";

// Permiso para el seguimiento por correo a la semana de un diagnostico. Se puede cambiar cuando quiera.
function FollowupRow() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["seguimiento"], queryFn: () => api<{ ok: boolean }>("/me/seguimiento") });
  const save = useMutation({
    mutationFn: (ok: boolean) => api("/me/seguimiento", { method: "PUT", body: { ok } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["seguimiento"] }),
  });
  return (
    <View style={styles.row} testID="followup-row">
      <Ionicons name="mail-outline" size={22} color={colors.brandPrimary} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{t("followup_title")}</Text>
        <Text style={styles.rowSub}>{t("followup_sub")}</Text>
      </View>
      <Switch
        testID="followup-switch"
        value={!!q.data?.ok}
        disabled={!q.data || save.isPending}
        onValueChange={(v) => save.mutate(v)}
        trackColor={{ true: colors.brandPrimary }}
      />
    </View>
  );
}

// Quien entra con el codigo no escribe su nombre (se saca del correo): aqui lo corrige.
function NameRow() {
  const styles = useStyles();
  const { user, refreshUser } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const clean = name.trim();
  const save = useMutation({
    mutationFn: () => api("/me/name", { method: "PUT", body: { name: clean } }),
    onSuccess: async () => {
      await refreshUser();
      toast(t("pr_saved"));
    },
    onError: () => toast(t("error_generic"), "error"),
  });
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{t("pr_name")}</Text>
      <TextInput testID="account-name" style={styles.input} accessibilityLabel={t("pr_name")} maxLength={100} autoComplete="name" value={name} onChangeText={setName} />
      {clean && clean !== user?.name ? <Button testID="account-name-save" title={t("pr_save")} onPress={() => save.mutate()} loading={save.isPending} /> : null}
      <Text style={styles.rowSub}>{user?.email}</Text>
    </View>
  );
}

// Ayuda y cuenta: lo que se toca de vez en cuando, fuera del perfil.
export default function Account() {
  const styles = useStyles();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { t, lang } = useI18n();
  const [rate, setRate] = useState(false);
  const [del, setDel] = useState(false);
  if (!user) return null;
  return (
    <Page testID="account-screen" onBack={() => (router.canGoBack() ? router.back() : router.replace("/profile"))}>
      <PageTitle>{t("pr_account")}</PageTitle>
      <NameRow />
      <View>
        <FollowupRow />
        <RowLink testID="news-row" icon="megaphone-outline" title={t("news_title")} onPress={() => router.push("/novedades" as Href)} />
        <RowLink testID="app-feedback-row" icon="star-outline" title={t("afb_row")} onPress={() => setRate(true)} />
        <RowLink testID="privacy-row" icon="lock-closed-outline" title={t("pf_privacy")} onPress={() => Linking.openURL("https://www.be-happyapp.com/privacy")} />
      </View>
      <Button testID="logout-button" title={t("logout")} variant="secondary" onPress={logout} />
      <View style={styles.center}>
        <TextLink testID="delete-account-button" title={pick(lang, { it: "Elimina account", es: "Eliminar cuenta", fr: "Supprimer le compte", pt: "Eliminar conta", en: "Delete account" })} onPress={() => setDel(true)} />
      </View>
      <AppFeedbackSheet visible={rate} onClose={() => setRate(false)} />
      <DeleteAccountModal visible={del} onClose={() => setDel(false)} />
    </Page>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border },
  rowTitle: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  rowSub: { fontSize: 13, color: c.muted, marginTop: 1 },
  label: { fontSize: 14, fontWeight: "700", color: c.onSurface },
  input: { height: 52, borderRadius: 16, borderWidth: 1.5, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary, paddingHorizontal: 16, fontSize: 17, color: c.onSurface },
  center: { alignItems: "center" },
}));
