import React from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { sendHelped, useDiagnosis, useHire, type Step } from "@/src/answer";
import { Page, PageTitle, RowLink, StepList } from "@/src/answerUi";
import { useI18n } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button } from "@/src/ui";

type Other = { title: string; detail: string; steps: Step[]; expert: boolean };
// Mientras el servidor la prepara contesta «in_progress»: se vuelve a preguntar hasta un minuto y medio.
const waiting = (e: unknown) => ["in_progress", "network_timeout"].includes((e as Error)?.message);

// No ha funcionado: la siguiente causa, sin gastar escaneo. El servidor la guarda, asi que volver aqui enseña la misma.
export default function OtherSolution() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { t, lang } = useI18n();
  const toast = useToast();
  const id = String(useLocalSearchParams<{ id: string }>().id);
  const d = useDiagnosis(id).data;
  const hire = useHire(d);
  const q = useQuery({
    queryKey: ["other", id],
    queryFn: () => api<Other>(`/diagnoses/${id}/other?lang=${lang}`, { method: "POST" }),
    retry: (n, e) => waiting(e) && n < 30,
    retryDelay: 3000,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const o = q.data;

  const works = async () => {
    try {
      await sendHelped(id, "yes");
      router.push(`/logro/${id}` as Href);
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    }
  };

  return (
    <Page
      testID="other-screen"
      footer={o && !o.expert ? <Button testID="other-fixed" title={t("st_fixed")} icon="checkmark" onPress={works} style={{ backgroundColor: colors.sun }} color={colors.onSun} /> : undefined}
    >
      {!o ? (
        q.isError ? (
          <>
            <PageTitle>{t("error_generic")}</PageTitle>
            <Button testID="other-retry" title={t("retry")} onPress={() => q.refetch()} />
          </>
        ) : (
          <View style={styles.wait} testID="other-loading">
            <ActivityIndicator size="large" color={colors.brandPrimary} />
            <Text style={styles.text}>{t("oth_wait")}</Text>
          </View>
        )
      ) : (
        <>
          <PageTitle sub={o.expert ? t("oth_expert_b") : t("oth_sub")}>{t(o.expert ? "oth_expert_t" : "oth_title")}</PageTitle>
          {o.title ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{o.title}</Text>
              {o.detail ? <Text style={styles.text}>{o.detail}</Text> : null}
              {o.steps.length ? <StepList steps={o.steps} /> : null}
            </View>
          ) : null}
        </>
      )}
      {o || q.isError ? (
        <View>
          {hire ? <RowLink testID="other-hire" icon="person-outline" title={t("ans_hire")} sub={t("oth_hire_sub")} onPress={hire} /> : null}
          <RowLink testID="other-tell" icon="create-outline" title={t("oth_tell")} sub={t("oth_tell_sub")} onPress={() => router.push("/ask")} />
        </View>
      ) : null}
    </Page>
  );
}

const useStyles = makeStyles((c) => ({
  wait: { minHeight: 300, alignItems: "center", justifyContent: "center", gap: 16 },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 24, padding: 18, gap: 8 },
  cardTitle: { fontSize: 19, lineHeight: 24, fontFamily: fonts.displayMedium, color: c.onSurface },
  text: { fontSize: 15, lineHeight: 22, color: c.onSurfaceTertiary },
}));
