import { beforeEach, describe, expect, it, jest } from "@jest/globals";

let mockToken: string | null = null;
let mockNoTrack = false;
jest.mock("@/src/api", () => ({ API: "/api", getToken: () => mockToken }));
jest.mock("@/src/analytics", () => ({ isNoTrack: () => mockNoTrack }));

let calls: { url: string; init: any }[] = [];
let camino: typeof import("./camino");
const sent = () => calls.map((c) => JSON.parse(c.init.body).step);

beforeEach(() => {
  mockToken = null;
  mockNoTrack = false;
  calls = [];
  (global as any).fetch = jest.fn(async (url: any, init: any) => { calls.push({ url, init }); });
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  camino = require("./camino");
});

describe("camino sin cuenta", () => {
  it("cuenta cada paso una sola vez", () => {
    camino.anonStep("front");
    camino.anonStep("front");
    camino.anonStep("ask");
    expect(sent()).toEqual(["front", "ask"]);
  });
  it("no manda nada que identifique a la persona", () => {
    camino.anonStep("front");
    expect(Object.keys(calls[0].init.headers).sort()).toEqual(["Content-Type", "X-BeHappy-Client"]);
    expect(calls[0].init.body).toBe('{"step":"front"}');
  });
  it("con la sesion abierta no cuenta el camino", () => {
    mockToken = "x";
    camino.anonStep("front");
    camino.countStep("account");
    expect(sent()).toEqual(["account"]);
  });
  it("una respuesta vieja no cuenta; la de esta visita si", () => {
    camino.anonStep("answer");
    camino.anonStep("sent");
    camino.anonStep("answer");
    expect(sent()).toEqual(["sent", "answer"]);
  });
  it("respeta los navegadores del equipo (?no_track=1)", () => {
    mockNoTrack = true;
    camino.anonStep("front");
    expect(calls).toHaveLength(0);
  });
});
