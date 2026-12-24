import React, { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { DiagnosisHelpCard } from "@/src/Feedback";
import { ShareDiagnosisCard } from "@/src/ShareDiagnosisCard";
import { PushAskCard } from "@/src/PushAsk";
import { useAuth } from "@/src/auth";
import { setSignupReason } from "@/src/postLogin";
import { api, imageSource } from "@/src/api";
import { CATEGORIES, useI18n } from "@/src/i18n";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { DifficultyBadge } from "@/src/DifficultyBadge";
import { localPhotos } from "@/src/localPhotos";
import { Button, Loading, SectionTitle } from "@/src/ui";
import { AnalyzingOverlay } from "@/src/AnalyzingOverlay";
import { InstallPrompt } from "@/src/InstallPrompt";
import { useToast } from "@/src/toast";
import { downloadReport, getGuide, isProClient, PRO_PLAN_ENABLED } from "@/src/proPlan";
import { diagTag } from "@/src/diagStatus";

const eur = (v: number, lang: string) => (lang === "en" ? `€${v.toFixed(2)}` : `${v.toFixed(2).replace(".", ",")} €`);

// «Guia con fotos» (Pro, fase 2): fotos reales del banco para cada paso. Sin Pro se ve bloqueada con «Hazte Pro».
function GuideCard({ id, steps, pro, styles, t }: { id: string; steps: number; pro: boolean; styles: any; t: (k: string) => string }) {
  const router = useRouter();
  const q = useQuery({ queryKey: ["guide", id], queryFn: () => getGuide(id), enabled: pro });
  if (!pro)
    return (
      <View style={styles.guideCard} testID="guide-locked">
        <View style={styles.guideLockArt}>
          <Text style={{ fontSize: 30 }}>🔒</Text>
        </View>
        <View style={styles.guideRow}>
          <Text style={styles.guideTitle}>{t("pg_title")}</Text>
          <ProTag styles={styles} />
        </View>
        <Text style={styles.guideSub}>{t("pg_locked_sub")}</Text>
        <Pressable testID="guide-go-pro" onPress={() => router.push("/piano-pro")} style={[styles.guideBtn, { backgroundColor: "#FFD23F" }]}>
          <Text style={[styles.guideBtnText, { color: "#0E2A27" }]}>{t("pf_pro_cta")}</Text>
        </Pressable>
        <Text style={styles.guideFoot}>{t("pg_text_free")}</Text>
      </View>
    );
  const ready = q.data?.guide?.status === "done";
  return (
    <View style={styles.guideCard} testID="guide-card">
      <View style={styles.guideRow}>
        <Text style={{ fontSize: 26 }}>🧰</Text>
        <View style={{ flex: 1 }}>
          <View style={styles.guideRow}>
            <Text style={styles.guideTitle}>{t("pg_title")}</Text>
            <ProTag styles={styles} />
          </View>
          <Text style={styles.guideSub}>{t("pg_sub").replace("{n}", String(steps))}</Text>
        </View>
      </View>
      <Pressable testID="guide-open" onPress={() => router.push(`/guia/${id}` as any)} style={styles.guideBtn}>
        <Text style={styles.guideBtnText}>{t("pg_open")}</Text>
      </Pressable>
      {ready ? <Text style={styles.guideFoot}>{t("pg_ready")}</Text> : null}
    </View>
  );
}

function ProTag({ styles }: { styles: any }) {
  return (
    <View style={styles.proTag}>
      <Text style={styles.proTagText}>PRO</Text>
    </View>
  );
}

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

// La IA no sabe que es o que le pasa: pregunta. La respuesta vuelve a analizar el mismo diagnostico sin gastar escaneo.
function ClarifyCard({ d, styles }: { d: any; styles: any }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const a = answer.trim();
    if (!a || busy) return;
    setBusy(true);
    try {
      await api(`/diagnoses/${d.diagnosis_id}/clarify`, { body: { answer: a } });
      setAnswer("");
      await qc.invalidateQueries({ queryKey: ["diagnosis", d.diagnosis_id] });
    } catch (e: any) {
      toast(e?.message || t("clar_error"), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.clar} testID="clarify-card">
      <Text style={styles.clarTag}>{t("clar_tag")}</Text>
      <Text style={styles.clarTitle}>{t("clar_title")}</Text>
      {(d.questions || []).map((q: string, i: number) => (
        <Text key={i} style={styles.clarQ} testID={`clarify-q-${i}`}>
          {i + 1}. {q}
        </Text>
      ))}
      {d.clarify_error ? <Text style={styles.clarErr}>{t("clar_error")}</Text> : null}
      <TextInput
        testID="clarify-input"
        style={styles.clarInput}
        multiline
        maxLength={500}
        placeholder={t("clar_ph")}
        placeholderTextColor="rgba(14,42,39,0.6)"
        value={answer}
        onChangeText={setAnswer}
        textAlignVertical="top"
      />
      <Pressable
        testID="clarify-send"
        disabled={!answer.trim() || busy}
        onPress={send}
        style={({ pressed }) => [styles.clarBtn, (!answer.trim() || busy) && { opacity: 0.45 }, pressed && { opacity: 0.85 }]}
      >
        <Text style={styles.clarBtnText}>{t("clar_send")}</Text>
      </Pressable>
      <Text style={styles.clarFree}>{t("clar_free")}</Text>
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
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({
    queryKey: ["diagnosis", id, lang],
    queryFn: () => api<any>(`/diagnoses/${id}?lang=${lang}`),
    // The server analyses in the background: ask again every 2.5 s while it is still "processing".
    refetchInterval: (query) => ((query.state.data as any)?.status === "processing" ? 1500 : false),
  });
  const [done, setDone] = useState<Record<number, boolean>>({});
  const [pdfBusy, setPdfBusy] = useState(false);
  const toast = useToast();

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

  const steps: { title: string; detail: string }[] = d.difficulty === "expert" ? [] : d.steps || [];
  const isAppliance = d.category === "appliance";
  const action: Action = ACTIONS.includes(d.recommended_action) ? d.recommended_action : "inspect";
  const canHire = (CATEGORIES as readonly string[]).includes(d.category); // unknown trade: never open specialists
  const photo = localPhotos[d.diagnosis_id] ? { uri: localPhotos[d.diagnosis_id] } : imageSource(d.image_path);
  const materials: any[] = d.difficulty === "expert" ? [] : d.materials || [];
  const tools: string[] = d.difficulty === "expert" ? [] : d.tools || [];
  const costTotal = materials.reduce((a: number, m: any) => a + (typeof m.price_eur === "number" ? m.price_eur : 0), 0);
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
  const doneCount = Object.values(done).filter(Boolean).length;
  const goPro = () => {
    if (!user) {
      // Without an account: the account wall first, then straight to the specialists for this diagnosis
      setSignupReason("pro", `/specialists?category=${encodeURIComponent(d.category)}&diag=${encodeURIComponent(d.diagnosis_id)}`);
      router.push("/login");
      return;
    }
    router.push({ pathname: "/specialists", params: { category: d.category, diag: d.diagnosis_id } });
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
          <LinearGradient colors={["transparent", colors.surfaceInverse]} style={styles.abs} />
          <Pressable testID="diagnosis-back-button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={[styles.back, { top: insets.top + 8 }]}>
            <Ionicons name="chevron-back" size={24} color={colors.onSurfaceInverse} />
          </Pressable>
          {d.user_note ? (
            <View style={[styles.sticky, { top: insets.top + 8 }]} testID="diagnosis-user-note">
              <Text style={styles.stickyLabel}>{t("diag_your_note")}</Text>
              <Text style={styles.stickyText} numberOfLines={4}>{d.user_note}</Text>
              <Text style={styles.stickyUsed} testID="diagnosis-note-used">{t("diag_note_used")}</Text>
            </View>
          ) : null}
          <View style={styles.heroContent}>
            <View style={styles.tagRow}>
              <View style={styles.catTag}>
                <Text style={styles.catText}>{diagTag(d, t)}</Text>
              </View>
              {!isAppliance && d.kind !== "advice" && <DifficultyBadge level={d.difficulty} large />}
            </View>
            <Text style={styles.title} testID="diagnosis-title">
              {d.title}
            </Text>
          </View>
        </View>

        <View style={styles.content}>
          <Text style={styles.body} testID="diagnosis-description">
            {d.description}
          </Text>

          {d.needs_info ? (
            <>
              <ClarifyCard d={d} styles={styles} />
              {d.safety_warnings?.length > 0 && (
                <View style={styles.safety} testID="safety-warnings">
                  <View style={styles.safetyHead}>
                    <Ionicons name="warning" size={18} color={colors.warning} />
                    <Text style={styles.safetyTitle}>{t("clar_meanwhile")}</Text>
                  </View>
                  {d.safety_warnings.map((w: string, i: number) => (
                    <Text key={i} style={styles.safetyText}>
                      • {w}
                    </Text>
                  ))}
                </View>
              )}
            </>
          ) : d.kind === "advice" ? (
            <>
              {steps.length > 0 && (
                <View style={{ gap: 12 }} testID="advice-ideas">
                  <SectionTitle>{t("advice_ideas")}</SectionTitle>
                  {steps.map((s, i) => (
                    <View key={i} style={styles.step}>
                      <View style={styles.stepNum}>
                        <Text style={styles.stepNumText}>{i + 1}</Text>
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={styles.stepTitle}>{s.title}</Text>
                        <Text style={styles.stepDetail}>{s.detail}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
              {materials.length > 0 && (
                <>
                  <SectionTitle>{t("materials")}</SectionTitle>
                  <View style={styles.card} testID="advice-materials">
                    {materials.map((m: any, i: number) => (
                      <View key={i} style={[styles.matRow, i > 0 && styles.divider]}>
                        <Ionicons name="cube-outline" size={18} color={colors.brandTertiary} />
                        <Text style={[styles.matName, { flex: 1 }]}>{m.name}</Text>
                        {m.quantity ? <Text style={styles.matQty}>{m.quantity}</Text> : null}
                      </View>
                    ))}
                  </View>
                </>
              )}
              {d.safety_warnings?.length > 0 && (
                <View style={styles.safety} testID="safety-warnings">
                  <View style={styles.safetyHead}>
                    <Ionicons name="warning" size={18} color={colors.warning} />
                    <Text style={styles.safetyTitle}>{t("safety")}</Text>
                  </View>
                  {d.safety_warnings.map((w: string, i: number) => (
                    <Text key={i} style={styles.safetyText}>
                      • {w}
                    </Text>
                  ))}
                </View>
              )}
              <Button title={t("scan_again")} icon="camera" variant="secondary" onPress={() => router.replace("/scan")} testID="scan-again-button" />
            </>
          ) : d.is_home_problem === false ? (
            <View style={styles.warnBox}>
              <Text style={styles.warnText}>{t("not_home")}</Text>
              <Button title={t("scan_again")} icon="camera" onPress={() => router.replace("/scan")} testID="scan-again-button" />
            </View>
          ) : isAppliance ? (
            <>
              <ActionBox d={d} t={t} styles={styles} colors={colors} />
              <View style={styles.outcome} testID="outcome-appliance">
                <Text style={styles.outcomeText}>{t(`appl_out_${action}`)}</Text>
              </View>
            </>
          ) : (
            <>
              <ActionBox d={d} t={t} styles={styles} colors={colors} />
              {d.estimated_time && d.difficulty !== "expert" ? (
                <View style={styles.metaRow}>
                  <View style={styles.meta}>
                    <Ionicons name="time-outline" size={18} color={colors.brandPrimary} />
                    <Text style={styles.metaLabel}>{t("time")}</Text>
                    <Text style={styles.metaValue}>{d.estimated_time}</Text>
                  </View>
                </View>
              ) : null}

              {d.difficulty === "expert" && (
                <View style={styles.outcome} testID="outcome-expert">
                  <Ionicons name={d.urgent ? "alert-circle" : "shield-half"} size={22} color={colors.error} />
                  {d.urgent ? <Text style={[styles.outcomeText, { fontWeight: "800" }]} testID="outcome-urgent">{t("urgent_hint")}</Text> : null}
                  <Text style={styles.outcomeText}>{t("expert_hint")}</Text>
                  {canHire && <Button title={t("see_specialists")} icon="people" onPress={goPro} testID="see-specialists-button" />}
                </View>
              )}
              {d.difficulty === "medium" && (
                <View style={styles.outcome} testID="outcome-medium">
                  <Ionicons name="construct" size={22} color={colors.warning} />
                  <Text style={styles.outcomeText}>{t("medium_hint")}</Text>
                </View>
              )}
              {d.difficulty === "easy" && (
                <View style={[styles.outcome, styles.outcomeSun]} testID="outcome-easy">
                  <Ionicons name="happy-outline" size={34} color={colors.onSun} />
                  <Text style={[styles.outcomeText, styles.outcomeSunText]}>{t("easy_hint")}</Text>
                </View>
              )}

              {d.safety_warnings?.length > 0 && (
                <View style={styles.safety} testID="safety-warnings">
                  <View style={styles.safetyHead}>
                    <Ionicons name="warning" size={18} color={colors.warning} />
                    <Text style={styles.safetyTitle}>{t("safety")}</Text>
                  </View>
                  {d.safety_warnings.map((w: string, i: number) => (
                    <Text key={i} style={styles.safetyText}>
                      • {w}
                    </Text>
                  ))}
                </View>
              )}

              {materials.length > 0 && (
                <>
                  <SectionTitle>{t("materials")}</SectionTitle>
                  <View style={styles.card} testID="materials-list">
                    {materials.map((m: any, i: number) => (
                      <View key={i} style={[styles.matRow, i > 0 && styles.divider]}>
                        <Ionicons name="cube-outline" size={18} color={colors.brandTertiary} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.matName}>{m.name}</Text>
                          {typeof m.price_eur === "number" && m.quantity ? <Text style={styles.matSubQty}>{m.quantity}</Text> : null}
                        </View>
                        {typeof m.price_eur === "number" ? (
                          <Text style={styles.matPrice} testID={`material-price-${i}`}>≈ {eur(m.price_eur, lang)}</Text>
                        ) : (
                          <Text style={styles.matQty}>{m.quantity}</Text>
                        )}
                      </View>
                    ))}
                    {costTotal > 0 ? (
                      <View style={[styles.matRow, styles.divider]} testID="materials-total">
                        <Text style={[styles.matName, { fontWeight: "800" }]}>{t("diag_cost_total")}</Text>
                        <Text style={styles.matPrice}>≈ {eur(costTotal, lang)}</Text>
                      </View>
                    ) : null}
                    {showProUi && d.cost_locked ? (
                      <Pressable testID="materials-cost-locked" onPress={() => router.push("/piano-pro")} style={[styles.matRow, styles.divider]}>
                        <Ionicons name="lock-closed" size={16} color={colors.muted} />
                        <Text style={[styles.matName, { color: colors.muted }]}>{t("diag_cost_locked")}</Text>
                        <ProTag styles={styles} />
                      </Pressable>
                    ) : null}
                  </View>
                  {costTotal > 0 ? <Text style={styles.costNote}>{t("diag_cost_note")}</Text> : null}
                </>
              )}

              {tools.length > 0 && (
                <>
                  <SectionTitle>{t("tools")}</SectionTitle>
                  <View style={styles.toolWrap}>
                    {tools.map((tool: string, i: number) => (
                      <View key={i} style={styles.tool}>
                        <Ionicons name="build-outline" size={14} color={colors.onBrandSecondary} />
                        <Text style={styles.toolText}>{tool}</Text>
                      </View>
                    ))}
                  </View>
                </>
              )}

              {materials.length + tools.length > 0 && (
                <Button
                  testID="stores-button"
                  variant="secondary"
                  icon="storefront-outline"
                  title={t("stores_cta")}
                  onPress={() => router.push({ pathname: "/stores", params: canHire ? { category: d.category } : {} })}
                />
              )}

              {showProUi && steps.length > 0 ? <GuideCard id={String(id)} steps={Math.min(steps.length, 8)} pro={pro} styles={styles} t={t} /> : null}

              {steps.length > 0 && (
              <View style={{ gap: 12 }}>
                <View style={styles.stepsHead}>
                  <SectionTitle>{t("steps")}</SectionTitle>
                  <Text style={styles.progress} testID="steps-progress">
                    {doneCount}/{steps.length}
                  </Text>
                </View>
                {steps.map((s, i) => (
                  <Pressable key={i} testID={`step-item-${i}`} onPress={() => setDone((p) => ({ ...p, [i]: !p[i] }))} style={[styles.step, done[i] && styles.stepDone]}>
                    <View style={[styles.stepNum, done[i] && { backgroundColor: colors.success }]}>
                      {done[i] ? <Ionicons name="checkmark" size={16} color={colors.onSuccess} /> : <Text style={styles.stepNumText}>{i + 1}</Text>}
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.stepTitle, done[i] && styles.strike]}>{s.title}</Text>
                      <Text style={styles.stepDetail}>{s.detail}</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
              )}

              {d.difficulty === "medium" ? (
                <View style={styles.proBox} testID="medium-pro-box">
                  <Text style={styles.proTitle}>{t("when_pro")}</Text>
                  {d.when_to_call_pro ? <Text style={styles.proText}>{d.when_to_call_pro}</Text> : null}
                  {canHire && <Button title={t("see_specialists")} icon="people" onPress={goPro} testID="see-specialists-button" />}
                </View>
              ) : null}
            </>
          )}

          {showProUi && d.is_home_problem !== false ? (
            <Pressable testID="diagnosis-pdf" disabled={pdfBusy} onPress={getPdf} style={({ pressed }) => [styles.pdfRow, pressed && { opacity: 0.85 }]}>
              <Ionicons name="document-text-outline" size={20} color={colors.onSurface} />
              <Text style={styles.pdfText}>{t("diag_pdf")}</Text>
              {pro ? <Ionicons name={pdfBusy ? "hourglass-outline" : "download-outline"} size={20} color={colors.onSurface} /> : <ProTag styles={styles} />}
            </Pressable>
          ) : null}

          {/* Compartir el diagnostico: el enlace lleva utm_source=share y no incluye datos personales */}
          {!d.needs_info && d.is_home_problem !== false ? (
            <ShareDiagnosisCard title={d.title || ""} verdict={t(`act_${action}`)} />
          ) : null}
          {/* Sin cuenta: despues de ver el resultado (no antes) se ofrece guardar con una cuenta e instalar la app */}
          {!user ? (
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
          {/* «¿Te ha servido?»: una pregunta al final, sin interrumpir el resultado */}
          {user ? <DiagnosisHelpCard diagnosisId={String(id)} answered={d.feedback?.helped ?? null} /> : null}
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
  hero: { height: 340, justifyContent: "flex-end" },
  back: { position: "absolute", left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center" },
  heroContent: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 52, gap: 12 },
  tagRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  catTag: { backgroundColor: c.sun, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  catText: { color: c.onSun, fontWeight: "800", fontSize: 13 },
  title: { color: c.onSurfaceInverse, fontSize: 30, lineHeight: 34, fontFamily: fonts.display },
  content: { padding: 16, paddingTop: 24, gap: 24, marginTop: -32, backgroundColor: c.surface, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  outcome: { padding: 16, borderRadius: 24, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: 10 },
  outcomeSun: { backgroundColor: c.sun, borderColor: c.sun, flexDirection: "row", alignItems: "center", gap: 14 },
  outcomeSunText: { flex: 1, color: c.onSun, fontWeight: "800" },
  actionBox: { padding: 16, borderRadius: 16, backgroundColor: c.surfaceSecondary, borderWidth: 2, borderColor: c.brandPrimary, gap: 8 },
  actionLabel: { fontSize: 12, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase", color: c.muted },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  actionTitle: { fontSize: 18, fontFamily: fonts.display, color: c.onSurface, flexShrink: 1 },
  outcomeText: { fontSize: 15, color: c.onSurface, lineHeight: 22 },
  body: { fontSize: 16, lineHeight: 24, color: c.onSurfaceTertiary },
  // A yellow post-it stuck on the photo: always yellow with dark text, in both light and dark themes.
  sticky: { position: "absolute", right: 14, width: 176, padding: 10, gap: 3, backgroundColor: "#FFF27A", transform: [{ rotate: "3deg" }], shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  stickyLabel: { fontSize: 11, fontWeight: "800", color: "#5c4a00" },
  stickyText: { fontSize: 13, lineHeight: 18, color: "#1d2330" },
  stickyUsed: { marginTop: 2, fontSize: 11, color: "#5c4a00" },
  warnBox: { padding: 16, borderRadius: 12, backgroundColor: c.surfaceTertiary, gap: 12 },
  warnText: { color: c.onSurface, fontSize: 15 },
  metaRow: { flexDirection: "row", gap: 12 },
  meta: { flex: 1, padding: 16, borderRadius: 12, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: 4 },
  metaLabel: { fontSize: 12, color: c.muted, fontWeight: "600" },
  metaValue: { fontSize: 16, color: c.onSurface, fontWeight: "700" },
  safety: { padding: 16, borderRadius: 12, backgroundColor: c.surfaceTertiary, borderLeftWidth: 4, borderLeftColor: c.warning, gap: 6 },
  safetyHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  safetyTitle: { fontWeight: "700", fontSize: 16, color: c.onSurface },
  safetyText: { color: c.onSurfaceTertiary, fontSize: 14, lineHeight: 20 },
  choiceRow: { flexDirection: "row", gap: 12, marginTop: -12 },
  choice: { flex: 1, padding: 16, borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1.5, borderColor: c.border, gap: 6, minHeight: 150 },
  choiceOn: { borderColor: c.brandPrimary },
  recTag: { alignSelf: "flex-start", backgroundColor: c.brandPrimary, color: c.onBrandPrimary, fontSize: 11, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: "hidden" },
  choiceTitle: { fontSize: 16, fontWeight: "800", color: c.onSurface },
  choiceSub: { fontSize: 13, color: c.muted, lineHeight: 18 },
  card: { borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, marginTop: -12 },
  matRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  divider: { borderTopWidth: 1, borderTopColor: c.divider },
  matName: { flex: 1, fontSize: 15, color: c.onSurface },
  matSubQty: { fontSize: 12, color: c.muted, marginTop: 1 },
  matPrice: { fontSize: 14, color: c.onSurface, fontWeight: "800" },
  costNote: { fontSize: 11, color: c.muted, marginTop: 6, marginLeft: 4 },
  proTag: { backgroundColor: "#FFD23F", borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  proTagText: { fontSize: 10, fontWeight: "900", color: "#0E2A27", letterSpacing: 0.5 },
  guideCard: { backgroundColor: "#FFF6D6", borderColor: "#F3DF94", borderWidth: 1, borderRadius: 20, padding: 14, gap: 10 },
  guideRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  guideTitle: { fontSize: 16, fontWeight: "800", color: "#0E2A27" },
  guideSub: { fontSize: 12, color: "#6B5A1A", marginTop: 2 },
  guideBtn: { backgroundColor: "#0E4A43", borderRadius: 999, minHeight: 48, alignItems: "center", justifyContent: "center" },
  guideBtnText: { color: "#fff", fontWeight: "900", fontSize: 15 },
  guideFoot: { fontSize: 12, color: "#5E7A75", textAlign: "center" },
  guideLockArt: { height: 90, borderRadius: 14, backgroundColor: "#EFE6C2", alignItems: "center", justifyContent: "center" },
  pdfRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 16, borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  pdfText: { flex: 1, fontSize: 15, fontWeight: "700", color: c.onSurface },
  matQty: { fontSize: 13, color: c.muted, fontWeight: "600", maxWidth: 120, textAlign: "right" },
  toolWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: -12 },
  tool: { flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: c.brandSecondary, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  toolText: { color: c.onBrandSecondary, fontSize: 13, fontWeight: "600" },
  stepsHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  progress: { color: c.brandTertiary, fontWeight: "700", fontSize: 15 },
  diyBanner: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: c.brandSecondary },
  diyText: { color: c.onBrandSecondary, fontSize: 13, flex: 1, fontWeight: "600" },
  step: { flexDirection: "row", gap: 12, padding: 16, borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  stepDone: { backgroundColor: c.brandSecondary, borderColor: c.brandSecondary },
  stepNum: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  stepNumText: { color: c.onBrandPrimary, fontWeight: "800" },
  stepTitle: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  strike: { textDecorationLine: "line-through", color: c.muted },
  stepDetail: { fontSize: 14, color: c.onSurfaceTertiary, lineHeight: 20 },
  // Siempre amarillo y crema con texto oscuro, en tema claro y oscuro (como la caja de la camara).
  clar: { padding: 16, gap: 10, borderRadius: 22, backgroundColor: "#FFF6D6", borderWidth: 2.5, borderColor: "#FFD23F" },
  clarTag: { alignSelf: "flex-start", backgroundColor: "#FFD23F", color: "#0E2A27", fontSize: 12, fontWeight: "900", paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, overflow: "hidden", textTransform: "uppercase" },
  clarTitle: { fontSize: 19, fontFamily: fonts.display, color: "#0E2A27" },
  clarQ: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: "#0E2A27", paddingTop: 8, borderTopWidth: 1, borderTopColor: "#E8D38A", borderStyle: "dashed" },
  clarErr: { fontSize: 14, fontWeight: "700", color: "#B3261E" },
  clarInput: { minHeight: 58, maxHeight: 120, borderWidth: 2, borderColor: "#FFD23F", backgroundColor: "#FFFFFF", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 22, color: "#0E2A27" },
  clarBtn: { backgroundColor: "#FFD23F", borderRadius: 16, paddingVertical: 15, alignItems: "center" },
  clarBtnText: { fontSize: 16, fontWeight: "900", color: "#0E2A27" },
  clarFree: { textAlign: "center", fontSize: 13, fontWeight: "800", color: "#0B5C55" },
  proBox: { padding: 16, borderRadius: 20, backgroundColor: c.surfaceTertiary, gap: 8 },
  proTitle: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  proText: { fontSize: 14, color: c.onSurfaceTertiary, lineHeight: 20, marginBottom: 8 },
}));
