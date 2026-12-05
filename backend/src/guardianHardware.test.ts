import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import bcrypt from "bcryptjs";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { SerialGuardianAdapter, validateCalibration, type RangeCalibration } from "./device/SerialGuardianAdapter.js";
import { GuardianWorkflowMonitor } from "./phase3/GuardianWorkflowMonitor.js";

const calibration = { presentMax: 12, emptyMin: 18, emptyMax: 20 };
const telegram = { async sendMessage() { throw new Error("Outbound Telegram disabled in tests."); } };
function fixture(cooldownMs = 0, ranges: RangeCalibration = calibration) {
  let ms = Date.now(), seq = 0, openings = 0, writes = 0, mutes = 0;
  const now = () => new Date(ms);
  const board: SerialGuardianAdapter = new SerialGuardianAdapter(command => {
    if (command === "mute") { mutes++; board.ingest("PG_BUZZER_ACK OFF"); }
    else { writes++; board.ingest("PG_ACK 5000"); }
  }, ranges, now);
  board.ingest(`PG_TIMING_V1 pulse_ms=5000 cooldown_ms=${cooldownMs} state=READY`);
  function frames(n: number, door = "CLOSED", relay = "READY", echo = 1100, buzzer = "OFF") {
    for (let i = 0; i < n; i++) {
      ms += 500;
      board.ingest("PG1 " + (++seq) + " " + openings + " " + door + " " + relay + " " + buzzer + " " + echo);
    }
  }
  return { board, now, frames, writes: () => writes, open: () => { ++openings; frames(1, "OPEN", "PULSE", 0); },
    mutes: () => mutes, raw: (s: string) => board.ingest(s), tick: (amount: number) => { ms += amount; } };
}

test("serial guard requires fresh, consecutive calibrated samples and does not treat no echo as empty", async () => {
  assert.throws(() => validateCalibration({ presentMax: 19, emptyMin: 18, emptyMax: 20 }));
  const h = fixture(180000);
  const cmd = { commandId: "cmd", accessSessionId: "a", action: "UNLOCK" as const, expectedParcelPresent: false, expiresAt: new Date(h.now().getTime()+60_000) };
  h.frames(2);
  h.raw("PG1 2 0 CLOSED READY OFF 1100");
  assert.equal((await h.board.readState()).parcelPresent, null);
  h.frames(1, "CLOSED", "NO_ECHO", 0);
  h.frames(2);
  assert.equal((await h.board.executeCommand(cmd)).status, "REJECTED");
  h.frames(3, "CLOSED", "COOLDOWN");
  assert.equal((await h.board.executeCommand(cmd)).status, "REJECTED");
  h.frames(1);
  h.tick(1501);
  assert.equal((await h.board.executeCommand(cmd)).status, "UNAVAILABLE");
  h.frames(3);
  assert.equal((await h.board.executeCommand({...cmd, expectedParcelPresent: true})).status, "REJECTED");
  assert.equal(h.writes(), 0);
  assert.equal((await h.board.executeCommand(cmd)).status, "ACKNOWLEDGED");
  assert.equal((await h.board.executeCommand(cmd)).status, "REJECTED");
  h.frames(4, "CLOSED", "COOLDOWN", 500);
  assert.equal(h.board.evidence("a")?.confirmedAt, null, "presence without observed opening cannot finish");
  h.open();
  h.frames(3, "CLOSED", "PULSE", 500);
  assert.equal(h.board.evidence("a")?.confirmedAt, null, "powered relay cannot confirm relock");
  h.frames(2, "CLOSED", "COOLDOWN", 500);
  h.frames(1, "CLOSED", "NO_ECHO", 0);
  h.frames(2, "CLOSED", "COOLDOWN", 500);
  assert.equal(h.board.evidence("a")?.confirmedAt, null, "no echo breaks the consecutive run");
  h.frames(1, "CLOSED", "COOLDOWN", 500);
  assert.ok(h.board.evidence("a")?.confirmedAt);
  h.open();
  assert.equal(h.board.evidence("a")?.confirmedAt, null, "second opening invalidates the cycle");
  assert.equal(h.writes(), 1);
});

test("unconfirmed write is never automatically retried", async () => {
  let writes = 0;
  const board: SerialGuardianAdapter = new SerialGuardianAdapter(() => {
    writes++;
    board.disconnect();
  }, calibration);
  board.ingest("PG_TIMING_V1 pulse_ms=5000 cooldown_ms=0 state=READY");
  for (let i=1; i<=3; i++) board.ingest("PG1 " + i + " 0 CLOSED READY OFF 1100");
  const cmd = { commandId:"once", accessSessionId:"a", action:"UNLOCK" as const,
    expectedParcelPresent:false, expiresAt:new Date(Date.now()+60_000) };
  assert.equal((await board.executeCommand(cmd)).status, "UNAVAILABLE");
  assert.equal((await board.executeCommand(cmd)).status, "UNAVAILABLE");
  assert.equal(writes, 1);
  assert.equal(board.activeCycleId, undefined);
});

test("measured empty echoes confirm different parcel heights and leave unfamiliar echoes unknown", async () => {
  assert.throws(() => validateCalibration({ emptyBaselineCm: [19.69] }));
  const h = fixture(0, { emptyBaselineCm: [19.69, 37.54, 50.52, 19.69, 19.69, 19.69,
    37.54, 19.69, 37.54, 19.69, 50.54, 18.38] });
  h.frames(3, "CLOSED", "READY", 1148);
  assert.equal((await h.board.readState()).parcelPresent, false);
  h.frames(3, "CLOSED", "READY", 880);
  assert.equal((await h.board.readState()).parcelPresent, true);
  h.frames(3, "CLOSED", "READY", 600);
  assert.equal((await h.board.readState()).parcelPresent, true);
  h.frames(3, "CLOSED", "READY", 1000);
  assert.equal((await h.board.readState()).parcelPresent, null);
  h.frames(3, "CLOSED", "READY", 1700);
  assert.equal((await h.board.readState()).parcelPresent, null);
});

test("only the designated owner can unlock outside the parcel workflow and silence the physical buzzer", async t => {
  const h = fixture();
  h.raw("PG_CAPS_V1 mute=1");
  const password = "owner-control-test-password";
  const passwordHash = await bcrypt.hash(password, 4);
  const people = await Promise.all(["owner", "other"].map(fullName => prisma.resident.create({
    data: { email: `${randomUUID()}@example.test`, fullName, passwordHash },
  })));
  const [owner, other] = people;
  const ids = people.map(person => person.id);
  const app = createApp({ deviceAdapter: h.board, telegramSender: telegram, now: h.now,
    boxOwnerResidentId: owner.id, sessionCookieSecure: false });
  const server = createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api";
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await prisma.auditLog.deleteMany({ where: { actorResidentId: { in: ids } } });
    await prisma.accessSession.deleteMany({ where: { residentId: { in: ids } } });
    await prisma.parcel.deleteMany({ where: { residentId: { in: ids } } });
    await prisma.residentSession.deleteMany({ where: { residentId: { in: ids } } });
    await prisma.resident.deleteMany({ where: { id: { in: ids } } });
  });
  const login = async (email: string) => {
    const response = await fetch(base + "/auth/login", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }) });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")!.split(";", 1)[0];
  };
  const ownerCookie = await login(owner.email), otherCookie = await login(other.email);
  const control = (cookie: string, action: "unlock" | "mute") =>
    fetch(base + "/box-owner/" + action, { method: "POST", headers: { cookie } });
  h.frames(3);
  assert.equal((await control(otherCookie, "unlock")).status, 403);
  assert.equal((await control(otherCookie, "mute")).status, 403);
  assert.equal(h.writes(), 0);
  assert.equal((await control(ownerCookie, "unlock")).status, 200);
  assert.equal(h.writes(), 1);
  assert.equal(h.board.activeCycleId, undefined);
  assert.equal(await prisma.accessSession.count({ where: { residentId: owner.id } }), 0);

  h.open();
  h.frames(1, "OPEN", "DOOR_NOT_CLOSED", 0, "ON");
  assert.equal((await control(ownerCookie, "mute")).status, 200);
  assert.equal(h.mutes(), 1);
  assert.equal((await h.board.readState()).buzzerState, "OFF");
  h.frames(3);
  const parcel = await prisma.parcel.create({ data: { trackingNumber: randomUUID(), senderName: "Test sender",
    courierService: "Test courier", residentId: owner.id } });
  await prisma.accessSession.create({ data: { parcelId: parcel.id, residentId: owner.id,
    type: "COLLECTION", status: "ACTIVE", expiresAt: new Date(h.now().getTime() + 30_000) } });
  assert.equal((await control(ownerCookie, "unlock")).status, 409);
  assert.equal(h.writes(), 1);
});

test("Guardian JPEG to resident collection uses the real API and simulated serial, never COM", async t => {
  const h = fixture(), id = randomUUID();
  const app = createApp({ deviceAdapter: h.board, telegramSender: telegram, now: h.now, sessionCookieSecure: false, doorOpenTimeoutMs: 10_000 });
  const monitor = new GuardianWorkflowMonitor(prisma, h.board, telegram, h.now);
  const server = createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  const people: string[] = [];
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    const parcels = await prisma.parcel.findMany({ where: { residentId: { in: people } }, select: { id: true } });
    const parcelId = { in: parcels.map(p=>p.id) };
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorResidentId: { in: people } }, { parcelId }] } });
    await prisma.notification.deleteMany({ where: { residentId: { in: people } } });
    await prisma.accessSession.deleteMany({ where: { parcelId } });
    await prisma.parcelStatusHistory.deleteMany({ where: { parcelId } });
    await prisma.parcel.deleteMany({ where: { id: parcelId } });
    await prisma.residentSession.deleteMany({ where: { residentId: { in: people } } });
    await prisma.resident.deleteMany({ where: { id: { in: people } } });
    await prisma.$disconnect();
  });
  const post = (path: string, body: unknown, cookie = "") => fetch(base + path, { method: "POST",
    headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  async function person(prefix: string) {
    const creds = { email: prefix + id + "@example.test", password: "guardian-suite-password" };
    const reg = await post("/api/auth/register", { ...creds, fullName: "Guardian Resident" });
    assert.equal(reg.status, 201);
    people.push((await reg.json()).resident.id);
    const login = await post("/api/auth/login", creds);
    assert.equal(login.status, 200);
    return login.headers.get("set-cookie")!.split(";")[0]!;
  }
  async function parcel(cookie: string, trackingNumber: string) {
    const result = await post("/api/parcels", { trackingNumber, senderName: "Test sender", courierService: "Test courier" }, cookie);
    assert.equal(result.status, 201);
    return (await result.json()).parcel as { id: string; trackingNumber: string };
  }
  const scan = async (value: string, origin?: string) => {
    const png = PNG.sync.read(await QRCode.toBuffer(value, { width: 256 }));
    const image = jpeg.encode({ data: png.data, height: png.height, width: png.width }, 90).data;
    return fetch(base + "/api/courier/verify-qr", { method: "POST", headers: {
      "content-type": "image/jpeg", "x-guardian-camera": "1", ...(origin ? {origin} : {}),
    }, body: Uint8Array.from(image) });
  };
  const display = async () => {
    const response = await fetch(base + "/api/courier/live-display");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };
  const owner = await person("owner-"), other = await person("other-");
  const first = await parcel(owner, "PG-" + id), second = await parcel(other, "PG2-" + id);
  const firstStatus = async () => (await prisma.parcel.findUniqueOrThrow({ where: { id: first.id } })).status;
  h.frames(3);
  assert.deepEqual(await display(), { stage: "SCAN" });
  assert.equal((await scan("UNKNOWN-" + id)).status, 404);
  assert.deepEqual(await display(), { stage: "REJECTED" });
  assert.equal((await scan(first.trackingNumber, "https://other.example")).status, 403);
  assert.equal((await post("/api/courier/verify", { trackingNumber: first.trackingNumber })).status, 400);
  assert.equal(h.writes(), 0);

  const scans = await Promise.all([scan(first.trackingNumber), scan(first.trackingNumber)]);
  assert.deepEqual(scans.map(r=>r.status).sort(), [201,409]);
  assert.equal(h.writes(), 1);
  assert.equal(await firstStatus(), "VERIFIED");
  assert.deepEqual(await display(), { stage: "OPEN" });
  const grant = (await scans.find(x=>x.status === 201)!.json()).session;
  const delivery = grant.id;
  const deliveryProgress = () => fetch(base + "/api/courier/session", { headers: { "x-access-session-token": grant.accessToken } });
  assert.equal((await fetch(base + "/api/courier/session")).status, 404);
  assert.equal((await (await deliveryProgress()).json()).status, "ACTIVE");
  h.open();
  await monitor.checkOnce();
  assert.deepEqual(await display(), { stage: "DEPOSIT" });
  for (let i = 0; i < 20; i++) h.frames(1, "OPEN", "DOOR_NOT_CLOSED", 0, i === 19 ? "ON" : "OFF");
  await app.locals.doorOpenMonitor.checkOnce();
  assert.equal(await prisma.auditLog.count({ where: { accessSessionId: delivery, eventType: "DOOR_OPEN_TOO_LONG" } }), 1);
  h.frames(2, "CLOSED", "READY", 500);
  await monitor.checkOnce();
  assert.deepEqual(await display(), { stage: "CHECKING" });
  assert.equal(await firstStatus(), "VERIFIED");
  h.frames(1, "CLOSED", "READY", 500);
  await monitor.checkOnce();
  assert.deepEqual(await display(), { stage: "COMPLETE" });
  assert.equal(await firstStatus(), "READY_FOR_COLLECTION");
  assert.equal(await prisma.notification.count({ where: { parcelId: first.id, channel: "WEBSITE", title: "Parcel ready for collection" } }), 1);
  assert.equal((await scan(first.trackingNumber)).status, 409);
  assert.equal((await scan(second.trackingNumber)).status, 409);
  assert.deepEqual(await (await deliveryProgress()).json(), {
    status:"COMPLETED", doorOpened:true, doorClosed:true, parcelStatus:"READY_FOR_COLLECTION",
  });
  assert.equal(h.writes(), 1);

  const collection = "/api/parcels/" + first.id + "/collection";
  assert.equal((await post(collection, {}, other)).status, 404);
  assert.equal((await post(collection, {})).status, 401);
  assert.equal(h.writes(), 1);
  const access = await post(collection, {}, owner);
  assert.equal(access.status, 201);
  const sessionId = (await access.json()).session.id as string;
  const confirm = (cookie: string) => post(collection + "/confirm", { sessionId }, cookie);
  assert.equal(h.writes(), 2);
  assert.equal((await confirm(owner)).status, 409);
  h.open();
  h.frames(3, "CLOSED", "READY", 1100);
  await monitor.checkOnce();
  assert.equal(await firstStatus(), "READY_FOR_COLLECTION");
  assert.equal((await confirm(other)).status, 404);
  assert.equal((await confirm(owner)).status, 200);
  assert.equal(await firstStatus(), "COLLECTED");
  assert.equal((await scan(first.trackingNumber)).status, 409);
  assert.equal(h.writes(), 2);

  h.frames(1);
  const retryable = await scan(second.trackingNumber);
  assert.equal(retryable.status, 201);
  const emptyDelivery = (await retryable.json()).session.id;
  h.tick(5000);
  assert.deepEqual(await display(), { stage: "INCOMPLETE" });
  h.frames(1);
  h.open();
  h.frames(31, "CLOSED", "READY", 1100);
  await monitor.checkOnce();
  assert.equal((await prisma.accessSession.findUniqueOrThrow({ where: { id: emptyDelivery } })).status, "FAILED");
  assert.equal((await prisma.parcel.findUniqueOrThrow({ where: { id: second.id } })).status, "VERIFIED");
  assert.deepEqual(await display(), { stage: "INCOMPLETE" });
  assert.equal((await scan(second.trackingNumber)).status, 201, "an eligible retry can start once a closed, empty box is confirmed");
  assert.equal(h.writes(), 4);
});
