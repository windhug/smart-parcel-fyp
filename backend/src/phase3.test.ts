import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import test from "node:test";
import type { DeviceCommand, DeviceCommandResult } from "./device/DeviceAdapter.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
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

function createTestAppWithMockEvents(options: Parameters<typeof createApp>[0]) {
  const previousNodeEnvironment = process.env.NODE_ENV;
  const previousMockDeviceFlag = process.env.ENABLE_MOCK_DEVICE_EVENTS;
  process.env.NODE_ENV = "test";
  process.env.ENABLE_MOCK_DEVICE_EVENTS = "true";
  try {
    return createApp(options);
  } finally {
    if (previousNodeEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnvironment;
    if (previousMockDeviceFlag === undefined) delete process.env.ENABLE_MOCK_DEVICE_EVENTS;
    else process.env.ENABLE_MOCK_DEVICE_EVENTS = previousMockDeviceFlag;
  }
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

test("door-open timeout activates the mock buzzer and records independent Resident/Telegram alerts", async (context) => {
  const testApp = harness({ doorTimeoutMs: 1_000 });
  const { server, baseUrl } = await testApp.start();
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl);
  residentIds.push(resident.id);
  const profileResponse = await fetch(`${baseUrl}/api/profile`, {
    method: "PATCH", headers: { Cookie: resident.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ telegramChatId: "123456" }),
  });
  assert.equal(profileResponse.status, 200, "Resident can save an optional Telegram destination");
  assert.equal((await profileResponse.json() as { resident: { telegramChatId: string } }).resident.telegramChatId, "123456");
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
