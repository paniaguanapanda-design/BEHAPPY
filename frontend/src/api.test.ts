import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { REQUEST_TIMEOUT_MS, api } from "./api";

jest.mock("@/src/utils/upload", () => ({ uploadForm: jest.fn() }));
jest.mock("@/src/compressImage", () => ({ shrinkForUpload: jest.fn() }));

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as any;
let fetchMock: jest.Mock<any>;

beforeEach(() => {
  fetchMock = jest.fn();
  (global as any).fetch = fetchMock;
});
afterEach(() => {
  jest.useRealTimers();
});

describe("api: servidor dormido y mala conexion", () => {
  it("devuelve la respuesta cuando todo va bien", async () => {
    fetchMock.mockResolvedValueOnce(ok({ a: 1 }));
    await expect(api("/x")).resolves.toEqual({ a: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reintenta una vez las lecturas si la red falla", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(ok({ a: 2 }));
    await expect(api("/x")).resolves.toEqual({ a: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reintenta las lecturas cuando el servidor despierta (503)", async () => {
    fetchMock.mockResolvedValueOnce(ok({}, 503)).mockResolvedValueOnce(ok({ a: 3 }));
    await expect(api("/x")).resolves.toEqual({ a: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("si el reintento tambien falla, avisa con un codigo traducible", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(api("/x")).rejects.toThrow("network_error");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("NO reintenta las escrituras: podrian duplicarse", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(api("/x", { body: { a: 1 } })).rejects.toThrow("network_error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("no reintenta los errores normales del servidor (400)", async () => {
    fetchMock.mockResolvedValueOnce(ok({ detail: "mal" }, 400));
    await expect(api("/x")).rejects.toThrow("mal");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("corta una peticion que no responde y lo dice con network_timeout", async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: any, init: any) =>
        new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("abort"), { name: "AbortError" })))),
    );
    const p = api("/x", { body: { a: 1 } });
    const done = expect(p).rejects.toThrow("network_timeout");
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    await done;
  });
});
