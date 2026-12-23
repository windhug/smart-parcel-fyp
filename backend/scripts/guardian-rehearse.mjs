import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import QRCode from "qrcode";

const [runId, destination, mode] = process.argv.slice(2);
if (!/^[a-f0-9]{32}$/.test(runId ?? "") || !destination) throw new Error("Missing isolated rehearsal run.");
const port = Number(process.env.GUARDIAN_REHEARSAL_PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid rehearsal port.");
const base = "http://127.0.0.1:" + port;
const email = "resident@parcel-guardian.test";
const password = "PracticeOnly-2026!";
const trackingNumber = "PG-DEMO-001";
const signal = AbortSignal.timeout(15000);
const get = (path) => fetch(base + path, { signal, redirect: "error" });
const post = (path, body, headers = {}) => fetch(base + "/api" + path, {
  signal, redirect: "error", method: "POST", headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});
async function expect(response, status, step) {
  assert.equal(response.status, status, step);
  return response.json();
}
const health = await expect(await get("/health"), 200, "Rehearsal server health");
assert.equal(health.rehearsalId, runId, "Unexpected server. No records written.");
const state = await expect(await get("/api/courier/device-mode"), 200, "Rehearsal mode");
assert.equal(state.mode, "MOCK", "Hardware is not permitted in rehearsal.");
const registration = await post("/auth/register", { fullName: "Demo Resident", email, password });
await expect(registration, 201, "Rehearsal resident");
const cookie = { Cookie: registration.headers.get("set-cookie")?.split(";")[0] ?? "" };
assert.ok(cookie.Cookie, "Resident session cookie");
const { parcel } = await expect(await post("/parcels", {
  trackingNumber, senderName: "Sample Sender", courierService: "Sample Courier", category: "Rehearsal only",
}, cookie), 201, "Rehearsal parcel");
await expect(await post("/mock-device/initialize-empty-box", {}, cookie), 200, "Initialize simulated box");

await mkdir(destination, { recursive: true });
for (const [name, id] of [["01-unregistered.png", "PG-DEMO-UNKNOWN"], ["02-registered.png", trackingNumber]]) {
  await writeFile(join(destination, name), await QRCode.toBuffer(id, { width: 720, margin: 4, errorCorrectionLevel: "M" }), { flag: "wx" });
}
if (mode !== "exercise") {
  console.log("Demo Resident, sample parcel and QR cards are ready. No hardware was used.");
} else {
  const scan = async name => fetch(base + "/api/courier/verify-qr", {
    signal, redirect: "error", method: "POST", headers: { "Content-Type": "image/png" },
    body: await readFile(join(destination, name)),
  });
  assert.equal((await expect(await scan("01-unregistered.png"), 404, "Reject unknown QR")).error.code, "PARCEL_NOT_FOUND");
  const afterDenial = await fetch(base + "/api/device-state", { headers: cookie, signal });
  assert.equal((await expect(afterDenial, 200, "Box state after rejection")).deviceState.lockState, "LOCKED");
  const { session } = await expect(await scan("02-registered.png"), 201, "Accept registered QR");
  await expect(await scan("02-registered.png"), 409, "Refuse duplicate scan");
  let delivered;
  for (const event of ["DOOR_OPEN", "PARCEL_PRESENT", "DOOR_CLOSED"]) {
    delivered = await expect(await post("/courier/session/events", { event }, {
      "X-Access-Session-Token": session.accessToken,
    }), 200, "Delivery " + event);
  }
  assert.equal(delivered.parcelStatus, "READY_FOR_COLLECTION");
  const other = await post("/auth/register", {
    fullName: "Other Demo Resident", email: "other@parcel-guardian.test", password,
  });
  await expect(other, 201, "Other mock resident");
  await expect(await post("/parcels/" + parcel.id + "/collection", {}, {
    Cookie: other.headers.get("set-cookie")?.split(";")[0] ?? "",
  }), 404, "Refuse collection by another resident");
  const pickup = await expect(await post("/parcels/" + parcel.id + "/collection", {}, cookie), 201, "Owner starts collection");
  for (const event of ["DOOR_OPEN", "PARCEL_REMOVED", "DOOR_CLOSED"]) {
    await expect(await post("/collection-sessions/" + pickup.session.id + "/events", { event }, cookie), 200, "Collection " + event);
  }
  await expect(await post("/parcels/" + parcel.id + "/collection/confirm", { sessionId: pickup.session.id }, cookie), 200, "Owner confirms collection");
  const final = await fetch(base + "/api/parcels/" + parcel.id, { headers: cookie, signal });
  assert.equal((await expect(final, 200, "Final parcel")).parcel.status, "COLLECTED");
  console.log("Mock end-to-end passed: real PNG decode, unknown rejection/locked, duplicate block, deposit, owner-only collection, COLLECTED.");
}
