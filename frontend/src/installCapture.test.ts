import { describe, expect, it, jest } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

// El script que capta la instalacion (scripts/install-capture.js) se mete en el <head> al compilar. Se borro una vez
// sin querer y la tarjeta «Instalar» dejo de poder abrir el dialogo de Chrome: estos tests lo vigilan.
const ROOT = join(__dirname, "..");
const SCRIPT = readFileSync(join(ROOT, "scripts", "install-capture.js"), "utf8");

function fakeWindow() {
  const listeners: Record<string, ((e: any) => void)[]> = {};
  const win: any = {
    addEventListener: (type: string, fn: (e: any) => void) => (listeners[type] = [...(listeners[type] || []), fn]),
    dispatchEvent: (e: any) => {
      (listeners[e.type] || []).forEach((fn) => fn(e));
      return true;
    },
  };
  new Function("window", "Event", SCRIPT)(win, Event);
  return win;
}

describe("script que capta la instalacion", () => {
  it("guarda el anuncio del navegador y avisa a la tarjeta", () => {
    const win = fakeWindow();
    const changed = jest.fn();
    win.addEventListener("bip-change", changed);
    expect(win.__bip).toBeNull();
    const ev: any = Object.assign(new Event("beforeinstallprompt"), { preventDefault: jest.fn() });
    win.dispatchEvent(ev);
    expect(ev.preventDefault).toHaveBeenCalled(); // evita la mini-barra automatica de Chrome
    expect(win.__bip).toBe(ev);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("cuando el navegador confirma que se instalo, lo marca y avisa", () => {
    const win = fakeWindow();
    win.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { preventDefault: () => {} }));
    const changed = jest.fn();
    win.addEventListener("bip-change", changed);
    win.dispatchEvent(new Event("appinstalled"));
    expect(win.__bip).toBeNull();
    expect(win.__bipInstalled).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("el paso de compilacion sigue metiendo el script en el HTML", () => {
    const inject = readFileSync(join(ROOT, "scripts", "inject-head.mjs"), "utf8");
    expect(inject).toContain("install-capture.js");
    expect(inject).toMatch(/<script>\$\{INSTALL_CAPTURE\}<\/script>/);
  });
});
