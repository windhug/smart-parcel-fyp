import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import test from "node:test";
import type { DeviceCommand, DeviceCommandResult } from "./device/DeviceAdapter.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
import { TelegramLinks } from "./notifications/telegramLinks.js";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";

const emptyLockedState = {
  source: "MOCK" as const,
  connectionStatus: "CONNECTED" as const,
  parcelPresent: false,
  doorState: "CLOSED" as const,
  lockState: "LOCKED" as const,
  buzzerState: "OFF" as const,
};

async function startTestServer(app: ReturnType<typeof createApp>): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeTestServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

function uniqueEmail(): string {
  return `phase3-${randomBytes(6).toString("hex")}@example.test`;
}

function createTestAppWithPolicy(
  nodeEnvironment: string | undefined,
  enableFlag: string | undefined,
  options: Parameters<typeof createApp>[0],
) {
  const previousNodeEnvironment = process.env.NODE_ENV;
  const previousMockDeviceFlag = process.env.ENABLE_MOCK_DEVICE_EVENTS;
  if (nodeEnvironment === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = nodeEnvironment;
  if (enableFlag === undefined) delete process.env.ENABLE_MOCK_DEVICE_EVENTS;
  else process.env.ENABLE_MOCK_DEVICE_EVENTS = enableFlag;
  try {
    return createApp(options);
  } finally {
    if (previousNodeEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnvironment;
    if (previousMockDeviceFlag === undefined) delete process.env.ENABLE_MOCK_DEVICE_EVENTS;
    else process.env.ENABLE_MOCK_DEVICE_EVENTS = previousMockDeviceFlag;
  }
}

function createTestAppWithMockEvents(options: Parameters<typeof createApp>[0]) {
  return createTestAppWithPolicy("test", "true", options);
}

function extractCookie(response: Response): string {
  const cookie = response.headers.get("set-cookie");
  assert.ok(cookie);
  return cookie.split(";", 1)[0];
}

type ResidentFixture = { id: string; cookie: string };

async function registerResident(baseUrl: string, email = uniqueEmail()): Promise<ResidentFixture> {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName: "Phase Three Resident", email, password: "phase-three-password" }),
  });
  assert.equal(response.status, 201);
  const body = await response.json() as { resident: { id: string } };
  return { id: body.resident.id, cookie: extractCookie(response) };
}

async function createParcel(baseUrl: string, resident: ResidentFixture, trackingNumber?: string): Promise<{ id: string; trackingNumber: string }> {
  const tracking = trackingNumber ?? `PH3-${randomBytes(6).toString("hex")}`;
  const response = await fetch(`${baseUrl}/api/parcels`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: resident.cookie },
    body: JSON.stringify({ trackingNumber: tracking, senderName: "Prototype Sender", courierService: "Controlled QR Demo" }),
  });
  assert.equal(response.status, 201);
  const body = await response.json() as { parcel: { id: string; trackingNumber: string } };
  return body.parcel;
}

async function seedReadyParcelWithCompletedDelivery(
  baseUrl: string,
  resident: ResidentFixture,
): Promise<{ parcel: { id: string; trackingNumber: string }; deliverySessionId: string }> {
  const parcel = await createParcel(baseUrl, resident);
  const at = new Date();
  await prisma.parcel.update({ where: { id: parcel.id }, data: { status: "READY_FOR_COLLECTION" } });
  await prisma.parcelStatusHistory.create({
    data: { parcelId: parcel.id, status: "READY_FOR_COLLECTION", changedAt: at, note: "Isolated recovery test fixture." },
  });
  const delivery = await prisma.accessSession.create({
    data: {
      parcelId: parcel.id,
      type: "DELIVERY",
      status: "COMPLETED",
      createdAt: at,
      expiresAt: new Date(at.getTime() + 10_000),
      completedAt: at,
      doorOpenedAt: at,
      doorClosedAt: at,
      parcelDetectedAt: at,
      lockSucceededAt: at,
    },
  });
  return { parcel, deliverySessionId: delivery.id };
}

async function cleanResidents(residentIds: string[]): Promise<void> {
  for (const residentId of residentIds) {
    const parcels = await prisma.parcel.findMany({ where: { residentId }, select: { id: true } });
    const parcelIds = parcels.map((parcel) => parcel.id);
    await prisma.auditLog.deleteMany({
      where: { OR: [{ actorResidentId: residentId }, ...(parcelIds.length ? [{ parcelId: { in: parcelIds } }] : [])] },
    });
    await prisma.accessSession.deleteMany({
      where: { OR: [{ residentId }, ...(parcelIds.length ? [{ parcelId: { in: parcelIds } }] : [])] },
    });
    await prisma.notification.deleteMany({ where: { residentId } });
    if (parcelIds.length) {
      await prisma.parcelStatusHistory.deleteMany({ where: { parcelId: { in: parcelIds } } });
      await prisma.parcel.deleteMany({ where: { id: { in: parcelIds } } });
    }
    await prisma.residentSession.deleteMany({ where: { residentId } });
    await prisma.resident.deleteMany({ where: { id: residentId } });
  }
}

function harness(options: {
  initialState?: Partial<Awaited<ReturnType<MockDeviceAdapter["readState"]>>>;
  ttlMs?: number;
  doorTimeoutMs?: number;
  freshnessMs?: number;
  failTelegram?: boolean;
  failRelock?: boolean;
} = {}) {
  let currentTime = new Date("2026-10-11T12:00:00.000Z");
  const now = () => new Date(currentTime);
  class TestAdapter extends MockDeviceAdapter {
    override async executeCommand(command: DeviceCommand): Promise<DeviceCommandResult> {
      if (options.failRelock && command.action === "RELOCK") {
        return { status: "UNAVAILABLE", commandId: command.commandId, reason: "DEVICE_NOT_CONNECTED", acknowledgedAt: null };
      }
      return super.executeCommand(command);
    }
  }
  const device = new TestAdapter({ now, initialState: options.initialState });
  const sentMessages: Array<{ destinationId: string; message: string }> = [];
  const telegramSender = {
    async sendMessage(destinationId: string, message: string) {
      if (options.failTelegram) throw new Error("mock Telegram failure");
      sentMessages.push({ destinationId, message });
    },
  };
  const app = createTestAppWithMockEvents({
    deviceAdapter: device,
    now,
    accessSessionTtlMs: options.ttlMs ?? 10_000,
    doorOpenTimeoutMs: options.doorTimeoutMs ?? 1_000,
    deviceStateFreshnessMs: options.freshnessMs ?? 120_000,
    telegramSender,
  });
  return {
    app,
    device,
    sentMessages,
    now,
    advance(ms: number) { currentTime = new Date(currentTime.getTime() + ms); },
    async start() { return startTestServer(app); },
  };
}

async function verify(baseUrl: string, trackingNumber: string) {
  return fetch(`${baseUrl}/api/courier/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trackingNumber }),
  });
}

async function courierEvent(baseUrl: string, token: string, event: string) {
  return fetch(`${baseUrl}/api/courier/session/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Access-Session-Token": token },
    body: JSON.stringify({ event }),
  });
}

async function residentPost(baseUrl: string, cookie: string, path: string, body?: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      Cookie: cookie,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function establishEmpty(device: MockDeviceAdapter, now: Date) {
  device.setState({ ...emptyLockedState, observedAt: now });
}

test("delivery verification checks identifier, eligibility, and confirmed box availability", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const pending = await createParcel(baseUrl, resident);
  const ready = await createParcel(baseUrl, resident);

  assert.equal((await verify(baseUrl, "UNKNOWN-PH3-ID")).status, 404);
  assert.equal((await verify(baseUrl, pending.trackingNumber)).status, 503, "unknown physical state blocks access");
  testApp.device.setState({ connectionStatus: "CONNECTED", parcelPresent: true, doorState: "CLOSED", lockState: "LOCKED" });
  assert.equal((await verify(baseUrl, pending.trackingNumber)).status, 409, "occupied box blocks access");
  testApp.device.setState(emptyLockedState);

  const accepted = await verify(baseUrl, pending.trackingNumber);
  assert.equal(accepted.status, 201);
  const result = await accepted.json() as { session: { id: string; accessToken: string; expiresAt: string }; delivery: { trackingNumber: string } };
  assert.equal(result.delivery.trackingNumber, pending.trackingNumber);
  assert.equal(result.session.accessToken.length, 43);
  assert.ok(new Date(result.session.expiresAt) > testApp.now());
  const storedSession = await prisma.accessSession.findUnique({ where: { id: result.session.id } });
  assert.ok(storedSession?.tokenHash);
  assert.notEqual(storedSession?.tokenHash, result.session.accessToken);
  assert.equal((await prisma.parcel.findUnique({ where: { id: pending.id } }))?.status, "VERIFIED");
  const overlapping = await verify(baseUrl, pending.trackingNumber);
  assert.equal(overlapping.status, 409, "overlapping/replayed active verification is rejected");
  assert.equal((await overlapping.json() as { error: { code: string } }).error.code, "ACCESS_SESSION_ACTIVE");
  await prisma.parcel.update({ where: { id: ready.id }, data: { status: "READY_FOR_COLLECTION" } });
  const ineligible = await verify(baseUrl, ready.trackingNumber);
  assert.equal(ineligible.status, 409, "non-pending/non-verified parcel is ineligible");
  assert.equal((await ineligible.json() as { error: { code: string } }).error.code, "PARCEL_NOT_ELIGIBLE");
});

test("expired delivery sessions reject replay and allow a controlled retry for VERIFIED parcel", async (context) => {
  const testApp = harness({ ttlMs: 2_000 });
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const first = await verify(baseUrl, parcel.trackingNumber);
  const firstSession = (await first.json() as { session: { id: string; accessToken: string } }).session;
  testApp.advance(2_001);
  assert.equal((await courierEvent(baseUrl, firstSession.accessToken, "DOOR_OPEN")).status, 410);
  assert.equal((await prisma.accessSession.findUnique({ where: { id: firstSession.id } }))?.status, "EXPIRED");
  assert.equal((await testApp.device.readState()).lockState, "LOCKED", "an expired session relocks when the door is confirmed closed");

  const retry = await verify(baseUrl, parcel.trackingNumber);
  assert.equal(retry.status, 201);
  const retrySession = (await retry.json() as { session: { accessToken: string } }).session;
  assert.equal((await courierEvent(baseUrl, retrySession.accessToken, "DOOR_OPEN")).status, 200);
  assert.equal((await courierEvent(baseUrl, retrySession.accessToken, "PARCEL_PRESENT")).status, 200);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "VERIFIED", "door open/presence alone cannot complete deposit");
  const complete = await courierEvent(baseUrl, retrySession.accessToken, "DOOR_CLOSED");
  assert.equal(complete.status, 200);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");
  assert.equal((await courierEvent(baseUrl, retrySession.accessToken, "DOOR_OPEN")).status, 410, "completed token cannot be reused");
  assert.equal((await prisma.parcelStatusHistory.findMany({ where: { parcelId: parcel.id }, orderBy: { changedAt: "asc" } })).map((row) => row.status).join(","), "PENDING,VERIFIED,READY_FOR_COLLECTION");
});

test("delivery does not complete without presence and failed deposit can retry", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const first = (await (await verify(baseUrl, parcel.trackingNumber)).json() as { session: { accessToken: string } }).session;
  await courierEvent(baseUrl, first.accessToken, "DOOR_OPEN");
  const noPresence = await courierEvent(baseUrl, first.accessToken, "DOOR_CLOSED");
  assert.equal(noPresence.status, 409);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "VERIFIED");
  assert.equal((await testApp.device.readState()).lockState, "LOCKED", "failed attempt still relocks after manual closure");

  const retry = await verify(baseUrl, parcel.trackingNumber);
  assert.equal(retry.status, 201, "the same VERIFIED parcel can retry after failed attempt and known empty state");
});

test("delivery does not complete if relock is not acknowledged", async (context) => {
  const testApp = harness({ failRelock: true });
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const session = (await (await verify(baseUrl, parcel.trackingNumber)).json() as { session: { accessToken: string } }).session;
  await courierEvent(baseUrl, session.accessToken, "DOOR_OPEN");
  await courierEvent(baseUrl, session.accessToken, "PARCEL_PRESENT");
  assert.equal((await courierEvent(baseUrl, session.accessToken, "DOOR_CLOSED")).status, 503);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "VERIFIED");
});

test("a device state becoming unknown mid-delivery fails safely and blocks another access", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const session = (await (await verify(baseUrl, parcel.trackingNumber)).json() as { session: { accessToken: string } }).session;
  assert.equal((await courierEvent(baseUrl, session.accessToken, "DOOR_OPEN")).status, 200);
  testApp.device.setState({ connectionStatus: "UNKNOWN", parcelPresent: null, doorState: "UNKNOWN", lockState: "UNKNOWN" });
  const stopped = await courierEvent(baseUrl, session.accessToken, "PARCEL_PRESENT");
  assert.equal(stopped.status, 503);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "VERIFIED");
  assert.equal((await prisma.accessSession.findFirst({ where: { parcelId: parcel.id, type: "DELIVERY" } }))?.status, "FAILED");
  assert.equal((await verify(baseUrl, parcel.trackingNumber)).status, 503, "new access remains blocked while the box state is unknown");
});

test("device disconnection during an active delivery fails the session without advancing parcel status", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const session = (await (await verify(baseUrl, parcel.trackingNumber)).json() as { session: { id: string; accessToken: string } }).session;
  assert.equal((await courierEvent(baseUrl, session.accessToken, "DOOR_OPEN")).status, 200);

  testApp.device.setState({ connectionStatus: "DISCONNECTED" });
  const stopped = await courierEvent(baseUrl, session.accessToken, "PARCEL_PRESENT");
  assert.equal(stopped.status, 503);
  const savedSession = await prisma.accessSession.findUnique({ where: { id: session.id } });
  assert.equal(savedSession?.status, "FAILED");
  assert.equal(savedSession?.failureReason, "DEVICE_STATE_UNKNOWN");
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "VERIFIED");
  assert.equal((await verify(baseUrl, parcel.trackingNumber)).status, 503, "new access remains blocked until current state is re-established");
});

test("a stale open-door mock session can perform only its authorized safe-close and relock path", async (context) => {
  const testApp = harness({ freshnessMs: 1_000 });
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const verified = await verify(baseUrl, parcel.trackingNumber);
  const session = (await verified.json() as { session: { id: string; accessToken: string } }).session;
  assert.equal(await verified.status, 201);
  assert.equal((await courierEvent(baseUrl, session.accessToken, "DOOR_OPEN")).status, 200);

  testApp.advance(1_001);
  const safelyClosed = await courierEvent(baseUrl, session.accessToken, "DOOR_CLOSED");
  assert.equal(safelyClosed.status, 409, "the empty delivery is not completed merely by safe closure");
  const deviceState = await testApp.device.readState();
  assert.equal(deviceState.doorState, "CLOSED");
  assert.equal(deviceState.lockState, "LOCKED");
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "VERIFIED");
  assert.equal((await verify(baseUrl, parcel.trackingNumber)).status, 201, "a fresh empty/closed/locked box can retry the VERIFIED parcel");
});

test("Resident collection enforces ownership, removal, relock, and final confirmation", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const owner = await registerResident(baseUrl);
  const other = await registerResident(baseUrl);
  residentIds.push(owner.id, other.id);
  const parcel = await createParcel(baseUrl, owner);
  await prisma.parcel.update({ where: { id: parcel.id }, data: { status: "READY_FOR_COLLECTION" } });
  await prisma.parcelStatusHistory.create({ data: { parcelId: parcel.id, status: "READY_FOR_COLLECTION" } });
  testApp.device.setState({ connectionStatus: "CONNECTED", parcelPresent: true, doorState: "CLOSED", lockState: "LOCKED", observedAt: testApp.now() });

  const otherStart = await fetch(`${baseUrl}/api/parcels/${parcel.id}/collection`, { method: "POST", headers: { Cookie: other.cookie } });
  assert.equal(otherStart.status, 404);
  const start = await fetch(`${baseUrl}/api/parcels/${parcel.id}/collection`, { method: "POST", headers: { Cookie: owner.cookie } });
  assert.equal(start.status, 201);
  const { session } = await start.json() as { session: { id: string } };
  const prematureConfirm = await fetch(`${baseUrl}/api/parcels/${parcel.id}/collection/confirm`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: session.id }),
  });
  assert.equal(prematureConfirm.status, 409);
  await fetch(`${baseUrl}/api/collection-sessions/${session.id}/events`, { method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ event: "DOOR_OPEN" }) });
  const stillPresent = await fetch(`${baseUrl}/api/collection-sessions/${session.id}/events`, { method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ event: "DOOR_CLOSED" }) });
  assert.equal(stillPresent.status, 409, "collection is not complete while parcel remains detected");
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");

  const retryStart = await fetch(`${baseUrl}/api/parcels/${parcel.id}/collection`, { method: "POST", headers: { Cookie: owner.cookie } });
  assert.equal(retryStart.status, 201);
  const retrySession = (await retryStart.json() as { session: { id: string } }).session;
  const event = (name: string) => fetch(`${baseUrl}/api/collection-sessions/${retrySession.id}/events`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ event: name }),
  });
  assert.equal((await event("DOOR_OPEN")).status, 200);
  assert.equal((await event("PARCEL_REMOVED")).status, 200);
  const closed = await event("DOOR_CLOSED");
  assert.equal(closed.status, 200);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION", "physical steps alone await Resident confirmation");
  const crossOwnerConfirm = await fetch(`${baseUrl}/api/parcels/${parcel.id}/collection/confirm`, {
    method: "POST", headers: { Cookie: other.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: retrySession.id }),
  });
  assert.equal(crossOwnerConfirm.status, 404);
  const confirm = await fetch(`${baseUrl}/api/parcels/${parcel.id}/collection/confirm`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: retrySession.id }),
  });
  assert.equal(confirm.status, 200);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "COLLECTED");
  const duplicateConfirm = await fetch(`${baseUrl}/api/parcels/${parcel.id}/collection/confirm`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: retrySession.id }),
  });
  assert.equal(duplicateConfirm.status, 409, "a completed collection confirmation cannot be replayed");
  assert.equal(await prisma.notification.count({ where: { residentId: owner.id, parcelId: parcel.id, channel: "WEBSITE", category: "COLLECTION" } }), 1);
});

test("confirmed physical occupancy blocks delivery even after a parcel is COLLECTED", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const collected = await createParcel(baseUrl, resident);
  const pending = await createParcel(baseUrl, resident);
  await prisma.parcel.update({ where: { id: collected.id }, data: { status: "COLLECTED" } });
  testApp.device.setState({ connectionStatus: "CONNECTED", parcelPresent: true, doorState: "CLOSED", lockState: "LOCKED" });
  const attempt = await verify(baseUrl, pending.trackingNumber);
  assert.equal(attempt.status, 409);
  const body = await attempt.json() as { error: { code: string } };
  assert.equal(body.error.code, "BOX_OCCUPIED");
});

test("Telegram pairing requires the signed-in Resident, a matching private start and one confirmation", async context => {
  let time = Date.now();
  const now = () => new Date(time);
  const updates: unknown[] = [];
  const sent: string[] = [];
  const links = new TelegramLinks("test", now, async url => {
    if (String(url).endsWith("/getMe")) return Response.json({ ok: true, result: { is_bot: true, username: "ExampleBot" } });
    assert.ok(String(url).endsWith("/getUpdates"));
    return Response.json({ ok: true, result: updates.splice(0) });
  });
  const app = createTestAppWithMockEvents({ now, telegramLinks: links, telegramSender: {
    async sendMessage(chat) { sent.push(chat); }
  } });
  const { server, baseUrl } = await startTestServer(app);
  const a = await registerResident(baseUrl), b = await registerResident(baseUrl);
  context.after(async () => { await closeTestServer(server); await cleanResidents([a.id, b.id]); });
  const call = (cookie: string, data: object, saving = false) =>
    fetch(baseUrl + "/api/profile" + (saving ? "" : "/telegram"), { method: saving ? "PATCH" : "POST",
      headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(data) });
  assert.equal((await call("", { action: "start" })).status, 401);
  const { key, bot } = await (await call(a.cookie, { action: "start" })).json();
  assert.equal(bot, "ExampleBot");
  assert.match(key, /^[a-zA-Z0-9_-]{32}$/);
  const check = { action: "check", key };
  const save = { telegramLink: key };
  assert.equal((await call(b.cookie, check)).status, 409);
  const message = { text: "/start " + key, from: { id: 123456, is_bot: false, first_name: "Example" },
    chat: { type: "private", id: 123456 } };
  updates.push({ update_id: 1, message: { ...message, chat: { type: "group", id: 123456 } } },
    { update_id: 2, message: { ...message, text: "/start somethingelse" } });
  assert.deepEqual(await (await call(a.cookie, check)).json(), { label: null });
  assert.equal((await call(a.cookie, save, true)).status, 409);
  updates.push({ update_id: 3, message });
  time += 2000;
  assert.deepEqual(await (await call(a.cookie, check)).json(), { label: "Example" });
  assert.equal((await call(b.cookie, save, true)).status, 409);
  assert.deepEqual(sent, []);
  const saved = await (await call(a.cookie, save, true)).json();
  assert.equal(saved.resident.telegramChatId, "123456");
  assert.equal(saved.testAccepted, true);
  assert.equal((await call(a.cookie, save, true)).status, 409);
  assert.deepEqual(sent, ["123456"]);
  assert.equal((await call(a.cookie, { telegramChatId: null }, true)).status, 200);
  assert.equal((await prisma.resident.findUniqueOrThrow({ where: { id: a.id } })).telegramChatId, null);
  const expired = await (await call(a.cookie, { action: "start" })).json();
  time += 300001;
  assert.equal((await call(a.cookie, { action: "check", key: expired.key })).status, 409);
});

test("Telegram profile rejects bot tokens, usernames and groups and hides invalid historical values", async context => {
  const app = harness();
  const { server, baseUrl } = await app.start();
  const resident = await registerResident(baseUrl);
  context.after(async () => { await closeTestServer(server); await cleanResidents([resident.id]); });
  const headers = { Cookie: resident.cookie, "Content-Type": "application/json" };
  const patch = (data: object) => fetch(baseUrl + "/api/profile", { method: "PATCH", headers, body: JSON.stringify(data) });
  const invalid = "123456:fixture-test-only";
  for (const telegramChatId of [invalid, "123456", "@example", "-100123", "012345", "1e6", "12345-6789", "9999999999999999"]) {
    const result = await patch({ telegramChatId });
    assert.equal(result.status, 400);
    assert.equal((await result.json()).error.code, "INVALID_TELEGRAM_DESTINATION");
  }
  await prisma.resident.update({ where: { id: resident.id }, data: { telegramChatId: invalid } });
  for (const path of ["/api/auth/session", "/api/profile"]) {
    const result = await fetch(baseUrl + path, { headers });
    assert.equal((await result.json()).resident.telegramChatId, null);
  }
  assert.equal((await (await patch({ fullName: "Example Resident" })).json()).resident.telegramChatId, null);
  assert.equal((await patch({ telegramChatId: null })).status, 200);
  assert.equal((await prisma.resident.findUniqueOrThrow({ where: { id: resident.id } })).telegramChatId, null);
});

test("door-open timeout activates the mock buzzer and records independent Resident/Telegram alerts", async (context) => {
  const testApp = harness({ doorTimeoutMs: 1_000 });
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  await prisma.resident.update({ where: { id: resident.id }, data: { telegramChatId: "123456" } });
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const session = (await (await verify(baseUrl, parcel.trackingNumber)).json() as { session: { accessToken: string } }).session;
  await courierEvent(baseUrl, session.accessToken, "DOOR_OPEN");
  testApp.advance(1_001);
  await testApp.app.locals.doorOpenMonitor.checkOnce();
  assert.equal((await testApp.device.readState()).buzzerState, "ON");
  assert.equal(await prisma.notification.count({ where: { residentId: resident.id, category: "SECURITY", channel: "WEBSITE" } }), 1);
  const telegramNotification = await prisma.notification.findFirst({ where: { residentId: resident.id, category: "SECURITY", channel: "TELEGRAM" } });
  assert.equal(telegramNotification?.status, "SENT");
  assert.equal(testApp.sentMessages.length, 1);
});

test("Telegram sender failure does not fail delivery or remove website notification", async (context) => {
  const testApp = harness({ failTelegram: true });
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  await prisma.resident.update({ where: { id: resident.id }, data: { telegramChatId: "123456" } });
  const parcel = await createParcel(baseUrl, resident);
  await establishEmpty(testApp.device, testApp.now());
  const session = (await (await verify(baseUrl, parcel.trackingNumber)).json() as { session: { accessToken: string } }).session;
  assert.equal((await courierEvent(baseUrl, session.accessToken, "DOOR_OPEN")).status, 200);
  assert.equal((await courierEvent(baseUrl, session.accessToken, "PARCEL_PRESENT")).status, 200);
  assert.equal((await courierEvent(baseUrl, session.accessToken, "DOOR_CLOSED")).status, 200);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");
  assert.equal(await prisma.notification.count({ where: { residentId: resident.id, parcelId: parcel.id, channel: "WEBSITE", category: "DELIVERY" } }), 2, "website history includes verification and successful delivery");
  const telegramNotification = await prisma.notification.findFirst({ where: { residentId: resident.id, parcelId: parcel.id, channel: "TELEGRAM", category: "DELIVERY" } });
  assert.equal(telegramNotification?.status, "FAILED");
});

test("backend restart can explicitly restore one delivered parcel as a mock occupied scenario and collect it normally", async (context) => {
  const original = harness();
  const originalService = await original.start();
  let originalClosed = false;
  let restartedServer: Server | null = null;
  const residentIds: string[] = [];
  context.after(async () => {
    if (restartedServer) await closeTestServer(restartedServer);
    if (!originalClosed) await closeTestServer(originalService.server);
    await cleanResidents(residentIds);
  });

  const resident = await registerResident(originalService.baseUrl);
  residentIds.push(resident.id);
  const parcel = await createParcel(originalService.baseUrl, resident);
  await establishEmpty(original.device, original.now());
  const verified = await verify(originalService.baseUrl, parcel.trackingNumber);
  assert.equal(verified.status, 201);
  const delivery = (await verified.json() as { session: { id: string; accessToken: string } }).session;
  assert.equal((await courierEvent(originalService.baseUrl, delivery.accessToken, "DOOR_OPEN")).status, 200);
  assert.equal((await courierEvent(originalService.baseUrl, delivery.accessToken, "PARCEL_PRESENT")).status, 200);
  assert.equal((await courierEvent(originalService.baseUrl, delivery.accessToken, "DOOR_CLOSED")).status, 200);
  const deliveryRecordBeforeRestart = await prisma.accessSession.findUnique({ where: { id: delivery.id } });
  assert.equal(deliveryRecordBeforeRestart?.status, "COMPLETED");
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");

  await closeTestServer(originalService.server);
  originalClosed = true;

  const restartedApp = createTestAppWithMockEvents({ now: original.now });
  const restarted = await startTestServer(restartedApp);
  restartedServer = restarted.server;
  const stateAfterRestart = await fetch(`${restarted.baseUrl}/api/device-state`, {
    headers: { Cookie: resident.cookie },
  });
  assert.equal(stateAfterRestart.status, 200);
  const unknownState = (await stateAfterRestart.json() as { deviceState: { freshness: string; parcelPresent: boolean | null } }).deviceState;
  assert.equal(unknownState.freshness, "UNKNOWN");
  assert.equal(unknownState.parcelPresent, null, "the in-memory mock starts unknown after the restarted app is created");

  const misleadingEmptyInit = await residentPost(
    restarted.baseUrl,
    resident.cookie,
    "/api/mock-device/initialize-empty-box",
  );
  assert.equal(misleadingEmptyInit.status, 409);
  assert.equal((await misleadingEmptyInit.json() as { error: { code: string } }).error.code, "MOCK_EMPTY_INIT_CONFLICT");
  const stateAfterRejectedEmptyInit = await fetch(`${restarted.baseUrl}/api/device-state`, {
    headers: { Cookie: resident.cookie },
  });
  assert.equal((await stateAfterRejectedEmptyInit.json() as { deviceState: { freshness: string } }).deviceState.freshness, "UNKNOWN");

  const restored = await residentPost(restarted.baseUrl, resident.cookie, "/api/mock-device/restore-occupied-scenario", { parcelId: parcel.id });
  assert.equal(restored.status, 200);
  const restoredBody = await restored.json() as {
    simulated: boolean;
    parcel: { id: string; trackingNumber: string; status: string };
    deviceState: { freshness: string; parcelPresent: boolean; doorState: string; lockState: string };
    boxAvailability: { available: boolean };
  };
  assert.equal(restoredBody.simulated, true);
  assert.deepEqual(restoredBody.parcel, { id: parcel.id, trackingNumber: parcel.trackingNumber, status: "READY_FOR_COLLECTION" });
  assert.equal(restoredBody.deviceState.freshness, "CURRENT");
  assert.equal(restoredBody.deviceState.parcelPresent, true);
  assert.equal(restoredBody.deviceState.doorState, "CLOSED");
  assert.equal(restoredBody.deviceState.lockState, "LOCKED");
  assert.equal(restoredBody.boxAvailability.available, true);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");
  const deliveryRecordAfterRestore = await prisma.accessSession.findUnique({ where: { id: delivery.id } });
  assert.equal(deliveryRecordAfterRestore?.status, "COMPLETED");
  assert.equal(deliveryRecordAfterRestore?.completedAt?.getTime(), deliveryRecordBeforeRestart?.completedAt?.getTime());
  const recoveryAudit = await prisma.auditLog.findFirst({
    where: { eventType: "MOCK_OCCUPIED_SCENARIO_RESTORED", parcelId: parcel.id, actorResidentId: resident.id },
  });
  assert.ok(recoveryAudit);
  const recoveryDetails = JSON.parse(recoveryAudit.details ?? "{}") as Record<string, unknown>;
  assert.equal(recoveryDetails.physicalOccupancyConfirmed, false);
  assert.equal(recoveryDetails.action, "EXPLICIT_OCCUPIED_COLLECTION_SIMULATION");

  const collectionStart = await residentPost(restarted.baseUrl, resident.cookie, `/api/parcels/${parcel.id}/collection`);
  assert.equal(collectionStart.status, 201);
  const collection = (await collectionStart.json() as { session: { id: string } }).session;
  const collectionEvent = (event: string) =>
    residentPost(restarted.baseUrl, resident.cookie, `/api/collection-sessions/${collection.id}/events`, { event });
  assert.equal((await collectionEvent("DOOR_OPEN")).status, 200);
  assert.equal((await collectionEvent("PARCEL_REMOVED")).status, 200);
  const collectionClosed = await collectionEvent("DOOR_CLOSED");
  assert.equal(collectionClosed.status, 200);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION", "physical collection steps still await Resident confirmation");
  const confirmed = await residentPost(
    restarted.baseUrl,
    resident.cookie,
    `/api/parcels/${parcel.id}/collection/confirm`,
    { sessionId: collection.id },
  );
  assert.equal(confirmed.status, 200);
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "COLLECTED");
  assert.equal(
    (await prisma.parcelStatusHistory.findMany({ where: { parcelId: parcel.id }, orderBy: { changedAt: "asc" } }))
      .map((entry) => entry.status)
      .join(","),
    "PENDING,VERIFIED,READY_FOR_COLLECTION,COLLECTED",
  );
});

test("occupied mock recovery requires Resident authentication and the explicit development/test opt-in", async (context) => {
  const residentIds: string[] = [];
  const servers: Server[] = [];
  context.after(async () => {
    for (const server of servers) await closeTestServer(server);
    await cleanResidents(residentIds);
  });

  const protectedServer = await startTestServer(createTestAppWithMockEvents({ sessionCookieSecure: false }));
  servers.push(protectedServer.server);
  const unauthenticated = await residentPost(
    protectedServer.baseUrl,
    "",
    "/api/mock-device/restore-occupied-scenario",
    { parcelId: "not-authorized" },
  );
  assert.equal(unauthenticated.status, 401);

  for (const environment of [
    { nodeEnvironment: "production", enableFlag: "true" },
    { nodeEnvironment: "test", enableFlag: "false" },
  ]) {
    const disabledServer = await startTestServer(createTestAppWithPolicy(
      environment.nodeEnvironment,
      environment.enableFlag,
      { sessionCookieSecure: false },
    ));
    servers.push(disabledServer.server);
    const resident = await registerResident(disabledServer.baseUrl);
    residentIds.push(resident.id);
    const disabled = await residentPost(
      disabledServer.baseUrl,
      resident.cookie,
      "/api/mock-device/restore-occupied-scenario",
      { parcelId: "not-authorized" },
    );
    assert.equal(disabled.status, 404, `${environment.nodeEnvironment} with flag ${environment.enableFlag} must not expose recovery`);
    assert.equal((await disabled.json() as { error: { code: string } }).error.code, "MOCK_EVENTS_DISABLED");
  }
});

test("occupied recovery preserves parcel ownership and rejects active sessions", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const owner = await registerResident(baseUrl);
  const otherResident = await registerResident(baseUrl);
  residentIds.push(owner.id, otherResident.id);
  const { parcel } = await seedReadyParcelWithCompletedDelivery(baseUrl, owner);

  const wrongOwner = await residentPost(
    baseUrl,
    otherResident.cookie,
    "/api/mock-device/restore-occupied-scenario",
    { parcelId: parcel.id },
  );
  assert.equal(wrongOwner.status, 404);
  assert.equal((await wrongOwner.json() as { error: { code: string } }).error.code, "PARCEL_NOT_FOUND");
  assert.equal((await testApp.device.readState()).parcelPresent, null);

  const active = await prisma.accessSession.create({
    data: {
      parcelId: parcel.id,
      residentId: owner.id,
      type: "COLLECTION",
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  const activeRejected = await residentPost(
    baseUrl,
    owner.cookie,
    "/api/mock-device/restore-occupied-scenario",
    { parcelId: parcel.id },
  );
  assert.equal(activeRejected.status, 409);
  assert.equal((await activeRejected.json() as { error: { code: string } }).error.code, "ACCESS_SESSION_ACTIVE");
  assert.equal((await prisma.accessSession.findUnique({ where: { id: active.id } }))?.status, "ACTIVE");
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");
  assert.equal((await testApp.device.readState()).parcelPresent, null);
  assert.equal(
    await prisma.auditLog.count({ where: { eventType: "MOCK_OCCUPIED_SCENARIO_RESTORED", parcelId: parcel.id } }),
    0,
  );
});

test("occupied recovery rejects multiple waiting parcels in the single-box MVP", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const first = await seedReadyParcelWithCompletedDelivery(baseUrl, resident);
  const second = await seedReadyParcelWithCompletedDelivery(baseUrl, resident);

  const response = await residentPost(
    baseUrl,
    resident.cookie,
    "/api/mock-device/restore-occupied-scenario",
    { parcelId: first.parcel.id },
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json() as { error: { code: string } }).error.code, "MOCK_RECOVERY_AMBIGUOUS");
  assert.equal((await testApp.device.readState()).parcelPresent, null);
  assert.equal((await prisma.parcel.findUnique({ where: { id: first.parcel.id } }))?.status, "READY_FOR_COLLECTION");
  assert.equal((await prisma.parcel.findUnique({ where: { id: second.parcel.id } }))?.status, "READY_FOR_COLLECTION");
});

test("mock initialization never closes or revives an interrupted open-door session", async (context) => {
  const testApp = harness({
    initialState: {
      connectionStatus: "CONNECTED",
      parcelPresent: false,
      doorState: "OPEN",
      lockState: "UNLOCKED",
    },
  });
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const { parcel } = await seedReadyParcelWithCompletedDelivery(baseUrl, resident);
  const openedAt = testApp.now();
  const interrupted = await prisma.accessSession.create({
    data: {
      parcelId: parcel.id,
      residentId: resident.id,
      type: "COLLECTION",
      status: "FAILED",
      failureReason: "BACKEND_RESTART",
      expiresAt: new Date(openedAt.getTime() + 10_000),
      doorOpenedAt: openedAt,
    },
  });

  for (const path of [
    "/api/mock-device/restore-occupied-scenario",
    "/api/mock-device/initialize-empty-box",
  ]) {
    const body = path.endsWith("restore-occupied-scenario") ? { parcelId: parcel.id } : undefined;
    const response = await residentPost(baseUrl, resident.cookie, path, body);
    assert.equal(response.status, 409);
    assert.equal((await response.json() as { error: { code: string } }).error.code, "MOCK_INTERRUPTED_SESSION");
  }
  const unchangedSession = await prisma.accessSession.findUnique({ where: { id: interrupted.id } });
  assert.equal(unchangedSession?.status, "FAILED");
  assert.equal(unchangedSession?.doorClosedAt, null, "initialization must not manufacture a door-close timestamp");
  const unchangedDevice = await testApp.device.readState();
  assert.equal(unchangedDevice.doorState, "OPEN");
  assert.equal(unchangedDevice.lockState, "UNLOCKED");
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");
});

test("occupied recovery rejects incomplete delivery evidence and a completed collection awaiting confirmation", async (context) => {
  const testApp = harness();
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);

  const incomplete = await createParcel(baseUrl, resident);
  await prisma.parcel.update({ where: { id: incomplete.id }, data: { status: "READY_FOR_COLLECTION" } });
  await prisma.parcelStatusHistory.create({ data: { parcelId: incomplete.id, status: "READY_FOR_COLLECTION" } });
  const missingDelivery = await residentPost(
    baseUrl,
    resident.cookie,
    "/api/mock-device/restore-occupied-scenario",
    { parcelId: incomplete.id },
  );
  assert.equal(missingDelivery.status, 409);
  assert.equal((await missingDelivery.json() as { error: { code: string } }).error.code, "MOCK_RECOVERY_DELIVERY_NOT_CONFIRMED");
  assert.equal((await testApp.device.readState()).parcelPresent, null);

  await prisma.parcelStatusHistory.deleteMany({ where: { parcelId: incomplete.id } });
  await prisma.parcel.delete({ where: { id: incomplete.id } });
  const { parcel, deliverySessionId } = await seedReadyParcelWithCompletedDelivery(baseUrl, resident);
  const delivery = await prisma.accessSession.findUniqueOrThrow({ where: { id: deliverySessionId } });
  const collectionAt = new Date();
  const completedCollection = await prisma.accessSession.create({
    data: {
      parcelId: parcel.id,
      residentId: resident.id,
      type: "COLLECTION",
      status: "COMPLETED",
      expiresAt: new Date(collectionAt.getTime() + 10_000),
      completedAt: collectionAt,
      doorOpenedAt: collectionAt,
      doorClosedAt: collectionAt,
      parcelRemovedAt: collectionAt,
      lockSucceededAt: collectionAt,
      awaitingConfirmation: true,
    },
  });

  const collectionConflict = await residentPost(
    baseUrl,
    resident.cookie,
    "/api/mock-device/restore-occupied-scenario",
    { parcelId: parcel.id },
  );
  assert.equal(collectionConflict.status, 409);
  assert.equal((await collectionConflict.json() as { error: { code: string } }).error.code, "MOCK_RECOVERY_COLLECTION_CONFLICT");
  assert.equal((await prisma.accessSession.findUnique({ where: { id: completedCollection.id } }))?.awaitingConfirmation, true);
  assert.equal((await prisma.accessSession.findUnique({ where: { id: delivery.id } }))?.status, "COMPLETED");
  assert.equal((await prisma.parcel.findUnique({ where: { id: parcel.id } }))?.status, "READY_FOR_COLLECTION");
  assert.equal((await testApp.device.readState()).parcelPresent, null);
});
