import React from "react";
import { View } from "react-native";

// Anillo de progreso sin SVG: dos mitades recortadas que giran. p va de 0 a 1.
export function Ring({ p, size = 64, stroke = 8, color, track, children }: { p: number; size?: number; stroke?: number; color: string; track: string; children?: React.ReactNode }) {
  const v = Math.max(0, Math.min(1, p || 0));
  const right = Math.min(v, 0.5) * 360; // grados pintados en la mitad derecha (0..180)
  const left = Math.max(0, v - 0.5) * 360; // grados pintados en la mitad izquierda (0..180)
  const half = (deg: number, offset: number) => (
    <View
      style={{
        position: "absolute",
        left: offset,
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: stroke,
        borderColor: "transparent",
        borderTopColor: color,
        borderRightColor: color,
        transform: [{ rotate: `${deg + 45}deg` }],
      }}
    />
  );
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ position: "absolute", width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: track }} />
      {v > 0 ? (
        <View style={{ position: "absolute", left: size / 2, top: 0, width: size / 2, height: size, overflow: "hidden" }}>{half(right - 180, -size / 2)}</View>
      ) : null}
      {left > 0 ? <View style={{ position: "absolute", left: 0, top: 0, width: size / 2, height: size, overflow: "hidden" }}>{half(left, 0)}</View> : null}
      {children}
    </View>
  );
}
