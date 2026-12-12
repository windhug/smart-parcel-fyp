import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import test from "node:test";
import { createGuardianShareProxy } from "./guardian-share-proxy.mjs";

const publicOrigin = "https://guardian-test.example";
const host = new URL(publicOrigin).host;
const inviteKey = "A".repeat(43);
const residentToken = "R".repeat(43);

async function start(server, context) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return server.address().port;
}

test("the invitation shares the Resident and Courier app without exposing local box controls", async context => {
  const observed = [];
  const app = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    observed.push({ path: request.url, headers: request.headers, body: Buffer.concat(chunks).toString("utf8") });
    if (request.url === "/api/auth/login") {
      const remembered = JSON.parse(observed.at(-1).body).rememberMe === true;
      const expiry = remembered ? "; Max-Age=604800" : "";
      response.setHeader("Set-Cookie", `resident_session=${residentToken}; HttpOnly; Path=/; SameSite=Lax${expiry}`);
    }
    response.end("Guardian");
  });
  const upstreamPort = await start(app, context);
  const bridge = createGuardianShareProxy({ publicOrigin, inviteKey, upstreamPort,
    ownerEmail: "admin@example.test", checkId: "verified-by-launcher" });
  const port = await start(bridge, context);
  const request = (path, { method = "GET", headers, body } = {}) => new Promise((resolve, reject) => {
    const outgoing = httpRequest({ hostname: "127.0.0.1", port, path, method,
      headers: { Host: host, ...(body && { "Content-Length": Buffer.byteLength(body) }), ...headers } },
    async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        resolve(new Response(chunks.length ? Buffer.concat(chunks) : null,
          { status: response.statusCode, headers: response.headers }));
      } catch (error) { reject(error); }
    });
    outgoing.once("error", reject);
    outgoing.end(body);
  });

  assert.equal((await request("/")).status, 403);
  assert.equal((await request("/join", { headers: { Host: "wrong.example" } })).status, 400);
  const join = await request("/join");
  assert.equal(join.headers.get("X-Guardian-Share-Check"), "verified-by-launcher");
  assert.match(await join.text(), /\/join\.js/);
  assert.doesNotMatch(await (await request("/join.js")).text(), /admin@example\.test/);
  const enter = key => request("/join", { method: "POST", headers: { Origin: publicOrigin },
    body: JSON.stringify({ key }) });
  assert.equal((await enter("B".repeat(43))).status, 403);
  const admission = await enter(inviteKey);
  assert.equal(admission.status, 204);
  assert.match(admission.headers.get("set-cookie"), /Secure; HttpOnly/);
  const invite = admission.headers.get("set-cookie").split(";")[0];
  const browser = { Cookie: invite };
  assert.equal((await request("/", { headers: browser })).status, 200);
  assert.equal((await request("/courier", { headers: browser })).status, 200);
  assert.equal((await request("/api/courier/live-display", { headers: browser })).status, 200);
  assert.equal((await request("/api/box-owner/unlock", { method: "POST", headers: browser })).status, 404);
  assert.equal((await request("/api/box-owner/management", { headers: browser })).status, 404);
  assert.equal((await request("/api/box-owner/management/reset", { method: "POST", headers: browser })).status, 404);
  assert.equal((await request("/api/box-owner/management/parcels/test", { method: "DELETE", headers: browser })).status, 404);
  assert.equal((await request("/api/courier/verify-qr", { method: "POST",
    headers: { ...browser, "x-guardian-camera": "1" } })).status, 404);
  assert.equal((await request("/api/courier/camera-demand", { headers: browser })).status, 404);
  assert.equal((await request("/api/courier/camera-ready", { method: "POST", headers: browser })).status, 404);
  const qr = "/api/courier/delivery-qr";
  const qrStatus = qr + "/" + "a".repeat(32);
  const courierWrite = { method: "POST", headers: { ...browser, Origin: publicOrigin, "Content-Type": "application/json" } };
  assert.equal((await request("/api/profile/telegram", { ...courierWrite, body: JSON.stringify({ action: "start" }) })).status, 200);
  assert.equal((await request("/api/profile/telegram", { headers: browser })).status, 404);
  assert.equal((await request(qr, { ...courierWrite, body: JSON.stringify({ trackingNumber: "PG-123" }) })).status, 200);
  assert.equal((await request(qrStatus, { headers: browser })).status, 200);
  assert.equal((await request(qrStatus + "/cancel", courierWrite)).status, 200);
  const trackingPhoto = "/api/courier/read-tracking-photo";
  const photoBody = JSON.stringify({ crop: "AA==" });
  assert.equal((await request(trackingPhoto, { method: "POST", headers: { Origin: publicOrigin }, body: photoBody })).status, 403);
  assert.equal((await request(trackingPhoto, { method: "POST", headers: browser, body: photoBody })).status, 403);
  assert.equal((await request(trackingPhoto, { ...courierWrite, body: photoBody })).status, 200);

  const login = (email, origin = publicOrigin, rememberMe) => request("/api/auth/login", { method: "POST",
    headers: { ...browser, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, rememberMe }) });
  assert.equal((await login("admin@example.test ")).status, 403);
  assert.equal((await login("resident@example.test", "https://different.example")).status, 403);
  const resident = await login("resident@example.test");
  assert.equal(resident.status, 200);
  assert.match(resident.headers.get("set-cookie"), /; Secure$/);
  assert.doesNotMatch(resident.headers.get("set-cookie"), /Expires=|Max-Age=/i);
  assert.equal(observed.at(-1).headers.origin, `http://127.0.0.1:${upstreamPort}`);
  assert.equal(observed.at(-1).headers.cookie, undefined);
  assert.deepEqual(JSON.parse(observed.at(-1).body), { email: "resident@example.test" });
  const remembered = await login("resident@example.test", publicOrigin, true);
  assert.equal(remembered.status, 200);
  assert.match(remembered.headers.get("set-cookie"), /; Max-Age=604800; Secure$/);
  assert.deepEqual(JSON.parse(observed.at(-1).body), { email: "resident@example.test", rememberMe: true });

  const collection = await request("/api/parcels/demo-id/collection", { method: "POST",
    headers: { Origin: publicOrigin, Cookie: `${invite}; resident_session=${residentToken}`,
      "x-guardian-camera": "1", "x-forwarded-host": "different.example" } });
  assert.equal(collection.status, 200);
  assert.equal(observed.at(-1).headers.cookie, `resident_session=${residentToken}`);
  assert.equal(observed.at(-1).headers["x-guardian-camera"], undefined);
  assert.equal(observed.at(-1).headers["x-forwarded-host"], undefined);
  const parcel = "/api/parcels/demo-id";
  const deleteAsResident = { method: "DELETE", headers: {
    Origin: publicOrigin, Cookie: `${invite}; resident_session=${residentToken}`,
  } };
  assert.equal((await request(parcel, { method: "DELETE", headers: browser })).status, 403);
  assert.equal((await request(parcel, { ...deleteAsResident,
    headers: { ...deleteAsResident.headers, "sec-fetch-site": "cross-site" },
  })).status, 403);
  assert.equal((await request(parcel + "/collection", deleteAsResident)).status, 404);
  assert.equal((await request(parcel, deleteAsResident)).status, 200);
  assert.equal(observed.at(-1).headers.origin, `http://127.0.0.1:${upstreamPort}`);
  assert.equal(observed.at(-1).headers.cookie, `resident_session=${residentToken}`);
  assert.deepEqual(observed.map(record => record.path),
    ["/", "/courier", "/api/courier/live-display", "/api/profile/telegram", qr, qrStatus, qrStatus + "/cancel", trackingPhoto,
      "/api/auth/login", "/api/auth/login", "/api/parcels/demo-id/collection", parcel]);
});
