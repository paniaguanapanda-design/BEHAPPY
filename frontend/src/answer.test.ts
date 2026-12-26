import { describe, expect, it, jest } from "@jest/globals";
import { eur, lightOf, stepsOf } from "./answer";

jest.mock("@/src/auth", () => ({ useAuth: () => ({ user: null }) }));
jest.mock("expo-router", () => ({ useRouter: () => ({}) }));

describe("semaforo", () => {
  it("lo que no se reconoce es peligroso", () => {
    expect(["easy", "medium", "hard", "expert", "", undefined].map(lightOf)).toEqual(["go", "care", "care", "stop", "stop", "stop"]);
  });
  it("lo peligroso nunca enseña pasos", () => {
    const steps = [{ title: "a", detail: "b" }];
    expect(stepsOf({ difficulty: "expert", steps })).toEqual([]);
    expect(stepsOf({ difficulty: "easy", steps })).toEqual(steps);
    expect(stepsOf(undefined)).toEqual([]);
  });
  it("precios como se escriben en cada idioma", () => {
    expect(eur(5.5, "es")).toBe("5,50 €");
    expect(eur(6, "it")).toBe("6 €");
    expect(eur(5.5, "en")).toBe("€5.50");
  });
});
