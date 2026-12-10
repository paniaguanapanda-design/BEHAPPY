import { describe, expect, it } from "@jest/globals";
import { SCAN_TIP_MAX, shouldShowScanTip } from "./scanTipRule";

describe("aviso de la camara (foto + una frase)", () => {
  it("sale las primeras veces", () => {
    expect(shouldShowScanTip(0)).toBe(true);
    expect(shouldShowScanTip(SCAN_TIP_MAX - 1)).toBe(true);
  });

  it("deja de salir al llegar al tope (también cuando la persona ya escribe notas)", () => {
    expect(shouldShowScanTip(SCAN_TIP_MAX)).toBe(false);
    expect(shouldShowScanTip(SCAN_TIP_MAX + 5)).toBe(false);
  });

  it("si el valor guardado no es un número, trata el aviso como no visto", () => {
    expect(shouldShowScanTip(Number("x"))).toBe(true);
  });
});
