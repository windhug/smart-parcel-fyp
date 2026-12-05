import jsQR from "jsqr";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";

export type ImageFormat = "JPEG" | "PNG";

export type JsQrOptions = {
  inversionAttempts?: "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst";
};

export type JsQrCode = {
  data: string;
  binaryData?: number[];
  location?: {
    topLeftCorner: QrPoint;
    topRightCorner: QrPoint;
    bottomLeftCorner: QrPoint;
    bottomRightCorner: QrPoint;
  };
};

export type QrPoint = { x: number; y: number };

export type JsQrFunction = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  providedOptions?: JsQrOptions,
) => JsQrCode | null;

type QrImageDetection = {
  success: true;
  rawPayload: string;
  format: ImageFormat;
  width: number;
  height: number;
};

export type QrDecodeSuccess = QrImageDetection & { trackingNumber: string };

export type QrDecodeFailure = {
  success: false;
  error:
    | "EMPTY_PAYLOAD"
    | "INVALID_IMAGE_FORMAT"
    | "QR_NOT_DETECTED"
    | "INVALID_QR_PAYLOAD";
  message: string;
};

export type QrDecodeResult = QrDecodeSuccess | QrDecodeFailure;

function resolveJsQrFunction(): JsQrFunction {
  if (typeof jsQR === "function") {
    return jsQR as unknown as JsQrFunction;
  }
  const candidate = (jsQR as unknown as { default?: unknown }).default;
  if (typeof candidate === "function") {
    return candidate as JsQrFunction;
  }
  throw new Error("Unable to resolve jsQR decoding function.");
}

/**
 * Extracts a candidate parcel tracking number from the raw QR code string.
 * Supports:
 * - Plain tracking string (e.g. "TRACK-12345")
 * - JSON payload (e.g. {"trackingNumber": "TRACK-12345"} or {"tracking": "TRACK-12345"})
 * - URL (e.g. "https://domain.com/track?trackingNumber=TRACK-12345" or "/courier/TRACK-12345")
 */
export function extractTrackingNumberFromQrPayload(rawPayload: string): string | null {
  const trimmed = rawPayload.trim();
  if (!trimmed) {
    return null;
  }

  // 1. JSON payload check
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const candidate =
          record.trackingNumber ??
          record.tracking ??
          record.tracking_number ??
          record.parcelId ??
          record.code ??
          record.id;
        if (typeof candidate === "string" && candidate.trim()) {
          const resolved = candidate.trim();
          if (resolved.length <= 128) return resolved;
        }
      }
    } catch {
      // Continue to subsequent checks if not valid JSON
    }
  }

  // 2. URL check
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const url = new URL(trimmed);
      const queryParam =
        url.searchParams.get("trackingNumber") ??
        url.searchParams.get("tracking") ??
        url.searchParams.get("track") ??
        url.searchParams.get("code") ??
        url.searchParams.get("id");
      if (queryParam && queryParam.trim()) {
        const resolved = queryParam.trim();
        if (resolved.length <= 128) return resolved;
      }
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments.length > 0) {
        const lastSegment = segments[segments.length - 1];
        if (lastSegment && lastSegment.trim()) {
          const resolved = decodeURIComponent(lastSegment.trim());
          if (resolved.length <= 128) return resolved;
        }
      }
    } catch {
      // Continue
    }
  }

  // 3. Raw tracking string
  if (trimmed.length <= 128) {
    return trimmed;
  }

  return null;
}

type DecodedImageData = {
  data: Uint8Array | Buffer;
  width: number;
  height: number;
  format: ImageFormat;
};

export function tryDecodeImageBuffer(buffer: Buffer): DecodedImageData | null {
  // Check magic bytes for JPEG: FF D8 FF
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  // Check magic bytes for PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;

  if (isJpeg) {
    try {
      const decoded = jpeg.decode(buffer, { useTArray: true });
      if (decoded.width > 0 && decoded.height > 0 && decoded.data) {
        return { data: decoded.data, width: decoded.width, height: decoded.height, format: "JPEG" };
      }
    } catch {
      // Will fallback below if necessary
    }
  }

  if (isPng) {
    try {
      const decoded = PNG.sync.read(buffer);
      if (decoded.width > 0 && decoded.height > 0 && decoded.data) {
        return { data: decoded.data, width: decoded.width, height: decoded.height, format: "PNG" };
      }
    } catch {
      // Fallback
    }
  }

  // If magic bytes were absent or first attempt failed, try both as fallbacks
  if (!isJpeg) {
    try {
      const decoded = jpeg.decode(buffer, { useTArray: true });
      if (decoded.width > 0 && decoded.height > 0 && decoded.data) {
        return { data: decoded.data, width: decoded.width, height: decoded.height, format: "JPEG" };
      }
    } catch {
      // Fall through
    }
  }

  if (!isPng) {
    try {
      const decoded = PNG.sync.read(buffer);
      if (decoded.width > 0 && decoded.height > 0 && decoded.data) {
        return { data: decoded.data, width: decoded.width, height: decoded.height, format: "PNG" };
      }
    } catch {
      // Fall through
    }
  }

  return null;
}

/**
 * Normalizes contrast on an RGBA pixel array as a fallback for low-contrast images.
 */
function enhanceContrastRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(data.length);
  output.set(data);

  let minLuma = 255;
  let maxLuma = 0;
  const totalPixels = width * height;

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * 4;
    const r = output[offset];
    const g = output[offset + 1];
    const b = output[offset + 2];
    const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    if (luma < minLuma) minLuma = luma;
    if (luma > maxLuma) maxLuma = luma;
  }

  const range = maxLuma - minLuma;
  // If contrast is already wide, no enhancement needed
  if (range >= 160 || range <= 10) {
    return output;
  }

  const factor = 255 / range;
  for (let i = 0; i < totalPixels; i++) {
    const offset = i * 4;
    output[offset] = Math.min(255, Math.max(0, Math.round((output[offset] - minLuma) * factor)));
    output[offset + 1] = Math.min(255, Math.max(0, Math.round((output[offset + 1] - minLuma) * factor)));
    output[offset + 2] = Math.min(255, Math.max(0, Math.round((output[offset + 2] - minLuma) * factor)));
  }

  return output;
}

/**
 * Reads the QR symbol from a JPEG or PNG without interpreting its contents.
 */
export function detectQrFromImageBuffer(
  buffer: Buffer | null | undefined,
): QrImageDetection | QrDecodeFailure {
  if (!buffer || buffer.length === 0) {
    return {
      success: false,
      error: "EMPTY_PAYLOAD",
      message: "No image payload provided.",
    };
  }

  const decodedImage = tryDecodeImageBuffer(buffer);
  if (!decodedImage) {
    return {
      success: false,
      error: "INVALID_IMAGE_FORMAT",
      message: "Unsupported or unparseable image format. Provide a valid JPEG or PNG image.",
    };
  }

  const detection = detectQrInImage(decodedImage);
  if (!detection.success) return detection;
  const { success, rawPayload, format, width, height } = detection;
  return { success, rawPayload, format, width, height };
}

export function detectQrInImage(
  decodedImage: DecodedImageData,
): (QrImageDetection & Pick<JsQrCode, "location" | "binaryData">) | QrDecodeFailure {
  const { data, width, height, format } = decodedImage;
  const jsQrFn = resolveJsQrFunction();

  const clamped = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);

  // First pass: standard and inverted detection
  let qrCode = jsQrFn(clamped, width, height, { inversionAttempts: "attemptBoth" });

  // Second pass: if not found, try contrast enhancement
  if (!qrCode) {
    const enhanced = enhanceContrastRgba(clamped, width, height);
    qrCode = jsQrFn(enhanced, width, height, { inversionAttempts: "attemptBoth" });
  }

  if (!qrCode) {
    return {
      success: false,
      error: "QR_NOT_DETECTED",
      message: "No readable QR code was detected in the provided image.",
    };
  }

  return {
    success: true, rawPayload: qrCode.data, format, width, height,
    location: qrCode.location, binaryData: qrCode.binaryData,
  };
}

export function decodeQrFromImageBuffer(buffer: Buffer | null | undefined): QrDecodeResult {
  const detection = detectQrFromImageBuffer(buffer);
  if (!detection.success) return detection;
  if (!detection.rawPayload) {
    return {
      success: false,
      error: "QR_NOT_DETECTED",
      message: "No readable QR code was detected in the provided image.",
    };
  }

  const trackingNumber = extractTrackingNumberFromQrPayload(detection.rawPayload);
  if (!trackingNumber) {
    return {
      success: false,
      error: "INVALID_QR_PAYLOAD",
      message: "QR code payload does not contain a valid parcel identifier.",
    };
  }

  return { ...detection, trackingNumber };
}
