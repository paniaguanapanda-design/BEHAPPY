import React, { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform, Share, Text, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { api } from "@/src/api";
import { useDiagnosis } from "@/src/answer";
import { Page, PageTitle, TextLink } from "@/src/answerUi";
import { track } from "@/src/analytics";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { setSignupReason } from "@/src/postLogin";
import { shareUrl, whatsappUrl } from "@/src/shareDiagnosis";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Loading } from "@/src/ui";

// «¡Lo has arreglado tú!»: una alegria y una sola pregunta, si le escribo en una semana.
export default function Fixed() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const toast = useToast();
  const params = useLocalSearchParams<{ id: string; week?: string }>();
  const id = String(params.id);
  const q = useDiagnosis(id);
  const d = q.data;
  const [busy, setBusy] = useState(false);
  const home = useCallback(() => {
    if (router.canDismiss()) router.dismissAll();
    router.replace("/");
  }, [router]);

  const ask = useCallback(async () => {
    setBusy(true);
    try {
      await api(`/diagnoses/${id}/followup`, { body: { ok: true } });
      toast(t("win_week_ok"));
      home();
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    } finally {
      setBusy(false);
    }
  }, [id, toast, t, home]);

  // Vuelve de crear la cuenta que hizo falta para poder escribirle: se apunta sin preguntar otra vez.
  const auto = useRef(false);
  useEffect(() => {
    if (params.week !== "1" || !user || !d || auto.current) return;
    auto.current = true;
    void ask();
  }, [params.week, user, d, ask]);

  if (q.isLoading) return <Loading />;

  const yes = () => {
    if (user) return void ask();
    setSignupReason("week", `/logro/${id}?week=1`);
    router.push("/login" as Href);
  };
  const share = async () => {
    track("share_diagnosis", { method: "logro", lang, outcome: "fixed" });
    const text = t("win_share_text").replace("{t}", d?.short_title || d?.title || "").replace("{url}", shareUrl(lang));
    try {
      if (Platform.OS === "web" && !navigator.share) await Linking.openURL(whatsappUrl(text));
      else await Share.share({ message: text });
    } catch {
      // cerro el menu de compartir
    }
  };
  const week = !!d?.followup_available;

  return (
    <Page
      close
      onBack={home}
      testID="fixed-screen"
      footer={
        week ? (
          <>
            <Button testID="fixed-week-yes" title={t("win_yes")} icon="mail-outline" onPress={yes} loading={busy} />
            <View style={styles.links}>
              <TextLink testID="fixed-share" title={t("win_share")} onPress={share} />
              <TextLink testID="fixed-later" title={t("not_now")} onPress={home} />
            </View>
          </>
        ) : (
          <>
            <Button testID="fixed-share" title={t("win_share")} icon="share-social-outline" onPress={share} />
            <TextLink testID="fixed-later" title={t("fw_home")} onPress={home} />
          </>
        )
      }
    >
      <View style={styles.card}>
        <View style={styles.check}>
          <Ionicons name="checkmark" size={38} color={colors.onBrandPrimary} />
        </View>
        <Text style={styles.big} accessibilityRole="header">{t("win_title")}</Text>
        {d ? <Text style={styles.what}>{d.short_title || d.title}</Text> : null}
      </View>
      {week ? <PageTitle sub={t("win_week_sub")}>{t("win_week")}</PageTitle> : null}
    </Page>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.sun, borderRadius: 32, padding: 24, gap: 12 },
  check: { width: 68, height: 68, borderRadius: 34, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  big: { fontSize: 34, lineHeight: 39, fontFamily: fonts.display, color: c.onSun },
  what: { fontSize: 17, lineHeight: 24, color: c.onSun },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12 },
}));
