import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAuth } from "@/src/auth";
import { anonStep } from "@/src/camino";
import { useI18n } from "@/src/i18n";
import { eur, sendHelped, stepsOf, useDiagnosis } from "@/src/answer";
import { Page, PageTitle, RowLink, SafetyBox, StepList, TextLink } from "@/src/answerUi";
import { getGuide, isProClient, PRO_PLAN_ENABLED } from "@/src/proPlan";
import { openStoresMap } from "@/src/storesMap";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Loading } from "@/src/ui";

// Los pasos en su propia pantalla: que hace falta, que hacer y, al terminar, si ha funcionado.
export default function Steps() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const toast = useToast();
  const id = String(useLocalSearchParams<{ id: string }>().id);
  const q = useDiagnosis(id);
  useEffect(() => anonStep("steps"), []);
  const [done, setDone] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const pro = isProClient(user);
  const showPro = PRO_PLAN_ENABLED && user?.role !== "specialist";
  const guide = useQuery({ queryKey: ["guide", id], queryFn: () => getGuide(id), enabled: showPro && pro });

  if (q.isLoading) return <Loading />;
  const d = q.data;
  const steps = stepsOf(d);
  if (!d || !steps.length)
    return (
      <Page testID="steps-missing">
        <PageTitle>{t("error_generic")}</PageTitle>
        <Button title={t("retry")} onPress={() => q.refetch()} testID="steps-retry" />
      </Page>
    );
  const materials: any[] = d.materials || [];
  const tools: string[] = d.tools || [];

  const answer = async (helped: "yes" | "no") => {
    setBusy(helped);
    try {
      await sendHelped(id, helped);
      router.push((helped === "yes" ? `/logro/${id}` : `/otra/${id}`) as Href);
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page
      testID="steps-screen"
      footer={
        <>
          <Button testID="steps-fixed" title={t("st_fixed")} icon="checkmark" onPress={() => answer("yes")} loading={busy === "yes"} disabled={!!busy} style={{ backgroundColor: colors.sun }} color={colors.onSun} />
          <TextLink testID="steps-not-fixed" title={t("st_not")} onPress={() => answer("no")} disabled={!!busy} />
        </>
      }
    >
      <PageTitle>{d.short_title || d.title}</PageTitle>
      <SafetyBox warnings={d.safety_warnings} title={t("do_now")} />
      {materials.length + tools.length > 0 ? (
        <View style={styles.need} testID="materials-list">
          <Text style={styles.needTitle}>{t("st_need")}</Text>
          {materials.map((m, i) => (
            <View key={i} style={styles.item}>
              <Text style={styles.itemText}>
                {m.name}
                {m.quantity ? <Text style={styles.qty}>{`  ${m.quantity}`}</Text> : null}
              </Text>
              {typeof m.price_eur === "number" ? <Text style={styles.price} testID={`material-price-${i}`}>≈ {eur(m.price_eur, lang)}</Text> : null}
            </View>
          ))}
          {tools.map((tool, i) => (
            <View key={`t${i}`} style={styles.item}>
              <Text style={styles.itemText}>{tool}</Text>
            </View>
          ))}
          {showPro && d.cost_locked ? (
            <Pressable testID="materials-cost-locked" onPress={() => router.push("/piano-pro")} style={styles.item} accessibilityRole="button">
              <Ionicons name="lock-closed" size={15} color={colors.muted} />
              <Text style={[styles.itemText, { color: colors.muted }]}>{t("diag_cost_locked")} · Pro</Text>
            </Pressable>
          ) : null}
          <TextLink testID="stores-button" title={t("stores_cta")} onPress={() => openStoresMap(d.domain, lang)} />
        </View>
      ) : null}
      <StepList steps={steps} done={done} onToggle={(i) => setDone((p) => ({ ...p, [i]: !p[i] }))} />
      {showPro ? (
        <RowLink
          testID={pro ? "guide-open" : "guide-go-pro"}
          icon="images-outline"
          title={pro ? t("pg_title") : `${t("pg_title")} · Pro`}
          sub={pro ? (guide.data?.guide?.status === "done" ? t("pg_ready") : undefined) : t("pg_locked_sub")}
          onPress={() => router.push((pro ? `/guia/${id}` : "/piano-pro") as Href)}
        />
      ) : null}
    </Page>
  );
}

const useStyles = makeStyles((c) => ({
  need: { backgroundColor: c.surfaceSecondary, borderRadius: 20, padding: 16, gap: 4, alignItems: "stretch" },
  needTitle: { fontSize: 16, fontWeight: "800", color: c.onSurface, marginBottom: 2 },
  item: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  itemText: { flex: 1, fontSize: 15, lineHeight: 21, color: c.onSurface },
  qty: { color: c.muted, fontSize: 14 },
  price: { fontSize: 14, fontWeight: "800", color: c.onSurface },
}));
