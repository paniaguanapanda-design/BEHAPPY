import { describe, expect, it, jest } from "@jest/globals";
import { contextNote } from "./ContextSheet";

jest.mock("@/src/analytics", () => ({ track: () => {} }));
jest.mock("expo-image", () => ({ Image: () => null }));

describe("contextNote", () => {
  it("joins the tapped answers and the text into one note", () => {
    expect(contextNote(["No funciona", "Hace ruido"], "  lavadora ")).toBe("No funciona, Hace ruido. lavadora");
    expect(contextNote([], "caldera")).toBe("caldera");
    expect(contextNote(["Gotea o pierde agua"], " ")).toBe("Gotea o pierde agua");
    expect(contextNote([], "")).toBe("");
  });
});
