import React, { useState } from "react";
import { Linking, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { API, api } from "@/src/api";
import { Image } from "expo-image";
import { useI18n } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";

export type Announcement = { announcement_id: string; type: string; title: string; text: string; link?: string | null; ends_at?: string | null; permanente?: boolean; image_url?: string | null; seen: boolean };

// El pop-up sale una vez cada vez que se abre la app (no en cada pantalla): el modulo se reinicia al abrirla de nuevo.
let shownThisSession = false;

/** Foto del anuncio mostrada entera (sin recortar): toma la proporcion real de la imagen al cargarla. */
export function AnnouncementImage({ id, testID, maxHeight, radius = 0 }: { id: string; testID?: string; maxHeight?: number; radius?: number }) {
  const styles = useStyles();
  const [ratio, setRatio] = useState(4 / 3);
  return (
    <View style={[styles.imageBox, { borderRadius: radius, maxHeight }]}>
      <Image
        testID={testID}
        source={{ uri: `${API}/announcements/${id}/imagen` }}
        style={{ width: "100%", aspectRatio: ratio, maxHeight }}
        contentFit="contain"
        onLoad={(e) => {
          const w = e?.source?.width, h = e?.source?.height;
          if (w && h) setRatio(w / h);
        }}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

/** Pop-up con novedades, promociones, eventos o sorteos. Sale cada vez que se entra en la app, hasta 3 seguidos. */
export function AnnouncementPopup() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { height } = useWindowDimensions();
  const qc = useQueryClient();
  const [closed, setClosed] = useState(false);
  const [index, setIndex] = useState(0);
  const pending = useQuery({ queryKey: ["announcements-pending"], queryFn: () => api<{ items: Announcement[] }>("/announcements/pending") });
  const items = pending.data?.items ?? [];
  const current = items[index];

  // Se muestra hasta que la persona lo cierra; despues no vuelve a salir hasta que abra la app otra vez.
  if (!current || closed || shownThisSession) return null;
  const finish = () => {
    shownThisSession = true;
    setClosed(true);
    qc.invalidateQueries({ queryKey: ["announcements-list"] });
  };

  const markSeen = (id: string) => { api(`/announcements/${id}/seen`, { method: "POST" }).catch(() => {}); };

  // Cerrar pasa al siguiente anuncio; tras el ultimo, el pop-up desaparece hasta la proxima vez que se abra la app.
  const next = () => {
    markSeen(current.announcement_id);
    if (index + 1 < items.length) setIndex(index + 1);
    else finish();
  };
  const dismissAll = () => {
    items.slice(index).forEach((a) => markSeen(a.announcement_id));
    finish();
  };
  const openLink = () => {
    if (current.link) Linking.openURL(current.link).catch(() => {});
    next();
  };
  const hasText = !!current.text?.trim();
  const last = index + 1 >= items.length;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={dismissAll} statusBarTranslucent>
      <View style={styles.backdrop} accessibilityViewIsModal>
        <View style={[styles.card, { maxHeight: height * 0.88 }]} testID="announcement-popup">
          <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
            {current.image_url ? (
              <AnnouncementImage id={current.announcement_id} testID="announcement-image" maxHeight={height * 0.5} />
            ) : null}
            <View style={styles.body}>
              <View style={[styles.pill, { backgroundColor: colors.surfaceTertiary }]}>
                <Text style={[styles.pillText, { color: colors.brandPrimary }]}>{t(`announce_${current.type}`)}</Text>
              </View>
              <Text style={styles.title} accessibilityRole="header">{current.title}</Text>
              {hasText ? <Text style={styles.text}>{current.text}</Text> : null}
              <View style={styles.actions}>
                {current.link ? (
                  <Pressable testID="announcement-open" accessibilityRole="button" onPress={openLink} style={[styles.btn, { backgroundColor: colors.brandPrimary }]}>
                    <Text style={[styles.btnText, { color: colors.onBrandPrimary }]}>{t("announce_more")}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  testID="announcement-close"
                  accessibilityRole="button"
                  onPress={next}
                  style={[styles.btn, current.link ? { backgroundColor: colors.surfaceTertiary } : { backgroundColor: colors.brandPrimary }]}
                >
                  <Text style={[styles.btnText, { color: current.link ? colors.onSurfaceSecondary : colors.onBrandPrimary }]}>
                    {last ? t("announce_close") : `${t("announce_next")} (${index + 1}/${items.length})`}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
          <Pressable
            testID="announcement-x"
            onPress={dismissAll}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t("announce_close")}
            style={styles.x}
          >
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", alignItems: "center", padding: 20 },
  card: { width: "100%", maxWidth: 440, backgroundColor: c.surfaceSecondary, borderRadius: 24, overflow: "hidden" },
  imageBox: { width: "100%", backgroundColor: c.surfaceTertiary, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  body: { padding: 20, gap: 10 },
  pill: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontWeight: "800", fontSize: 12 },
  title: { color: c.onSurface, fontWeight: "800", fontSize: 22, lineHeight: 28 },
  text: { color: c.onSurfaceSecondary, fontSize: 15, lineHeight: 22 },
  actions: { gap: 10, marginTop: 8 },
  btn: { borderRadius: 14, minHeight: 48, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  btnText: { fontWeight: "800", fontSize: 15 },
  x: { position: "absolute", top: 10, right: 10, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
}));
