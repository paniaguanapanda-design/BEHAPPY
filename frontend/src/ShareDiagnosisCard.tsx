import React from "react";
import { Image as RNImage, Linking, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { track } from "@/src/analytics";
import { facebookUrl, shareText, shareUrl, whatsappUrl } from "@/src/shareDiagnosis";

// Identidad oficial BeHappy: verde oscuro + naranja, logo oficial del repo (casita naranja).
const DARK_GREEN = "#0B3B36";
const ORANGE = "#F28C28";
const LOGO = require("@/assets/images/behappy-logo.png");

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

// Imagen compartible 1080x1080 (solo web): fondo verde oscuro, logo oficial, titulo, veredicto y enlace.
async function downloadImage(title: string, verdict: string, lang: string) {
  const size = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = DARK_GREEN;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, size - 28, size, 28);
  try {
    const uri = RNImage.resolveAssetSource(LOGO)?.uri;
    if (uri) {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new window.Image();
        i.crossOrigin = "anonymous";
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = uri;
      });
      ctx.drawImage(img, 72, 64, 300, 300);
    }
  } catch {
    /* sin logo la imagen sigue siendo valida */
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 44px system-ui, sans-serif";
  ctx.fillText("BeHappy", 400, 200);
  ctx.font = "600 34px system-ui, sans-serif";
  ctx.fillStyle = ORANGE;
  wrap(ctx, verdict, size - 144).forEach((l, i) => ctx.fillText(l, 72, 470 + i * 46));
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 64px system-ui, sans-serif";
  wrap(ctx, title, size - 144).forEach((l, i) => ctx.fillText(l, 72, 600 + i * 78));
  ctx.font = "600 36px system-ui, sans-serif";
  ctx.fillStyle = "#CFE6DE";
  ctx.fillText(shareUrl(lang).replace("https://", "").split("?")[0], 72, size - 80);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = "behappy-diagnostico.png";
  a.click();
}

export function ShareDiagnosisCard({ title, verdict }: { title: string; verdict: string }) {
  const { t, lang } = useI18n();
  const text = shareText(t("diag_share_text"), title, verdict, lang);
  const open = (method: string, url: string) => {
    track("share_diagnosis", { method, lang });
    Linking.openURL(url).catch(() => {});
  };
  const more = async () => {
    track("share_diagnosis", { method: "native", lang });
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ text, url: shareUrl(lang) });
      } else {
        await Share.share({ message: text });
      }
    } catch {
      /* la persona cerro el menu de compartir */
    }
  };
  const btn = (testID: string, icon: string, label: string, onPress: () => void) => (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}>
      <Ionicons name={icon as any} size={18} color="#FFFFFF" />
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.card} testID="share-diagnosis-card">
      <View style={styles.head}>
        <Image source={LOGO} style={styles.logo} contentFit="contain" />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t("diag_share_title")}</Text>
          <Text style={styles.sub}>{t("diag_share_sub")}</Text>
        </View>
      </View>
      <View style={styles.row}>
        {btn("share-whatsapp", "logo-whatsapp", t("diag_share_whatsapp"), () => open("whatsapp", whatsappUrl(text)))}
        {btn("share-facebook", "logo-facebook", t("diag_share_facebook"), () => open("facebook", facebookUrl(lang)))}
        {btn("share-more", "share-social-outline", t("diag_share_more"), more)}
        {Platform.OS === "web"
          ? btn("share-download", "download-outline", t("diag_share_download"), () => {
              track("share_diagnosis", { method: "download", lang });
              downloadImage(title, verdict, lang).catch(() => {});
            })
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 14, borderRadius: 24, backgroundColor: DARK_GREEN, borderBottomWidth: 6, borderBottomColor: ORANGE },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { width: 56, height: 56, borderRadius: 14 },
  title: { color: "#FFFFFF", fontSize: 19, fontWeight: "800" },
  sub: { color: "#CFE6DE", fontSize: 14, lineHeight: 19, marginTop: 2 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  btn: {
    flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 14, paddingVertical: 11,
    borderRadius: 999, backgroundColor: "rgba(255,255,255,0.14)", borderWidth: 1, borderColor: "rgba(255,255,255,0.35)",
  },
  btnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
});
