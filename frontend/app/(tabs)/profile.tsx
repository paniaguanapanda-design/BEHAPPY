import React, { useCallback, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, Switch, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { useToast } from "@/src/toast";
import { useSeen } from "@/src/seen";
import { fmtMinutes, NewBadge, scheduleText } from "@/src/proUi";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { Avatar, Button } from "@/src/ui";
import { LangToggle } from "@/src/LangToggle";
import { useMembership } from "@/src/membership";
import { HistoryList } from "@/src/HistoryList";
import { AppFeedbackSheet } from "@/src/Feedback";
import { fmtDate } from "@/src/time";

type RowProps = {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  sub?: string;
  onPress: () => void;
  testID: string;
  danger?: boolean;
  isNew?: boolean;
  emoji?: string; // specialist rows use emojis, as in the approved reference image
};

function Row({ icon, title, sub, onPress, testID, danger, isNew, emoji }: RowProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <View style={[styles.rowIcon, danger && { backgroundColor: colors.surfaceTertiary }]}>
        {emoji ? <Text style={styles.emoji}>{emoji}</Text> : <Ionicons name={icon} size={20} color={danger ? colors.error : colors.brandPrimary} />}
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.rowTitleLine}>
          <Text style={[styles.rowTitle, danger && { color: colors.error }]}>{title}</Text>
          {isNew ? <NewBadge /> : null}
        </View>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
      {!danger && <Ionicons name="chevron-forward" size={18} color={colors.muted} />}
    </Pressable>
  );
}

function zoneSub(st: any, t: (k: string) => string, lang: string) {
  const where = st.zone.set ? `${st.zone.label || t("turin")} + ${st.zone.radius_km} km` : t("zone_not_set");
  return st.schedule_set ? `${where} · ${scheduleText(st.schedule, lang)}` : where;
}

function alertsCats(st: any, t: (k: string) => string) {
  const cats: string[] = st.alerts.categories || [];
  if (!cats.length) return t("alerts_none");
  if (cats.length === st.categories.length && cats.length > 1) return t("alerts_all");
  return `${t("only")} ${cats.map((c) => t(`cat_${c}`).toLowerCase()).join(", ")}`;
}

// Permiso para el seguimiento por correo a los 3 y 7 dias de un diagnostico. Se puede cambiar cuando quiera.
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
      <View style={styles.rowIcon}>
        <Text style={styles.emoji}>🔔</Text>
      </View>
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

// Numero de WhatsApp para el seguimiento: pide su propio permiso (aparte del correo). Sin permiso no se guarda.
function WhatsappRow() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["whatsapp"], queryFn: () => api<{ phone: string | null; ok: boolean }>("/me/whatsapp") });
  const [phone, setPhone] = useState<string | null>(null);
  const [consent, setConsent] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shownPhone = phone ?? q.data?.phone ?? "";
  const shownConsent = consent ?? !!q.data?.ok;
  const save = useMutation({
    mutationFn: () => api("/me/whatsapp", { method: "PUT", body: { phone: shownConsent ? shownPhone : null, ok: shownConsent } }),
    onSuccess: () => {
      setError(null);
      qc.invalidateQueries({ queryKey: ["whatsapp"] });
    },
    onError: () => setError(t("wa_invalid")),
  });
  return (
    <View style={styles.row} testID="whatsapp-row">
      <View style={styles.rowIcon}>
        <Text style={styles.emoji}>💬</Text>
      </View>
      <View style={{ flex: 1, gap: 8 }}>
        <Text style={styles.rowTitle}>{t("wa_title")}</Text>
        <Text style={styles.rowSub}>{t("wa_sub")}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Switch testID="whatsapp-consent" value={shownConsent} onValueChange={setConsent} trackColor={{ true: colors.brandPrimary }} />
          <Text style={[styles.rowSub, { flex: 1 }]}>{t("wa_consent")}</Text>
        </View>
        {shownConsent ? (
          <TextInput
            testID="whatsapp-phone"
            value={shownPhone}
            onChangeText={setPhone}
            placeholder={t("wa_phone_ph")}
            placeholderTextColor={colors.muted}
            keyboardType="phone-pad"
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.onSurface }}
          />
        ) : null}
        {error ? <Text style={[styles.rowSub, { color: colors.error }]}>{error}</Text> : null}
        <Button title={t("wa_save")} onPress={() => save.mutate()} loading={save.isPending} testID="whatsapp-save" />
      </View>
    </View>
  );
}

export default function Profile() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const router = useRouter();
  const { user, logout } = useAuth();
  const { t, lang } = useI18n();
  const toast = useToast();
  // Progreso del bono por amigos (misma consulta que la pantalla de escanear)
  const inviteQuota = useQuery({ queryKey: ["diag-quota"], queryFn: () => api<any>("/diagnoses/quota") });
  const amigos = inviteQuota.data?.amigos;
  const inviteSub = amigos
    ? amigos.faltan === 0
      ? t("invite_max")
      : t("invite_progress").replace("{a}", String(amigos.activos)).replace("{f}", String(amigos.faltan))
    : undefined;

  // Enlace personal de invitacion: quien se registre con el queda contado a tu nombre en el panel de referidos.
  const inviteFriends = async () => {
    try {
      const { url } = await api<{ url: string }>("/auth/invite");
      await Share.share({ message: t("invite_text").replace("{url}", url) });
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    }
  };
  const isSpec = !!(user?.role === "specialist" && user.specialist_id);
  const membership = useMembership(!!isSpec);
  const spec = useQuery({ queryKey: ["specialist-me"], queryFn: () => api<any>("/specialists/me"), enabled: !!isSpec });
  const settings = useQuery({ queryKey: ["pro-settings", lang], queryFn: () => api<any>(`/specialists/me/settings?lang=${lang}`), enabled: !!isSpec });
  const stats = useQuery({ queryKey: ["pro-stats", "7"], queryFn: () => api<any>("/specialists/me/stats?days=7"), enabled: !!isSpec });
  const notices = useQuery({ queryKey: ["pro-notices"], queryFn: () => api<any>("/specialists/me/notices"), enabled: !!isSpec });
  const seenStats = useSeen("pro_stats");
  const seenZone = useSeen("pro_zone");
  const seenReplies = useSeen("pro_replies");
  const seenAlerts = useSeen("pro_alerts");
  useFocusEffect(
    useCallback(() => {
      [seenStats, seenZone, seenReplies, seenAlerts].forEach((x) => x.reload());
      if (isSpec) {
        stats.refetch();
        settings.refetch();
        spec.refetch();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isSpec]),
  );
  const [tab, setTab] = useState<"account" | "history">("account");
  const { colors } = useTheme();
  const it = lang === "it";
  const sp = spec.data;
  const st = settings.data;
  const wk = stats.data;
  const [delOpen, setDelOpen] = useState(false);
  const [afbOpen, setAfbOpen] = useState(false); // hoja «Valora BE HAPPY»
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const confirmDelete = async () => {
    setBusy(true);
    setErr("");
    try {
      await api("/auth/delete-account", { method: "POST", body: { password: pw || null } });
      setDelOpen(false);
      await logout();
    } catch (e: any) {
      setErr(e?.message || (it ? "Errore. Riprova." : "Error. Inténtalo de nuevo."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Text style={styles.title}>{t("profile_title")}</Text>
        <View style={styles.seg}>
          {(["account", "history"] as const).map((k) => (
            <Pressable key={k} testID={`profile-tab-${k}`} onPress={() => setTab(k)} style={[styles.segItem, tab === k && styles.segOn]}>
              <Text style={[styles.segText, tab === k && styles.segTextOn]}>{t(k === "account" ? "tab_account" : "tab_history")}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {tab === "history" ? (
        <HistoryList bottom={bottomChrome} />
      ) : (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 24, paddingBottom: bottomChrome + 24 }}>
        {isSpec ? (
          <View style={styles.userCard}>
            <Avatar uri={sp?.avatar || user?.picture} name={sp?.name || user?.name} size={64} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.name} testID="profile-name">
                {sp?.name || user?.name}
              </Text>
              <Text style={styles.email}>
                {(sp?.categories || []).map((c: string) => t(`pro_cat_${c}`)).join(", ")} · {t("turin")}
              </Text>
              <View style={[styles.avail, !sp?.available_now && styles.availOff]} testID="profile-availability">
                <View style={[styles.availDot, !sp?.available_now && styles.availDotOff]} />
                <Text style={[styles.availText, !sp?.available_now && styles.availTextOff]}>
                  {sp?.available_now ? t("available_now") : sp && !sp.membership_active ? t("profile_inactive") : t("out_of_hours")}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.userCard}>
            <Avatar uri={user?.picture} name={user?.name} size={64} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.name} testID="profile-name">
                {user?.name}
              </Text>
              <Text style={styles.email}>{user?.email}</Text>
              <View style={styles.role}>
                <Text style={styles.roleText} testID="profile-role">
                  {t("role_client")}
                </Text>
              </View>
            </View>
          </View>
        )}

        {isSpec && sp && !sp.membership_active ? (
          <View style={styles.inactiveNote} testID="profile-inactive-note">
            <Text style={styles.inactiveText}>{t("hidden_profile")}</Text>
          </View>
        ) : null}

        {isSpec && sp && ((sp.portfolio?.length ?? 0) < 3 || !sp.verified) ? (
          <View style={styles.boost} testID="profile-boost">
            <Text style={styles.boostTitle}>{t("boost_title")}</Text>
            <Text style={styles.boostSub}>{t("boost_sub")}</Text>
            {(sp.portfolio?.length ?? 0) < 3 ? (
              <Pressable testID="boost-photos" onPress={() => router.push("/specialist-form")} style={styles.boostRow}>
                <Ionicons name="images-outline" size={20} color={colors.brandPrimary} />
                <Text style={styles.boostText}>{t("boost_photos").replace("{n}", String(sp.portfolio?.length ?? 0))}</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </Pressable>
            ) : null}
            {!sp.verified ? (
              <Pressable testID="boost-verify" onPress={() => router.push("/specialist-form")} style={styles.boostRow}>
                <Ionicons name="shield-checkmark-outline" size={20} color={colors.brandPrimary} />
                <Text style={styles.boostText}>{sp.verification_status === "in_review" ? t("boost_in_review") : t("boost_verify")}</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {isSpec && sp?.membership_active && (
          <View style={{ gap: 10 }}>
            <View style={styles.weekHead}>
              <View style={styles.rowTitleLine}>
                <Text style={styles.weekTitle}>{t("this_week")}</Text>
                {seenStats.isNew ? <NewBadge /> : null}
              </View>
              <Pressable testID="stats-details" hitSlop={8} onPress={() => router.push("/pro-stats")}>
                <Text style={styles.details}>{t("details")} ›</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => router.push("/pro-stats")} style={styles.tiles} testID="week-tiles">
              <View style={styles.tile}>
                <Text style={styles.tileNum}>{wk ? wk.views : "–"}</Text>
                <Text style={styles.tileLabel}>{t("stat_views")}</Text>
                {wk?.views_change_pct != null && wk.views_change_pct !== 0 ? (
                  <Text style={[styles.up, wk.views_change_pct < 0 && styles.down]}>
                    {wk.views_change_pct > 0 ? "▲" : "▼"} {Math.abs(wk.views_change_pct)}%
                  </Text>
                ) : null}
              </View>
              <View style={styles.tile}>
                <Text style={styles.tileNum}>{wk ? wk.clients : "–"}</Text>
                <Text style={styles.tileLabel}>{t("stat_clients")}</Text>
                {wk?.clients_change ? (
                  <Text style={[styles.up, wk.clients_change < 0 && styles.down]}>
                    {wk.clients_change > 0 ? "▲" : "▼"} {Math.abs(wk.clients_change)}
                  </Text>
                ) : null}
              </View>
              <View style={styles.tile}>
                <Text style={styles.tileNum}>{wk?.response_avg_min != null ? fmtMinutes(wk.response_avg_min) : "–"}</Text>
                <Text style={styles.tileLabel}>{t("stat_response")}</Text>
              </View>
            </Pressable>
          </View>
        )}

        <View style={styles.group}>
          <Row testID="invite-friends-row" icon="gift-outline" emoji="🎁" title={t("invite_row")} sub={inviteSub} onPress={inviteFriends} />
          <View style={styles.sep} />
          <Row testID="news-row" icon="megaphone-outline" emoji="📣" title={t("news_title")} onPress={() => router.push("/novedades" as Href)} />
          <View style={styles.sep} />
          <Row testID="app-feedback-row" icon="star-outline" emoji="⭐" title={t("afb_row")} sub={t("afb_row_sub")} onPress={() => setAfbOpen(true)} />
          <View style={styles.sep} />
          <FollowupRow />
          <View style={styles.sep} />
          <WhatsappRow />
          <AppFeedbackSheet visible={afbOpen} onClose={() => setAfbOpen(false)} />
        </View>

        {isSpec ? (
          <>
            <View style={styles.group}>
              <Row testID="my-specialist-profile-row" icon="id-card-outline" emoji="🪪" title={t("my_specialist_profile")} onPress={() => router.push({ pathname: "/specialist/[id]", params: { id: user!.specialist_id! } })} />
              <View style={styles.sep} />
              <Row testID="edit-specialist-row" icon="create-outline" emoji="✏️" title={t("edit_profile_short")} onPress={() => router.push("/specialist-form")} />
              <View style={styles.sep} />
              <Row
                testID="zone-row"
                icon="location-outline" emoji="📍"
                title={t("zone_hours")}
                sub={st ? zoneSub(st, t, lang) : undefined}
                isNew={seenZone.isNew}
                onPress={() => router.push("/pro-zone")}
              />
              <View style={styles.sep} />
              <Row
                testID="quick-replies-row"
                icon="flash-outline" emoji="⚡"
                title={t("quick_replies")}
                sub={st ? t("quick_replies_count").replace("{n}", String(st.quick_replies.length)) : undefined}
                isNew={seenReplies.isNew}
                onPress={() => router.push("/pro-replies")}
              />
              <View style={styles.sep} />
              <Row
                testID="alerts-row"
                icon="notifications-outline" emoji="🔔"
                title={t("alerts_title")}
                sub={st ? (st.alerts.enabled ? `${t("alerts_on")} · ${alertsCats(st, t)}` : t("alerts_off")) : undefined}
                isNew={seenAlerts.isNew}
                onPress={() => router.push("/pro-alerts")}
              />
              <View style={styles.sep} />
              <Row
                testID="notices-row"
                icon="mail-outline" emoji="📨"
                title={t("notices_title")}
                sub={notices.data ? (notices.data.unread ? t("notices_unread").replace("{n}", String(notices.data.unread)) : t("notices_none")) : undefined}
                onPress={() => router.push("/pro-notices")}
              />
            </View>
            <View style={styles.group}>
              <View style={styles.row} testID="profile-status-row">
                <View style={[styles.rowIcon, !sp?.membership_active && { backgroundColor: colors.surfaceTertiary }]}>
                  <Text style={styles.emoji}>{sp?.membership_active ? "✅" : "⏸️"}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{sp?.membership_active ? t("profile_active") : t("profile_inactive")}</Text>
                  {sp?.membership_active && membership.data?.expires_at ? (
                    <Text style={styles.rowSub}>
                      {t("profile_active_until")} {fmtDate(membership.data.expires_at, lang)}
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>
          </>
        ) : null}

        <View style={styles.group}>
          <View style={styles.langRow}>
            <Ionicons name="language" size={20} color={styles.langIcon.color} />
            <Text style={[styles.rowTitle, { flex: 1 }]}>{t("language")}</Text>
            <LangToggle />
          </View>
        </View>

        <View style={styles.group}>
          <Row testID="logout-button" icon="log-out-outline" title={t("logout")} onPress={logout} danger />
          <View style={styles.sep} />
          <Row
            testID="delete-account-button"
            icon="trash-outline"
            title={it ? "Elimina account" : "Eliminar cuenta"}
            onPress={() => {
              setPw("");
              setErr("");
              setDelOpen(true);
            }}
            danger
          />
        </View>
      </ScrollView>
      )}
      <Modal visible={delOpen} transparent animationType="fade" onRequestClose={() => !busy && setDelOpen(false)}>
        <View style={styles.modalBack}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{it ? "Eliminare l'account?" : "¿Eliminar tu cuenta?"}</Text>
            <Text style={styles.modalText}>
              {it
                ? "Verranno eliminati in modo permanente i tuoi dati, le diagnosi, le foto, le conversazioni e, se sei uno specialista, il tuo profilo. Non si può annullare."
                : "Se borrarán de forma permanente tus datos, diagnósticos, fotos, conversaciones y, si eres especialista, tu perfil. No se puede deshacer."}
            </Text>
            <Text style={styles.modalText}>
              {it ? "Se hai creato l'account con email e password, inserisci la password. Se hai usato Google, lascia vuoto." : "Si creaste tu cuenta con correo y contraseña, escribe tu contraseña. Si entraste con Google, déjalo vacío."}
            </Text>
            <TextInput
              testID="delete-password-input"
              value={pw}
              onChangeText={setPw}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={it ? "Password" : "Contraseña"}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
            {err ? <Text style={styles.errText}>{err}</Text> : null}
            <View style={styles.btnRow}>
              <Pressable testID="delete-cancel" disabled={busy} onPress={() => setDelOpen(false)} style={[styles.btn, { backgroundColor: colors.surfaceTertiary }]}>
                <Text style={[styles.btnText, { color: colors.onSurface }]}>{it ? "Annulla" : "Cancelar"}</Text>
              </Pressable>
              <Pressable testID="delete-confirm" disabled={busy} onPress={confirmDelete} style={[styles.btn, { backgroundColor: colors.error }]}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.btnText, { color: "#fff" }]}>{it ? "Elimina" : "Eliminar"}</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  boost: { backgroundColor: c.sunSoft, borderRadius: 20, padding: 16, gap: 8, borderWidth: 1, borderColor: c.sun },
  boostTitle: { fontSize: 17, fontFamily: fonts.displayMedium, color: c.onSurface },
  boostSub: { fontSize: 13, color: c.onSurfaceTertiary, lineHeight: 18 },
  boostRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.surfaceSecondary, borderRadius: 14, padding: 12, minHeight: 48 },
  boostText: { flex: 1, fontSize: 14, fontWeight: "700", color: c.onSurface },
  root: { flex: 1, backgroundColor: c.surface },
  header: { paddingHorizontal: 24, paddingBottom: 8, gap: 12 },
  seg: { flexDirection: "row", backgroundColor: c.surfaceTertiary, borderRadius: 12, padding: 3 },
  segItem: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: c.surfaceSecondary },
  segText: { fontSize: 14, fontWeight: "600", color: c.onSurfaceTertiary },
  segTextOn: { color: c.brandPrimary },
  title: { fontSize: 28, fontFamily: fonts.display, color: c.onSurface, letterSpacing: -0.6 },
  userCard: { flexDirection: "row", alignItems: "center", gap: 16, padding: 16, borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  name: { fontSize: 20, fontFamily: fonts.display, color: c.onSurface },
  email: { fontSize: 14, color: c.muted },
  role: { alignSelf: "flex-start", backgroundColor: c.brandSecondary, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, marginTop: 2 },
  roleText: { color: c.onBrandSecondary, fontWeight: "700", fontSize: 12 },
  group: { borderRadius: 12, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, overflow: "hidden" },
  langRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 60 },
  langIcon: { color: c.brandPrimary },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 60 },
  rowIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.brandSecondary, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 16, fontWeight: "600", color: c.onSurface, flexShrink: 1 },
  emoji: { fontSize: 18 },
  inactiveNote: { backgroundColor: c.brandSecondary, borderWidth: 1, borderColor: c.sun, borderRadius: 18, padding: 14 },
  inactiveText: { fontSize: 14, lineHeight: 20, color: c.onSurface },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  avail: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: c.brandSecondary, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, marginTop: 4 },
  availOff: { backgroundColor: c.surfaceTertiary },
  availDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.success },
  availDotOff: { backgroundColor: c.muted },
  availText: { fontSize: 12, fontWeight: "700", color: c.onBrandSecondary },
  availTextOff: { color: c.onSurfaceTertiary },
  weekHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  weekTitle: { fontSize: 18, fontFamily: fonts.display, color: c.onSurface },
  details: { color: c.brandTertiary, fontWeight: "700", fontSize: 13 },
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, backgroundColor: c.surfaceInverse, borderRadius: 14, padding: 12, gap: 2 },
  tileNum: { color: c.onSurfaceInverse, fontSize: 24, fontFamily: fonts.display },
  tileLabel: { color: "rgba(255,255,255,0.78)", fontSize: 12, lineHeight: 16 },
  up: { color: "#4ADE80", fontSize: 11, fontWeight: "700", marginTop: 2 },
  down: { color: "#FCA5A5" },
  rowSub: { fontSize: 13, color: c.muted, marginTop: 2 },
  sep: { height: 1, backgroundColor: c.divider, marginLeft: 64 },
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