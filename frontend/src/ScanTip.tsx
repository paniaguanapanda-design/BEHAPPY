import React, { useEffect, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { SCAN_TIP_KEY, SCAN_TIP_MAX, shouldShowScanTip } from "@/src/scanTipRule";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { Button } from "@/src/ui";

/** La persona ya escribio una nota: el aviso deja de salir. */
export function stopScanTip() {
  return storage.setItem(SCAN_TIP_KEY, SCAN_TIP_MAX);
}

/** Ventana al entrar en la camara (las primeras veces): una foto + una frase = mejor resultado de la IA. */
export function ScanTip() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    storage.getItem(SCAN_TIP_KEY, 0).then((v) => {
      const shown = Number(v) || 0;
      if (!alive || !shouldShowScanTip(shown)) return;
      setOpen(true);
      storage.setItem(SCAN_TIP_KEY, shown + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  const close = () => setOpen(false);

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={t("scan_tip_ok")}>
        <Pressable style={styles.card} testID="scan-tip" onPress={() => {}}>
          <View style={styles.icon}>
            <Ionicons name="create" size={30} color={colors.onBrandPrimary} />
          </View>
          <Text style={styles.title}>{t("scan_tip_title")}</Text>
          <Text style={styles.text}>{t("scan_tip_text")}</Text>
          <Button title={t("scan_tip_ok")} onPress={close} testID="scan-tip-ok" />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 400, backgroundColor: c.surfaceSecondary, borderRadius: 22, padding: 24, gap: 12, alignItems: "stretch" },
  icon: { alignSelf: "center", width: 64, height: 64, borderRadius: 32, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 21, fontFamily: fonts.display, color: c.onSurface, textAlign: "center" },
  text: { fontSize: 15, color: c.muted, textAlign: "center", lineHeight: 22, marginBottom: 6 },
}));
