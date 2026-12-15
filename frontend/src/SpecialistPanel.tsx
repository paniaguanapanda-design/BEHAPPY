import React, { useCallback, useState } from "react";
import { Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { pick } from "@/src/idioma";
import { useSeen } from "@/src/seen";
import { fmtMinutes } from "@/src/proUi";
import { useMembership } from "@/src/membership";
import { fmtDate } from "@/src/time";
import { Avatar } from "@/src/ui";
import { LangToggle } from "@/src/LangToggle";
import { fonts } from "@/src/theme";
import type { RequestItem } from "@/src/requests/types";

// Panel del especialista: siempre oscuro (identidad de la parte de especialistas), con acentos amarillos.
export const D = {
  bg: "#0B111B",
  card: "#141D29",
  line: "#223047",
  sep: "#1F2A3A",
  text: "#E8EDF5",
  sub: "#9AA8BC",
  faint: "#6E7E95",
  sun: "#FFD23F",
  onSun: "#0E2A27",
  red: "#FF6B57",
  green: "#1E8E5A",
};
const TONE = { y: "#3A3418", g: "#15302A", b: "#1E2B40", p: "#2E2236" } as const;
const WEEKDAY: Record<string, string[]> = {
  it: ["L", "M", "M", "G", "V", "S", "D"],
  es: ["L", "M", "X", "J", "V", "S", "D"],
  en: ["M", "T", "W", "T", "F", "S", "S"],
};

type Props = {
  inviteSub?: string;
  onInvite: () => void;
  onFeedback: () => void;
  onDelete: () => void;
};

export function SpecialistPanel({ inviteSub, onInvite, onFeedback, onDelete }: Props) {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, logout } = useAuth();
  const { t, lang } = useI18n();
  const spec = useQuery({ queryKey: ["specialist-me"], queryFn: () => api<any>("/specialists/me") });
  const settings = useQuery({ queryKey: ["pro-settings", lang], queryFn: () => api<any>(`/specialists/me/settings?lang=${lang}`) });
  const stats = useQuery({ queryKey: ["pro-stats", "7"], queryFn: () => api<any>("/specialists/me/stats?days=7") });
  const notices = useQuery({ queryKey: ["pro-notices"], queryFn: () => api<any>("/specialists/me/notices") });
  const board = useQuery({ queryKey: ["marketplace-requests", "specialist"], queryFn: () => api<RequestItem[]>("/requests/board") });
  const followup = useQuery({ queryKey: ["seguimiento"], queryFn: () => api<{ ok: boolean }>("/me/seguimiento") });
  const membership = useMembership(true);
  const seenZone = useSeen("pro_zone");
  const seenReplies = useSeen("pro_replies");
  const seenAlerts = useSeen("pro_alerts");
  const [openAlerts, setOpenAlerts] = useState(false);
  const [openMore, setOpenMore] = useState(false);

  useFocusEffect(
    useCallback(() => {
      [seenZone, seenReplies, seenAlerts].forEach((x) => x.reload());
      stats.refetch();
      settings.refetch();
      spec.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const sp = spec.data;
  const st = settings.data;
  const wk = stats.data;
  const active = !!sp?.membership_active;
  const on = st ? !st.paused : true;

  const avail = useMutation({
    mutationFn: (v: boolean) => api("/specialists/me/availability", { method: "PUT", body: { on: v } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pro-settings"] });
      qc.invalidateQueries({ queryKey: ["specialist-me"] });
    },
  });
  const saveFollowup = useMutation({
    mutationFn: (ok: boolean) => api("/me/seguimiento", { method: "PUT", body: { ok } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["seguimiento"] }),
  });

  const photos = sp?.portfolio?.length ?? 0;
  const steps = [
    { k: "photos", done: photos >= 3, label: t("sp_step_photos"), extra: `${Math.min(photos, 3)}/3`, icon: "📸", go: "/specialist-form" },
    { k: "verify", done: !!sp?.verified, label: sp?.verification_status === "in_review" ? t("boost_in_review") : t("sp_step_verify"), icon: "🪪", go: "/specialist-form" },
    { k: "zone", done: !!st?.zone?.set, label: t("sp_step_zone"), icon: "📍", go: "/pro-zone" },
  ];
  const doneSteps = steps.filter((s) => s.done).length;

  const availSub = !active ? t("profile_inactive") : !on ? t("sp_avail_off_sub") : sp?.available_now ? t("sp_avail_on") : t("sp_avail_hours");
  const daily: any[] = wk?.daily || [];
  const max = Math.max(1, ...daily.map((x) => x.views));
  const openReqs = (board.data || []).filter((r) => r.status === "open").length;
  const alertsBadge = notices.data?.unread ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: D.bg }}>
      <View style={st_.top}>
        <View style={st_.avatar}>
          <Avatar uri={sp?.avatar || user?.picture} name={sp?.name || user?.name} size={56} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={st_.name} numberOfLines={2} testID="profile-name">
            {sp?.name || user?.name}
          </Text>
          <Text style={st_.trades} numberOfLines={2}>
            {(sp?.categories || []).map((c: string) => t(`pro_cat_${c}`)).join(" · ")}
            {st?.zone?.label ? ` · ${st.zone.label}` : ""}
          </Text>
        </View>
        <Pressable
          testID="my-specialist-profile-row"
          accessibilityLabel={t("sp_public")}
          onPress={() => user?.specialist_id && router.push({ pathname: "/specialist/[id]", params: { id: user.specialist_id } })}
          style={st_.eye}
        >
          <Ionicons name="eye-outline" size={20} color={D.text} />
        </Pressable>
      </View>

      <View style={[st_.avail, !(active && on) && st_.availOff]} testID="profile-availability">
        <View style={[st_.availDot, !(active && on && sp?.available_now) && { backgroundColor: D.faint }]} />
        <View style={{ flex: 1 }}>
          <Text style={st_.availTitle}>{active && on ? t("available_now") : t("sp_avail_off")}</Text>
          <Text style={st_.availSub}>{availSub}</Text>
        </View>
        {active ? (
          <Switch
            testID="availability-switch"
            value={on}
            disabled={!st || avail.isPending}
            onValueChange={(v) => avail.mutate(v)}
            trackColor={{ true: D.sun, false: "#33445C" }}
            thumbColor={D.onSun}
          />
        ) : null}
      </View>

      {!active ? (
        <View style={st_.warn} testID="profile-inactive-note">
          <Text style={st_.warnText}>{t("hidden_profile")}</Text>
        </View>
      ) : null}

      <View style={st_.h2}>
        <Text style={st_.h2Title}>{t("sp_week")}</Text>
        <Pressable testID="stats-details" hitSlop={8} onPress={() => router.push("/pro-stats")}>
          <Text style={st_.h2Link}>{t("details")} ›</Text>
        </Pressable>
      </View>
      <Pressable style={st_.kpis} testID="week-tiles" onPress={() => router.push("/pro-stats")}>
        <Kpi bg={D.sun} fg={D.onSun} emoji="👀" value={wk ? String(wk.views) : "–"} label={t("stat_views")} trend={pct(wk?.views_change_pct)} />
        <Kpi bg="#2FA38F" fg="#FFFFFF" emoji="💬" value={wk ? String(wk.clients) : "–"} label={t("stat_clients")} trend={delta(wk?.clients_change)} />
        <Kpi
          bg="#3B6FD8"
          fg="#FFFFFF"
          emoji="⏱️"
          value={wk?.response_avg_min != null ? fmtMinutes(wk.response_avg_min) : "–"}
          label={t("stat_response")}
          trend={wk?.response_avg_min != null && wk.response_avg_min <= 60 ? t("sp_good") : undefined}
        />
      </Pressable>
      {daily.length ? (
        <View style={st_.chart} testID="week-chart">
          <View style={st_.chartHead}>
            <Text style={st_.chartLabel}>{t("sp_views_7d")}</Text>
            <Text style={st_.chartLabel}>{t("sp_total").replace("{n}", String(daily.reduce((a, x) => a + x.views, 0)))}</Text>
          </View>
          <View style={st_.bars}>
            {daily.map((d, i) => (
              <View key={d.day} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                <View style={st_.barSlot}>
                  <View style={[st_.bar, { height: `${Math.max(6, (d.views / max) * 100)}%` }, i === daily.length - 1 && { backgroundColor: D.sun }]} />
                </View>
                <Text style={st_.day}>{(WEEKDAY[lang] || WEEKDAY.it)[(d.weekday || 1) - 1]}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {sp && doneSteps < 3 ? (
        <View style={st_.boost} testID="profile-boost">
          <View style={st_.boostHead}>
            <Text style={st_.boostTitle}>⚡ {t("boost_title")}</Text>
            <Text style={st_.boostCount}>{doneSteps}/3</Text>
          </View>
          <View style={st_.progress}>
            <View style={[st_.progressFill, { width: `${Math.max(4, (doneSteps / 3) * 100)}%` }]} />
          </View>
          <View style={st_.chips}>
            {steps.map((s) => (
              <Pressable key={s.k} testID={`boost-${s.k}`} onPress={() => router.push(s.go as Href)} style={[st_.chip, s.done && st_.chipDone]}>
                <Text style={st_.chipText}>
                  {s.done ? "✅" : s.icon} {s.label}
                  {s.extra && !s.done ? <Text style={{ color: D.sun }}> {s.extra}</Text> : null}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={st_.grid}>
        <Tile testID="edit-specialist-row" emoji="✏️" tone="y" title={t("edit_profile_short")} sub={t("sp_edit_sub")} onPress={() => router.push("/specialist-form")} />
        <Tile
          testID="zone-row"
          emoji="📍"
          tone="g"
          title={t("zone_hours")}
          sub={st ? (st.zone.set ? st.zone.label || t("turin") : t("zone_not_set")) : undefined}
          dot={seenZone.isNew || (st && !st.zone.set)}
          onPress={() => router.push("/pro-zone")}
        />
        <Tile
          testID="quick-replies-row"
          emoji="⚡"
          tone="b"
          title={t("quick_replies")}
          sub={st ? t("sp_quick_sub").replace("{n}", String(st.quick_replies.length)) : undefined}
          dot={seenReplies.isNew}
          onPress={() => router.push("/pro-replies")}
        />
        <Tile
          testID="requests-tile"
          emoji="📋"
          tone="p"
          title={t("sp_requests")}
          sub={board.data ? t("sp_requests_sub").replace("{n}", String(openReqs)) : undefined}
          onPress={() => router.push("/requests")}
        />
      </View>

      {active ? (
        <View style={st_.memb} testID="profile-status-row">
          <Text style={{ fontSize: 16 }}>✅</Text>
          <View style={{ flex: 1 }}>
            <Text style={st_.membTitle}>{t("profile_active")}</Text>
            {membership.data?.waiting_first_client ? (
              <Text style={st_.membSub}>{t("profile_free_until_first_client")}</Text>
            ) : membership.data?.expires_at ? (
              <Text style={st_.membSub}>
                {t("profile_active_until")} {fmtDate(membership.data.expires_at, lang)}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      <Accordion testID="group-alerts" emoji="🔔" tone="b" title={t("sp_alerts")} sub={t("sp_alerts_sub")} badge={alertsBadge} open={openAlerts} onToggle={() => setOpenAlerts((v) => !v)}>
        <Item
          testID="alerts-row"
          emoji="🔔"
          tone="b"
          title={t("sp_new_clients")}
          sub={st ? (st.alerts.enabled ? t("alerts_on") : t("alerts_off")) : undefined}
          dot={seenAlerts.isNew}
          onPress={() => router.push("/pro-alerts")}
        />
        <Item
          testID="notices-row"
          emoji="📨"
          tone="b"
          title={t("notices_title")}
          sub={notices.data ? (notices.data.unread ? t("notices_unread").replace("{n}", String(notices.data.unread)) : t("notices_none")) : undefined}
          onPress={() => router.push("/pro-notices")}
        />
        <Item testID="avisos-row" emoji="📬" tone="b" title={t("avisos_title")} sub={t("avisos_sub")} onPress={() => router.push("/avisos" as Href)} />
        <Item testID="followup-row" emoji="🛠️" tone="b" title={t("followup_title")} sub={t("pf_followup_short")}>
          <Switch
            testID="followup-switch"
            value={!!followup.data?.ok}
            disabled={!followup.data || saveFollowup.isPending}
            onValueChange={(v) => saveFollowup.mutate(v)}
            trackColor={{ true: D.sun, false: "#33445C" }}
            thumbColor={D.onSun}
          />
        </Item>
      </Accordion>

      <Accordion testID="group-more" emoji="⚙️" tone="g" title={t("sp_more")} sub={t("sp_more_sub")} open={openMore} onToggle={() => setOpenMore((v) => !v)}>
        <Item testID="invite-friends-row" emoji="🎁" tone="p" title={t("pf_invite")} sub={inviteSub} onPress={onInvite} />
        <Item testID="news-row" emoji="📣" tone="p" title={t("news_title")} onPress={() => router.push("/novedades" as Href)} />
        <Item testID="app-feedback-row" emoji="⭐" tone="p" title={t("afb_row")} onPress={onFeedback} />
        <Item testID="lang-row" emoji="🌐" tone="g" title={t("language")}>
          <LangToggle />
        </Item>
        <Item testID="privacy-row" emoji="🍪" tone="g" title={t("pf_privacy")} onPress={() => Linking.openURL("https://www.be-happyapp.com/privacy")} />
        <Item testID="logout-button" emoji="↩️" tone="g" title={t("logout")} onPress={logout} />
        <Pressable testID="delete-account-button" onPress={onDelete} style={st_.delete}>
          <Text style={st_.deleteText}>{pick(lang, { it: "Elimina account", es: "Eliminar cuenta", fr: "Supprimer le compte", pt: "Eliminar conta", en: "Delete account" })}</Text>
        </Pressable>
      </Accordion>
    </View>
  );
}

const pct = (v?: number | null) => (v ? `${v > 0 ? "▲" : "▼"} ${Math.abs(v)}%` : undefined);
const delta = (v?: number | null) => (v ? `${v > 0 ? "▲" : "▼"} ${Math.abs(v)}` : undefined);

function Kpi({ bg, fg, emoji, value, label, trend }: { bg: string; fg: string; emoji: string; value: string; label: string; trend?: string }) {
  return (
    <View style={[st_.kpi, { backgroundColor: bg }]}>
      <Text style={{ fontSize: 18 }}>{emoji}</Text>
      <Text style={[st_.kpiValue, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[st_.kpiLabel, { color: fg }]} numberOfLines={2}>
        {label}
      </Text>
      {trend ? <Text style={[st_.kpiTrend, { color: fg }]}>{trend}</Text> : null}
    </View>
  );
}

function Tile({ emoji, tone, title, sub, onPress, testID, dot }: { emoji: string; tone: keyof typeof TONE; title: string; sub?: string; onPress: () => void; testID: string; dot?: boolean }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [st_.tile, pressed && { transform: [{ scale: 0.97 }] }]} accessibilityRole="button">
      {dot ? <View style={st_.dot} /> : null}
      <View style={[st_.icon, { backgroundColor: TONE[tone] }]}>
        <Text style={{ fontSize: 17 }}>{emoji}</Text>
      </View>
      <Text style={st_.tileTitle} numberOfLines={1}>
        {title}
      </Text>
      {sub ? (
        <Text style={st_.tileSub} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Accordion({ emoji, tone, title, sub, badge, open, onToggle, testID, children }: { emoji: string; tone: keyof typeof TONE; title: string; sub: string; badge?: number; open: boolean; onToggle: () => void; testID: string; children: React.ReactNode }) {
  return (
    <View style={st_.acc}>
      <Pressable testID={testID} onPress={onToggle} style={st_.accHead} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={[st_.icon, { backgroundColor: TONE[tone], marginBottom: 0 }]}>
          <Text style={{ fontSize: 17 }}>{emoji}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={st_.accTitle}>{title}</Text>
            {badge ? (
              <View style={st_.badge}>
                <Text style={st_.badgeText}>{badge}</Text>
              </View>
            ) : null}
          </View>
          <Text style={st_.accSub} numberOfLines={1}>
            {sub}
          </Text>
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={20} color={D.sun} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

function Item({ emoji, tone, title, sub, onPress, testID, dot, children }: { emoji: string; tone: keyof typeof TONE; title: string; sub?: string; onPress?: () => void; testID: string; dot?: boolean; children?: React.ReactNode }) {
  const body = (
    <>
      <View style={[st_.itemIcon, { backgroundColor: TONE[tone] }]}>
        <Text style={{ fontSize: 15 }}>{emoji}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={st_.itemTitle}>{title}</Text>
          {dot ? <View style={[st_.dot, { position: "relative", right: 0, top: 0 }]} /> : null}
        </View>
        {sub ? <Text style={st_.itemSub}>{sub}</Text> : null}
      </View>
      {children ?? <Ionicons name="chevron-forward" size={16} color={D.faint} />}
    </>
  );
  return onPress ? (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [st_.item, pressed && { backgroundColor: D.sep }]}>
      {body}
    </Pressable>
  ) : (
    <View testID={testID} style={st_.item}>
      {body}
    </View>
  );
}

const st_ = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  avatar: { borderRadius: 32, borderWidth: 3, borderColor: D.sun, overflow: "hidden" },
  name: { fontSize: 19, fontFamily: fonts.display, color: D.text },
  trades: { fontSize: 12, color: D.sub, marginTop: 2 },
  eye: { width: 44, height: 44, borderRadius: 14, backgroundColor: D.card, alignItems: "center", justifyContent: "center" },
  avail: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 14, marginTop: 14, padding: 14, borderRadius: 20, backgroundColor: "#17704C" },
  availOff: { backgroundColor: D.card, borderWidth: 1, borderColor: D.line },
  availDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: "#3DDC84" },
  availTitle: { fontSize: 16, fontWeight: "800", color: "#FFFFFF" },
  availSub: { fontSize: 12, color: "rgba(255,255,255,0.8)", marginTop: 2 },
  warn: { marginHorizontal: 14, marginTop: 10, padding: 12, borderRadius: 16, backgroundColor: "#3A2418", borderWidth: 1, borderColor: "#6B3A22" },
  warnText: { fontSize: 13, lineHeight: 18, color: D.text },
  h2: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: 18, marginTop: 18, marginBottom: 8 },
  h2Title: { fontSize: 18, fontFamily: fonts.display, color: D.text },
  h2Link: { fontSize: 13, fontWeight: "800", color: D.sun },
  kpis: { flexDirection: "row", gap: 8, marginHorizontal: 14 },
  kpi: { flex: 1, minHeight: 112, borderRadius: 18, padding: 12 },
  kpiValue: { fontSize: 28, fontFamily: fonts.display, marginTop: 2 },
  kpiLabel: { fontSize: 11, fontWeight: "700", lineHeight: 14 },
  kpiTrend: { fontSize: 11, fontWeight: "800", marginTop: 3 },
  chart: { marginHorizontal: 14, marginTop: 8, padding: 12, borderRadius: 18, backgroundColor: D.card, borderWidth: 1, borderColor: D.line },
  chartHead: { flexDirection: "row", justifyContent: "space-between" },
  chartLabel: { fontSize: 12, fontWeight: "700", color: D.sub },
  bars: { flexDirection: "row", gap: 8, marginTop: 10 },
  barSlot: { height: 62, width: "100%", justifyContent: "flex-end" },
  bar: { width: "100%", borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: D.line },
  day: { fontSize: 10, fontWeight: "700", color: D.faint },
  boost: { marginHorizontal: 14, marginTop: 12, padding: 14, borderRadius: 20, backgroundColor: D.card, borderWidth: 1, borderColor: "#3A3418" },
  boostHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  boostTitle: { fontSize: 15, fontWeight: "800", color: D.text },
  boostCount: { fontSize: 15, fontWeight: "900", color: D.sun },
  progress: { height: 9, borderRadius: 99, backgroundColor: "#2B2A1C", marginTop: 9, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 99, backgroundColor: D.sun },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  chip: { paddingHorizontal: 10, minHeight: 38, justifyContent: "center", borderRadius: 12, backgroundColor: "#1E2836", borderWidth: 1, borderColor: "#2C3A4F" },
  chipDone: { borderColor: "#1F4A3D", backgroundColor: "#15302A" },
  chipText: { fontSize: 12, fontWeight: "800", color: D.text },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginHorizontal: 14, marginTop: 12 },
  tile: { flexBasis: "47%", flexGrow: 1, minHeight: 108, padding: 13, borderRadius: 18, backgroundColor: D.card, borderWidth: 1, borderColor: D.line },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  tileTitle: { fontSize: 14, fontWeight: "800", color: D.text },
  tileSub: { fontSize: 11, color: D.sub, marginTop: 1 },
  dot: { position: "absolute", right: 12, top: 12, width: 9, height: 9, borderRadius: 5, backgroundColor: D.red },
  memb: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 14, marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: "#15302A", borderWidth: 1, borderColor: "#1F4A3D" },
  membTitle: { fontSize: 13, fontWeight: "800", color: D.text },
  membSub: { fontSize: 12, color: "#9BD3BB" },
  acc: { marginHorizontal: 14, marginTop: 10, borderRadius: 18, backgroundColor: D.card, borderWidth: 1, borderColor: D.line, overflow: "hidden" },
  accHead: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 64 },
  accTitle: { fontSize: 15, fontWeight: "800", color: D.text },
  accSub: { fontSize: 12, color: D.sub, marginTop: 1 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: D.red, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  badgeText: { fontSize: 11, fontWeight: "800", color: "#FFFFFF" },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 56, borderTopWidth: 1, borderTopColor: D.sep },
  itemIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  itemTitle: { fontSize: 14, fontWeight: "600", color: D.text, flexShrink: 1 },
  itemSub: { fontSize: 11, color: D.sub, marginTop: 1 },
  delete: { alignItems: "center", paddingVertical: 14, borderTopWidth: 1, borderTopColor: D.sep },
  deleteText: { fontSize: 13, fontWeight: "700", color: D.red },
});
