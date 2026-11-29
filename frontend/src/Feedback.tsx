import React, { useState } from "react";
import { ActivityIndicator, Modal, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useToast } from "@/src/toast";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { Button } from "@/src/ui";

// Valoraciones desde la app: estrellas de la app (perfil), «¿te ha servido?» (diagnostico).
// Mismo estilo que las hojas de la app (ReportSheet): fondo de superficie, opciones con radio y boton redondo.

type Choice = { key: string; label: string };

function OptionRow({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={styles.opt} accessibilityRole="radio" accessibilityState={{ checked: on }}>
      <View style={[styles.radio, on && { borderWidth: 6, borderColor: colors.brandPrimary }]} />
      <Text style={styles.optText}>{label}</Text>
    </Pressable>
  );
}

function Chip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID: string }) {
  const styles = useStyles();
  return (
    <Pressable testID={testID} onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

type AppFb = { stars: number; uses: string[]; helped: string | null; comment: string } | null;

/** Hoja «Valora BE HAPPY»: se abre desde el perfil. Si ya valoró, aparece con su respuesta para cambiarla. */
export function AppFeedbackSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const mine = useQuery({
    queryKey: ["app-feedback-mine"],
    queryFn: () => api<{ feedback: AppFb }>("/app-feedback/mine"),
    enabled: visible,
  });
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior="padding">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          {mine.isFetched ? (
            <AppFeedbackForm initial={mine.data?.feedback ?? null} onDone={onClose} />
          ) : (
            <ActivityIndicator style={{ marginVertical: 32 }} color={colors.brandPrimary} />
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Se monta cuando ya llego la valoracion anterior, asi el estado inicial es el correcto.
function AppFeedbackForm({ initial, onDone }: { initial: AppFb; onDone: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [stars, setStars] = useState(initial?.stars ?? 0);
  const [uses, setUses] = useState<string[]>(initial?.uses ?? []);
  const [helped, setHelped] = useState<string | null>(initial?.helped ?? null);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [busy, setBusy] = useState(false);

  const USES: Choice[] = [
    { key: "diagnosis", label: t("afb_use_diagnosis") },
    { key: "find_specialist", label: t("afb_use_find") },
    { key: "request", label: t("afb_use_request") },
    { key: "chat", label: t("afb_use_chat") },
    { key: "store", label: t("afb_use_store") },
  ];
  const HELPED: Choice[] = [
    { key: "yes", label: t("afb_helped_yes") },
    { key: "partly", label: t("afb_helped_partly") },
    { key: "no", label: t("afb_helped_no") },
  ];

  const toggleUse = (key: string) => setUses((u) => (u.includes(key) ? u.filter((x) => x !== key) : [...u, key]));

  const send = async () => {
    if (!stars) return toast(t("afb_required"), "error");
    setBusy(true);
    try {
      await api("/app-feedback", { body: { stars, uses, helped, comment: comment.trim() } });
      qc.invalidateQueries({ queryKey: ["app-feedback-mine"] });
      toast(t("afb_thanks"));
      onDone();
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Text style={styles.title}>{t("afb_title")}</Text>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Pressable key={i} testID={`app-fb-star-${i}`} onPress={() => setStars(i)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${i}`}>
            <Ionicons name={stars >= i ? "star" : "star-outline"} size={36} color={colors.warning} />
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>{t("afb_uses")}</Text>
      <View style={styles.chips}>
        {USES.map((u) => (
          <Chip key={u.key} testID={`app-fb-use-${u.key}`} label={u.label} on={uses.includes(u.key)} onPress={() => toggleUse(u.key)} />
        ))}
      </View>

      <Text style={styles.label}>{t("afb_helped")}</Text>
      {HELPED.map((h) => (
        <OptionRow key={h.key} testID={`app-fb-helped-${h.key}`} label={h.label} on={helped === h.key} onPress={() => setHelped(helped === h.key ? null : h.key)} />
      ))}

      <TextInput
        testID="app-fb-comment"
        style={styles.input}
        multiline
        maxLength={600}
        placeholder={t("afb_comment_ph")}
        placeholderTextColor={colors.muted}
        value={comment}
        onChangeText={setComment}
        textAlignVertical="top"
      />
      <Button title={t("submit")} onPress={send} loading={busy} disabled={!stars} testID="app-fb-submit" />
    </>
  );
}

/** Tarjeta «¿Te ha servido?» al final del diagnostico. Una respuesta por diagnostico; luego da las gracias. */
export function DiagnosisHelpCard({ diagnosisId, answered }: { diagnosisId: string; answered?: string | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [sent, setSent] = useState<string | null>(answered ?? null);
  const [busy, setBusy] = useState(false);
  const OPTIONS: Choice[] = [
    { key: "yes", label: t("help_yes") },
    { key: "partly", label: t("help_partly") },
    { key: "no", label: t("help_no") },
  ];

  const answer = async (key: string) => {
    setBusy(true);
    try {
      await api(`/diagnoses/${diagnosisId}/feedback`, { body: { helped: key } });
      setSent(key);
      qc.invalidateQueries({ queryKey: ["diagnosis", diagnosisId] });
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <View style={styles.thanks} testID="diagnosis-help-thanks">
        <Ionicons name="heart-outline" size={18} color={colors.brandPrimary} />
        <Text style={styles.thanksText}>{t("help_thanks")}</Text>
      </View>
    );
  }
  return (
    <View style={styles.card} testID="diagnosis-help-card">
      <Text style={styles.cardTitle}>{t("help_q")}</Text>
      <View style={styles.helpRow}>
        {OPTIONS.map((o) => (
          <Pressable
            key={o.key}
            testID={`diagnosis-help-${o.key}`}
            disabled={busy}
            onPress={() => answer(o.key)}
            style={({ pressed }) => [styles.helpBtn, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}
          >
            <Text style={styles.helpText}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: c.scrim },
  sheet: { backgroundColor: c.surfaceSecondary, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 10, gap: 10 },
  handle: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: c.border, marginBottom: 6 },
  title: { fontSize: 20, fontFamily: fonts.display, color: c.onSurface },
  stars: { flexDirection: "row", gap: 8, marginVertical: 2 },
  label: { fontSize: 13, fontWeight: "700", color: c.onSurfaceSecondary, marginTop: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 38, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, justifyContent: "center" },
  chipOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { fontSize: 14, fontWeight: "600", color: c.onSurfaceSecondary },
  chipTextOn: { color: c.onBrandPrimary },
  opt: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c.borderStrong },
  optText: { fontSize: 15, color: c.onSurface, flex: 1 },
  input: { minHeight: 64, maxHeight: 120, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, padding: 12, fontSize: 15, color: c.onSurface, marginTop: 4 },
  card: { borderRadius: 20, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, padding: 16, gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: c.onSurface },
  helpRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  helpBtn: { flexGrow: 1, minHeight: 44, paddingHorizontal: 12, borderRadius: 14, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  helpText: { fontSize: 14, fontWeight: "700", color: c.brandPrimary },
  thanks: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 12 },
  thanksText: { fontSize: 14, fontWeight: "600", color: c.onSurfaceSecondary },
}));

// Re-exported so the review sheet of a specialist can use the same option rows.
export { OptionRow, Chip };
