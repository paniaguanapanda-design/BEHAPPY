import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { anonStep } from "@/src/camino";
import { useI18n } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { setPendingScanNote, takePendingScanNote, useDiagnose } from "@/src/useDiagnose";
import { AnalyzingOverlay } from "@/src/AnalyzingOverlay";
import { stopScanTip } from "@/src/ScanTip";
import { Button } from "@/src/ui";

const EXAMPLES = [
  { key: "ask_ex_garden", icon: "leaf-outline" },
  { key: "ask_ex_home", icon: "color-palette-outline" },
  { key: "ask_ex_car", icon: "car-outline" },
] as const;

/** Preguntar a la IA escribiendo: una averia o un consejo, con foto opcional. Funciona sin permiso de camara. */
export default function Ask() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useI18n();
  const { analyzing, run, quota } = useDiagnose();
  const [note, setNote] = useState(takePendingScanNote); // lo que ya habia escrito en la camara
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const noQuota = !!quota && quota.remaining <= 0;
  useEffect(() => anonStep("ask"), []);

  // La camara se cierra al venir aqui (no se queda encendida debajo): al volver se abre otra vez, con el mismo texto.
  const back = () => {
    setPendingScanNote(note);
    router.replace("/scan");
  };

  const addPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0]);
  };

  const send = () => {
    void stopScanTip();
    void run(photo?.uri ?? null, photo?.width, photo?.height, true, note);
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 20 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable testID="ask-back" accessibilityRole="button" accessibilityLabel={t("ask_back")} onPress={back} style={styles.back} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ gap: 4 }}>
          <Text style={styles.title} accessibilityRole="header">{t("ask_title")}</Text>
          <Text style={styles.sub}>{t("ask_sub")}</Text>
        </View>
        <TextInput
          testID="ask-input"
          style={styles.input}
          multiline
          maxLength={500}
          accessibilityLabel={t("ask_title")}
          placeholder={t("ask_placeholder")}
          placeholderTextColor={colors.muted}
          value={note}
          onChangeText={setNote}
          textAlignVertical="top"
        />
        {photo ? (
          <View style={styles.photoRow} testID="ask-photo">
            <Image source={{ uri: photo.uri }} style={styles.photo} contentFit="cover" accessibilityLabel={t("ask_photo_added")} />
            <Text style={styles.photoText}>{t("ask_photo_added")}</Text>
            <Pressable testID="ask-photo-remove" accessibilityRole="button" accessibilityLabel={t("ask_photo_remove")} onPress={() => setPhoto(null)} style={styles.remove} hitSlop={6}>
              <Ionicons name="close" size={20} color={colors.onSurface} />
            </Pressable>
          </View>
        ) : (
          <Pressable testID="ask-add-photo" accessibilityRole="button" onPress={addPhoto} style={({ pressed }) => [styles.addPhoto, pressed && { opacity: 0.6 }]}>
            <Ionicons name="camera-outline" size={20} color={colors.brandPrimary} />
            <Text style={styles.addPhotoText}>{t("ask_add_photo")}</Text>
          </Pressable>
        )}
        {/* Un ejemplo solo rellena el texto: no se envia hasta pulsar el boton, para no gastar un escaneo sin querer. */}
        {!note.trim() ? (
          <View style={{ gap: 8 }} testID="ask-examples">
            <Text style={styles.sub}>{t("ask_examples")}</Text>
            {EXAMPLES.map((e) => (
              <Pressable key={e.key} testID={e.key} accessibilityRole="button" onPress={() => setNote(t(e.key))} style={({ pressed }) => [styles.example, pressed && { opacity: 0.7 }]}>
                <Ionicons name={e.icon} size={20} color={colors.brandPrimary} />
                <Text style={styles.exampleText}>{t(e.key)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.bottom}>
          {noQuota ? <Text style={styles.quota} testID="ask-quota">{t("quota_reached_short")}</Text> : null}
          <Button testID="ask-send" title={t("ask_send")} icon="sparkles-outline" disabled={!note.trim()} onPress={send} />
        </View>
      </ScrollView>
      <AnalyzingOverlay visible={analyzing} />
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { flexGrow: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: 20, gap: 16 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 26, fontFamily: fonts.display, color: c.onSurface },
  sub: { fontSize: 15, lineHeight: 21, color: c.muted },
  input: { minHeight: 120, maxHeight: 220, borderRadius: 18, borderWidth: 2, borderColor: c.brandPrimary, backgroundColor: c.surfaceSecondary, color: c.onSurfaceSecondary, fontSize: 17, lineHeight: 24, paddingHorizontal: 14, paddingVertical: 12 },
  addPhoto: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, alignSelf: "flex-start" },
  addPhotoText: { fontSize: 15, fontWeight: "800", color: c.brandPrimary },
  photoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  photo: { width: 64, height: 64, borderRadius: 14, backgroundColor: c.border },
  photoText: { flex: 1, fontSize: 15, fontWeight: "700", color: c.onSurface },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  example: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  exampleText: { flex: 1, fontSize: 15, fontWeight: "700", color: c.brandPrimary },
  bottom: { marginTop: "auto", gap: 8 },
  quota: { fontSize: 14, fontWeight: "700", color: c.muted, textAlign: "center" },
}));
