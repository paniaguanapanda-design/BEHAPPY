// Right after signing in or creating an account, if the app is not installed: a sheet that asks to install it
// (it opens over whatever comes next, usually the camera). "Later" closes it; the home keeps a reminder strip.
import React, { useEffect, useState } from "react";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { InstallPrompt, isStandalone } from "@/src/InstallPrompt";
import { takeFreshSignIn } from "@/src/postLogin";
import { fonts, makeStyles } from "@/src/theme";

export function InstallNudge() {
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  const userId = user?.user_id;
  useEffect(() => {
    if (!userId || Platform.OS !== "web" || isStandalone()) return;
    // A moment later, so the screen that opens after signing in (often the camera) is already there underneath.
    const h = setTimeout(() => {
      if (takeFreshSignIn()) setOpen(true);
    }, 600);
    return () => clearTimeout(h);
  }, [userId]);

  if (!open) return null;
  return (
    <Modal transparent animationType="slide" visible onRequestClose={() => setOpen(false)}>
      <View style={styles.veil}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]} testID="install-nudge">
          <Text style={styles.title}>{t("install_nudge_title")}</Text>
          <Text style={styles.sub}>{t("install_nudge_sub")}</Text>
          <InstallPrompt pinned />
          <Pressable testID="install-nudge-later" accessibilityRole="button" onPress={() => setOpen(false)} style={styles.later}>
            <Text style={styles.laterText}>{t("install_nudge_later")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  veil: { flex: 1, backgroundColor: "rgba(10,30,28,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 12 },
  title: { fontFamily: fonts.displayMedium, fontSize: 22, color: c.onSurface, textAlign: "center" },
  sub: { fontSize: 14, lineHeight: 20, color: c.muted, textAlign: "center" },
  later: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  laterText: { color: c.muted, fontWeight: "800", fontSize: 15 },
}));
