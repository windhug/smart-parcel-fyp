import assert from "node:assert/strict";
import test from "node:test";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import { inspectQrFrame, type QrFramingHint } from "./qrFraming.js";

const width = 640;
const height = 480;

function blankFrame(): PNG {
  const frame = new PNG({ width, height });
  frame.data.fill(255);
  return frame;
}

function finderFrame(moduleSize: number, left = (width - 21 * moduleSize) / 2): Buffer {
  const frame = blankFrame();
  const top = (height - 21 * moduleSize) / 2;
  const offset = 14 * moduleSize;

  // Draw the three QR finder patterns without any decodable payload.
  for (const [x, y] of [[left, top], [left + offset, top], [left, top + offset]]) {
    for (let row = 0; row < 7 * moduleSize; row++) {
      for (let col = 0; col < 7 * moduleSize; col++) {
        const ring = Math.min(
          Math.floor(row / moduleSize), Math.floor(col / moduleSize),
          6 - Math.floor(row / moduleSize), 6 - Math.floor(col / moduleSize),
        );
        if (ring === 1) continue;
        const pixel = ((Math.floor(y) + row) * width + Math.floor(x) + col) * 4;
        frame.data.fill(0, pixel, pixel + 3);
      }
    }
  }

  return PNG.sync.write(frame);
}

test("QR finder positions guide framing even when the frame has no decodable QR payload", () => {
  const cases: [QrFramingHint, Buffer][] = [
    ["MOVE_CLOSER", finderFrame(3)],
    ["MOVE_FARTHER", finderFrame(19)],
    ["CENTER_QR", finderFrame(6, 32)],
    ["HOLD_STEADY", finderFrame(8)],
  ];
  for (const [expected, image] of cases) {
    const inspection = inspectQrFrame(image);
    assert.equal(inspection.status, "SEARCHING");
    assert.equal(inspection.hint, expected);
  }
});

test("QR framing distinguishes a successful decode, a blank frame, and an invalid image", async () => {
  const readable = await QRCode.toBuffer("QR demo", { scale: 3 });
  assert.equal(inspectQrFrame(readable).status, "QR_DETECTED");
  assert.deepEqual(inspectQrFrame(PNG.sync.write(blankFrame())), {
    status: "SEARCHING", hint: "CENTER_QR", frameSpanPercent: null,
  });
  assert.deepEqual(inspectQrFrame(Buffer.from("not an image")), { status: "INVALID_IMAGE" });
});

test("a readable QR still supplies concrete positioning feedback", async () => {
  const cases: [number, QrFramingHint][] = [
    [3, "MOVE_CLOSER"], [7, "GOOD_POSITION"], [18, "MOVE_FARTHER"],
  ];
  let qrKey: string | undefined;
  for (const [scale, expected] of cases) {
    const qr = PNG.sync.read(await QRCode.toBuffer("QR demo", { scale, margin: 2 }));
    const frame = blankFrame();
    const left = Math.floor((width - qr.width) / 2);
    const top = Math.floor((height - qr.height) / 2);
    PNG.bitblt(qr, frame, 0, 0, qr.width, qr.height, left, top);

    const inspection = inspectQrFrame(PNG.sync.write(frame));
    assert.equal(inspection.status, "QR_DETECTED");
    assert.equal(inspection.hint, expected);
    assert.ok(inspection.frameSpanPercent);
    qrKey ??= inspection.qrKey;
    assert.equal(inspection.qrKey, qrKey);
  }
  assert.match(qrKey!, /^[a-f0-9]{64}$/);
  const different = inspectQrFrame(await QRCode.toBuffer("Another QR", { scale: 4 }));
  assert.equal(different.status, "QR_DETECTED");
  assert.notEqual(different.qrKey, qrKey);
});
