import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useI18n } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";

type ToastType = "success" | "error" | "info";
// Codigos de error del servidor o de la red que se muestran traducidos (el resto se muestra tal cual).
const ERROR_KEYS: Record<string, string> = {
  network_timeout: "err_timeout",
  network_error: "err_network",
  subscription_cancel_failed: "err_subscription_cancel",
};
const ToastContext = createContext<(msg: string, type?: ToastType) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; type: ToastType; id: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();

  const show = useCallback((msg: string, type: ToastType = "success") => {
    if (timer.current) clearTimeout(timer.current);
    const key = ERROR_KEYS[msg];
    setToast({ msg: key ? t(key) : msg, type, id: Date.now() });
    timer.current = setTimeout(() => setToast(null), key ? 4500 : 2800);
  }, [t]);

  const bg = toast?.type === "error" ? colors.error : toast?.type === "info" ? colors.surfaceInverse : colors.brandPrimary;

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <Animated.View
          key={toast.id}
          entering={FadeInUp.duration(220)}
          exiting={FadeOutUp.duration(150)}
          pointerEvents="none"
          style={[styles.wrap, { top: insets.top + 8 }]}
        >
          <View testID="toast-message" style={[styles.toast, { backgroundColor: bg }]}>
            <Ionicons
              name={toast.type === "error" ? "alert-circle" : "checkmark-circle"}
              size={20}
              color={colors.onBrandPrimary}
            />
            <Text style={styles.text}>{toast.msg}</Text>
          </View>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { position: "absolute", left: 16, right: 16, zIndex: 1000, elevation: 1000 },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    shadowColor: c.surfaceInverse,
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  text: { color: c.onBrandPrimary, fontSize: 14, fontWeight: "600", flex: 1 },
}));

export const useToast = () => useContext(ToastContext);
