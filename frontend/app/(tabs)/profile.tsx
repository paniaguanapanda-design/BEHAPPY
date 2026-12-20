import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, Share, Switch, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { pick } from "@/src/idioma";
import { useToast } from "@/src/toast";
import { NewBadge } from "@/src/proUi";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { Avatar } from "@/src/ui";
import { LangToggle } from "@/src/LangToggle";
import { Ring } from "@/src/Ring";
import { confirmPro, isProClient, openProPortal, PRO_PLAN_ENABLED, retryUnlessPro } from "@/src/proPlan";
import type { RequestItem } from "@/src/requests/types";
import { isFixed } from "@/src/diagStatus";
import { AppFeedbackSheet } from "@/src/Feedback";
import { D, SpecialistPanel } from "@/src/SpecialistPanel";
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
  const { user, logout, refreshUser } = useAuth();
  const { t, lang } = useI18n();
  const toast = useToast();
  // Vuelta de Stripe Checkout (/profile?pro=ok&session_id=cs_...): se activa Pro sin esperar al aviso de Stripe.
  const params = useLocalSearchParams<{ pro?: string; session_id?: string }>();
  const qc = useQueryClient();
  const confirmed = useRef(false);
  useEffect(() => {
    if (params.pro !== "ok" || confirmed.current || !user) return;
    confirmed.current = true;
    (async () => {
      try {
        const r = params.session_id ? await confirmPro(String(params.session_id)) : null;
        await refreshUser();
        qc.invalidateQueries({ queryKey: ["diag-quota"] });
        toast(r?.plan === "pro" ? t("pro_welcome") : t("pro_pending"), r?.plan === "pro" ? "success" : "info");
      } catch {
        toast(t("pro_pending"), "info");
      }
      router.setParams({ pro: undefined, session_id: undefined });
    })();
  }, [params.pro, params.session_id, user, refreshUser, qc, toast, t, router]);
  const proAction = async (id: string) => {
    if (id === "pro-pdf") {
      toast(t("pf_pro_pdf_hint"), "info");
      router.push("/diagnoses" as Href);
    } else if (id === "pro-guides") {
      router.push("/diagnoses" as Href); // la guia se abre desde cada diagnostico
    } else {
      try {
        await openProPortal();
      } catch (e: any) {
        toast(e?.message || t("error_generic"), "error");
      }
    }
  };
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
  const { colors } = useTheme();
  const quota = inviteQuota.data && !inviteQuota.data.anon ? inviteQuota.data : null;
  const diags = useQuery({ queryKey: ["diagnoses"], queryFn: () => api<any[]>("/diagnoses"), retry: retryUnlessPro });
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
      setErr(e?.message || pick(lang, { it: "Errore. Riprova.", es: "Error. Inténtalo de nuevo.", fr: "Erreur. Réessayez.", pt: "Erro. Tente novamente." }));
    } finally {
      setBusy(false);
    }
  };

  const openDelete = () => {
    setPw("");
    setErr("");
    setDelOpen(true);
  };

  return (
    <View style={[styles.root, isSpec && { backgroundColor: D.bg }]}>
      {isSpec ? (
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: bottomChrome + 32 }} style={{ backgroundColor: D.bg }}>
          <SpecialistPanel inviteSub={inviteSub} onInvite={inviteFriends} onFeedback={() => setAfbOpen(true)} onDelete={openDelete} />
          <AppFeedbackSheet visible={afbOpen} onClose={() => setAfbOpen(false)} />
        </ScrollView>
      ) : (
      <ScrollView contentContainerStyle={{ paddingBottom: bottomChrome + 32 }}>
        <LinearGradient colors={proClient ? ["#FFD23F", "#FFB800"] : [colors.sun, colors.sun]} style={[styles.hero, { paddingTop: insets.top + 20 }]}>
          <View>
            <View style={styles.heroAvatar}>
              <Avatar uri={user?.picture} name={user?.name} size={80} />
            </View>
            {proClient ? (
              <View style={styles.heroStar}>
                <Text style={{ fontSize: 13 }}>⭐</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.heroName} testID="profile-name" numberOfLines={2}>
            {user?.name}
          </Text>
          <Text style={styles.heroSub} numberOfLines={1}>
            {user?.email}
          </Text>
          {(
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
              sub={reqs.data ? t("pf_requests_sub").replace("{n}", String(reqs.data.filter((r) => r.status === "open").length)) : undefined}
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
                {user?.pro_ends_at ? ` · ${t("pf_pro_ends").replace("{d}", fmtDate(user.pro_ends_at, lang))}` : ""}
              </Text>
              <View style={styles.proOnRow}>
                {(
                  [
                    ["📄", "pf_pro_pdf", "pro-pdf"],
                    ["🧰", "pf_pro_guides", "pro-guides"],
                    ["💳", "pf_pro_sub", "pro-subscription"],
                  ] as const
                ).map(([e, k, id]) => (
                  <Pressable key={id} testID={id} onPress={() => proAction(id)} style={({ pressed }) => [styles.proOnBtn, pressed && { opacity: 0.8 }]}>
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

          <Pressable testID="logout-button" onPress={logout} style={({ pressed }) => [styles.logout, pressed && { opacity: 0.85 }]} accessibilityRole="button">
            <Text style={styles.logoutText}>{t("logout")}</Text>
          </Pressable>
          <Pressable
            testID="delete-account-button"
            hitSlop={8}
            onPress={openDelete}
            style={styles.deleteLink}
            accessibilityRole="button"
          >
            <Text style={styles.deleteText}>{pick(lang, { it: "Elimina account", es: "Eliminar cuenta", fr: "Supprimer le compte", pt: "Eliminar conta", en: "Delete account" })}</Text>
          </Pressable>
        </View>
      </ScrollView>
      )}
      <Modal visible={delOpen} transparent animationType="fade" onRequestClose={() => !busy && setDelOpen(false)}>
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
              {pick(lang, { it: "Se hai creato l'account con email e password, inserisci la password. Se hai usato Google, lascia vuoto.", es: "Si creaste tu cuenta con correo y contraseña, escribe tu contraseña. Si entraste con Google, déjalo vacío.", fr: "Si vous avez créé le compte avec e-mail et mot de passe, saisissez le mot de passe. Si vous avez utilisé Google, laissez vide.", pt: "Se criou a conta com email e palavra-passe, introduza a palavra-passe. Se usou Google, deixe vazio." })}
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
              <Pressable testID="delete-cancel" disabled={busy} onPress={() => setDelOpen(false)} style={[styles.btn, { backgroundColor: colors.surfaceTertiary }]}>
                <Text style={[styles.btnText, { color: colors.onSurface }]}>{pick(lang, { it: "Annulla", es: "Cancelar", fr: "Annuler", pt: "Cancelar" })}</Text>
              </Pressable>
              <Pressable testID="delete-confirm" disabled={busy} onPress={confirmDelete} style={[styles.btn, { backgroundColor: colors.error }]}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.btnText, { color: "#fff" }]}>{pick(lang, { it: "Elimina", es: "Eliminar", fr: "Supprimer", pt: "Eliminar" })}</Text>}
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