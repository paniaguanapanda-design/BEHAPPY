// Piezas de la respuesta: semaforo, aviso de seguridad, enlaces y barra de abajo.
import React from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import type { Light, Step } from "@/src/answer";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
const LIGHTS: { key: Light; icon: IconName }[] = [
  { key: "go", icon: "checkmark-circle" },
  { key: "care", icon: "alert-circle" },
  { key: "stop", icon: "hand-left" },
];

/** Las tres opciones siempre a la vista y una encendida. El icono y el texto dicen lo mismo que el color. */
export function TrafficLight({ value }: { value: Light }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const bg = { go: colors.brandPrimary, care: colors.warning, stop: colors.error }[value];
  const fg = { go: colors.onBrandPrimary, care: colors.onWarning, stop: colors.onError }[value];
  return (
    <View style={styles.light} testID={`light-${value}`} accessible accessibilityRole="text" accessibilityLabel={t(`light_${value}`)}>
      {LIGHTS.map((l) => {
        const on = l.key === value;
        return (
          <View key={l.key} style={[styles.lamp, on && { backgroundColor: bg }]}>
            {on ? <Ionicons name={l.icon} size={16} color={fg} /> : null}
            <Text style={[styles.lampText, on && { color: fg, fontWeight: "800" }]}>{t(`light_${l.key}`)}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** Que hacer ahora mismo para que no haya peligro. En rojo si no hay que tocarlo. */
export function SafetyBox({ warnings, title, danger }: { warnings?: string[]; title: string; danger?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (!warnings?.length) return null;
  return (
    <View style={[styles.safety, danger && styles.danger]} testID="safety-warnings">
      <View style={styles.safetyHead}>
        <Ionicons name="warning" size={18} color={danger ? "#D93A2B" : colors.warning} />
        <Text style={[styles.safetyTitle, danger && styles.dangerText]}>{title}</Text>
      </View>
      {warnings.map((w, i) => (
        <Text key={i} style={[styles.safetyText, danger && styles.dangerText]}>
          {w}
        </Text>
      ))}
    </View>
  );
}

export function TextLink({ title, onPress, testID, disabled }: { title: string; onPress: () => void; testID: string; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable testID={testID} onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [styles.link, (pressed || disabled) && { opacity: 0.6 }]}>
      <Text style={styles.linkText}>{title}</Text>
    </Pressable>
  );
}

export function RowLink({ icon, title, sub, right, onPress, testID }: { icon: IconName; title: string; sub?: string; right?: string; onPress: () => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={22} color={colors.brandPrimary} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
      {right ? <Text style={styles.rowRight} numberOfLines={1}>{right}</Text> : null}
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

/** Pasos numerados. Con «onToggle» se pueden ir marcando. */
export function StepList({ steps, done, onToggle }: { steps: Step[]; done?: Record<number, boolean>; onToggle?: (i: number) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View testID="steps-list">
      {steps.map((s, i) => (
        <Pressable
          key={i}
          testID={`step-item-${i}`}
          disabled={!onToggle}
          onPress={() => onToggle?.(i)}
          accessibilityRole={onToggle ? "checkbox" : undefined}
          accessibilityState={onToggle ? { checked: !!done?.[i] } : undefined}
          style={[styles.step, i > 0 && styles.divider]}
        >
          <View style={styles.stepNum}>
            {done?.[i] ? <Ionicons name="checkmark-circle" size={26} color={colors.success} /> : <Text style={styles.stepNumText}>{i + 1}</Text>}
          </View>
          <View style={{ flex: 1, gap: 2, opacity: done?.[i] ? 0.55 : 1 }}>
            <Text style={styles.stepTitle}>{s.title}</Text>
            {s.detail ? <Text style={styles.stepDetail}>{s.detail}</Text> : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** Pantalla con flecha o aspa arriba, contenido y los botones siempre a mano abajo. */
export function Page({ close, onBack, children, footer, testID }: { close?: boolean; onBack?: () => void; children: React.ReactNode; footer?: React.ReactNode; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useI18n();
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/")));
  return (
    <View style={styles.page} testID={testID}>
      <ScrollView contentContainerStyle={[styles.pageBody, { paddingTop: insets.top + 12 }]} keyboardShouldPersistTaps="handled">
        <Pressable testID="page-back" onPress={back} accessibilityRole="button" accessibilityLabel={t("back")} style={styles.round} hitSlop={6}>
          <Ionicons name={close ? "close" : "chevron-back"} size={24} color={colors.onSurface} />
        </Pressable>
        {children}
      </ScrollView>
      {footer ? <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View> : null}
    </View>
  );
}

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.title} accessibilityRole="header">{children}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  light: { flexDirection: "row", gap: 6 },
  lamp: { flex: 1, minHeight: 42, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 999, backgroundColor: c.surfaceTertiary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  lampText: { fontSize: 13, fontWeight: "600", color: c.muted, textAlign: "center", flexShrink: 1 },
  safety: { padding: 16, borderRadius: 20, backgroundColor: c.sunSoft, gap: 6 },
  danger: { backgroundColor: "#FBE1DD" },
  dangerText: { color: "#0E2A27" }, // fondo claro tambien en la zona oscura del especialista
  safetyHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  safetyTitle: { fontWeight: "800", fontSize: 16, color: c.onSurface, flexShrink: 1 },
  safetyText: { color: c.onSurface, fontSize: 15, lineHeight: 22 },
  link: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4, flexShrink: 1 },
  linkText: { color: c.brandPrimary, fontSize: 15, fontWeight: "800", textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border },
  rowTitle: { fontSize: 16, fontWeight: "700", color: c.onSurface },
  rowSub: { fontSize: 13, color: c.muted, marginTop: 1 },
  rowRight: { fontSize: 14, color: c.muted, maxWidth: 140 },
  step: { flexDirection: "row", gap: 14, paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderTopColor: c.border },
  stepNum: { width: 28, alignItems: "center" },
  stepNumText: { fontSize: 24, lineHeight: 28, fontFamily: fonts.display, color: c.brandPrimary },
  stepTitle: { fontSize: 17, fontWeight: "800", color: c.onSurface },
  stepDetail: { fontSize: 15, lineHeight: 22, color: c.onSurfaceTertiary },
  page: { flex: 1, backgroundColor: c.surface },
  pageBody: { paddingHorizontal: 20, paddingBottom: 28, gap: 18, width: "100%", maxWidth: 640, alignSelf: "center" },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  footer: { paddingHorizontal: 20, paddingTop: 12, gap: 4, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface, width: "100%", maxWidth: 640, alignSelf: "center" },
  title: { fontSize: 28, lineHeight: 33, fontFamily: fonts.display, color: c.onSurface },
  sub: { fontSize: 16, lineHeight: 23, color: c.muted },
}));
