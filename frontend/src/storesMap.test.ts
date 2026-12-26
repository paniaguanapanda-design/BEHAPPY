import { describe, expect, it, jest } from "@jest/globals";
import { storesUrl } from "./storesMap";

jest.mock("react-native", () => ({ Linking: { openURL: jest.fn() } }));
const word = (url: string) => new URL(url).searchParams.get("query");

describe("tiendas en Google Maps", () => {
  it("usa el idioma del pais, no el de la app", () => {
    expect(word(storesUrl(undefined, "es", "Europe/Rome"))).toBe("ferramenta");
    expect(word(storesUrl("home", "it", "Europe/Madrid"))).toBe("ferretería");
    expect(word(storesUrl("home", "it", "Atlantic/Canary"))).toBe("ferretería");
  });
  it("cambia de tienda segun sea coche o jardin", () => {
    expect(word(storesUrl("vehicle", "it", "Europe/Rome"))).toBe("autoricambi");
    expect(word(storesUrl("garden", "es", "Europe/Madrid"))).toBe("vivero");
  });
  it("en otro pais usa el idioma de la app", () => {
    expect(word(storesUrl("other", "es", "America/Bogota"))).toBe("ferretería");
    expect(word(storesUrl("other", "en", undefined))).toBe("hardware store");
  });
});
