import { Router } from "express";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { sendApiError } from "../http/errors.js";
import { trackingCharacters, trackingNumbers } from "../ocr/trackingText.js";

type OcrWorker = {
  setParameters(parameters: Record<string, string>): Promise<unknown>;
  recognize(image: Buffer, options: object, output: { text: true; blocks: true }):
    Promise<{ data: Parameters<typeof trackingNumbers>[0] }>;
  terminate(): Promise<unknown>;
};

function preparedJpeg(data: string) {
  if (data.length > 180_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return undefined;
  const bytes = Buffer.from(data, "base64");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  try {
    const source = jpeg.decode(bytes, { maxResolutionInMP: 1, maxMemoryUsageInMB: 16 });
    if (source.width > 1000 || source.height > 420) return undefined;
    return source;
  } catch {
    return undefined;
  }
}

type TrackingImage = NonNullable<ReturnType<typeof preparedJpeg>>;

function luminance(image: TrackingImage, x: number, y: number) {
  const i = (y * image.width + x) * 4;
  return Math.round(.299 * image.data[i] + .587 * image.data[i + 1] + .114 * image.data[i + 2]);
}

function trackingCrop(image: TrackingImage, removeEdges: boolean) {
  let left = 0;
  let right = image.width;
  if (removeEdges) {
    const center = Math.floor(image.width / 2);
    let lightRows = 0;
    for (let y = 0; y < image.height; y++) if (luminance(image, center, y) > 145) lightRows++;
    if (lightRows >= image.height * .7) {
      function darkEdge(start: number, step: number) {
        const limit = Math.floor(image.width * .2);
        for (let offset = 0; offset <= limit; offset++) {
          let dark = 0;
          for (let y = 0; y < image.height; y++) {
            if (luminance(image, start + offset * step, y) < 100) dark++;
          }
          if (dark < image.height * .82) return offset >= 3 ? offset : 0;
        }
        return 0;
      }
      left = darkEdge(0, 1);
      right -= darkEdge(image.width - 1, -1);
    }
  }
  const margin = 20;
  const output = new PNG({ width: right - left + margin * 2, height: image.height + margin * 2 });
  output.data.fill(255);
  if (!removeEdges) {
    for (let y = 0; y < image.height; y++) {
      const start = y * image.width * 4;
      image.data.copy(output.data, ((y + margin) * output.width + margin) * 4, start, start + image.width * 4);
    }
  } else {
    const histogram = new Uint32Array(256);
    for (let y = 0; y < image.height; y++) {
      for (let x = left; x < right; x++) histogram[luminance(image, x, y)]++;
    }
    let mid = (right - left) * image.height / 2;
    const background = histogram.findIndex(count => (mid -= count) <= 0);
    for (let y = 0; y < image.height; y++) {
      for (let x = left; x < right; x++) {
        const offset = ((y + margin) * output.width + x - left + margin) * 4;
        const value = luminance(image, x, y) < background - 17 ? 0 : 255;
        output.data.fill(value, offset, offset + 3);
      }
    }
  }
  return { input: PNG.sync.write(output), frame: { width: output.width, height: output.height } };
}

export function createTrackingPhotoRouter(webRoot: string) {
  const router = Router();
  const requireUi = createRequire(resolve(webRoot, "../package.json"));
  let busy = false;
  let windowStarted = 0;
  let attempts = 0;

  router.post("/read-tracking-photo", async (request, response) => {
    const base64 = request.body?.crop;
    const now = Date.now();
    if (now - windowStarted >= 60_000) { windowStarted = now; attempts = 0; }
    if (busy || attempts >= 12) {
      sendApiError(response, 429, "TRACKING_READER_BUSY", "The connected PC is busy. Wait a moment and try again.");
      return;
    }
    if (typeof base64 !== "string" || base64.length > 180_000) {
      sendApiError(response, 400, "INVALID_TRACKING_PHOTO", "Choose a photo and select the tracking number.");
      return;
    }
    attempts++;
    const image = preparedJpeg(base64);
    if (!image) {
      sendApiError(response, 400, "INVALID_TRACKING_PHOTO", "The selected photo area could not be opened.");
      return;
    }
    busy = true;
    let worker: OcrWorker | undefined;
    let finished = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const { createWorker } = requireUi("tesseract.js") as {
        createWorker: (language: string, engine: number, options: Record<string, unknown>) => Promise<OcrWorker>;
      };
      const langPath = dirname(requireUi.resolve("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"));
      const deadline = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("The box computer reader timed out.")), 9_000);
      });
      const start = createWorker("eng", 1, { langPath, cacheMethod: "none", errorHandler: () => {} }).then(async created => {
        if (finished) {
          await created.terminate();
          throw new Error("The box computer reader timed out.");
        }
        return created;
      });
      worker = await Promise.race([start, deadline]);
      const uncertain = new Map<string, number>();
      for (const removeEdges of [false, true]) {
        const { input, frame } = trackingCrop(image, removeEdges);
        for (const mode of removeEdges ? ["7", "11"] : ["7", "8", "11"]) {
          await Promise.race([worker.setParameters({
            tessedit_pageseg_mode: mode,
            tessedit_char_whitelist: trackingCharacters,
          }), deadline]);
          const { data } = await Promise.race([worker.recognize(input, {}, { text: true, blocks: true }), deadline]);
          const candidates = [];
          for (const [number, confidence] of trackingNumbers(data, frame)) {
            if (confidence >= 45) candidates.push(number);
            if (confidence >= 15) uncertain.set(number, Math.max(uncertain.get(number) ?? 0, confidence));
          }
          if (candidates.length) {
            response.set("Cache-Control", "no-store").json(candidates.length === 1
              ? { number: candidates[0] } : { suggestions: candidates.slice(0, 3) });
            return;
          }
        }
      }
      if (uncertain.size) {
        response.set("Cache-Control", "no-store").json({
          suggestions: [...uncertain.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([number]) => number),
        });
        return;
      }
      sendApiError(response, 422, "NO_TRACKING_NUMBER", "The PC received the image but could not read the number. You can enter it by hand.");
    } catch {
      sendApiError(response, 503, "TRACKING_READER_UNAVAILABLE", "The connected PC could not finish reading the photo.");
    } finally {
      finished = true;
      clearTimeout(timeout);
      try { await worker?.terminate(); } finally { busy = false; }
    }
  });
  return router;
}
