// Resuelto = la persona contesto «si» a «¿Te ha servido?». Lo demas queda por resolver.
export const isFixed = (d: any) => d?.feedback?.helped === "yes";

// Etiqueta de la tarjeta: el oficio, o el ambito (vehiculo, jardin, otro) cuando la averia no es de casa.
export const diagTag = (d: any, t: (k: any) => string) =>
  d?.kind === "advice" ? t("advice_tag") : d?.category === "unknown" && d?.domain && d.domain !== "home" ? t(`dom_${d.domain}`) : t(`cat_${d?.category}`);
