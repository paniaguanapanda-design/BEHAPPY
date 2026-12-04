// expo-camera on the web opens the camera without asking for a size, so phone browsers usually give 640x480 and
// the photo is taken from that small frame (soft, little detail for the AI). Once the camera is running, ask the
// same video track for Full HD and continuous focus. Does nothing outside the browser or if the browser refuses.

type Track = {
  applyConstraints: (c: object) => Promise<void>;
  getCapabilities?: () => { focusMode?: string[] };
  getSettings: () => { width?: number; height?: number };
};

export async function upgradeWebCamera(root?: { querySelectorAll: (s: string) => ArrayLike<unknown> }): Promise<{ width: number; height: number } | null> {
  const scope = root ?? (typeof document !== "undefined" ? document : null);
  if (!scope) return null;
  for (const v of Array.from(scope.querySelectorAll("video")) as { srcObject?: { getVideoTracks?: () => Track[] } | null }[]) {
    const track = v.srcObject?.getVideoTracks?.()[0];
    if (!track) continue;
    try {
      await track.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 } });
    } catch {
      // keep the current size
    }
    if (track.getCapabilities?.().focusMode?.includes("continuous")) {
      try {
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
      } catch {
        // keep the browser's focus
      }
    }
    const s = track.getSettings();
    return { width: s.width ?? 0, height: s.height ?? 0 };
  }
  return null;
}

type PhotoTrack = Track & { getCapabilities?: () => { focusMode?: string[]; pointsOfInterest?: unknown } };
type Capture = { takePhoto: (o?: { imageWidth?: number }) => Promise<Blob> };
type Deps = {
  root?: { querySelectorAll: (s: string) => ArrayLike<unknown> };
  ImageCaptureCtor?: new (track: unknown) => Capture;
  makeUrl?: (b: Blob) => string;
  measure?: (b: Blob) => Promise<{ width: number; height: number }>;
};

function firstTrack(root?: Deps["root"]): PhotoTrack | null {
  const scope = root ?? (typeof document !== "undefined" ? document : null);
  if (!scope) return null;
  for (const v of Array.from(scope.querySelectorAll("video")) as { srcObject?: { getVideoTracks?: () => PhotoTrack[] } | null }[]) {
    const track = v.srcObject?.getVideoTracks?.()[0];
    if (track) return track;
  }
  return null;
}

// The preview frame that expo-camera grabs on the web is whatever the video shows at that instant: often soft while the
// phone is still hunting for focus. ImageCapture.takePhoto() asks the camera for a real still (with its own autofocus and
// exposure), at full sensor resolution. Returns null when the browser has no ImageCapture or it fails, so the caller can
// fall back to the old way.
export async function takeWebPhoto(deps: Deps = {}): Promise<{ uri: string; width: number; height: number } | null> {
  try {
    const Ctor = deps.ImageCaptureCtor ?? (globalThis as { ImageCapture?: Deps["ImageCaptureCtor"] }).ImageCapture;
    const track = firstTrack(deps.root);
    if (!Ctor || !track) return null;
    const blob = await new Ctor(track).takePhoto();
    if (!blob || !blob.size) return null;
    const { width, height } = await (deps.measure ?? defaultMeasure)(blob);
    if (!width || !height) return null;
    return { uri: (deps.makeUrl ?? ((b: Blob) => URL.createObjectURL(b)))(blob), width, height };
  } catch {
    return null;
  }
}

async function defaultMeasure(blob: Blob): Promise<{ width: number; height: number }> {
  const bmp = await createImageBitmap(blob);
  const size = { width: bmp.width, height: bmp.height };
  bmp.close?.();
  return size;
}

// Tap to focus: x and y go from 0 to 1 over the preview. One focus pass at that point, then back to continuous.
export async function focusAtPoint(x: number, y: number, root?: Deps["root"]): Promise<boolean> {
  const track = firstTrack(root);
  const modes = track?.getCapabilities?.().focusMode;
  if (!track || !modes?.includes("single-shot")) return false;
  try {
    await track.applyConstraints({ advanced: [{ focusMode: "single-shot", pointsOfInterest: [{ x, y }] }] });
  } catch {
    return false;
  }
  setTimeout(() => {
    if (modes.includes("continuous")) track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
  }, 2500);
  return true;
}
