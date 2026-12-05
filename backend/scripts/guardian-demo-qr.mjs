import QRCode from "qrcode";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const [folder, tracking] = process.argv.slice(2);
if (!folder || !/^[A-Za-z0-9_-]{1,64}$/.test(tracking ?? "") || tracking === "PG-DEMO-UNKNOWN") {
  throw new Error("Use 1 to 64 letters, numbers, hyphens or underscores; reserve PG-DEMO-UNKNOWN.");
}
await mkdir(folder, { recursive: true });
const options = { width: 720, margin: 4, errorCorrectionLevel: "M" };
await QRCode.toFile(join(folder, "01-unregistered.png"), "PG-DEMO-UNKNOWN", options);
await QRCode.toFile(join(folder, "02-registered.png"), tracking, options);
console.log("QR cards saved. Register only the matching ID in the Resident app.");
