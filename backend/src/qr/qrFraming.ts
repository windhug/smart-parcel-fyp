import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { detectQrInImage, tryDecodeImageBuffer, type QrPoint } from "./qrDecoder.js";

const require = createRequire(import.meta.url);
// The pinned ZXing build ships its QR finder separately from its public decoder.
const { DecodeHintType, HybridBinarizer, NotFoundException, RGBLuminanceSource } = require(
  "@zxing/library",
) as typeof import("@zxing/library/cjs/index.js");
const { default: FinderPatternFinder } = require(
  "@zxing/library/cjs/core/qrcode/detector/FinderPatternFinder.js",
) as typeof import("@zxing/library/cjs/core/qrcode/detector/FinderPatternFinder.js");
const finderHints = new Map([[DecodeHintType.TRY_HARDER, true]]);

export type QrFramingHint = "MOVE_CLOSER" | "MOVE_FARTHER" | "CENTER_QR" | "HOLD_STEADY" | "GOOD_POSITION";
type QrFraming = { hint: QrFramingHint | null; frameSpanPercent: number | null };
export type QrFrameInspection =
  | { status: "INVALID_IMAGE" }
  | ({ status: "SEARCHING" } & QrFraming)
  | ({ status: "QR_DETECTED"; qrKey: string } & QrFraming);

function assessFraming(points: QrPoint[], width: number, height: number, padding = 0) {
  const x = points.map(point => point.x);
  const y = points.map(point => point.y);
  const left = Math.min(...x) - padding;
  const right = Math.max(...x) + padding;
  const top = Math.min(...y) - padding;
  const bottom = Math.max(...y) + padding;
  const span = Math.max((right - left) / width, (bottom - top) / height);
  const centerX = (left + right) / (2 * width);
  const centerY = (top + bottom) / (2 * height);
  const margin = Math.min(left / width, top / height, (width - right) / width, (height - bottom) / height);

  // Use frame proportions since the physical size of the QR is unknown.
  let hint: QrFramingHint = "GOOD_POSITION";
  if (span >= 0.75) hint = "MOVE_FARTHER";
  else if (Math.abs(centerX - 0.5) > 0.2 || Math.abs(centerY - 0.5) > 0.2) hint = "CENTER_QR";
  else if (margin < 0.04) hint = "MOVE_FARTHER";
  else if (span < 0.2) hint = "MOVE_CLOSER";
  return { hint, frameSpanPercent: Math.min(100, Math.round(span * 100)) };
}

export function inspectQrFrame(buffer: Buffer): QrFrameInspection {
  const image = tryDecodeImageBuffer(buffer);
  if (!image) return { status: "INVALID_IMAGE" };

  const { data, width, height } = image;
  const decoded = detectQrInImage(image);
  if (decoded.success) {
    const content = decoded.binaryData?.length ? Buffer.from(decoded.binaryData) : decoded.rawPayload;
    const qrKey = createHash("sha256").update(content).digest("hex");
    if (!decoded.location) return { status: "QR_DETECTED", qrKey, hint: null, frameSpanPercent: null };
    const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } = decoded.location;
    const framing = assessFraming([topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner], width, height);
    return { status: "QR_DETECTED", qrKey, ...framing };
  }

  const luminance = new Uint8ClampedArray(width * height);
  for (let index = 0; index < luminance.length; index++) {
    const offset = index * 4;
    luminance[index] = (data[offset] + 2 * data[offset + 1] + data[offset + 2]) / 4;
  }

  const source = new RGBLuminanceSource(luminance, width, height);
  for (const polarity of [source, source.invert()]) {
    try {
      const matrix = new HybridBinarizer(polarity).getBlackMatrix();
      const finder = new FinderPatternFinder(matrix, { foundPossibleResultPoint() {} });
      const patterns = finder.find(finderHints);
      const topLeft = patterns.getTopLeft();
      const topRight = patterns.getTopRight();
      const bottomLeft = patterns.getBottomLeft();

      // Estimate the missing corner from the three finder centers. Each center is inset by 3.5 modules.
      const points = [topLeft, topRight, bottomLeft].map(point => ({ x: point.getX(), y: point.getY() }));
      points.push({ x: points[1].x + points[2].x - points[0].x, y: points[1].y + points[2].y - points[0].y });
      const padding = 3.5 * Math.max(
        topLeft.getEstimatedModuleSize(),
        topRight.getEstimatedModuleSize(),
        bottomLeft.getEstimatedModuleSize(),
      );
      const { hint, frameSpanPercent } = assessFraming(points, width, height, padding);
      return { status: "SEARCHING", hint: hint === "GOOD_POSITION" ? "HOLD_STEADY" : hint, frameSpanPercent };
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
  }

  return { status: "SEARCHING", hint: "CENTER_QR", frameSpanPercent: null };
}
