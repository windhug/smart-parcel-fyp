import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import QRCode from "qrcode";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { decodeQrFromImageBuffer, detectQrFromImageBuffer, extractTrackingNumberFromQrPayload } from "./qrDecoder.js";

const FIXTURES_DIR = path.resolve(import.meta.dirname, "../../test-fixtures");

function ensureFixturesDir() {
  if (!fs.existsSync(FIXTURES_DIR)) {
    fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  }
}

async function createJpegFromPngBuffer(pngBuffer: Buffer, quality = 85): Promise<Buffer> {
  const png = PNG.sync.read(pngBuffer);
  const jpegImage = jpeg.encode({ data: png.data, width: png.width, height: png.height }, quality);
  return jpegImage.data;
}

test("extractTrackingNumberFromQrPayload parses plain strings, JSON payloads, and URLs", () => {
  assert.equal(extractTrackingNumberFromQrPayload("TRACK-12345"), "TRACK-12345");
  assert.equal(extractTrackingNumberFromQrPayload("  TRACK-SPACED  "), "TRACK-SPACED");
  assert.equal(extractTrackingNumberFromQrPayload('{"trackingNumber":"PKG-JSON-1"}'), "PKG-JSON-1");
  assert.equal(extractTrackingNumberFromQrPayload('{"tracking":"PKG-JSON-2"}'), "PKG-JSON-2");
  assert.equal(extractTrackingNumberFromQrPayload('{"tracking_number":"PKG-JSON-3"}'), "PKG-JSON-3");
  assert.equal(extractTrackingNumberFromQrPayload('{"parcelId":"PKG-JSON-4"}'), "PKG-JSON-4");
  assert.equal(extractTrackingNumberFromQrPayload('{"code":"PKG-JSON-5"}'), "PKG-JSON-5");
  assert.equal(extractTrackingNumberFromQrPayload('{"id":"PKG-JSON-6"}'), "PKG-JSON-6");
  assert.equal(extractTrackingNumberFromQrPayload("https://smartbox.local/track?trackingNumber=PKG-URL-1"), "PKG-URL-1");
  assert.equal(extractTrackingNumberFromQrPayload("http://example.com/courier?tracking=PKG-URL-2"), "PKG-URL-2");
  assert.equal(extractTrackingNumberFromQrPayload("https://example.com/deliveries/PKG-URL-3"), "PKG-URL-3");
  assert.equal(extractTrackingNumberFromQrPayload("   "), null);
  assert.equal(extractTrackingNumberFromQrPayload("a".repeat(129)), null);
});

test("decodeQrFromImageBuffer decodes PNG QR codes", async () => {
  ensureFixturesDir();
  const trackingNumber = "TRACK-PNG-001";
  const pngBuffer = await QRCode.toBuffer(trackingNumber, { errorCorrectionLevel: "M", width: 250 });
  fs.writeFileSync(path.join(FIXTURES_DIR, "valid-qr.png"), pngBuffer);

  const result = decodeQrFromImageBuffer(pngBuffer);
  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.trackingNumber, trackingNumber);
    assert.equal(result.format, "PNG");
    assert.ok(result.width > 0);
    assert.ok(result.height > 0);
  }
});

test("decodeQrFromImageBuffer decodes JPEG QR codes (ESP32-CAM output)", async () => {
  ensureFixturesDir();
  const trackingNumber = "TRACK-JPEG-002";
  const pngBuffer = await QRCode.toBuffer(trackingNumber, { errorCorrectionLevel: "M", width: 300 });
  const jpegBuffer = await createJpegFromPngBuffer(pngBuffer, 80);
  fs.writeFileSync(path.join(FIXTURES_DIR, "valid-qr.jpg"), jpegBuffer);

  const result = decodeQrFromImageBuffer(jpegBuffer);
  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.trackingNumber, trackingNumber);
    assert.equal(result.format, "JPEG");
    assert.ok(result.width > 0);
    assert.ok(result.height > 0);
  }
});

test("decodeQrFromImageBuffer decodes JSON structured QR code", async () => {
  ensureFixturesDir();
  const trackingNumber = "TRACK-JSON-003";
  const jsonPayload = JSON.stringify({ trackingNumber, courier: "FastDelivery", boxId: "BOX-1" });
  const pngBuffer = await QRCode.toBuffer(jsonPayload, { errorCorrectionLevel: "M", width: 300 });
  const jpegBuffer = await createJpegFromPngBuffer(pngBuffer, 80);
  fs.writeFileSync(path.join(FIXTURES_DIR, "valid-json-qr.jpg"), jpegBuffer);

  const result = decodeQrFromImageBuffer(jpegBuffer);
  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.trackingNumber, trackingNumber);
    assert.equal(result.rawPayload, jsonPayload);
  }
});

test("decodeQrFromImageBuffer rejects empty or missing payload", () => {
  const resultNull = decodeQrFromImageBuffer(null);
  assert.equal(resultNull.success, false);
  if (!resultNull.success) {
    assert.equal(resultNull.error, "EMPTY_PAYLOAD");
  }

  const resultEmpty = decodeQrFromImageBuffer(Buffer.alloc(0));
  assert.equal(resultEmpty.success, false);
  if (!resultEmpty.success) {
    assert.equal(resultEmpty.error, "EMPTY_PAYLOAD");
  }
});

test("decodeQrFromImageBuffer rejects corrupt / non-image bytes", () => {
  ensureFixturesDir();
  const corruptBuffer = Buffer.from("THIS_IS_NOT_A_JPEG_OR_PNG_IMAGE_FILE");
  fs.writeFileSync(path.join(FIXTURES_DIR, "corrupt.jpg"), corruptBuffer);

  const result = decodeQrFromImageBuffer(corruptBuffer);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error, "INVALID_IMAGE_FORMAT");
  }
});

test("decodeQrFromImageBuffer returns QR_NOT_DETECTED for blank image", () => {
  ensureFixturesDir();
  const blankPng = new PNG({ width: 120, height: 120 });
  blankPng.data.fill(255); // White image
  const blankBuffer = PNG.sync.write(blankPng);
  fs.writeFileSync(path.join(FIXTURES_DIR, "blank.png"), blankBuffer);

  const result = decodeQrFromImageBuffer(blankBuffer);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error, "QR_NOT_DETECTED");
  }
});

test("decodeQrFromImageBuffer returns QR_NOT_DETECTED for non-QR graphic image", () => {
  ensureFixturesDir();
  // Create an image with colored geometric shapes (red square on blue background)
  const graphic = new PNG({ width: 100, height: 100 });
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 100; x++) {
      const idx = (100 * y + x) << 2;
      if (x > 30 && x < 70 && y > 30 && y < 70) {
        graphic.data[idx] = 255; // R
        graphic.data[idx + 1] = 0; // G
        graphic.data[idx + 2] = 0; // B
        graphic.data[idx + 3] = 255; // A
      } else {
        graphic.data[idx] = 0; // R
        graphic.data[idx + 1] = 0; // G
        graphic.data[idx + 2] = 255; // B
        graphic.data[idx + 3] = 255; // A
      }
    }
  }
  const graphicBuffer = PNG.sync.write(graphic);
  fs.writeFileSync(path.join(FIXTURES_DIR, "not-a-qr.png"), graphicBuffer);

  const result = decodeQrFromImageBuffer(graphicBuffer);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error, "QR_NOT_DETECTED");
  }
});

test("decodeQrFromImageBuffer returns INVALID_QR_PAYLOAD when QR contains excessively long data", async () => {
  const longPayload = "A".repeat(150);
  const pngBuffer = await QRCode.toBuffer(longPayload, { errorCorrectionLevel: "L", width: 250 });

  const detection = detectQrFromImageBuffer(pngBuffer);
  assert.ok(detection.success);
  assert.equal(detection.rawPayload, longPayload);

  const result = decodeQrFromImageBuffer(pngBuffer);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error, "INVALID_QR_PAYLOAD");
  }
});
