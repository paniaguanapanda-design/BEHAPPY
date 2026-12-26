import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { DiagnosisHelpCard } from "@/src/Feedback";
import { ShareDiagnosisCard } from "@/src/ShareDiagnosisCard";
import { PushAskCard } from "@/src/PushAsk";
import { useAuth } from "@/src/auth";
import { setSignupReason } from "@/src/postLogin";
import { api, imageSource } from "@/src/api";
import { anonStep } from "@/src/camino";
import { useI18n } from "@/src/i18n";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { eur, lightOf, stepsOf, useDiagnosis, useHire } from "@/src/answer";
import { SafetyBox, StepList, TextLink, TrafficLight } from "@/src/answerUi";
import { localPhotos } from "@/src/localPhotos";
import { queryClient } from "@/src/query-client";
import { Button, Loading, SectionTitle } from "@/src/ui";
import { AnalyzingOverlay } from "@/src/AnalyzingOverlay";
import { InstallPrompt } from "@/src/InstallPrompt";
import { useToast } from "@/src/toast";
import { downloadReport, isProClient, PRO_PLAN_ENABLED } from "@/src/proPlan";
import { diagTag } from "@/src/diagStatus";

type Action = "repair" | "reposition" | "replace" | "inspect";
const ACTIONS: string[] = ["repair", "reposition", "replace", "inspect"];
const ACTION_ICON: Record<Action, "checkmark" | "refresh" | "swap-horizontal" | "search"> = {
  repair: "checkmark",
  reposition: "refresh",
  replace: "swap-horizontal",
  inspect: "search",
};

// "Qué hay que hacer": what the AI decided after looking at the photo (repair / put back / replace / inspect) and why.
function ActionBox({ d, t, styles, colors }: { d: any; t: (k: string) => string; styles: any; colors: any }) {
  const a: Action = ACTIONS.includes(d.recommended_action) ? d.recommended_action : "inspect";
  const tint = a === "repair" ? colors.success : a === "replace" ? colors.brandTertiary : a === "reposition" ? colors.brandPrimary : colors.warning;
  return (
    <View style={styles.actionBox} testID={`action-${a}`}>
      <Text style={styles.actionLabel}>{t("act_label")}</Text>
      <View style={styles.actionRow}>
        <Ionicons name={ACTION_ICON[a]} size={22} color={tint} />
        <Text style={styles.actionTitle}>{t(`act_${a}`)}</Text>
      </View>
      {d.action_reason ? <Text style={styles.outcomeText}>{d.action_reason}</Text> : null}
    </View>
  );
}

// No se sabe el fallo exacto (p. ej. una foto sin descripcion): en vez de preguntar, una solucion para cada sintoma.
function CausesList({ causes, styles, t }: { causes: any[]; styles: any; t: (k: string) => string }) {
  if (!causes.length) return null;
  return (
    <View style={{ gap: 12 }} testID="possible-causes">
      <SectionTitle>{t("causes_title")}</SectionTitle>
      <Text style={styles.causeSub}>{t("causes_sub")}</Text>
      {causes.map((c, i) => (
        <View key={i} style={styles.cause} testID={`cause-${i}`}>
          <Text style={styles.causeTitle}>{c.title}</Text>
          {c.detail ? <Text style={styles.causeDetail}>{c.detail}</Text> : null}
          <Text style={styles.causeFix}>{c.fix || t("causes_pro")}</Text>
        </View>
      ))}
    </View>
  );
}

export default function Diagnosis() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const { id, mail } = useLocalSearchParams<{ id: string; mail?: string }>();
  const q = useDiagnosis(String(id));
  const hire = useHire(q.data);
  const [mailBusy, setMailBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const toast = useToast();

  // La foto no gasto escaneo: se vuelve a leer cuantos quedan, para que «Escanear otra vez» abra la camara y no el registro.
  const refunded = !!q.data?.refunded;
  useEffect(() => {
    if (refunded) void queryClient.invalidateQueries({ queryKey: ["diag-quota"] });
  }, [refunded]);

  // «Mandármelo al correo»: solo a la direccion de la propia cuenta.
  const email = user?.email;
  const sendMail = useCallback(async () => {
    setMailBusy(true);
    try {
      await api(`/diagnoses/${id}/email?lang=${lang}`, { method: "POST" });
      toast(t("ans_mail_sent").replace("{e}", email ?? ""));
    } catch {
      toast(t("ans_mail_fail"), "error");
    } finally {
      setMailBusy(false);
    }
  }, [id, lang, email, toast, t]);
  // Vuelve de crear la cuenta que hizo falta para mandarselo: sale solo, una vez.
  const mailed = useRef(false);
  const ready = q.data?.status === "ready";
  useEffect(() => {
    if (ready) anonStep("answer");
  }, [ready]);
  useEffect(() => {
    if (mail !== "1" || !email || !ready || mailed.current) return;
    mailed.current = true;
    router.setParams({ mail: undefined });
    void sendMail();
  }, [mail, email, ready, router, sendMail]);

  if (q.isLoading) return <Loading />;
  const d = q.data;
  // Still analysing: same "Analysing with AI…" overlay as before, but without blocking the request.
  // After 3 minutes we stop waiting and treat it as failed.
  const stale = d?.status === "processing" && q.dataUpdatedAt - new Date(d.started_at || d.created_at).getTime() > 180_000;
  if (d?.status === "processing" && !stale)
    return (
      <View style={styles.root}>
        <AnalyzingOverlay visible />
      </View>
    );
  if (d?.status === "failed" || stale)
    return (
      <View style={[styles.root, { alignItems: "center", justifyContent: "center", gap: 12, padding: 24 }]} testID="diagnosis-failed">
        <Text style={[styles.body, { textAlign: "center" }]}>{t("error_generic")}</Text>
        {d?.error ? <Text style={[styles.body, { textAlign: "center", opacity: 0.7 }]}>{d.error}</Text> : null}
        <Button title={t("scan_again")} icon="camera" onPress={() => router.replace("/scan")} testID="diagnosis-scan-again" />
        <Button title={t("back")} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      </View>
    );
  if (!d)
    return (
      <View style={[styles.root, { alignItems: "center", justifyContent: "center", gap: 12 }]}>
        <Text style={styles.body}>{t("error_generic")}</Text>
        <Button title={t("retry")} onPress={() => q.refetch()} testID="diagnosis-retry-button" />
      </View>
    );

  const light = lightOf(d.difficulty);
  const steps = stepsOf(d);
  const isAppliance = d.category === "appliance";
  const isFault = !d.photo_unclear && d.kind !== "advice" && d.is_home_problem !== false;
  const hasLight = isFault && !isAppliance;
  const action: Action = ACTIONS.includes(d.recommended_action) ? d.recommended_action : "inspect";
  const photo = localPhotos[d.diagnosis_id] ? { uri: localPhotos[d.diagnosis_id] } : imageSource(d.image_path);
  const materials: any[] = light === "stop" ? [] : d.materials || [];
  const causes: any[] = d.possible_causes || [];
  // Pro (cliente con cuenta, no especialista): coste por material e informe PDF
  const showProUi = PRO_PLAN_ENABLED && !!user && user.role !== "specialist";
  const pro = isProClient(user);
  const getPdf = async () => {
    if (!pro) return router.push("/piano-pro");
    setPdfBusy(true);
    try {
      await downloadReport(String(id), lang);
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    } finally {
      setPdfBusy(false);
    }
  };
  const askMail = () => {
    if (user) return void sendMail();
    setSignupReason("mail", `/diagnosis/${encodeURIComponent(String(id))}?mail=1`);
    router.push("/login");
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        <View style={styles.hero}>
          {photo ? (
            <Image source={photo} style={styles.abs} contentFit="cover" testID="diagnosis-photo" />
          ) : (
            <View style={[styles.abs, { backgroundColor: colors.surfaceInverse }]} />
          )}
          <Pressable testID="diagnosis-back-button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={[styles.back, { top: insets.top + 8 }]}>
            <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
          </Pressable>
          {d.user_note ? (
            <View style={[styles.sticky, { top: insets.top + 8 }]} testID="diagnosis-user-note">
              <Text style={styles.stickyLabel}>{t("diag_your_note")}</Text>
              <Text style={styles.stickyText} numberOfLines={4}>{d.user_note}</Text>
              <Text style={styles.stickyUsed} testID="diagnosis-note-used">{t("diag_note_used")}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.content}>
          {hasLight ? (
            <TrafficLight value={light} />
          ) : !d.photo_unclear ? (
            <View style={styles.catTag}>
              <Text style={styles.catText}>{diagTag(d, t)}</Text>
            </View>
          ) : null}
          <View style={{ gap: 8 }}>
            <Text style={styles.title} testID="diagnosis-title" accessibilityRole="header">
              {(isFault && d.short_title) || d.title}
            </Text>
            <Text style={styles.body} testID="diagnosis-description">
              {d.description}
            </Text>
          </View>
          {d.refunded ? <Text style={styles.body} testID="scan-not-spent">{t("scan_not_spent")}</Text> : null}

          {d.photo_unclear ? (
            <Button title={t("scan_again")} icon="camera" onPress={() => router.replace("/scan")} testID="scan-again-button" />
          ) : d.kind === "advice" ? (
            <>
              {steps.length > 0 ? (
                <View testID="advice-ideas">
                  <SectionTitle>{t("advice_ideas")}</SectionTitle>
                  <StepList steps={steps} />
                </View>
              ) : null}
              {materials.length > 0 ? (
                <Text style={styles.body} testID="advice-materials">
                  <Text style={styles.bold}>{t("st_need")}: </Text>
                  {materials.map((m) => m.name).join(", ")}
                </Text>
              ) : null}
              <SafetyBox warnings={d.safety_warnings} title={t("safety")} />
              <Button title={t("scan_again")} icon="camera" variant="secondary" onPress={() => router.replace("/scan")} testID="scan-again-button" />
            </>
          ) : d.is_home_problem === false ? (
            <View style={styles.warnBox}>
              <Text style={styles.warnText}>{t("not_home")}</Text>
              <Button title={t("scan_again")} icon="camera" onPress={() => router.replace("/scan")} testID="scan-again-button" />
            </View>
          ) : isAppliance ? (
            <>
              <SafetyBox warnings={d.safety_warnings} title={t("do_now")} />
              <CausesList causes={causes} styles={styles} t={t} />
              <ActionBox d={d} t={t} styles={styles} colors={colors} />
              <Text style={styles.body} testID="outcome-appliance">{t(`appl_out_${action}`)}</Text>
            </>
          ) : (
            <>
              <SafetyBox warnings={d.safety_warnings} title={t("do_now")} danger={light === "stop"} />
              {light === "stop" ? (
                <Text style={styles.body} testID={d.urgent ? "outcome-urgent" : "outcome-expert"}>{t(d.urgent ? "urgent_hint" : "expert_hint")}</Text>
              ) : null}
              <CausesList causes={causes} styles={styles} t={t} />
              {light !== "stop" && (d.cost_total != null || d.estimated_time) ? (
                <View style={styles.facts}>
                  {d.cost_total != null ? (
                    <View style={[styles.fact, styles.factSun]} testID="cost-total">
                      <Text style={styles.factLabel}>{t("ans_cost")}</Text>
                      <Text style={styles.factValue}>{t("ans_cost_about").replace("{p}", eur(Math.max(1, Math.round(d.cost_total)), lang))}</Text>
                    </View>
                  ) : null}
                  {d.estimated_time ? (
                    <View style={styles.fact}>
                      <Text style={styles.factLabel}>{t("time")}</Text>
                      <Text style={styles.factValue}>{d.estimated_time}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {light === "care" && d.when_to_call_pro ? (
                <View style={styles.stopIf} testID="stop-if">
                  <Text style={styles.stopIfTitle}>{t("ans_stop_call")}</Text>
                  <Text style={styles.stopIfText}>{d.when_to_call_pro}</Text>
                </View>
              ) : null}
              <View style={{ gap: 4 }}>
                {steps.length > 0 ? (
                  <Button
                    testID="see-steps-button"
                    title={steps.length > 1 ? t("ans_see_steps").replace("{n}", String(steps.length)) : t("ans_see_step")}
                    icon="build-outline"
                    onPress={() => router.push(`/pasos/${id}` as Href)}
                  />
                ) : hire ? (
                  <Button testID="see-specialists-button" title={t("ans_hire_stop")} icon="person-outline" onPress={hire} />
                ) : null}
                {steps.length > 0 ? (
                  <View style={styles.links}>
                    <TextLink testID="mail-steps" title={t("ans_mail")} onPress={askMail} disabled={mailBusy} />
                    {hire ? <TextLink testID="see-specialists-button" title={t("ans_hire")} onPress={hire} /> : null}
                  </View>
                ) : null}
              </View>
            </>
          )}

          {showProUi && d.is_home_problem !== false ? (
            <Pressable testID="diagnosis-pdf" disabled={pdfBusy} onPress={getPdf} style={({ pressed }) => [styles.pdfRow, pressed && { opacity: 0.85 }]}>
              <Ionicons name="document-text-outline" size={20} color={colors.onSurface} />
              <Text style={styles.pdfText}>{t("diag_pdf")}</Text>
              {pro ? <Ionicons name={pdfBusy ? "hourglass-outline" : "download-outline"} size={20} color={colors.onSurface} /> : <Text style={styles.proTagText}>PRO</Text>}
            </Pressable>
          ) : null}

          {/* Compartir el diagnostico: el enlace lleva utm_source=share y no incluye datos personales */}
          {!d.photo_unclear && d.is_home_problem !== false ? (
            <ShareDiagnosisCard title={d.title || ""} verdict={t(`act_${action}`)} difficulty={t(`diff_${d.difficulty}`)} photoUri={photo?.uri} />
          ) : null}
          {/* Sin cuenta: despues de ver el resultado (no antes) se ofrece guardar con una cuenta e instalar la app */}
          {!user && !d.refunded ? (
            <View style={styles.saveCard} testID="diagnosis-save-card">
              <Text style={styles.saveTitle}>{t("diag_save_title")}</Text>
              <Text style={styles.saveText}>{t("diag_save_sub")}</Text>
              <Button
                testID="diagnosis-save-signup"
                title={t("diag_save_cta")}
                icon="person-add-outline"
                onPress={() => {
                  setSignupReason("save", `/diagnosis/${encodeURIComponent(String(id))}`);
                  router.push("/login");
                }}
              />
              <InstallPrompt compact />
            </View>
          ) : null}
          {/* «¿Te ha servido?»: una pregunta al final. Con pasos no hace falta: se contesta alli */}
          {!d.photo_unclear && (!hasLight || !steps.length) ? <DiagnosisHelpCard diagnosisId={String(id)} answered={d.feedback?.helped ?? null} /> : null}
          {/* Pedir las notificaciones justo despues del resultado, cuando mas interes hay en saber como sigue */}
          {user && d.is_home_problem !== false ? <PushAskCard /> : null}
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  saveCard: { padding: 16, gap: 12, borderRadius: 24, backgroundColor: c.sun },
  saveTitle: { color: c.onSun, fontSize: 20, fontFamily: fonts.displayMedium },
  saveText: { color: c.onSun, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  abs: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  hero: { height: 230 },
  back: { position: "absolute", left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  content: { padding: 20, gap: 18, marginTop: -24, backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, width: "100%", maxWidth: 640, alignSelf: "center" },
  catTag: { alignSelf: "flex-start", backgroundColor: c.sun, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  catText: { color: c.onSun, fontWeight: "800", fontSize: 13 },
  title: { color: c.onSurface, fontSize: 28, lineHeight: 33, fontFamily: fonts.display },
  body: { fontSize: 16, lineHeight: 24, color: c.onSurfaceTertiary },
  bold: { fontWeight: "800", color: c.onSurface },
  facts: { flexDirection: "row", gap: 10 },
  fact: { flex: 1, padding: 14, borderRadius: 20, backgroundColor: c.surfaceSecondary, gap: 2 },
  factSun: { backgroundColor: c.sunSoft },
  factLabel: { fontSize: 13, color: c.muted },
  factValue: { fontSize: 18, lineHeight: 23, fontFamily: fonts.displayMedium, color: c.onSurface },
  stopIf: { gap: 4 },
  stopIfTitle: { fontSize: 16, fontWeight: "800", color: c.onSurface },
  stopIfText: { fontSize: 15, lineHeight: 22, color: c.onSurfaceTertiary },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12 },
  actionBox: { padding: 16, borderRadius: 20, backgroundColor: c.surfaceSecondary, gap: 8 },
  actionLabel: { fontSize: 14, fontWeight: "700", color: c.muted },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  actionTitle: { fontSize: 18, fontFamily: fonts.display, color: c.onSurface, flexShrink: 1 },
  outcomeText: { fontSize: 15, color: c.onSurface, lineHeight: 22 },
  // La nota que escribio la persona, como un papel pegado a la foto: siempre amarilla con texto oscuro.
  sticky: { position: "absolute", right: 14, width: 176, padding: 10, gap: 3, backgroundColor: "#FFF27A", transform: [{ rotate: "3deg" }] },
  stickyLabel: { fontSize: 11, fontWeight: "800", color: "#5c4a00" },
  stickyText: { fontSize: 13, lineHeight: 18, color: "#1d2330" },
  stickyUsed: { marginTop: 2, fontSize: 11, color: "#5c4a00" },
  warnBox: { padding: 16, borderRadius: 20, backgroundColor: c.surfaceTertiary, gap: 12 },
  warnText: { color: c.onSurface, fontSize: 15, lineHeight: 22 },
  proTagText: { backgroundColor: c.sun, color: c.onSun, borderRadius: 6, overflow: "hidden", paddingHorizontal: 7, paddingVertical: 2, fontSize: 11, fontWeight: "900" },
  pdfRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 16, borderRadius: 20, backgroundColor: c.surfaceSecondary },
  pdfText: { flex: 1, fontSize: 15, fontWeight: "700", color: c.onSurface },
  causeSub: { fontSize: 14, color: c.muted, lineHeight: 20, marginTop: -8 },
  cause: { padding: 16, borderRadius: 20, backgroundColor: c.surfaceSecondary, gap: 6 },
  causeTitle: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  causeDetail: { fontSize: 14, color: c.onSurfaceTertiary, lineHeight: 20 },
  causeFix: { fontSize: 15, lineHeight: 22, color: c.onSurface, fontWeight: "600" },
}));
