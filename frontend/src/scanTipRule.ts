// Aviso al entrar en la camara: una foto con una frase da mejores resultados que una foto sin contexto.
// Sale las primeras veces; deja de salir cuando la persona ya escribe una nota al escanear.
export const SCAN_TIP_KEY = "scan_tip_shown";
export const SCAN_TIP_MAX = 3;

export function shouldShowScanTip(shownCount: number): boolean {
  return !Number.isFinite(shownCount) || shownCount < SCAN_TIP_MAX;
}
