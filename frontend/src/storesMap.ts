// Tiendas cercanas: se abre Google Maps, que tiene todas (la lista propia esta vacia: no hay ninguna inscrita).
// La palabra va en el idioma del PAIS, no en el de la app: «ferreteria» buscada desde Italia enseña tiendas de España.
// Maps centra la busqueda en la zona del telefono, asi que no hace falta pedir la ubicacion.
import { Linking } from "react-native";
import type { Lang } from "@/src/i18n";

type Kind = "hardware" | "car" | "garden";
const WORDS: Record<Lang, Record<Kind, string>> = {
  it: { hardware: "ferramenta", car: "autoricambi", garden: "garden center" },
  es: { hardware: "ferretería", car: "recambios de coche", garden: "vivero" },
  fr: { hardware: "quincaillerie", car: "pièces auto", garden: "jardinerie" },
  pt: { hardware: "loja de ferragens", car: "peças auto", garden: "centro de jardinagem" },
  en: { hardware: "hardware store", car: "auto parts store", garden: "garden centre" },
};
const ZONES: [RegExp, Lang][] = [
  [/^Europe\/(Rome|Vatican|San_Marino)$/, "it"],
  [/^(Europe\/Madrid|Africa\/Ceuta|Atlantic\/Canary)$/, "es"],
  [/^Europe\/(Paris|Monaco)$/, "fr"],
  [/^(Europe\/Lisbon|Atlantic\/(Madeira|Azores))$/, "pt"],
];

export function storesUrl(domain: string | undefined, lang: Lang, timeZone: string | undefined): string {
  const country = ZONES.find(([re]) => re.test(timeZone ?? ""))?.[1] ?? lang;
  const kind: Kind = domain === "vehicle" ? "car" : domain === "garden" ? "garden" : "hardware";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(WORDS[country][kind])}`;
}

export function openStoresMap(domain: string | undefined, lang: Lang) {
  let zone: string | undefined;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    // sin zona horaria: se usa el idioma de la app
  }
  void Linking.openURL(storesUrl(domain, lang, zone));
}
