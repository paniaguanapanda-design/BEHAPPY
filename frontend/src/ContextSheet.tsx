import React, { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { useI18n, type TKey } from "@/src/i18n";
import { makeStyles, fonts } from "@/src/theme";
import { track } from "@/src/analytics";

// Pregunta rapida despues de la foto, solo si la persona no escribio nada: con una pista la IA acierta mucho mas.
// Vale para cualquier consulta (fontaneria, electricidad, electrodomesticos, obra nueva...).
export type ContextAsk = { uri: string; resolve: (note: string | null) => void };

const CHIPS: TKey[] = ["ctx_chip_broken", "ctx_chip_leak", "ctx_chip_noise", "ctx_chip_damaged", "ctx_chip_smell", "ctx_chip_install"];

// Lo que se manda a la IA: los botones tocados y el texto, en una sola nota.
export function contextNote(chips: string[], text: string): string {
  const parts = [chips.join(", "), text.trim()].filter(Boolean);
  return parts.join(". ");
}

export function ContextSheet({ ask }: { ask: ContextAsk | null }) {
  // Una hoja nueva por cada foto (key): asi empieza siempre vacia.
  return ask ? <Sheet key={ask.uri} ask={ask} /> : null;
}

function Sheet({ ask }: { ask: ContextAsk }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const [picked, setPicked] = useState<TKey[]>([]);
  const [text, setText] = useState("");

  const toggle = (k: TKey) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const send = () => {
    const note = contextNote(picked.map((k) => t(k)), text);
    track("scan_context", { chips: picked.length, text: !!text.trim(), skipped: false });
    ask.resolve(note);
  };
  const skip = () => {
    track("scan_context", { chips: 0, text: false, skipped: true });
    ask.resolve("");
  };
  const ready = picked.length > 0 || !!text.trim();

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => ask.resolve(null)}>
      <Pressable style={styles.scrim} onPress={() => ask.resolve(null)} accessibilityLabel={t("back")} testID="ctx-close" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.wrap} pointerEvents="box-none">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]} testID="ctx-sheet">
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
            <View style={styles.head}>
              <Image source={{ uri: ask.uri }} style={styles.thumb} contentFit="cover" />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.title}>{t("ctx_title")}</Text>
                <Text style={styles.sub}>{t("ctx_sub")}</Text>
              </View>
            </View>
            <View style={styles.chips}>
              {CHIPS.map((k) => {
                const on = picked.includes(k);
                return (
                  <Pressable
                    key={k}
                    testID={`ctx-${k}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    onPress={() => toggle(k)}
                    style={[styles.chip, on && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{t(k)}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              testID="ctx-input"
              style={styles.input}
              multiline
              maxLength={300}
              placeholder={t("ctx_input_ph")}
              placeholderTextColor="rgba(14,42,39,0.6)"
              value={text}
              onChangeText={setText}
              textAlignVertical="top"
            />
            <Pressable
              testID="ctx-analyze"
              disabled={!ready}
              accessibilityState={{ disabled: !ready }}
              onPress={send}
              style={({ pressed }) => [styles.cta, !ready && { opacity: 0.45 }, pressed && ready && { opacity: 0.85 }]}
            >
              <Text style={styles.ctaText}>{t("ctx_analyze")}</Text>
            </Pressable>
            <Pressable testID="ctx-skip" onPress={skip} hitSlop={8}>
              <Text style={styles.skip}>{t("ctx_skip")}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Siempre claro (amarillo y crema), como la caja de la camara, en tema claro y oscuro.
const useStyles = makeStyles(() => ({
  scrim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(5,20,18,0.55)" },
  wrap: { flex: 1, justifyContent: "flex-end" },
  sheet: { maxHeight: "88%", width: "100%", maxWidth: 560, alignSelf: "center", backgroundColor: "#FBF8EF", borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 20 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  thumb: { width: 64, height: 64, borderRadius: 14, backgroundColor: "#142422" },
  title: { fontSize: 22, fontFamily: fonts.display, color: "#0E2A27" },
  sub: { fontSize: 14, color: "#4A5F5C", lineHeight: 19 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderWidth: 2, borderColor: "#0B5C55", backgroundColor: "#FFFFFF" },
  chipOn: { backgroundColor: "#0B5C55" },
  chipText: { fontSize: 14, fontWeight: "800", color: "#0B5C55" },
  chipTextOn: { color: "#FFFFFF" },
  input: { minHeight: 58, maxHeight: 110, borderWidth: 2.5, borderColor: "#FFD23F", backgroundColor: "#FFF6D6", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 22, fontWeight: "600", color: "#0E2A27" },
  cta: { backgroundColor: "#FFD23F", borderRadius: 16, paddingVertical: 15, alignItems: "center" },
  ctaText: { fontSize: 16, fontWeight: "900", color: "#0E2A27" },
  skip: { textAlign: "center", color: "#4A5F5C", fontSize: 14, textDecorationLine: "underline", paddingVertical: 2 },
}));
