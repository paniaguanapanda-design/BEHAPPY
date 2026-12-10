import React, { useRef, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n, LANGS } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";

// Selector de idioma: un mundo con la sigla del idioma actual ("🌐 IT"). Al tocarlo se despliegan IT, ES y EN.
const ORDER = ["it", ...LANGS.filter((l) => l !== "it")] as const;

export function LangToggle({ dark }: { dark?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { lang, setLang } = useI18n();
  const anchor = useRef<View>(null);
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);

  const open = () => {
    anchor.current?.measureInWindow((x, y, w, h) => {
      // El menu se abre justo debajo del boton, alineado a su borde derecho.
      const winW = typeof window !== "undefined" ? window.innerWidth : x + w;
      setMenu({ top: y + h + 6, right: Math.max(8, winW - (x + w)) });
    });
  };
  const pick = (l: (typeof LANGS)[number]) => {
    setLang(l);
    setMenu(null);
  };
  const fg = dark ? colors.onSurfaceInverse : colors.brandPrimary;

  return (
    <View ref={anchor} collapsable={false}>
      <Pressable
        testID="lang-toggle"
        accessibilityRole="button"
        accessibilityLabel={`Lingua / Idioma / Language: ${lang.toUpperCase()}`}
        accessibilityState={{ expanded: !!menu }}
        onPress={open}
        hitSlop={6}
        style={({ pressed }) => [styles.btn, dark && styles.btnDark, pressed && { opacity: 0.8 }]}
      >
        <Ionicons name="globe-outline" size={18} color={fg} />
        <Text style={[styles.code, { color: fg }]}>{lang.toUpperCase()}</Text>
        <Ionicons name="chevron-down" size={14} color={fg} />
      </Pressable>
      <Modal visible={!!menu} transparent animationType="fade" onRequestClose={() => setMenu(null)}>
        <Pressable testID="lang-menu-backdrop" style={styles.backdrop} onPress={() => setMenu(null)} accessible={false}>
          {menu ? (
            <View style={[styles.menu, { top: menu.top, right: menu.right }]} testID="lang-menu" accessibilityRole="menu">
              {ORDER.map((l) => (
                <Pressable
                  key={l}
                  testID={`lang-toggle-${l}`}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: lang === l }}
                  onPress={() => pick(l)}
                  style={({ pressed }) => [styles.item, lang === l && styles.itemOn, pressed && { opacity: 0.8 }]}
                >
                  <Text style={[styles.itemText, lang === l && styles.itemTextOn]}>{l.toUpperCase()}</Text>
                  {lang === l ? <Ionicons name="checkmark" size={16} color={colors.brandPrimary} /> : null}
                </Pressable>
              ))}
            </View>
          ) : null}
        </Pressable>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  btn: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 36, paddingHorizontal: 11, borderRadius: 999, backgroundColor: c.surfaceTertiary },
  btnDark: { backgroundColor: c.scrim },
  code: { fontSize: 13, fontWeight: "800" },
  backdrop: { flex: 1 },
  menu: {
    position: "absolute",
    minWidth: 104,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  item: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 42, paddingHorizontal: 14 },
  itemOn: { backgroundColor: c.brandSecondary },
  itemText: { fontSize: 15, fontWeight: "800", color: c.onSurface },
  itemTextOn: { color: c.brandPrimary },
}));
