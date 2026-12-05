const fs = require("node:fs");
const path = require("node:path");

const imagePath = process.argv[2];
if (!imagePath) {
  console.error("Usage: node Decode-QRFrame.cjs <jpeg-path>");
  process.exit(2);
}

const projectRoot = path.resolve(__dirname, "..", "..");
const jpeg = require(require.resolve("jpeg-js", { paths: [path.join(projectRoot, "backend")] }));
const jsqr = require(require.resolve("jsqr", { paths: [path.join(projectRoot, "backend")] }));
const image = jpeg.decode(fs.readFileSync(imagePath), { useTArray: true });
const result = jsqr(
  new Uint8ClampedArray(image.data),
  image.width,
  image.height,
  { inversionAttempts: "attemptBoth" },
);
const payload = result && typeof result.data === "string" ? result.data : "";
const hasPayload = payload.trim().length > 0;

// Temporary bench heartbeat: record only frame size and decode presence, never QR contents.
const statusPath = path.join(__dirname, ".qr-continuous-runtime.json");
fs.writeFileSync(statusPath, JSON.stringify({
  checkedAt: new Date().toISOString(),
  width: image.width,
  height: image.height,
  decoded: hasPayload,
}) + "\n");

process.stdout.write(JSON.stringify({
  width: image.width,
  height: image.height,
  decoded: hasPayload,
  payload: hasPayload ? payload : null,
}) + "\n");
