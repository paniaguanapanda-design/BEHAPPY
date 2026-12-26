import React, { useEffect, useState } from "react";
import { Text } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { Page, PageTitle, TextLink } from "@/src/answerUi";
import { track } from "@/src/analytics";
import { countStep } from "@/src/camino";
import { useAuth } from "@/src/auth";
import { LANGS, useI18n, type Lang } from "@/src/i18n";
import { setSignupReason } from "@/src/postLogin";
import { useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Loading } from "@/src/ui";
import { storage } from "@/src/utils/storage";

type Answer = "fixed" | "same" | "stop";

// Pagina del correo de la semana. Se abre sin cuenta y se contesta con un toque: abrir el enlace no contesta nada,
// porque hay correos que abren los enlaces solos.
export default function WeekAnswer() {
  const { colors } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const { t, setLang } = useI18n();
  const toast = useToast();
  const p = useLocalSearchParams<{ d?: string; t?: string; l?: string; r?: string }>();
  const id = encodeURIComponent(String(p.d || ""));
  const token = String(p.t || "");
  const [sent, setSent] = useState<Answer | null>(null);
  const [busy, setBusy] = useState<Answer | null>(null);
  const q = useQuery({ queryKey: ["followup", id], queryFn: () => api<{ title: string }>(`/followup/${id}?t=${encodeURIComponent(token)}`), retry: false, enabled: !!p.d && !!p.t });

  // El correo va en el idioma del diagnostico: si aqui nunca eligio idioma, la pagina sale en el mismo.
  useEffect(() => {
    if (!LANGS.includes(p.l as Lang)) return;
    storage.getItem<string>("app_lang", "").then((saved) => {
      if (!saved) setLang(p.l as Lang);
    });
  }, [p.l, setLang]);

  const opened = !!q.data;
  useEffect(() => {
    if (opened) countStep("week_open");
  }, [opened]);

  const home = () => router.replace("/");
  const send = async (answer: Answer) => {
    setBusy(answer);
    try {
      await api(`/followup/${id}`, { body: { t: token, answer } });
      countStep("week_answer");
      track("followup_answer", { answer });
      setSent(answer);
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    } finally {
      setBusy(null);
    }
  };
  const other = () => {
    if (user) return router.replace(`/otra/${id}` as Href);
    setSignupReason("again", `/otra/${id}`);
    router.push("/login" as Href);
  };

  if (q.isLoading) return <Loading />;
  if (!q.data)
    return (
      <Page testID="week-bad" close onBack={home}>
        <PageTitle>{t("fw_bad")}</PageTitle>
        <Button testID="week-home" title={t("fw_home")} onPress={home} />
      </Page>
    );
  if (sent)
    return (
      <Page testID={`week-done-${sent}`} close onBack={home}>
        <PageTitle sub={sent === "same" ? t("oth_sub") : undefined}>{t(sent === "fixed" ? "fw_yes_ok" : sent === "same" ? "fw_no_ok" : "fw_stop_ok")}</PageTitle>
        {sent === "same" ? <Button testID="week-other" title={t("fw_other")} icon="arrow-forward" onPress={other} /> : <Button testID="week-home" title={t("fw_home")} onPress={home} />}
      </Page>
    );
  const button = (a: "fixed" | "same") => (
    <Button
      key={a}
      testID={`week-${a}`}
      title={t(a === "fixed" ? "fw_yes" : "fw_no")}
      onPress={() => send(a)}
      loading={busy === a}
      disabled={!!busy}
      style={a === "fixed" ? { backgroundColor: colors.sun } : undefined}
      color={a === "fixed" ? colors.onSun : undefined}
    />
  );
  return (
    <Page testID="week-screen" close onBack={home}>
      {p.r === "stop" ? (
        <>
          <PageTitle>{t("fw_stop_q")}</PageTitle>
          <Button testID="week-stop" title={t("fw_stop")} onPress={() => send("stop")} loading={busy === "stop"} />
        </>
      ) : (
        <>
          <PageTitle>{t("fw_title")}</PageTitle>
          <Text style={{ fontSize: 18, lineHeight: 25, color: colors.onSurface }}>{q.data.title}</Text>
          {p.r === "same" ? [button("same"), button("fixed")] : [button("fixed"), button("same")]}
          <TextLink testID="week-stop" title={t("fw_stop")} onPress={() => send("stop")} disabled={!!busy} />
        </>
      )}
    </Page>
  );
}
