// Portada sin cuenta: una sola accion (hacer la foto) y cuatro fotos que enseñan de que sabe la app: casa, coche,
// jardin e ideas. Sin barra abajo (ver TabBar): entrar, escribir y mirar estan en la propia pantalla.
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { track } from "@/src/analytics";
import { anonStep } from "@/src/camino";
import { ConsentBanner } from "@/src/ConsentBanner";
import { useI18n } from "@/src/i18n";
import { InstallPrompt, isInApp } from "@/src/InstallPrompt";
import { LangToggle } from "@/src/LangToggle";
import { setSignupReason } from "@/src/postLogin";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import type { DiagnoseQuota } from "@/src/useDiagnose";

const TOPICS = [
  { key: "home", icon: "home-outline", img: require("@/assets/images/portada/casa.webp") },
  { key: "car", icon: "car-outline", img: require("@/assets/images/portada/coche.webp") },
  { key: "garden", icon: "leaf-outline", img: require("@/assets/images/portada/jardin.webp") },
  { key: "ideas", icon: "bulb-outline", img: require("@/assets/images/portada/ideas.webp") },
] as const;
const EVERY_MS = 3500;
const TURNS = TOPICS.length * 3; // tres vueltas y se queda en la primera: no se mueve para siempre

function Slide({ topic, on }: { topic: (typeof TOPICS)[number]; on: boolean }) {
  const styles = useStyles();
  const { t } = useI18n();
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    opacity.value = reduceMotion ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: 600 });
  }, [on, opacity, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View style={[styles.fill, style]} accessibilityElementsHidden={!on} importantForAccessibility={on ? "auto" : "no-hide-descendants"} aria-hidden={!on}>
      <Image source={topic.img} style={styles.fill} contentFit="cover" contentPosition="center" accessible={false} />
      <View style={styles.bubble}>
        <Text style={styles.bubbleText}>{t(`front_q_${topic.key}`)}</Text>
      </View>
    </Animated.View>
  );
}

export function HomeFront() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useI18n();
  const reduceMotion = useReducedMotion();
  const [turn, setTurn] = useState(0);
  const quota = useQuery({ queryKey: ["diag-quota"], queryFn: () => api<DiagnoseQuota>("/diagnoses/quota") }).data;
  const used = !!quota && quota.remaining <= 0;

  useEffect(() => anonStep("front"), []);

  useEffect(() => {
    if (reduceMotion || turn >= TURNS) return;
    const h = setTimeout(() => setTurn(turn + 1), EVERY_MS);
    return () => clearTimeout(h);
  }, [turn, reduceMotion]);

  const go = (cta: "photo" | "write" | "look" | "sign_in" | "account", open: () => void) => () => {
    track("home_cta", { cta });
    open();
  };
  // Ya gasto su escaneo: se dice aqui, antes de que haga la foto para nada.
  const main = used
    ? { title: t("front_account"), icon: "person-add-outline" as const, onPress: go("account", () => { setSignupReason("quota", "/scan"); router.push("/login"); }) }
    : { title: t("front_cta"), icon: "camera-outline" as const, onPress: go("photo", () => router.push("/scan")) };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.grow} testID="anon-home">
      <View style={styles.photo}>
        {/* La primera foto sale al instante; las demas se cargan cuando les va a tocar */}
        {TOPICS.map((topic, i) => (i <= turn + 1 && (i === 0 || !reduceMotion) ? <Slide key={topic.key} topic={topic} on={turn % TOPICS.length === i} /> : null))}
        <View style={[styles.top, { paddingTop: insets.top + 12 }]}>
          <View style={styles.bar}>
            <View style={styles.logo}>
              <Image source={require("@/assets/images/logo-house-sun.png")} style={styles.logoImg} contentFit="contain" accessible={false} />
              <Text style={styles.logoText}>BeHappy</Text>
            </View>
            <Pressable testID="front-sign-in" accessibilityRole="button" onPress={go("sign_in", () => router.push("/login"))} style={styles.signIn}>
              <Text style={styles.link} numberOfLines={1}>{t("front_sign_in")}</Text>
            </Pressable>
            <LangToggle />
          </View>
          <ConsentBanner inline />
        </View>
      </View>

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 10 }]}>
        <Text style={styles.title} accessibilityRole="header" testID="home-welcome">{t("front_title")}</Text>
        <View style={styles.topics}>
          {TOPICS.map((topic) => (
            <View key={topic.key} style={styles.topic}>
              <Ionicons name={topic.icon} size={19} color={colors.brandPrimary} />
              <Text style={styles.topicText}>{t(`front_${topic.key}`)}</Text>
            </View>
          ))}
        </View>
        <Pressable testID="front-photo" accessibilityRole="button" onPress={main.onPress} style={({ pressed }) => [styles.cta, pressed && { transform: [{ scale: 0.98 }] }]}>
          <Ionicons name={main.icon} size={26} color={colors.onSun} />
          <Text style={styles.ctaText}>{main.title}</Text>
        </Pressable>
        <Text style={styles.note}>{t(used ? "front_used" : "front_free")}</Text>
        <View style={styles.links}>
          {used ? null : (
            <Pressable testID="front-write" accessibilityRole="button" onPress={go("write", () => router.push("/ask"))} style={styles.linkBox}>
              <Text style={styles.link}>{t("front_write")}</Text>
            </Pressable>
          )}
          <Pressable testID="front-look" accessibilityRole="button" onPress={go("look", () => router.push("/guida"))} style={styles.linkBox}>
            <Text style={styles.link}>{t("front_look")}</Text>
          </Pressable>
        </View>
        {/* Solo en los navegadores de Instagram, Facebook o TikTok: explica como abrir la app en el navegador */}
        {isInApp() ? <InstallPrompt compact /> : null}
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  grow: { flexGrow: 1 },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  photo: { flexGrow: 1, minHeight: 270, backgroundColor: c.surfaceInverse, overflow: "hidden" },
  bubble: {
    position: "absolute",
    left: 14,
    bottom: 46,
    maxWidth: "88%",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderBottomLeftRadius: 6,
    backgroundColor: c.surfaceSecondary,
  },
  bubbleText: { fontSize: 18, fontWeight: "700", color: c.onSurface },
  top: { paddingHorizontal: 14, gap: 10, width: "100%", maxWidth: 560, alignSelf: "center" },
  bar: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 6, paddingLeft: 12, paddingRight: 8, borderRadius: 30, backgroundColor: c.surfaceSecondary },
  logo: { flexGrow: 1, flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 6 },
  logoImg: { width: 32, height: 32 },
  logoText: { color: c.brandPrimary, fontFamily: fonts.display, fontSize: 20 },
  signIn: { minHeight: 44, paddingHorizontal: 8, justifyContent: "center", flexShrink: 1 },
  sheet: {
    marginTop: -30,
    paddingTop: 24,
    paddingHorizontal: 20,
    gap: 14,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    backgroundColor: c.surface,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  title: { fontFamily: fonts.displayMedium, fontSize: 32, lineHeight: 36, color: c.onSurface },
  topics: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 10, rowGap: 6 },
  topic: { flexDirection: "row", alignItems: "center", gap: 5 },
  topicText: { fontSize: 15, fontWeight: "700", color: c.onSurface },
  cta: { minHeight: 66, borderRadius: 33, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: c.sun },
  ctaText: { fontSize: 20, fontWeight: "800", color: c.onSun },
  note: { fontSize: 15, lineHeight: 21, textAlign: "center", color: c.muted },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", columnGap: 12 },
  linkBox: { minHeight: 44, justifyContent: "center" },
  link: { fontSize: 15, fontWeight: "700", color: c.brandPrimary },
}));
