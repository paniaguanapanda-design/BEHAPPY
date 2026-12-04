import { describe, expect, it } from "@jest/globals";
import { focusAtPoint, takeWebPhoto, upgradeWebCamera } from "./cameraWeb";

function fakeTrack(focusModes?: string[], refuseSize = false) {
  const applied: object[] = [];
  let size = { width: 640, height: 480 };
  const track = {
    applied,
    applyConstraints: async (c: any) => {
      applied.push(c);
      if (c.width) {
        if (refuseSize) throw new Error("OverconstrainedError");
        size = { width: 1920, height: 1080 };
      }
    },
    getCapabilities: () => (focusModes ? { focusMode: focusModes } : {}),
    getSettings: () => size,
  };
  return track;
}
const page = (...tracks: ReturnType<typeof fakeTrack>[]) => ({
  querySelectorAll: () => tracks.map((t) => ({ srcObject: { getVideoTracks: () => [t] } })),
});

describe("upgradeWebCamera", () => {
  it("asks the camera for Full HD and continuous focus", async () => {
    const t = fakeTrack(["manual", "continuous"]);
    expect(await upgradeWebCamera(page(t))).toEqual({ width: 1920, height: 1080 });
    expect(t.applied).toEqual([
      { width: { ideal: 1920 }, height: { ideal: 1080 } },
      { advanced: [{ focusMode: "continuous" }] },
    ]);
  });

  it("does not ask for a focus mode the camera does not have", async () => {
    const t = fakeTrack(["manual"]);
    await upgradeWebCamera(page(t));
    expect(t.applied).toHaveLength(1);
  });

  it("keeps working when the browser refuses the size", async () => {
    const t = fakeTrack(["continuous"], true);
    expect(await upgradeWebCamera(page(t))).toEqual({ width: 640, height: 480 });
  });

  it("does nothing when there is no camera on the page", async () => {
    expect(await upgradeWebCamera({ querySelectorAll: () => [] })).toBeNull();
  });
});

describe("takeWebPhoto", () => {
  const blob = { size: 10 } as unknown as Blob;
  class Good { constructor(public t: unknown) {} async takePhoto() { return blob; } }
  const measure = async () => ({ width: 4000, height: 3000 });

  it("takes a real still with ImageCapture", async () => {
    const r = await takeWebPhoto({ root: page(fakeTrack()), ImageCaptureCtor: Good as any, makeUrl: () => "blob:x", measure });
    expect(r).toEqual({ uri: "blob:x", width: 4000, height: 3000 });
  });

  it("returns null so the caller falls back when ImageCapture is missing, fails or is empty", async () => {
    expect(await takeWebPhoto({ root: page(fakeTrack()), ImageCaptureCtor: undefined, measure })).toBeNull();
    class Bad { async takePhoto(): Promise<Blob> { throw new Error("nope"); } }
    expect(await takeWebPhoto({ root: page(fakeTrack()), ImageCaptureCtor: Bad as any, measure })).toBeNull();
    class Empty { async takePhoto() { return { size: 0 } as unknown as Blob; } }
    expect(await takeWebPhoto({ root: page(fakeTrack()), ImageCaptureCtor: Empty as any, measure })).toBeNull();
    expect(await takeWebPhoto({ root: { querySelectorAll: () => [] }, ImageCaptureCtor: Good as any, measure })).toBeNull();
  });
});

describe("focusAtPoint", () => {
  it("focuses once on the tapped point when the camera supports it", async () => {
    const t = fakeTrack(["single-shot", "continuous"]);
    expect(await focusAtPoint(0.5, 0.25, page(t))).toBe(true);
    expect(t.applied[0]).toEqual({ advanced: [{ focusMode: "single-shot", pointsOfInterest: [{ x: 0.5, y: 0.25 }] }] });
  });
  it("does nothing when single-shot focus is not available", async () => {
    const t = fakeTrack(["continuous"]);
    expect(await focusAtPoint(0.5, 0.5, page(t))).toBe(false);
    expect(t.applied).toHaveLength(0);
  });
});
