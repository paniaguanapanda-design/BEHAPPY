import { describe, expect, it } from "@jest/globals";
import { facebookUrl, shareText, shareUrl, whatsappUrl } from "./shareDiagnosis";

describe("shareUrl", () => {
  it("localiza por pais y lleva utm_source=share", () => {
    expect(shareUrl("it")).toContain("https://be-happyapp.com/?utm_source=share");
    expect(shareUrl("es")).toContain("https://be-happyapp.com/es?utm_source=share");
    expect(shareUrl("fr")).toContain("https://be-happyapp.com/fr?utm_source=share");
    expect(shareUrl("pt")).toContain("https://be-happyapp.com/pt?utm_source=share");
  });
  it("idioma desconocido cae a la raiz", () => {
    expect(shareUrl("de")).toContain("https://be-happyapp.com/?utm_source=share");
  });
});

describe("shareText", () => {
  it("rellena titulo, veredicto y enlace sin dejar huecos", () => {
    const out = shareText("«{title}» — {verdict} {url}", "Grifo que gotea", "Se puede reparar", "es");
    expect(out).toContain("Grifo que gotea");
    expect(out).toContain("Se puede reparar");
    expect(out).toContain("utm_source=share");
    expect(out).not.toContain("{");
  });
  it("incluye si le sirvio o lo reparo", () => {
    const out = shareText("«{title}» — {verdict}. {outcome}. {url}", "Grifo", "Reparable", "es", "Lo reparé");
    expect(out).toContain("Lo reparé");
    expect(out).not.toContain("{");
  });
});

describe("enlaces de red", () => {
  it("WhatsApp codifica el texto", () => {
    expect(whatsappUrl("a b&c")).toBe("https://wa.me/?text=a%20b%26c");
  });
  it("Facebook comparte el enlace localizado", () => {
    expect(facebookUrl("fr")).toContain(encodeURIComponent("https://be-happyapp.com/fr?utm_source=share"));
  });
});
