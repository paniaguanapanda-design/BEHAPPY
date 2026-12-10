import React, { useCallback, useState } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, Share, Switch, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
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
import { Avatar } from "@/src/ui";
import { LangToggle } from "@/src/LangToggle";
import { useMembership } from "@/src/membership";
import { Ring } from "@/src/Ring";
import { isProClient, PRO_PLAN_ENABLED } from "@/src/proPlan";
import type { RequestItem } from "@/src/requests/types";
import { isFixed } from "@/src/diagStatus";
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

type Tone = "g" | "b" | "p";

// Acceso grande en cuadricula (estilo B del perfil).
function Tile({ emoji, tone, title, sub, onPress, testID, badge }: { emoji: string; tone: Tone; title: string; sub?: string; onPress: () => void; testID: string; badge?: number }) {
  const styles = useStyles();
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [styles.tile2, pressed && { transform: [{ scale: 0.97 }] }]} accessibilityRole="button">
      <View style={[styles.tileIcon, styles[`tone_${tone}`]]}>
        <Text style={styles.emoji}>{emoji}</Text>
      </View>
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
      <Text style={styles.tileTitle} numberOfLines={1}>
        {title}
      </Text>
      {sub ? (
        <Text style={styles.tileSub} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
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
      ? t("pf_invite_max")
      : t("pf_invite_sub").replace("{a}", String(amigos.activos % amigos.cada)).replace("{c}", String(amigos.cada))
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
  const { colors } = useTheme();
  const it = lang === "it";
  const sp = spec.data;
  const st = settings.data;
  const wk = stats.data;
  const quota = inviteQuota.data && !inviteQuota.data.anon ? inviteQuota.data : null;
  const diags = useQuery({ queryKey: ["diagnoses"], queryFn: () => api<any[]>("/diagnoses") });
  const reqs = useQuery({ queryKey: ["marketplace-requests", "client"], queryFn: () => api<RequestItem[]>("/requests/board"), enabled: !isSpec });
  const avisos = useQuery({ queryKey: ["avisos"], queryFn: () => api<{ unread: number }>("/me/avisos") });
  const unread = avisos.data?.unread ?? 0;
  const proClient = !isSpec && isProClient(user);
  const showPro = PRO_PLAN_ENABLED && !isSpec;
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
      <ScrollView contentContainerStyle={{ paddingBottom: bottomChrome + 32 }}>
        <LinearGradient colors={proClient ? ["#FFD23F", "#FFB800"] : [colors.sun, colors.sun]} style={[styles.hero, { paddingTop: insets.top + 20 }]}>
          <View>
            <View style={styles.heroAvatar}>
              <Avatar uri={sp?.avatar || user?.picture} name={sp?.name || user?.name} size={80} />
            </View>
            {proClient ? (
              <View style={styles.heroStar}>
                <Text style={{ fontSize: 13 }}>⭐</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.heroName} testID="profile-name" numberOfLines={2}>
            {sp?.name || user?.name}
          </Text>
          <Text style={styles.heroSub} numberOfLines={1}>
            {isSpec ? `${(sp?.categories || []).map((c: string) => t(`pro_cat_${c}`)).join(", ")} · ${t("turin")}` : user?.email}
          </Text>
          {isSpec ? (
            <View style={[styles.avail, !sp?.available_now && styles.availOff]} testID="profile-availability">
              <View style={[styles.availDot, !sp?.available_now && styles.availDotOff]} />
              <Text style={[styles.availText, !sp?.available_now && styles.availTextOff]}>
                {sp?.available_now ? t("available_now") : sp && !sp.membership_active ? t("profile_inactive") : t("out_of_hours")}
              </Text>
            </View>
          ) : (
            <View style={styles.heroChip}>
              <Text style={styles.heroChipText} testID="profile-role">
                {proClient ? t("pf_pro_chip") : t("pf_free")}
              </Text>
            </View>
          )}
        </LinearGradient>

        <View style={styles.body}>
          {quota ? (
            <View style={styles.quota} testID="profile-quota">
              <Ring p={quota.limit ? quota.used / quota.limit : 0} color={colors.brandPrimary} track={colors.surfaceTertiary}>
                <Text style={styles.ringText}>
                  {quota.used}/{quota.limit}
                </Text>
              </Ring>
              <View style={{ flex: 1 }}>
                <Text style={styles.quotaTitle}>{t("pf_scans_title")}</Text>
                <Text style={styles.quotaSub}>
                  {t("pf_scans_left").replace("{n}", String(quota.remaining)).replace("{d}", quota.resets_at ? fmtDate(quota.resets_at, lang) : "")}
                </Text>
              </View>
              {showPro && !proClient ? (
                <Pressable testID="profile-quota-pro" onPress={() => router.push("/piano-pro" as Href)} style={styles.quotaPro}>
                  <Text style={styles.quotaProText}>{t("pf_pro_pill")}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <View style={styles.grid}>
            <Tile
              testID="tile-diagnoses"
              emoji="🕘"
              tone="g"
              title={t("pf_my_diag")}
              sub={diags.data ? t("pf_my_diag_sub").replace("{n}", String(diags.data.length)).replace("{r}", String(diags.data.filter(isFixed).length)) : undefined}
              onPress={() => router.push("/diagnoses" as Href)}
            />
            <Tile
              testID="tile-requests"
              emoji="📋"
              tone="g"
              title={t("pf_requests")}
              sub={!isSpec && reqs.data ? t("pf_requests_sub").replace("{n}", String(reqs.data.filter((r) => r.status === "open").length)) : undefined}
              onPress={() => router.push("/requests")}
            />
            <Tile
              testID="avisos-row"
              emoji="🔔"
              tone="b"
              title={t("avisos_title")}
              badge={unread}
              sub={avisos.data ? (unread ? t("pf_avisos_new").replace("{n}", String(unread)) : t("pf_avisos_none")) : undefined}
              onPress={() => router.push("/avisos" as Href)}
            />
            <Tile testID="invite-friends-row" emoji="🎁" tone="p" title={t("pf_invite")} sub={inviteSub} onPress={inviteFriends} />
          </View>

          {showPro && proClient ? (
            <View style={styles.proOn} testID="profile-pro-active">
              <View style={styles.proOnHead}>
                <Text style={styles.proOnTitle}>{t("pf_pro_active")}</Text>
                <View style={styles.proOnTag}>
                  <Text style={styles.proOnTagText}>{t("pf_pro_on")}</Text>
                </View>
              </View>
              <Text style={styles.proOnSub}>
                {t("pf_pro_price")}
                {user?.pro_renews_at ? ` · ${t("pf_pro_renew").replace("{d}", fmtDate(user.pro_renews_at, lang))}` : ""}
              </Text>
              <View style={styles.proOnRow}>
                {(
                  [
                    ["📄", "pf_pro_pdf", "pro-pdf"],
                    ["🧰", "pf_pro_guides", "pro-guides"],
                    ["💳", "pf_pro_sub", "pro-subscription"],
                  ] as const
                ).map(([e, k, id]) => (
                  <Pressable key={id} testID={id} onPress={() => toast(t("pp_soon"))} style={({ pressed }) => [styles.proOnBtn, pressed && { opacity: 0.8 }]}>
                    <Text style={{ fontSize: 18 }}>{e}</Text>
                    <Text style={styles.proOnBtnText} numberOfLines={2}>
                      {t(k)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {showPro && !proClient ? (
            <LinearGradient colors={["#FFE27A", "#FFC21A"]} style={styles.proBox} testID="profile-pro-card">
              <Text style={styles.proTitle}>{t("pf_pro_title")}</Text>
              <Text style={styles.proLine}>✓ {t("pf_pro_b1")}</Text>
              <Text style={styles.proLine}>✓ {t("pf_pro_b2")}</Text>
              <Pressable testID="profile-pro-cta" onPress={() => router.push("/piano-pro" as Href)} style={({ pressed }) => [styles.proCta, pressed && { opacity: 0.9 }]}>
                <Text style={styles.proCtaText}>{t("pf_pro_cta")}</Text>
              </Pressable>
            </LinearGradient>
          ) : null}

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
            <FollowupRow />
            <View style={styles.sep} />
            <Row testID="news-row" icon="megaphone-outline" emoji="📣" title={t("news_title")} onPress={() => router.push("/novedades" as Href)} />
            <View style={styles.sep} />
            <Row testID="app-feedback-row" icon="star-outline" emoji="⭐" title={t("afb_row")} onPress={() => setAfbOpen(true)} />
            <View style={styles.sep} />
            <View style={styles.langRow}>
              <View style={styles.rowIcon}>
                <Text style={styles.emoji}>🌐</Text>
              </View>
              <Text style={[styles.rowTitle, { flex: 1 }]}>{t("language")}</Text>
              <LangToggle />
            </View>
            <View style={styles.sep} />
            <Row testID="privacy-row" icon="lock-closed-outline" emoji="🍪" title={t("pf_privacy")} onPress={() => Linking.openURL("https://www.be-happyapp.com/privacy")} />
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
                    {sp?.membership_active && membership.data?.waiting_first_client ? (
                      <Text style={styles.rowSub}>{t("profile_free_until_first_client")}</Text>
                    ) : sp?.membership_active && membership.data?.expires_at ? (
                      <Text style={styles.rowSub}>
                        {t("profile_active_until")} {fmtDate(membership.data.expires_at, lang)}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>
            </>
          ) : null}

          <Pressable testID="logout-button" onPress={logout} style={({ pressed }) => [styles.logout, pressed && { opacity: 0.85 }]} accessibilityRole="button">
            <Text style={styles.logoutText}>{t("logout")}</Text>
          </Pressable>
          <Pressable
            testID="delete-account-button"
            hitSlop={8}
            onPress={() => {
              setPw("");
              setErr("");
              setDelOpen(true);
            }}
            style={styles.deleteLink}
            accessibilityRole="button"
          >
            <Text style={styles.deleteText}>{it ? "Elimina account" : lang === "en" ? "Delete account" : "Eliminar cuenta"}</Text>
          </Pressable>
        </View>
      </ScrollView>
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
  hero: { alignItems: "center", paddingHorizontal: 20, paddingBottom: 24, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, gap: 2 },
  heroAvatar: { borderRadius: 48, borderWidth: 4, borderColor: "#FFFFFF", overflow: "hidden" },
  heroStar: { position: "absolute", right: -4, bottom: 0, width: 30, height: 30, borderRadius: 15, backgroundColor: c.onSun, borderWidth: 3, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  heroName: { fontSize: 22, fontFamily: fonts.display, color: c.onSun, marginTop: 8, textAlign: "center" },
  heroSub: { fontSize: 13, color: c.onSun, opacity: 0.75 },
  heroChip: { marginTop: 6, backgroundColor: c.onSun, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999 },
  heroChipText: { color: c.sun, fontWeight: "800", fontSize: 12 },
  body: { padding: 16, gap: 14 },
  quota: { flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 22, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  ringText: { fontSize: 14, fontWeight: "900", color: c.brandPrimary },
  quotaTitle: { fontSize: 15, fontWeight: "800", color: c.onSurface },
  quotaSub: { fontSize: 12, color: c.muted, marginTop: 2 },
  quotaPro: { backgroundColor: c.brandPrimary, borderRadius: 999, paddingHorizontal: 12, minHeight: 36, justifyContent: "center" },
  quotaProText: { color: c.onBrandPrimary, fontSize: 12, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile2: { flexBasis: "47%", flexGrow: 1, minHeight: 112, padding: 14, borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: 2 },
  tileIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  tone_g: { backgroundColor: "#E1F2EC" },
  tone_b: { backgroundColor: "#E4EEFB" },
  tone_p: { backgroundColor: "#F6E6F2" },
  badge: { position: "absolute", right: 12, top: 12, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: c.error, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  badgeText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  tileTitle: { fontSize: 15, fontWeight: "800", color: c.onSurface },
  tileSub: { fontSize: 12, color: c.muted },
  proBox: { borderRadius: 22, padding: 16, gap: 3 },
  proTitle: { fontSize: 19, fontFamily: fonts.display, color: c.onSun, marginBottom: 4 },
  proLine: { fontSize: 13, fontWeight: "600", color: c.onSun },
  proCta: { marginTop: 10, minHeight: 46, borderRadius: 999, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  proCtaText: { color: c.onBrandPrimary, fontWeight: "800", fontSize: 14 },
  proOn: { borderRadius: 22, padding: 16, backgroundColor: "#0E2A27" },
  proOnHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  proOnTitle: { fontSize: 17, fontWeight: "800", color: "#FFFFFF" },
  proOnTag: { backgroundColor: c.sun, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  proOnTagText: { fontSize: 11, fontWeight: "900", color: c.onSun },
  proOnSub: { fontSize: 12, color: "rgba(255,255,255,0.75)", marginTop: 3 },
  proOnRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  proOnBtn: { flex: 1, minHeight: 72, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center", gap: 4, padding: 6 },
  proOnBtnText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF", textAlign: "center" },
  logout: { minHeight: 50, borderRadius: 999, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center", marginTop: 4 },
  logoutText: { fontSize: 15, fontWeight: "800", color: c.brandPrimary },
  deleteLink: { alignSelf: "center", paddingVertical: 6 },
  deleteText: { fontSize: 13, fontWeight: "600", color: c.error },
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
  group: { borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, overflow: "hidden" },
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