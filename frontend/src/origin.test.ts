import { describe, expect, it } from "@jest/globals";
import { originFromSearch, packOrigin, withOrigin } from "./origin";

const fb = { source: "facebook", medium: "post", campaign: "panel-es", content: "grifo" };

describe("origen de la persona", () => {
  it("lee los utm del enlace", () => {
    expect(originFromSearch("?utm_source=Facebook&utm_medium=post&utm_campaign=panel-es&utm_content=grifo")).toEqual(fb);
  });

  it("sin red valida no hay origen", () => {
    expect(originFromSearch("")).toBeNull();
    expect(originFromSearch("?utm_campaign=panel-es")).toBeNull();
    expect(originFromSearch("?utm_source=<script>")).toBeNull();
  });

  it("el origen que trae la web manda sobre el utm del boton pulsado", () => {
    expect(originFromSearch(`?utm_source=guia&bh_o=${packOrigin(fb)}`)).toEqual(fb);
  });

  it("no se pierde al abrir la misma pagina en otro navegador", () => {
    const url = withOrigin("https://app.be-happyapp.com/login?x=1", { source: "tiktok", campaign: "perfil" });
    expect(new URL(url).searchParams.get("x")).toBe("1");
    expect(originFromSearch(new URL(url).search)).toEqual({ source: "tiktok", campaign: "perfil" });
    expect(withOrigin("https://app.be-happyapp.com/login", null)).toBe("https://app.be-happyapp.com/login");
  });
});
