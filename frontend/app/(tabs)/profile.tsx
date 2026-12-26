import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Share, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { useToast } from "@/src/toast";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { Avatar, Button } from "@/src/ui";
import { LangToggle } from "@/src/LangToggle";
import { confirmPro, isProClient, openProPortal, PRO_PLAN_ENABLED } from "@/src/proPlan";
import { RowLink } from "@/src/answerUi";
import { DeleteAccountModal } from "@/src/DeleteAccountModal";
import { InstallPrompt } from "@/src/InstallPrompt";
import { ProvincePicker } from "@/src/ProvincePicker";
import { useMyProvince } from "@/src/province";
import { AppFeedbackSheet } from "@/src/Feedback";
import { D, SpecialistPanel } from "@/src/SpecialistPanel";
import { fmtDate } from "@/src/time";

export default function Profile() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const router = useRouter();
  const { user, refreshUser } = useAuth();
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
  const avisos = useQuery({ queryKey: ["avisos"], queryFn: () => api<{ unread: number }>("/me/avisos") });
  const unread = avisos.data?.unread ?? 0;
  const proClient = !isSpec && isProClient(user);
  const showPro = PRO_PLAN_ENABLED && !isSpec;
  const zone = useMyProvince();
  const [zoneOpen, setZoneOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [afbOpen, setAfbOpen] = useState(false); // hoja «Valora BE HAPPY»


  return (
    <View style={[styles.root, isSpec && { backgroundColor: D.bg }]}>
      {isSpec ? (
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: bottomChrome + 32 }} style={{ backgroundColor: D.bg }}>
          <SpecialistPanel inviteSub={inviteSub} onInvite={inviteFriends} onFeedback={() => setAfbOpen(true)} onDelete={() => setDelOpen(true)} />
          <AppFeedbackSheet visible={afbOpen} onClose={() => setAfbOpen(false)} />
        </ScrollView>
      ) : (
      <ScrollView contentContainerStyle={{ paddingBottom: bottomChrome + 32 }}>
        <View style={[styles.head, { paddingTop: insets.top + 20 }]}>
          <Avatar uri={user?.picture} name={user?.name} size={60} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} testID="profile-name" numberOfLines={2}>
              {user?.name}
            </Text>
            <Text style={styles.plan} testID="profile-role">
              {proClient ? t("pf_pro_chip") : t("pf_free")}
            </Text>
          </View>
        </View>

        <View style={styles.body}>
          {quota ? (
            <View style={styles.quota} testID="profile-quota">
              <Text style={styles.quotaTitle}>
                {quota.remaining > 1 ? t("hm_left").replace("{n}", String(quota.remaining)) : quota.remaining === 1 ? t("hm_left1") : t("hm_left0").replace("{d}", fmtDate(quota.resets_at, lang))}
              </Text>
              {quota.limit <= 20 ? (
                <View style={styles.bars} accessible={false}>
                  {Array.from({ length: quota.limit }, (_, i) => (
                    <View key={i} style={[styles.bar, i < quota.remaining && styles.barOn]} />
                  ))}
                </View>
              ) : null}
              {quota.remaining > 0 && quota.resets_at ? <Text style={styles.quotaSub}>{t("pr_back").replace("{d}", fmtDate(quota.resets_at, lang))}</Text> : null}
            </View>
          ) : null}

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
            <View style={styles.proBox} testID="profile-pro-card">
              <Text style={styles.proTitle}>{t("pf_pro_title")}</Text>
              <Text style={styles.proLine}>{t("pr_pro_sub")}</Text>
              <Button testID="profile-pro-cta" title={t("pf_pro_cta")} onPress={() => router.push("/piano-pro" as Href)} style={{ marginTop: 10 }} />
            </View>
          ) : null}

          <View>
            <RowLink testID="tile-diagnoses" icon={showPro && !proClient ? "lock-closed-outline" : "time-outline"} title={t("pf_my_diag")} onPress={() => router.push("/diagnoses" as Href)} />
            <RowLink testID="avisos-row" icon="notifications-outline" title={t("avisos_title")} right={unread ? t("cs_new").replace("{n}", String(unread)) : undefined} onPress={() => router.push("/avisos" as Href)} />
            <RowLink testID="invite-friends-row" icon="gift-outline" title={t("pf_invite")} sub={inviteSub} onPress={inviteFriends} />
            <RowLink testID="zone-row" icon="location-outline" title={t("pr_zone")} right={zone.data?.province?.name ?? t("pr_zone_none")} onPress={() => setZoneOpen((v) => !v)} />
            {zoneOpen ? <ProvincePicker onDone={() => setZoneOpen(false)} onCancel={() => setZoneOpen(false)} /> : null}
            <View style={styles.lang}>
              <Ionicons name="language-outline" size={22} color={colors.brandPrimary} />
              <Text style={styles.langText}>{t("language")}</Text>
              <LangToggle />
            </View>
            <RowLink testID="account-row" icon="help-circle-outline" title={t("pr_account")} onPress={() => router.push("/cuenta" as Href)} />
            <RowLink testID="specialist-row" icon="construct-outline" title={t("pr_spec")} onPress={() => router.push("/pro")} />
          </View>
          <InstallPrompt compact title={t("pr_install")} />
        </View>
      </ScrollView>
      )}
      <DeleteAccountModal visible={delOpen} onClose={() => setDelOpen(false)} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  head: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingBottom: 6, width: "100%", maxWidth: 640, alignSelf: "center" },
  name: { fontSize: 26, lineHeight: 31, fontFamily: fonts.display, color: c.onSurface },
  plan: { fontSize: 14, color: c.muted },
  body: { paddingHorizontal: 20, paddingTop: 14, gap: 16, width: "100%", maxWidth: 640, alignSelf: "center" },
  quota: { gap: 8 },
  quotaTitle: { fontSize: 17, fontWeight: "800", color: c.onSurface },
  quotaSub: { fontSize: 13, color: c.muted },
  bars: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 12, borderRadius: 6, backgroundColor: c.surfaceTertiary },
  barOn: { backgroundColor: c.brandPrimary },
  proBox: { borderRadius: 24, padding: 18, gap: 2, backgroundColor: c.sun },
  proTitle: { fontSize: 21, fontFamily: fonts.display, color: c.onSun },
  proLine: { fontSize: 15, lineHeight: 21, color: c.onSun },
  proOn: { borderRadius: 22, padding: 16, backgroundColor: "#0E2A27" },
  proOnHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  proOnTitle: { fontSize: 17, fontWeight: "800", color: "#FFFFFF" },
  proOnTag: { backgroundColor: c.sun, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  proOnTagText: { fontSize: 11, fontWeight: "900", color: c.onSun },
  proOnSub: { fontSize: 12, color: "rgba(255,255,255,0.75)", marginTop: 3 },
  proOnRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  proOnBtn: { flex: 1, minHeight: 72, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center", gap: 4, padding: 6 },
  proOnBtnText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF", textAlign: "center" },
  lang: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, borderBottomWidth: 1, borderBottomColor: c.border },
  langText: { flex: 1, fontSize: 16, fontWeight: "700", color: c.onSurface },
}));
