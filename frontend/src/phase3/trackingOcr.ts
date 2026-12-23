import { createWorker, PSM } from "tesseract.js"
import workerPath from "tesseract.js/dist/worker.min.js?url"
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url"
import { requestApi } from "../phase2/apiRequest"
import { trackingCharacters, trackingNumbers } from "../../../backend/src/ocr/trackingText"

export type ImageArea = { x: number; y: number; width: number; height: number }
export type TrackingRead = { number: string } | { suggestions: string[] }
const wholeImage: ImageArea = { x: 0, y: 0, width: 1, height: 1 }
const photoCenter: ImageArea = { x: .08, y: .22, width: .84, height: .56 }

async function drawTrackingImage(image: Blob, area: ImageArea, maxWidth: number, maxHeight: number, border: number) {
  const url = URL.createObjectURL(image)
  const source = new Image()
  source.src = url
  try {
    await source.decode()
  } catch {
    throw new Error("This photo could not be opened. Take another photo or enter the number manually.")
  } finally {
    URL.revokeObjectURL(url)
  }

  const canvas = document.createElement("canvas")
  const sourceWidth = source.naturalWidth * area.width
  const sourceHeight = source.naturalHeight * area.height
  const scale = Math.min(2, maxWidth / sourceWidth, maxHeight / sourceHeight)
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))
  canvas.width = width + border * 2
  canvas.height = height + border * 2
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) throw new Error("The photo could not be prepared. Enter the number manually.")
  context.fillStyle = "#fff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, source.naturalWidth * area.x, source.naturalHeight * area.y,
    sourceWidth, sourceHeight, border, border, width, height)
  return { canvas, context, width, height }
}

export async function readTrackingNumberOnBox(
  image: Blob, area: ImageArea, signal: AbortSignal, onCrop: (crop: string) => void,
): Promise<TrackingRead> {
  const { canvas } = await drawTrackingImage(image, area, 900, 350, 0)
  signal.throwIfAborted()
  let crop = canvas.toDataURL("image/jpeg", .88).split(",")[1]
  if (crop.length > 180_000) crop = canvas.toDataURL("image/jpeg", .65).split(",")[1]
  onCrop(crop)
  return requestApi<TrackingRead>("/courier/read-tracking-photo", {
    method: "POST", signal, body: JSON.stringify({ crop }),
  })
}

async function prepareImage(image: Blob, area = wholeImage, isolateBlue = false) {
  const border = 20
  const { canvas, context, width, height } = await drawTrackingImage(image, area, 1600, 1600, border)
  const pixels = context.getImageData(border, border, width, height)
  if (isolateBlue) {
    let bluePixels = 0
    for (let offset = 0; offset < pixels.data.length; offset += 4) {
      const red = pixels.data[offset]
      const green = pixels.data[offset + 1]
      const blue = pixels.data[offset + 2]
      const chroma = Math.min(blue - red, 2 * (blue - green))
      if (chroma > 12) bluePixels++
      const gray = 255 - Math.max(0, Math.min(255, (chroma - 7) * 10))
      pixels.data[offset] = pixels.data[offset + 1] = pixels.data[offset + 2] = gray
    }
    if (bluePixels < width * height * .002) return null
    context.putImageData(pixels, border, border)
    return canvas
  }
  const histogram = new Uint32Array(256)
  for (let offset = 0; offset < pixels.data.length; offset += 4) {
    const gray = Math.round(.299 * pixels.data[offset] + .587 * pixels.data[offset + 1] + .114 * pixels.data[offset + 2])
    pixels.data[offset] = gray
    histogram[gray]++
  }
  function shadeAt(fraction: number) {
    let count = width * height * fraction
    return histogram.findIndex(frequency => (count -= frequency) <= 0)
  }
  const black = shadeAt(.001)
  const white = shadeAt(.999)
  // A dark phone screen should reach the recognizer as dark text on a light background.
  const middle = shadeAt(.5)
  const inverted = middle < 110 && middle - black < white - middle
  const range = Math.max(30, white - black)
  for (let offset = 0; offset < pixels.data.length; offset += 4) {
    const normalized = Math.max(0, Math.min(255, (pixels.data[offset] - black) * 255 / range))
    const gray = inverted ? 255 - normalized : normalized
    pixels.data[offset] = pixels.data[offset + 1] = pixels.data[offset + 2] = gray
  }
  context.putImageData(pixels, border, border)
  return canvas
}

export async function readTrackingNumber(
  images: Blob[], kind: "camera" | "photo", signal: AbortSignal, onProgress: (message: string) => void,
  area?: ImageArea,
): Promise<TrackingRead> {
  signal.throwIfAborted()
  const prepared = await Promise.all(images.map(image => prepareImage(image, area)))
  signal.throwIfAborted()
  onProgress("Loading text recognition…")
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined
  let finished = false
  let fail: (reason?: unknown) => void = () => {}
  const interruption = new Promise<never>((_, reject) => { fail = reject })
  const abort = () => fail(signal.reason)
  const unavailable = "Text recognition could not finish. Try again or enter the number manually."
  const timeout = window.setTimeout(() => fail(new Error(unavailable)), 45_000)
  signal.addEventListener("abort", abort, { once: true })
  const start = createWorker("eng", 1, {
    workerPath, corePath, langPath: import.meta.env.BASE_URL + "assets/tracking-ocr-v6/",
    workerBlobURL: false, cacheMethod: "none",
    errorHandler: () => fail(new Error(unavailable)),
  }).then(async created => {
    if (finished) {
      await created.terminate()
      throw new Error(unavailable)
    }
    return created
  })
  try {
    worker = await Promise.race([start, interruption])
    onProgress("Reading the number…")
    await Promise.race([worker.setParameters({
      tessedit_char_whitelist: trackingCharacters,
    }), interruption])
    const modes = area ? [PSM.SINGLE_LINE, PSM.SINGLE_WORD, PSM.SPARSE_TEXT, PSM.SINGLE_LINE]
      : kind === "camera" ? [PSM.SINGLE_LINE, PSM.SPARSE_TEXT, PSM.SINGLE_WORD] : [PSM.SPARSE_TEXT, PSM.SPARSE_TEXT]
    const uncertain = new Map<string, number>()
    for (const [index, mode] of modes.entries()) {
      await Promise.race([worker.setParameters({ tessedit_pageseg_mode: mode }), interruption])
      // Retry photos inside the screen edges, where a bezel or surrounding text may hide the number.
      const frames = area && index === 3 ? [await prepareImage(images[0], area, true)]
        : kind === "photo" && !area && index === 1 ? [await prepareImage(images[0], photoCenter)] : prepared
      const candidates = new Set<string>()
      for (const frame of frames) {
        if (!frame) continue
        const { data: result } = await Promise.race([worker.recognize(frame, {}, { text: true, blocks: true }), interruption])
        for (const [number, confidence] of trackingNumbers(result, frame)) {
          if (confidence >= 45) candidates.add(number)
          if (confidence >= 15) uncertain.set(number, Math.max(uncertain.get(number) ?? 0, confidence))
        }
      }
      if (candidates.size > 1) {
        return { suggestions: [...candidates].slice(0, 3) }
      }
      if (candidates.size === 1) return { number: [...candidates][0] }
    }
    if (uncertain.size) {
      return { suggestions: [...uncertain.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([number]) => number) }
    }
    throw new Error("No clear tracking number found. Fit all digits in the guide, reduce glare, or type the number in.")
  } finally {
    finished = true
    window.clearTimeout(timeout)
    signal.removeEventListener("abort", abort)
    await worker?.terminate()
  }
}
