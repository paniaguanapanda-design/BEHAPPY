import React, { useEffect, useRef, useState } from "react";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { makeStyles, useTheme, fonts } from "@/src/theme";
import { takePendingScanNote, useDiagnose } from "@/src/useDiagnose";
import { AnalyzingOverlay } from "@/src/AnalyzingOverlay";
import { ContextSheet } from "@/src/ContextSheet";
import { ScanTip, stopScanTip } from "@/src/ScanTip";
import { Button } from "@/src/ui";
import { useToast } from "@/src/toast";
import { focusAtPoint, takeWebPhoto, upgradeWebCamera } from "@/src/cameraWeb";

const RETICLE = 270;
// Time the camera needs after it starts to settle exposure and focus: a photo taken before comes out blurry.
const FOCUS_SETTLE_MS = 450;

// A beam of light sweeping up and down the frame while the camera is live.
function ScanLine({ color }: { color: string }) {
  const y = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (reduceMotion) return;
    y.value = withRepeat(withTiming(RETICLE - 28, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [y, reduceMotion]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <Animated.View
      style={[
        { position: "absolute", left: 14, right: 14, top: 14, height: 3, borderRadius: 2, backgroundColor: color, shadowColor: color, shadowOpacity: 0.9, shadowRadius: 12, shadowOffset: { width: 0, height: 0 }, elevation: 4 },
        style,
      ]}
    />
  );
}

// The shutter "breathes" so it is obvious where to tap.
function useBreathe() {
  const s = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (reduceMotion) return;
    s.value = withRepeat(withSequence(withTiming(1.06, { duration: 800 }), withTiming(1, { duration: 800 })), -1, false);
  }, [s, reduceMotion]);
  return useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
}

export default function Scan() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const router = useRouter();
  const { t } = useI18n();
  const toast = useToast();
  const [perm, requestPerm] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const { analyzing, run, pickFromGallery, quota, ask } = useDiagnose();
  const noQuota = !!quota && quota.remaining <= 0;
  const [shot, setShot] = useState<string | null>(null);
  const [note, setNote] = useState(takePendingScanNote);
  const showCamera = !shot && !analyzing;
  const breathe = useBreathe();
  const [ready, setReady] = useState(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (settle.current) clearTimeout(settle.current);
  }, []);
  // Safety net: if a camera never reports "ready", the shutter still turns on so the user is never stuck.
  useEffect(() => {
    if (!showCamera || !perm?.granted) return;
    const h = setTimeout(() => setReady(true), 2500);
    return () => clearTimeout(h);
  }, [showCamera, perm?.granted]);

  const onCameraReady = () => {
    // the browser starts at 640x480: ask for Full HD + continuous focus, then one focus pass at the centre right away
    // (the frame the user aims at) instead of waiting for the camera to hunt on its own.
    if (Platform.OS === "web") void upgradeWebCamera().then(() => focusAtPoint(0.5, 0.5));
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => setReady(true), FOCUS_SETTLE_MS);
  };

  const capture = async () => {
    if (analyzing || shot || !ready) return;
    try {
      // En la web, una foto real del sensor (con su enfoque); si el navegador no la da, el fotograma de la vista previa.
      const pic = (Platform.OS === "web" ? await takeWebPhoto() : null) ?? (await cam.current?.takePictureAsync({ quality: 0.85, shutterSound: false }));
      if (pic?.uri) {
        if (note.trim()) void stopScanTip(); // ya escribe notas: el aviso de la camara no hace falta mas
        setReady(false); // the camera turns off; it is ready again when it comes back
        setShot(pic.uri); // congela la foto y apaga la camara mientras la IA analiza
        const ok = await run(pic.uri, pic.width, pic.height, true, note);
        if (!ok) setShot(null); // si fallo, vuelve la camara
      }
    } catch (e: any) {
      toast(e?.message || t("error_generic"), "error");
    }
  };

  const close = (
    <Pressable testID="scan-close-button" onPress={() => router.back()} style={[styles.close, { top: insets.top + 8 }]} hitSlop={8}>
      <Ionicons name="close" size={26} color={colors.onSurfaceInverse} />
    </Pressable>
  );

  if (!perm) return <View style={styles.root} />;

  if (!perm.granted) {
    const blocked = !perm.canAskAgain;
    return (
      <View style={[styles.root, styles.permWrap]}>
        {close}
        <ScrollView
          contentContainerStyle={[
            styles.permScroll,
            { paddingTop: insets.top + 64, paddingBottom: insets.bottom + 24 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.permContent}>
            <View style={styles.permIcon}>
              <Ionicons name="camera-outline" size={40} color={colors.onBrandPrimary} />
            </View>
            <Text style={styles.permTitle}>{t("camera_perm_title")}</Text>
            <Text style={styles.permText}>{t("camera_perm_text")}</Text>
            <View style={{ gap: 12, alignSelf: "stretch" }}>
              {blocked ? (
                <Button testID="open-settings-button" title={t("open_settings")} icon="settings-outline" onPress={() => Linking.openSettings()} />
              ) : (
                <Button testID="allow-camera-button" title={t("allow_camera")} icon="camera" onPress={requestPerm} />
              )}
              <Button testID="perm-gallery-button" variant="secondary" title={t("use_gallery")} icon="images-outline" onPress={() => pickFromGallery(true, note)} />
            </View>
          </View>
        </ScrollView>
        <AnalyzingOverlay visible={analyzing} />
        <ContextSheet ask={ask} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {shot ? (
        <Image source={{ uri: shot }} style={styles.abs} contentFit="cover" />
      ) : showCamera ? (
        <CameraView ref={cam} style={styles.abs} facing="back" onCameraReady={onCameraReady} />
      ) : null}
      {showCamera && Platform.OS === "web" ? (
        <Pressable
          testID="scan-tap-focus"
          style={styles.abs}
          accessible={false}
          onPress={(e) => void focusAtPoint(e.nativeEvent.pageX / win.width, e.nativeEvent.pageY / win.height)}
        />
      ) : null}
      <View style={styles.reticleWrap} pointerEvents="none">
        <View style={styles.reticle}>
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
          {showCamera ? <ScanLine color={colors.sun} /> : null}
        </View>
        {/* Pantalla limpia: solo se avisa cuando ya no quedan diagnosticos (sin la guia ni el contador). */}
        {quota && noQuota && (
          <Text testID="scan-quota" style={styles.quota}>
            {t("quota_reached_short")}
          </Text>
        )}
      </View>
      {close}
      {showCamera ? (
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[styles.noteWrap, { bottom: insets.bottom + 24 + 84 + 16 }]} pointerEvents="box-none">
          <View style={styles.noteBox}>
            <Text style={styles.noteLabel}>{t("scan_note_label")}</Text>
            <TextInput
              testID="scan-note-input"
              style={styles.noteInput}
              multiline
              maxLength={500}
              placeholder={t("scan_note_placeholder")}
              placeholderTextColor="rgba(14,42,39,0.72)"
              value={note}
              onChangeText={setNote}
              textAlignVertical="top"
            />
            {!note.trim() ? (
              <View style={styles.hints} testID="scan-note-hints">
                {(["scan_hint_what", "scan_hint_problem", "scan_hint_since"] as const).map((k) => (
                  <Text key={k} style={styles.hint}>{t(k)}</Text>
                ))}
              </View>
            ) : null}
            {note.trim() && !noQuota ? (
              <Pressable testID="scan-note-only-button" onPress={() => { void stopScanTip(); void run(null, undefined, undefined, true, note); }} style={styles.noteOnly} hitSlop={6}>
                <Ionicons name="sparkles-outline" size={16} color={colors.onSurfaceInverse} />
                <Text style={styles.noteOnlyText}>{t("scan_note_only")}</Text>
              </Pressable>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      ) : null}
      <View style={[styles.controls, { paddingBottom: insets.bottom + 24 }]}>
        <Pressable testID="scan-gallery-button" onPress={() => pickFromGallery(true, note)} style={styles.side} hitSlop={8}>
          <Ionicons name="images" size={26} color={colors.onSurfaceInverse} />
        </Pressable>
        <Animated.View style={breathe}>
          <Pressable
            testID="capture-button"
            accessibilityRole="button"
            accessibilityLabel={t("scan_cta")}
            accessibilityState={{ disabled: !ready || noQuota }}
            onPress={capture}
            style={({ pressed }) => [styles.shutter, (!ready || noQuota) && { opacity: 0.5 }, pressed && ready && !noQuota && { transform: [{ scale: 0.9 }] }]}
          >
            <View style={styles.shutterInner} />
          </Pressable>
        </Animated.View>
        <View style={styles.side} />
      </View>
      <AnalyzingOverlay visible={analyzing} />
      <ContextSheet ask={ask} />
      <ScanTip />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: "#142422" },
  permWrap: { backgroundColor: c.surface, paddingHorizontal: 24, paddingTop: 64 },
  permScroll: { flexGrow: 1, justifyContent: "center" },
  permContent: { width: "100%", maxWidth: 420, alignSelf: "center", gap: 16 },
  abs: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  close: { position: "absolute", left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center" },
  reticleWrap: { ...{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }, alignItems: "center", justifyContent: "center", gap: 16 },
  reticle: { width: RETICLE, height: RETICLE },
  corner: { position: "absolute", width: 44, height: 44, borderColor: c.sun },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 20 },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 20 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 20 },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 20 },
  quota: { maxWidth: "86%", textAlign: "center", marginTop: 6, color: c.onSurfaceInverse, fontSize: 13, fontWeight: "700", backgroundColor: c.scrim, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, overflow: "hidden" },
  noteWrap: { position: "absolute", left: 16, right: 16 },
  // Caja opaca y clara para que se vea sobre cualquier imagen de la camara (antes era translucida).
  noteBox: { gap: 8, padding: 12, borderRadius: 18, backgroundColor: "#FFF6D6", borderWidth: 2.5, borderColor: "#FFD23F", shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  noteLabel: { fontSize: 12, fontWeight: "900", color: "#0B5C55", letterSpacing: 0.3, paddingHorizontal: 6, textTransform: "uppercase" },
  hints: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 2 },
  hint: { fontSize: 12, fontWeight: "700", color: "#0B5C55", backgroundColor: "#FFFFFF", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, overflow: "hidden" },
  noteInput: { minHeight: 52, maxHeight: 96, color: "#0E2A27", fontSize: 16, lineHeight: 22, fontWeight: "600", paddingHorizontal: 6, paddingVertical: 4 },
  noteOnly: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-end", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: c.scrim },
  noteOnlyText: { color: c.onSurfaceInverse, fontSize: 13, fontWeight: "800" },
  controls: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingTop: 24 },
  side: { width: 52, height: 52, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: c.scrim },
  shutter: { width: 84, height: 84, borderRadius: 42, borderWidth: 5, borderColor: c.onSurfaceInverse, alignItems: "center", justifyContent: "center" },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: c.sun },
  permIcon: { width: 80, height: 80, borderRadius: 40, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  permTitle: { fontSize: 24, fontFamily: fonts.display, color: c.onSurface, textAlign: "center" },
  permText: { fontSize: 15, color: c.muted, textAlign: "center", lineHeight: 22, marginBottom: 16 },
}));
