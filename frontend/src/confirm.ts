import { Alert, Platform } from "react-native";

// Alert.alert no hace nada en la version web (react-native-web): en el navegador hay que usar window.confirm.
export function confirmAction(title: string, message: string, okText: string, cancelText: string, onOk: () => void) {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: cancelText, style: "cancel" },
    { text: okText, style: "destructive", onPress: onOk },
  ]);
}
