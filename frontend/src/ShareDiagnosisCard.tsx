import React, { useState } from "react";
import { Image as RNImage, Linking, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { track } from "@/src/analytics";
import { facebookUrl, shareText, shareUrl, whatsappUrl, type ShareOutcome } from "@/src/shareDiagnosis";

// Identidad oficial BeHappy: verde oscuro + naranja, logo oficial del repo (casita naranja).
const DARK_GREEN = "#0B3B36";
const ORANGE = "#F28C28";
const LOGO = require("@/assets/images/behappy-logo.png");

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, max = 3): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of (text || "").split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, max);
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const i = new window.Image();
    i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });
}

export type ShareCardData = {
  title: string;
  verdict: string;
  difficulty?: string;
  outcomeLabel?: string;
  photoUri?: string;
  lang: string;
};

// Tarjeta-imagen 1080x1080: foto escaneada, que se diagnostico, veredicto/dificultad,
// si le sirvio o lo reparo, logo oficial y enlace localizado pequeno. Sin datos personales.
export async function buildCardBlob(data: ShareCardData): Promise<Blob | null> {
  const size = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = DARK_GREEN;
  ctx.fillRect(0, 0, size, size);

  // Foto escaneada arriba (recorte cover). Si no carga (CORS), la tarjeta va sin foto.
  let photoH = 0;
  if (data.photoUri) {
    try {
      const img = await loadImg(data.photoUri);
      photoH = 470;
      const scale = Math.max(size / img.width, photoH / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (photoH - h) / 2, w, h);
      const grad = ctx.createLinearGradient(0, photoH - 140, 0, photoH);
      grad.addColorStop(0, "rgba(11,59,54,0)");
      grad.addColorStop(1, DARK_GREEN);
      ctx.fillStyle = grad;
      ctx.fillRect(0, photoH - 140, size, 140);
    } catch {
      photoH = 0;
    }
  }

  const top = photoH ? photoH + 36 : 300;
  // Logo oficial + marca
  try {
    const uri = RNImage.resolveAssetSource(LOGO)?.uri;
    if (uri) ctx.drawImage(await loadImg(uri), 64, top, 110, 110);
  } catch {
    /* sin logo la tarjeta sigue siendo valida */
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 52px system-ui, sans-serif";
  ctx.fillText("BeHappy", 196, top + 72);

  // Resultado elegido por la persona: «Me sirvio» / «Lo repare»
  if (data.outcomeLabel) {
    ctx.font = "800 40px system-ui, sans-serif";
    const w = ctx.measureText(data.outcomeLabel).width + 64;
    ctx.fillStyle = ORANGE;
    ctx.beginPath();
    ctx.roundRect(size - 64 - w, top + 18, w, 76, 38);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(data.outcomeLabel, size - 64 - w + 32, top + 70);
  }

  let y = top + 190;
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 66px system-ui, sans-serif";
  wrap(ctx, data.title, size - 128, 2).forEach((l) => {
    ctx.fillText(l, 64, y);
    y += 76;
  });
  ctx.fillStyle = ORANGE;
  ctx.font = "700 44px system-ui, sans-serif";
  const verdictLine = data.difficulty ? `${data.verdict} · ${data.difficulty}` : data.verdict;
  wrap(ctx, verdictLine, size - 128, 2).forEach((l) => {
    ctx.fillText(l, 64, y + 14);
    y += 56;
  });

  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, size - 28, size, 28);
  ctx.fillStyle = "#CFE6DE";
  ctx.font = "600 38px system-ui, sans-serif";
  ctx.fillText(shareUrl(data.lang).replace("https://", "").split("?")[0], 64, size - 64);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

async function shareCardFile(data: ShareCardData, text: string): Promise<boolean> {
  // Web Share nivel 2: adjunta la tarjeta como imagen (en movil entra en Facebook/WhatsApp).
  if (Platform.OS !== "web" || typeof navigator === "undefined" || !navigator.share) return false;
  const blob = await buildCardBlob(data);
  if (!blob) return false;
  const file = new File([blob], "behappy-diagnostico.png", { type: "image/png" });
  if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
  await navigator.share({ files: [file], text, title: "BeHappy" });
  return true;
}

async function downloadCard(data: ShareCardData) {
  const blob = await buildCardBlob(data);
  if (!blob) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "behappy-diagnostico.png";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function ShareDiagnosisCard({
  title,
  verdict,
  difficulty,
  photoUri,
}: {
  title: string;
  verdict: string;
  difficulty?: string;
  photoUri?: string;
}) {
  const { t, lang } = useI18n();
  const [outcome, setOutcome] = useState<ShareOutcome>("helped");
  const outcomeLabel = t(outcome === "fixed" ? "diag_share_fixed" : "diag_share_helped");
  const text = shareText(t("diag_share_text"), title, verdict, lang, outcomeLabel);
  const data: ShareCardData = { title, verdict, difficulty, outcomeLabel, photoUri, lang };

  const shareImage = async (method: string, fallbackUrl: string) => {
    track("share_diagnosis", { method, lang, outcome });
    try {
      if (await shareCardFile(data, text)) return;
    } catch {
      return; // la persona cerro el menu de compartir
    }
    if (Platform.OS === "web") {
      // Escritorio: Facebook/WhatsApp web no aceptan imagen por URL.
      // Se descarga la tarjeta para subirla y se abre el destino.
      if (method === "facebook") await downloadCard(data).catch(() => {});
      Linking.openURL(fallbackUrl).catch(() => {});
    } else {
      // Nativo: Share con la foto escaneada adjunta donde la plataforma lo permite.
      Share.share(photoUri ? { message: text, url: photoUri } : { message: text }).catch(() => {});
    }
  };

  const btn = (testID: string, icon: string, label: string, onPress: () => void) => (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}>
      <Ionicons name={icon as any} size={18} color="#FFFFFF" />
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
  const chip = (value: ShareOutcome, label: string) => (
    <Pressable
      testID={`share-outcome-${value}`}
      onPress={() => setOutcome(value)}
      style={[styles.chip, outcome === value && styles.chipOn]}
    >
      <Text style={[styles.chipText, outcome === value && styles.chipTextOn]}>{label}</Text>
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
      <Text style={styles.q}>{t("diag_share_outcome_q")}</Text>
      <View style={styles.row}>
        {chip("helped", t("diag_share_helped"))}
        {chip("fixed", t("diag_share_fixed"))}
      </View>
      <View style={styles.row}>
        {btn("share-whatsapp", "logo-whatsapp", t("diag_share_whatsapp"), () => shareImage("whatsapp", whatsappUrl(text)))}
        {btn("share-facebook", "logo-facebook", t("diag_share_facebook"), () => shareImage("facebook", facebookUrl(lang)))}
        {btn("share-more", "share-social-outline", t("diag_share_more"), () => shareImage("native", shareUrl(lang)))}
        {Platform.OS === "web"
          ? btn("share-download", "download-outline", t("diag_share_download"), () => {
              track("share_diagnosis", { method: "download", lang, outcome });
              downloadCard(data).catch(() => {});
            })
          : null}
      </View>
      {Platform.OS === "web" ? <Text style={styles.hint}>{t("diag_share_fb_hint")}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 14, borderRadius: 24, backgroundColor: DARK_GREEN, borderBottomWidth: 6, borderBottomColor: ORANGE },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { width: 56, height: 56, borderRadius: 14 },
  title: { color: "#FFFFFF", fontSize: 19, fontWeight: "800" },
  sub: { color: "#CFE6DE", fontSize: 14, lineHeight: 19, marginTop: 2 },
  q: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.45)",
  },
  chipOn: { backgroundColor: ORANGE, borderColor: ORANGE },
  chipText: { color: "#CFE6DE", fontSize: 14, fontWeight: "700" },
  chipTextOn: { color: "#FFFFFF" },
  btn: {
    flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 14, paddingVertical: 11,
    borderRadius: 999, backgroundColor: "rgba(255,255,255,0.14)", borderWidth: 1, borderColor: "rgba(255,255,255,0.35)",
  },
  btnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  hint: { color: "#9FC6BA", fontSize: 12.5, lineHeight: 17 },
});
