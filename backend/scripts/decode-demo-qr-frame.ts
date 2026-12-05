import { readFileSync } from "node:fs";
import { inspectQrFrame } from "../src/qr/qrFraming.js";

const imagePath = process.argv[2];
if (!imagePath) {
  throw new Error("Usage: node --import tsx scripts/decode-demo-qr-frame.ts <image-path>");
}

const inspection = inspectQrFrame(readFileSync(imagePath));
if (inspection.status !== "INVALID_IMAGE") {
  console.log(JSON.stringify(inspection));
} else {
  console.error("Invalid camera image.");
  process.exitCode = 1;
}
