import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import bcrypt from "bcryptjs";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import { TelegramBotApiSender } from "./notifications/telegram.js";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { SerialGuardianAdapter, validateCalibration, type RangeCalibration } from "./device/SerialGuardianAdapter.js";
import { GuardianWorkflowMonitor } from "./phase3/GuardianWorkflowMonitor.js";
import { createDeliveryQrRegistry } from "./routes/deliveryQr.js";

test("a QR retry preserves the original ticket and deadline without replaying an accepted or cancelled code", () => {
  let time = Date.now();
  const registry = createDeliveryQrRegistry(() => new Date(time));
  const key = randomUUID();
  const issue = (number = "A", request = key) => registry.issue(number, registry.revision, request);
  const first = issue()!;
  const expiry = first.ticket.expiresAt;
  time += 9_000;
  assert.equal(issue()?.payload, first.payload);
  assert.equal(issue()?.ticket.expiresAt, expiry);
  assert.equal(issue("B"), null);
  assert.equal(issue("A", randomUUID()), null);
  assert.equal(registry.issue("A"), null);
  const claimed = registry.claim(first.payload)!;
  assert.equal(issue(), null);
  claimed.state = "ACCEPTED";
  assert.equal(issue(), null);
  assert.equal(registry.claim(first.payload), undefined);
  const secondKey = randomUUID();
  const second = issue("B", secondKey)!;
  second.ticket.state = "CANCELLED";
  assert.equal(issue("B", secondKey), null);
  const thirdKey = randomUUID();
  const third = issue("C", thirdKey)!;
  time = third.ticket.expiresAt;
  assert.equal(issue("C", thirdKey), null);
  assert.equal(registry.claim(third.payload), undefined);
});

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

test("one observed lift with two contact edges never certifies a delivery or accepts a fleeting closure", async () => {
  // Replay the 12 Dec owner test through a simulated delivery. The real test had no parcel session.
  const h = fixture(0, { emptyBaselineCm: [16.45,17.73,19.02,16.45,16.45,16.45,16.45,16.45,16.45,16.45,16.45,19] });
  h.frames(3, "CLOSED", "READY", 959);
  assert.equal((await h.board.executeCommand({ commandId:"test", accessSessionId:"lift", action:"UNLOCK",
    expectedParcelPresent:false, expiresAt:new Date(h.now().getTime()+60_000) })).status, "ACKNOWLEDGED");
  h.open();
  h.frames(1, "CLOSED", "PULSE", 1090);
  h.frames(1, "CLOSED", "READY", 1015);
  assert.equal(h.board.evidence("lift")?.closedAt, null);
  h.open();
  h.frames(1, "UNKNOWN", "DOOR_NOT_CLOSED", 1016);
  h.frames(2, "CLOSED", "READY", 1166);
  assert.equal(h.board.evidence("lift")?.closedAt, null);
  h.frames(1, "CLOSED", "READY", 1166);
  assert.ok(h.board.evidence("lift")?.closedAt);
  assert.equal((await h.board.readState()).parcelPresent, false);
  h.frames(3, "CLOSED", "READY", 500);
  assert.equal(h.board.evidence("lift")?.confirmedAt, null);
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

test("an opening counter change cannot be mistaken for a pulse that expired without opening", async () => {
  const h = fixture();
  h.frames(3);
  assert.equal((await h.board.executeCommand({ commandId: "cmd", accessSessionId: "delivery",
    action: "UNLOCK", expectedParcelPresent: false, expiresAt: new Date(h.now().getTime() + 60_000) })).status, "ACKNOWLEDGED");
  h.tick(5000);
  // The switch opened and closed between host samples. The board still reports its incremented count.
  h.raw("PG1 4 1 CLOSED READY OFF 1100");
  assert.equal(h.board.evidence("delivery")?.openedAt, null);
  assert.equal(h.board.unopenedRelockAt("delivery"), null);
});

test("pickup accepts a stable slightly farther echo without changing box availability", async () => {
  const h = fixture(0, { emptyBaselineCm: Array<number>(12).fill(19.69) });
  h.frames(3, "CLOSED", "READY", 500);
  assert.equal((await h.board.executeCommand({ commandId: "pickup", accessSessionId: "pickup",
    action: "UNLOCK", expectedParcelPresent: true, expiresAt: new Date(h.now().getTime() + 60_000) })).status, "ACKNOWLEDGED");
  h.open();
  h.frames(3, "CLOSED", "NO_ECHO", 0);
  assert.equal(h.board.evidence("pickup")?.confirmedAt, null);
  h.frames(3, "CLOSED", "READY", 1075);
  assert.equal(h.board.evidence("pickup")?.confirmedAt, null);
  h.frames(2, "CLOSED", "READY", 1235);
  assert.equal(h.board.evidence("pickup")?.confirmedAt, null);
  h.frames(1, "CLOSED", "READY", 1235);
  assert.ok(h.board.evidence("pickup")?.confirmedAt);
  assert.equal((await h.board.readState()).parcelPresent, null);
});

test("a resident can confirm a failed pickup after a fresh closed and locked report even without an echo", async t => {
  const h = fixture();
  const email = `${randomUUID()}@example.test`, password = "manual-collection-password";
  const who = await prisma.resident.create({ data: { email, fullName: "Manual Pickup", passwordHash: await bcrypt.hash(password, 4) } });
  const createParcel = (status: "PENDING" | "READY_FOR_COLLECTION") => prisma.parcel.create({ data: {
    residentId: who.id, trackingNumber: randomUUID(), senderName: "Test", courierService: "Test", status,
  } });
  const parcel = await createParcel("READY_FOR_COLLECTION"), nextParcel = await createParcel("PENDING");
  const parcelIds = { in: [parcel.id, nextParcel.id] };
  const app = createApp({ deviceAdapter: h.board, now: h.now, telegramSender: telegram, requireDeliveryQr: true });
  const monitor = new GuardianWorkflowMonitor(prisma, h.board, telegram, h.now);
  const server = createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api";
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorResidentId: who.id }, { parcelId: parcelIds }] } });
    await prisma.notification.deleteMany({ where: { residentId: who.id } });
    await prisma.accessSession.deleteMany({ where: { parcelId: parcelIds } });
    await prisma.parcelStatusHistory.deleteMany({ where: { parcelId: parcelIds } });
    await prisma.parcel.deleteMany({ where: { id: parcelIds } });
    await prisma.residentSession.deleteMany({ where: { residentId: who.id } });
    await prisma.resident.delete({ where: { id: who.id } });
  });
  let cookie = "";
  const post = (path: string, body: unknown) => fetch(base + path, {
    method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body),
  });
  const logIn = await post("/auth/login", { email, password });
  assert.equal(logIn.status, 200);
  cookie = logIn.headers.get("set-cookie")!.split(";")[0];
  h.frames(3, "CLOSED", "READY", 500);
  const route = "/parcels/" + parcel.id + "/collection";
  const first = await post(route, {});
  assert.equal(first.status, 201);
  const firstId = (await first.json()).session.id;
  h.frames(10, "CLOSED", "PULSE", 500);
  await monitor.checkOnce();
  assert.equal(h.board.activeCycleId, firstId, "time alone cannot release the lock");
  h.frames(1, "CLOSED", "READY", 500);
  await monitor.checkOnce();
  assert.equal(h.board.activeCycleId, undefined);
  const missed = await (await fetch(base + "/parcels/" + parcel.id, { headers: { cookie } })).json();
  assert.equal(missed.parcel.status, "READY_FOR_COLLECTION");
  assert.equal(missed.parcel.collectionSession.status, "EXPIRED");
  assert.equal(missed.parcel.collectionSession.missedOpening, true);
  assert.equal(missed.parcel.collectionSession.manualConfirmationAvailable, false);
  assert.equal((await post(route + "/confirm", { sessionId: firstId, confirmRemoved: true })).status, 409);
  assert.equal(h.writes(), 1, "no automatic second pulse");
  const started = await post(route, {});
  assert.equal(started.status, 201);
  const sessionId = (await started.json()).session.id;
  const manual = () => post(route + "/confirm", { sessionId, confirmRemoved: true });
  assert.equal((await manual()).status, 409);
  h.open();
  await monitor.checkOnce();
  assert.equal((await manual()).status, 409);
  h.frames(32, "CLOSED", "NO_ECHO", 0);
  await monitor.checkOnce();
  const pending = await prisma.accessSession.findUniqueOrThrow({ where: { id: sessionId } });
  assert.equal(pending.status, "FAILED");
  assert.equal(pending.failureReason, "REMOVAL_NOT_CONFIRMED");
  const detail = await (await fetch(base + "/parcels/" + parcel.id, { headers: { cookie } })).json();
  assert.equal(detail.parcel.collectionSession.manualConfirmationAvailable, true);
  assert.equal((await post(route + "/confirm", { sessionId })).status, 409);
  h.tick(1600);
  assert.equal((await manual()).status, 409, "stale telemetry cannot confirm a pickup");
  h.frames(3, "CLOSED", "NO_ECHO", 0);
  assert.equal((await manual()).status, 200);
  assert.equal((await prisma.parcel.findUniqueOrThrow({ where: { id: parcel.id } })).status, "COLLECTED");
  const finished = await prisma.accessSession.findUniqueOrThrow({ where: { id: sessionId } });
  assert.ok(finished.lockSucceededAt);
  assert.equal(finished.parcelRemovedAt, null);
  const log = await prisma.auditLog.findFirstOrThrow({ where: { accessSessionId: sessionId, eventType: "PARCEL_COLLECTED" } });
  assert.equal(JSON.parse(log.details!).method, "RESIDENT_ATTESTATION");
  assert.equal((await manual()).status, 409);
  const issue = () => post("/courier/delivery-qr", { trackingNumber: nextParcel.trackingNumber });
  assert.equal((await (await issue()).json()).error.code, "BOX_CONTENTS_UNKNOWN");
  h.frames(3);
  const ready = await issue();
  assert.equal(ready.status, 201);
  await post(`/courier/delivery-qr/${(await ready.json()).id}/cancel`, {});
  assert.equal(h.writes(), 2);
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

test("inspection does not infer parcel presence and requires board support when there is no echo", async () => {
  const sent: string[] = [];
  const board: SerialGuardianAdapter = new SerialGuardianAdapter(message => {
    sent.push(message);
    board.ingest("PG_ACK 5000");
  }, calibration);
  const inspect = () => board.executeCommand({ action: "CONSOLE_UNLOCK", commandId: randomUUID(),
    accessSessionId: "test", expiresAt: new Date(Date.now() + 5000) });
  board.ingest("PG_TIMING_V1 pulse_ms=5000 cooldown_ms=0 state=NO_ECHO");
  board.ingest("PG1 1 0 CLOSED NO_ECHO OFF 0");
  assert.equal((await board.readState()).inspectionNeedsFirmware, true);
  assert.equal((await inspect()).status, "REJECTED");
  board.ingest("PG_CAPS_V1 inspection=1");
  assert.equal((await board.readState()).unlockReady, false);
  assert.equal((await board.readState()).inspectionReady, true);
  for (const action of ["MANUAL_UNLOCK", "UNLOCK"] as const) {
    assert.equal((await board.executeCommand({ action, expectedParcelPresent: false, commandId: randomUUID(),
      accessSessionId: "test", expiresAt: new Date(Date.now() + 5000) })).status, "REJECTED");
  }
  assert.equal((await inspect()).status, "ACKNOWLEDGED");
  assert.equal((await board.readState()).parcelPresent, null);
  assert.equal((await inspect()).status, "REJECTED");
  board.ingest("PG1 2 1 OPEN DOOR_NOT_CLOSED OFF 0");
  assert.equal((await inspect()).status, "REJECTED");
  board.ingest("PG1 3 1 CLOSED COOLDOWN OFF 0");
  assert.equal((await inspect()).status, "REJECTED");
  board.disconnect();
  assert.equal((await inspect()).status, "UNAVAILABLE");
  assert.deepEqual(sent, ["inspect"]);
});

test("console inspection never retries a refusal or accepts an acknowledgement after the door opens", async () => {
  for (const refusal of [true, false]) {
    const sent: string[] = [];
    const board: SerialGuardianAdapter = new SerialGuardianAdapter(message => {
      sent.push(message);
      if (refusal) board.ingest("PG_REFUSED NO_ECHO");
      else {
        board.ingest("PG1 2 1 OPEN DOOR_NOT_CLOSED OFF 0");
        board.ingest("PG_ACK 5000");
      }
    }, calibration);
    board.ingest("PG_TIMING_V1 pulse_ms=5000 cooldown_ms=0 state=READY");
    board.ingest("PG1 1 0 CLOSED READY OFF 3416");
    const result = await board.executeCommand({ action: "CONSOLE_UNLOCK", commandId: randomUUID(),
      accessSessionId: "test", expiresAt: new Date(Date.now() + 5000) });
    assert.notEqual(result.status, "ACKNOWLEDGED");
    assert.deepEqual(sent, ["pulse"]);
  }
});

test("with the camera unavailable, only the local owner can unlock or mute and Courier stays paused", async t => {
  const h = fixture();
  h.raw("PG_CAPS_V1 mute=1");
  const password = "owner-control-test-password";
  const passwordHash = await bcrypt.hash(password, 4);
  const people = await Promise.all(["owner", "other"].map(fullName => prisma.resident.create({
    data: { email: `${randomUUID()}@example.test`, fullName, passwordHash },
  })));
  const [owner, other] = people;
  const ids = people.map(person => person.id);
  const consoleKey = randomUUID();
  const app = createApp({ deviceAdapter: h.board, telegramSender: telegram, now: h.now, consoleKey,
    boxOwnerResidentId: owner.id, sessionCookieSecure: false, requireDeliveryQr: true, courierCameraDisabled: true });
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
  const inspect = (cookie = ownerCookie, headers: Record<string,string> = {}) =>
    fetch(base + "/box-owner/unlock", { method: "POST",
      headers: { cookie, "content-type": "application/json", "x-guardian-console": consoleKey, ...headers },
      body: JSON.stringify({ purpose: "OWNER_CONSOLE" }) });
  const control = (cookie: string, action: "unlock" | "mute") =>
    fetch(base + "/box-owner/" + action, { method: "POST", headers: { cookie } });
  h.frames(3);
  const parcel = await prisma.parcel.create({ data: { trackingNumber: randomUUID(), senderName: "Test sender",
    courierService: "Test courier", residentId: owner.id } });
  for (const [path, body] of [
    ["delivery-qr", { trackingNumber: parcel.trackingNumber }],
    ["verify-qr", {}],
  ] as const) {
    const rejected = await fetch(base + "/courier/" + path, { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal(rejected.status, 503);
    assert.equal((await rejected.json()).error.code, "BOX_CAMERA_UNAVAILABLE");
  }
  assert.equal((await control("", "unlock")).status, 401);
  assert.equal((await control(otherCookie, "unlock")).status, 403);
  assert.equal((await control(otherCookie, "mute")).status, 403);
  assert.equal((await fetch(base + "/box-owner/unlock", { method: "POST",
    headers: { cookie: ownerCookie, origin: "https://example.test" } })).status, 403);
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
  const mutedState = await fetch(base + "/device-state", { headers: { cookie: ownerCookie } });
  const muted = (await mutedState.json()).deviceState.doorGuide;
  assert.equal(muted.alarm, "MUTED");
  assert.equal(muted.remainingMs, null);
  h.frames(3);
  await prisma.accessSession.create({ data: { parcelId: parcel.id, residentId: owner.id,
    type: "COLLECTION", status: "ACTIVE", expiresAt: new Date(h.now().getTime() + 30_000) } });
  assert.equal((await control(ownerCookie, "unlock")).status, 409);
  assert.equal((await inspect()).status, 409, "active collection");
  await prisma.accessSession.deleteMany({ where: { parcelId: parcel.id } });
  h.tick(2_000);
  assert.equal((await control(ownerCookie, "unlock")).status, 409);
  assert.equal((await inspect()).status, 409, "stale telemetry");
  h.frames(3, "CLOSED", "READY", 3416);
  assert.equal((await control(ownerCookie, "unlock")).status, 409, "web control still checks contents");
  assert.equal((await inspect(otherCookie)).status, 403);
  assert.equal((await inspect(ownerCookie, { "x-guardian-console": randomUUID() })).status, 403);
  assert.equal((await inspect(ownerCookie, { "x-guardian-live-share": "1" })).status, 403);
  assert.equal((await inspect(ownerCookie, { origin: "http://127.0.0.1:3000" })).status, 403);
  assert.equal(h.writes(), 1);
  assert.equal((await inspect()).status, 200);
  assert.equal(h.writes(), 2);
  assert.equal((await prisma.parcel.findUniqueOrThrow({ where: { id: parcel.id } })).status, "PENDING");
  assert.equal(h.board.activeCycleId, undefined);
  assert.equal(await prisma.auditLog.count({ where: { actorResidentId: owner.id,
    eventType: "BOX_OWNER_MANUAL_UNLOCK", details: { contains: "OWNER_CONSOLE" } } }), 1);
});

test("Windows console uses a private owner session and the simulated PG1 command guards",
  { skip: process.platform !== "win32" }, async t => {
    const h = fixture(0, { emptyBaselineCm: [17.73, 17.75, 19.02, 20.31, 20.32].flatMap(x => [x,x,x]) });
    h.raw("PG_CAPS_V1 mute=1");
    const password = randomUUID();
    const consoleKey = randomUUID();
    const passwordHash = await bcrypt.hash(password, 4);
    const residents = await Promise.all(["owner", "guest"].map(fullName => prisma.resident.create({
      data: { email: `${randomUUID()}@example.test`, fullName, passwordHash },
    })));
    const ids = residents.map(person => person.id);
    const app = createApp({ deviceAdapter: h.board, now: h.now, telegramSender: telegram, consoleKey,
      boxOwnerResidentId: ids[0], sessionCookieSecure: false, requireDeliveryQr: true, courierCameraDisabled: true });
    const server = createServer(app).listen(0, "127.0.0.1");
    t.after(async () => {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await prisma.auditLog.deleteMany({ where: { actorResidentId: { in: ids } } });
      await prisma.residentSession.deleteMany({ where: { residentId: { in: ids } } });
      await prisma.resident.deleteMany({ where: { id: { in: ids } } });
    });
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const run = async (action: string) => {
      const result = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive",
        "-ExecutionPolicy", "Bypass", "-Command", `
        $ErrorActionPreference='Stop'
        Add-Type -AssemblyName System.Net.Http
        . ./scripts/guardian-console-controls.ps1
        $script:consoleKey=$env:PG_TEST_CONSOLE_KEY
        $browserUrl='http://127.0.0.1:${address.port}'
        $jobs=@{Server=@{Process=@{HasExited=$false}}}
        $script:mode='Live'; $script:announced=$true
        function Set-LaunchStatus($title,$detail) { $script:result=$title }
        function Log($message) {}
        try {
          Connect-ConsoleOwner $env:PG_TEST_USER $env:PG_TEST_PASSWORD
          throw 'Guest was allowed'
        } catch { if ($_.Exception.Message -notlike 'Only the box owner*') { throw } }
        if ($script:ownerClient) { throw 'Guest retained a session' }
        Connect-ConsoleOwner $env:PG_TEST_OWNER $env:PG_TEST_PASSWORD
        $script:mode='Rehearsal'
        Start-ConsoleOwnerRequest unlock
        if ($script:ownerRequest) { throw 'Practice sent a command' }
        $script:mode='Live'
        if ('${action}' -eq 'card') {
          $camera=[pscustomobject]@{name='camera'}
          Complete-OwnerCardTest $camera
          if ($script:ownerRequest) { throw 'Unarmed camera issued a command' }
          $script:cardTest=@{camera=$camera;server=$jobs.Server;client=$script:ownerClient;clock=@{Elapsed=[timespan]::FromSeconds(30)}}
          Complete-OwnerCardTest $camera
          if ($script:ownerRequest -or $script:cardTest) { throw 'Expired camera test accepted' }
          $script:cardTest=@{camera=$camera;server=$jobs.Server;client=$script:ownerClient;clock=[Diagnostics.Stopwatch]::StartNew()}
          Complete-OwnerCardTest ([pscustomobject]@{name='unrelated'})
          if ($script:ownerRequest) { throw 'Other camera job issued a command' }
          Complete-OwnerCardTest $camera
          if ($script:cardTest) { throw 'Camera test remained active' }
          Complete-OwnerCardTest $camera
        } else {
          Start-ConsoleOwnerRequest ${action}
          Start-ConsoleOwnerRequest ${action}
        }
        if (!$script:ownerRequest.task.Wait(6000)) { throw 'Missing response' }
        Receive-ConsoleOwnerResult
        Disconnect-ConsoleOwner
        Write-Output $script:result
      `], { timeout: 20_000, windowsHide: true, env: { ...process.env, PG_TEST_USER: residents[1].email,
        PG_TEST_OWNER: residents[0].email, PG_TEST_PASSWORD: password, PG_TEST_CONSOLE_KEY: consoleKey } });
      return result.stdout.trim();
    };
    for (const echo of [3416,3415,3416,3415,3416,3417,3417,3416,3415,3415,3416,3416,3415,3415,3415,3416,
      3416,3416,3416,3439,3415,3416,3415,3417,3415,3416,3439,3416,3416,3417,3416,3416]) {
      h.frames(1, "CLOSED", "READY", echo);
    }
    assert.equal((await h.board.readState()).parcelPresent, null);
    assert.equal(await run("card"), "Box control not confirmed");
    assert.equal(h.writes(), 0);
    assert.match(await run("unlock"), /^Unlock confirmed/);
    assert.equal(h.writes(), 1);
    h.open();
    h.frames(1, "OPEN", "DOOR_NOT_CLOSED", 0, "ON");
    assert.equal(await run("mute"), "Buzzer off");
    assert.equal(h.mutes(), 1);
    assert.equal(await run("unlock"), "Box control not confirmed");
    assert.equal(h.writes(), 1);
    h.frames(3, "CLOSED", "READY", 500);
    assert.equal(await run("card"), "Box control not confirmed");
    assert.equal(h.writes(), 1);
    h.frames(3);
    assert.match(await run("card"), /^Unlock confirmed/);
    assert.equal(h.writes(), 2);
    assert.equal(await prisma.auditLog.count({ where: { actorResidentId: ids[0], eventType: "BOX_OWNER_MANUAL_UNLOCK",
      details: { contains: "OWNER_CARD_TEST" } } }), 1);
    assert.equal(await prisma.accessSession.count({ where: { residentId: ids[0] } }), 0);
    assert.equal(await prisma.residentSession.count({ where: { residentId: { in: ids } } }), 0);
  });

test("trusted Windows console controls use the live run key without a resident login",
  { skip: process.platform !== "win32" }, async t => {
    const h = fixture();
    h.raw("PG_CAPS_V1 mute=1");
    const owner = await prisma.resident.create({ data: { email: randomUUID() + "@example.test",
      fullName: "Console test", passwordHash: await bcrypt.hash(randomUUID(), 4) } });
    const consoleKey = randomUUID();
    const app = createApp({ deviceAdapter: h.board, now: h.now, telegramSender: telegram,
      boxOwnerResidentId: owner.id, consoleKey, localConsoleEnabled: true, sessionCookieSecure: false });
    const server = createServer(app).listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = "http://127.0.0.1:" + addr.port;
    const logFilter = { actorType: "LOCAL_CONSOLE", createdAt: { gte: new Date(Date.now() - 1000) } };
    t.after(async () => {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await prisma.auditLog.deleteMany({ where: logFilter });
      await prisma.resident.delete({ where: { id: owner.id } });
    });
    const post = (path: string, headers: Record<string, string> = {}) => fetch(base + "/api/" + path, {
      method: "POST", headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ purpose: "OWNER_CONSOLE" }),
    });
    h.frames(3);
    const key = { "x-guardian-console": consoleKey };
    const invalidHeaders: Record<string, string>[] = [{}, { "x-guardian-console": "wrong" }, { ...key, cookie: "test=1" },
      { ...key, origin: "http://localhost:3000" }, { ...key, "x-guardian-live-share": "1" }];
    for (const invalid of invalidHeaders) {
      assert.equal((await post("local-console/unlock", invalid)).status, 403);
    }
    assert.equal((await post("box-owner/unlock", key)).status, 401);
    assert.equal((await post("local-console/management", key)).status, 404);
    assert.equal(h.writes(), 0);
    const run = async (action: "unlock" | "mute" | "card") => {
      const result = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive",
        "-ExecutionPolicy", "Bypass", "-Command", `
        $ErrorActionPreference='Stop'
        Add-Type -AssemblyName System.Net.Http
        . ./scripts/guardian-console-controls.ps1
        $script:consoleKey=$env:PG_TEST_CONSOLE_KEY
        $script:localConsole=$true
        $browserUrl='http://127.0.0.1:${addr.port}'
        $jobs=@{Server=@{Process=@{HasExited=$false}}}
        $script:mode='Live'; $script:announced=$true
        function Set-LaunchStatus($title,$detail) { $script:result=$title }
        function Log($message) {}
        function Show-ConsoleOwnerLogin { throw 'Sign-in dialog requested' }
        if (!(Confirm-ConsoleAccess)) { throw 'Expected local access' }
        Start-ConsoleOwnerRequest ${action === "card" ? "unlock -CardTest" : action}
        if (!$script:ownerRequest.task.Wait(6000)) { throw 'Missing reply' }
        Receive-ConsoleOwnerResult
        Disconnect-ConsoleOwner
        Write-Output $script:result
      `], { timeout: 20_000, windowsHide: true, env: { ...process.env, PG_TEST_CONSOLE_KEY: consoleKey } });
      return result.stdout.trim();
    };
    h.frames(3, "CLOSED", "NO_ECHO", 0);
    assert.equal(await run("unlock"), "Box control not confirmed");
    assert.equal(h.writes(), 0);
    h.frames(3, "CLOSED", "READY", 3416);
    assert.match(await run("unlock"), /^Unlock confirmed/);
    h.open();
    h.frames(1, "OPEN", "DOOR_NOT_CLOSED", 0, "ON");
    assert.equal(await run("mute"), "Buzzer off");
    h.frames(3);
    assert.match(await run("card"), /^Unlock confirmed/);
    assert.equal(h.writes(), 2);
    assert.equal(h.mutes(), 1);
    assert.equal(await prisma.residentSession.count({ where: { residentId: owner.id } }), 0);
    assert.equal(await prisma.auditLog.count({ where: { ...logFilter, actorResidentId: null } }), 3);
  });

test("owner recovery removes the selected parcel from workflows without issuing any device command", async t => {
  const h = fixture();
  const password = "owner-recovery-test-password";
  const passwordHash = await bcrypt.hash(password, 4);
  const [owner, other] = await Promise.all(["Recovery owner", "Another resident"].map(fullName => prisma.resident.create({
    data: { email: `${randomUUID()}@example.test`, fullName, passwordHash },
  })));
  const people = [owner.id, other.id];
  const app = createApp({ deviceAdapter: h.board, telegramSender: telegram, now: h.now,
    boxOwnerResidentId: owner.id, sessionCookieSecure: false, requireDeliveryQr: true });
  const server = createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api";
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await prisma.auditLog.deleteMany({ where: { actorResidentId: { in: people } } });
    await prisma.notification.deleteMany({ where: { residentId: { in: people } } });
    await prisma.accessSession.deleteMany({ where: { parcel: { residentId: { in: people } } } });
    await prisma.parcelStatusHistory.deleteMany({ where: { parcel: { residentId: { in: people } } } });
    await prisma.parcel.deleteMany({ where: { residentId: { in: people } } });
    await prisma.residentSession.deleteMany({ where: { residentId: { in: people } } });
    await prisma.resident.deleteMany({ where: { id: { in: people } } });
  });
  async function request(path: string, method = "GET", cookie = "", body?: unknown) {
    return fetch(base + path, { method, headers: { cookie, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body) });
  }
  async function login(email: string) {
    const response = await request("/auth/login", "POST", "", { email, password });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")!.split(";", 1)[0];
  }
  const [ownerCookie, otherCookie] = await Promise.all([login(owner.email), login(other.email)]);
  const stuck = await prisma.parcel.create({ data: { trackingNumber: randomUUID(), senderName: "Sender",
    courierService: "Courier", residentId: other.id, status: "READY_FOR_COLLECTION" } });
  const next = await prisma.parcel.create({ data: { trackingNumber: randomUUID(), senderName: "Sender",
    courierService: "Courier", residentId: owner.id } });
  const pickup = await prisma.accessSession.create({ data: { parcelId: stuck.id, residentId: other.id,
    type: "COLLECTION", status: "COMPLETED", awaitingConfirmation: true,
    parcelRemovedAt: h.now(), lockSucceededAt: h.now(), expiresAt: new Date(h.now().getTime() + 60_000) } });
  const management = "/box-owner/management";
  const reset = () => request(management + "/reset", "POST", ownerCookie);
  const remove = (cookie = ownerCookie) => request(management + "/parcels/" + stuck.id, "DELETE", cookie);
  const deleteOwn = (id: string, cookie = otherCookie) => request("/parcels/" + id, "DELETE", cookie);
  const issue = () => request("/courier/delivery-qr", "POST", "", { trackingNumber: next.trackingNumber });
  const errorCode = async (response: Response) => (await response.json()).error.code;
  assert.equal((await request(management)).status, 401);
  assert.equal((await request(management, "GET", otherCookie)).status, 403);
  assert.equal((await request(management + "/reset", "POST", otherCookie)).status, 403);
  assert.equal((await remove(otherCookie)).status, 403);
  assert.equal((await deleteOwn(stuck.id, "")).status, 401);
  assert.equal((await deleteOwn(stuck.id, ownerCookie)).status, 404);
  assert.equal(await errorCode(await deleteOwn(stuck.id)), "BOX_RECOVERY_BLOCKED", "resident cannot ignore unknown box state");
  assert.equal(await errorCode(await reset()), "BOX_RECOVERY_BLOCKED", "unknown sensor state");
  assert.equal(await errorCode(await remove()), "BOX_RECOVERY_BLOCKED");
  h.open();
  assert.match((await (await reset()).json()).error.message, /Close the door/);
  h.frames(3, "CLOSED", "READY", 500);
  assert.match((await (await remove()).json()).error.message, /detects a parcel/);
  assert.match((await (await deleteOwn(stuck.id)).json()).error.message, /detects a parcel/);
  h.frames(3);
  const listing = (await (await request(management, "GET", ownerCookie)).json()).parcels;
  assert.deepEqual(new Set(listing.map((item: { id: string }) => item.id)), new Set([stuck.id, next.id]));
  assert.deepEqual(listing.find((item: { id: string }) => item.id === stuck.id).resident, { email: other.email, fullName: other.fullName });
  assert.equal(await errorCode(await reset()), "BOX_RECOVERY_WAITING");
  assert.equal(await errorCode(await issue()), "BOX_AWAITING_COLLECTION");
  const active = await prisma.accessSession.create({ data: { parcelId: next.id,
    type: "DELIVERY", status: "ACTIVE", expiresAt: new Date(h.now().getTime() + 60_000) } });
  assert.equal(await errorCode(await remove()), "ACCESS_SESSION_ACTIVE");
  assert.equal(await errorCode(await deleteOwn(stuck.id)), "ACCESS_SESSION_ACTIVE");
  await prisma.accessSession.update({ where: { id: active.id }, data: { status: "EXPIRED" } });
  assert.equal((await remove()).status, 204);
  assert.equal((await remove()).status, 404);
  assert.equal((await request("/parcels/" + stuck.id, "GET", otherCookie)).status, 404);
  assert.deepEqual((await (await request("/parcels", "GET", otherCookie)).json()).parcels, []);
  assert.equal((await prisma.parcel.findUniqueOrThrow({ where: { id: stuck.id } })).status, "READY_FOR_COLLECTION");
  assert.equal((await prisma.accessSession.findUniqueOrThrow({ where: { id: pickup.id } })).awaitingConfirmation, false);
  assert.equal(await prisma.auditLog.count({ where: { parcelId: stuck.id, eventType: "BOX_OWNER_PARCEL_DELETED" } }), 1);
  assert.equal(await errorCode(await request("/parcels", "POST", otherCookie, {
    trackingNumber: stuck.trackingNumber, senderName: "Sender", courierService: "Courier",
  })), "TRACKING_NUMBER_ALREADY_USED");
  const issued = await issue();
  assert.equal(issued.status, 201);
  const { id } = await issued.json();
  assert.equal((await reset()).status, 204);
  assert.equal((await (await request("/courier/delivery-qr/" + id)).json()).state, "CANCELLED");
  assert.equal((await (await request("/courier/camera-demand")).json()).id, null);
  const replacement = await issue();
  assert.equal(replacement.status, 201);
  const secondQr = await replacement.json();
  assert.equal((await request(management + "/parcels/" + next.id, "DELETE", ownerCookie)).status, 204);
  assert.equal((await (await request("/courier/delivery-qr/" + secondQr.id)).json()).state, "CANCELLED");
  assert.equal((await issue()).status, 404);

  const pending = (await (await request("/parcels", "POST", otherCookie, {
    trackingNumber: randomUUID(), senderName: "Sender", courierService: "Courier",
  })).json()).parcel;
  const waitingQr = await request("/courier/delivery-qr", "POST", "", { trackingNumber: pending.trackingNumber });
  assert.equal(waitingQr.status, 201);
  const pendingTicket = await waitingQr.json();
  h.tick(1600);
  assert.equal((await deleteOwn(pending.id)).status, 204, "a new registration can be deleted offline");
  assert.equal((await (await request("/courier/delivery-qr/" + pendingTicket.id)).json()).state, "CANCELLED");
  assert.equal((await deleteOwn(pending.id)).status, 404);
  assert.deepEqual((await (await request("/notifications", "GET", otherCookie)).json()).notifications, []);
  assert.equal(await prisma.auditLog.count({ where: { parcelId: pending.id, eventType: "RESIDENT_PARCEL_DELETED" } }), 1);

  const delayed = await prisma.parcel.create({ data: { trackingNumber: randomUUID(), senderName: "Sender",
    courierService: "Courier", residentId: other.id, status: "VERIFIED" } });
  assert.equal(await errorCode(await deleteOwn(delayed.id)), "BOX_RECOVERY_BLOCKED");
  h.frames(3);
  assert.equal((await deleteOwn(delayed.id)).status, 204);
  assert.equal(h.writes(), 0);
  assert.equal(h.mutes(), 0);
});

test("Telegram rejects missing configuration, network errors, HTTP errors and unaccepted replies", async () => {
  const offline = async (): Promise<Response> => { throw new Error("network unavailable"); };
  const send = (request: typeof fetch, token?: string) =>
    new TelegramBotApiSender(token, request).sendMessage("123456", "Test notification");
  await assert.rejects(send(offline), /not configured/);
  await assert.rejects(send(offline, "fake"), /network unavailable/);
  await assert.rejects(send(async () => Response.json({ ok: false }, { status: 429 }), "fake"), /request failed/);
  await assert.rejects(send(async () => Response.json({ ok: false }), "fake"), /did not accept/);
  await assert.rejects(send(async () => new Response("invalid JSON"), "fake"), /did not accept/);
});

test("Guardian JPEG to resident collection uses the real API and simulated serial, never COM", async t => {
  const h = fixture(), id = randomUUID();
  // Exercise the real sender and database, but intercept all Bot API requests.
  const outbound: { chat_id: string; text: string }[] = [];
  const telegram = new TelegramBotApiSender("fixture", async (url, init) => {
    assert.equal(url, "https://api.telegram.org/botfixture/sendMessage");
    assert.equal(init?.method, "POST");
    outbound.push(JSON.parse(String(init?.body)));
    return Response.json({ ok: true, result: { message_id: outbound.length } });
  });
  const app = createApp({ deviceAdapter: h.board, telegramSender: telegram, now: h.now, sessionCookieSecure: false, doorOpenTimeoutMs: 10_000, requireDeliveryQr: true });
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
  const scan = async (value: string, origin?: string, camera = true) => {
    const png = PNG.sync.read(await QRCode.toBuffer(value, { width: 256 }));
    const image = jpeg.encode({ data: png.data, height: png.height, width: png.width }, 90).data;
    return fetch(base + "/api/courier/verify-qr", { method: "POST", headers: {
      "content-type": "image/jpeg", ...(camera ? {"x-guardian-camera": "1"} : {}), ...(origin ? {origin} : {}),
    }, body: Uint8Array.from(image) });
  };
  const display = async () => {
    const response = await fetch(base + "/api/courier/live-display");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };
  const owner = await person("owner-"), other = await person("other-");
  for (const [index, telegramChatId] of ["123456", "654321"].entries()) {
    await prisma.resident.update({ where: { id: people[index] }, data: { telegramChatId } });
  }
  const first = await parcel(owner, "PG-" + id), second = await parcel(other, "PG2-" + id);
  const firstStatus = async () => (await prisma.parcel.findUniqueOrThrow({ where: { id: first.id } })).status;
  const issue = (trackingNumber: string) => post("/api/courier/delivery-qr", { trackingNumber });
  async function ticket(trackingNumber: string) {
    const response = await issue(trackingNumber);
    assert.equal(response.status, 201);
    const { id, image } = await response.json();
    assert.match(image, /^data:image\/png;base64,/);
    return { id, qr: "PGD1_" + id };
  }
  const progress = async (id: string) => (await fetch(base + "/api/courier/delivery-qr/" + id)).json();
  const demand = async () => (await fetch(base + "/api/courier/camera-demand")).json();
  h.frames(3);
  assert.deepEqual(await display(), { stage: "SCAN" });
  assert.equal((await issue("UNKNOWN-" + id)).status, 404);
  h.open();
  assert.equal((await (await issue(first.trackingNumber)).json()).error.code, "BOX_LID_OPEN");
  h.frames(3, "CLOSED", "NO_ECHO", 0);
  assert.equal((await (await issue(first.trackingNumber)).json()).error.code, "BOX_CONTENTS_UNKNOWN");
  h.frames(3, "CLOSED", "READY", 500);
  assert.equal((await (await issue(first.trackingNumber)).json()).error.code, "BOX_OCCUPIED");
  h.frames(3);
  assert.equal((await scan(first.trackingNumber)).status, 409);
  assert.equal((await scan(first.trackingNumber, "https://other.example")).status, 403);
  assert.equal((await post("/api/courier/verify", { trackingNumber: first.trackingNumber })).status, 400);
  const requestId = randomUUID();
  const retryLostQr = () => post("/api/courier/delivery-qr", { trackingNumber: first.trackingNumber, requestId });
  const original = await retryLostQr();
  assert.equal(original.status, 201);
  const created = await original.json();
  assert.deepEqual(await (await retryLostQr()).json(), created);
  assert.equal((await issue(first.trackingNumber)).status, 409, "a different client cannot retrieve this ticket");
  const cancelled = { id: created.id, qr: "PGD1_" + created.id };
  assert.deepEqual(await demand(), { id: cancelled.id });
  assert.equal((await issue(second.trackingNumber)).status, 409);
  assert.equal((await post("/api/courier/delivery-qr/" + cancelled.id + "/cancel", {})).status, 204);
  assert.equal((await progress(cancelled.id)).state, "CANCELLED");
  assert.equal((await retryLostQr()).status, 409);
  assert.equal((await scan(cancelled.qr)).status, 409);
  const expired = await ticket(first.trackingNumber);
  h.tick(120_000);
  h.frames(3);
  assert.deepEqual(await demand(), { id: null });
  assert.equal((await progress(expired.id)).state, "EXPIRED");
  assert.equal((await scan(expired.qr)).status, 409);
  const pending = await ticket(first.trackingNumber);
  assert.equal((await scan(pending.qr, undefined, false)).status, 403);
  assert.deepEqual(await progress(pending.id), { state: "WAITING", cameraReady: false });
  assert.equal((await post("/api/courier/camera-ready", { id: pending.id })).status, 204);
  assert.deepEqual(await progress(pending.id), { state: "WAITING", cameraReady: true });
  assert.equal(h.writes(), 0);

  const scans = await Promise.all([scan(pending.qr), scan(pending.qr)]);
  assert.deepEqual(scans.map(r=>r.status).sort(), [201,409]);
  assert.equal(h.writes(), 1);
  assert.equal(await firstStatus(), "VERIFIED");
  assert.equal((await post("/api/courier/delivery-qr/" + pending.id + "/cancel", {})).status, 409);
  assert.equal((await progress(pending.id)).state, "ACCEPTED");
  assert.deepEqual(await display(), { stage: "OPEN" });
  assert.deepEqual(await demand(), { id: null });
  assert.equal((await progress(pending.id)).stage, "OPEN");
  assert.equal((await progress(pending.id)).openingRemainingMs, 5_000);
  const grant = (await scans.find(x=>x.status === 201)!.json()).session;
  const delivery = grant.id;
  const deliveryProgress = () => fetch(base + "/api/courier/session", { headers: { "x-access-session-token": grant.accessToken } });
  assert.equal((await fetch(base + "/api/courier/session")).status, 404);
  assert.equal((await (await deliveryProgress()).json()).status, "ACTIVE");
  h.open();
  await monitor.checkOnce();
  assert.deepEqual(await display(), { stage: "DEPOSIT" });
  const opening = (await progress(pending.id)).doorGuide;
  assert.equal(opening.door, "OPEN");
  assert.equal(opening.alarmDelayMs, 10_000);
  assert.equal(opening.remainingMs, 9_500);
  for (let i = 0; i < 20; i++) h.frames(1, "OPEN", "DOOR_NOT_CLOSED", 0, i === 19 ? "ON" : "OFF");
  const sounding = (await progress(pending.id)).doorGuide;
  assert.equal(sounding.alarm, "ON");
  assert.equal(sounding.remainingMs, null);
  await app.locals.doorOpenMonitor.checkOnce();
  await app.locals.doorOpenMonitor.checkOnce();
  assert.equal(outbound.length, 1, "one warning while the same door stays open");
  assert.match(outbound[0]!.text, /still open/);
  assert.equal(await prisma.auditLog.count({ where: { accessSessionId: delivery, eventType: "DOOR_OPEN_TOO_LONG" } }), 1);
  h.frames(2, "CLOSED", "READY", 500);
  await monitor.checkOnce();
  assert.deepEqual(await display(), { stage: "CHECKING" });
  assert.equal((await progress(pending.id)).doorGuide.door, "CLOSED");
  assert.equal(await firstStatus(), "VERIFIED");
  h.frames(1, "CLOSED", "READY", 500);
  await monitor.checkOnce();
  assert.deepEqual(await display(), { stage: "COMPLETE" });
  assert.equal((await progress(pending.id)).stage, "COMPLETE");
  assert.equal(await firstStatus(), "READY_FOR_COLLECTION");
  assert.equal(await prisma.notification.count({ where: { parcelId: first.id, channel: "WEBSITE", title: "Parcel ready for collection" } }), 1);
  assert.equal((await scan(first.trackingNumber)).status, 409);
  assert.equal((await scan(second.trackingNumber)).status, 409);
  assert.deepEqual(await (await deliveryProgress()).json(), {
    status:"COMPLETED", doorOpened:true, doorClosed:true, parcelStatus:"READY_FOR_COLLECTION",
  });
  assert.equal(h.writes(), 1);

  await monitor.checkOnce();
  assert.equal(outbound.length, 2, "one delivery notification after stable closure");
  assert.equal(outbound[1]!.text, "Parcel " + first.trackingNumber + " is ready for collection.");
  const collection = "/api/parcels/" + first.id + "/collection";
  assert.equal((await post(collection, {}, other)).status, 404);
  assert.equal((await post(collection, {})).status, 401);
  assert.equal(h.writes(), 1);
  const access = await post(collection, {}, owner);
  assert.equal(access.status, 201);
  const leftInside = (await access.json()).session.id as string;
  const confirm = (sessionId: string, cookie: string = owner) => post(collection + "/confirm", { sessionId }, cookie);
  assert.equal(h.writes(), 2);
  assert.equal((await confirm(leftInside)).status, 409);
  h.open();
  h.frames(31, "CLOSED", "READY", 500);
  await monitor.checkOnce();
  const unfinished = await prisma.accessSession.findUniqueOrThrow({ where: { id: leftInside } });
  assert.equal(unfinished.status, "FAILED");
  assert.equal(unfinished.failureReason, "REMOVAL_NOT_CONFIRMED");
  assert.equal(unfinished.awaitingConfirmation, false);
  assert.equal((await confirm(leftInside)).status, 409);
  assert.equal(await firstStatus(), "READY_FOR_COLLECTION");

  const reopened = await post(collection, {}, owner);
  assert.equal(reopened.status, 201);
  const olderReading = (await reopened.json()).session.id as string;
  h.open();
  h.frames(3, "CLOSED", "READY", 1100);
  await monitor.checkOnce();
  h.frames(3, "CLOSED", "READY", 500);
  assert.equal((await confirm(olderReading)).status, 409);
  assert.equal(await firstStatus(), "READY_FOR_COLLECTION");

  const finalPickup = await post(collection, {}, owner);
  assert.equal(finalPickup.status, 201);
  const sessionId = (await finalPickup.json()).session.id as string;
  assert.equal((await post(collection + "/confirm", { sessionId: leftInside, confirmRemoved: true }, owner)).status, 409);
  h.open();
  h.frames(3, "CLOSED", "READY", 1100);
  await monitor.checkOnce();
  assert.equal(await firstStatus(), "READY_FOR_COLLECTION");
  assert.equal((await confirm(olderReading)).status, 409);
  assert.equal((await confirm(sessionId, other)).status, 404);
  assert.equal(outbound.length, 2, "no collection notice before Resident confirmation");
  assert.equal((await confirm(sessionId)).status, 200);
  assert.equal((await confirm(sessionId)).status, 409);
  assert.equal(outbound[2]!.text, "Parcel " + first.trackingNumber + " was collected.");
  assert.deepEqual(outbound.map(item => item.chat_id), ["123456", "123456", "123456"]);
  assert.ok(outbound.every(item => item.text.includes(first.trackingNumber)));
  const notices = await prisma.notification.findMany({ where: { parcelId: first.id, channel: "TELEGRAM" } });
  assert.deepEqual(notices.map(n => n.category).sort(), ["COLLECTION", "DELIVERY", "SECURITY"]);
  assert.ok(notices.every(n => n.residentId === people[0] && n.status === "SENT" && n.sentAt));
  assert.equal(await firstStatus(), "COLLECTED");
  assert.equal((await scan(first.trackingNumber)).status, 409);
  assert.equal(h.writes(), 4);

  h.frames(1);
  const missedQr = await ticket(second.trackingNumber);
  const firstAttempt = await scan(missedQr.qr);
  assert.equal(firstAttempt.status, 201);
  const missedSession = (await firstAttempt.json()).session.id;
  h.frames(9, "CLOSED", "PULSE");
  await monitor.checkOnce();
  assert.equal((await progress(missedQr.id)).stage, "OPEN");
  h.frames(1, "CLOSED", "PULSE");
  await monitor.checkOnce();
  assert.equal((await progress(missedQr.id)).stage, "RELOCKING");
  assert.equal((await prisma.accessSession.findUniqueOrThrow({ where: { id: missedSession } })).status, "ACTIVE");
  h.tick(1600);
  await monitor.checkOnce();
  assert.equal((await prisma.accessSession.findUniqueOrThrow({ where: { id: missedSession } })).status, "ACTIVE",
    "stale telemetry cannot release the delivery");
  h.frames(3);
  await monitor.checkOnce();
  const missed = await prisma.accessSession.findUniqueOrThrow({ where: { id: missedSession } });
  assert.equal(missed.status, "EXPIRED");
  assert.equal(missed.failureReason, "OPEN_WINDOW_EXPIRED");
  assert.equal(missed.doorOpenedAt, null);
  assert.equal((await prisma.parcel.findUniqueOrThrow({ where: { id: second.id } })).status, "VERIFIED");
  assert.equal(await prisma.auditLog.count({ where: { accessSessionId: missedSession, eventType: "ACCESS_SESSION_EXPIRED" } }), 1);
  assert.deepEqual(await display(), { stage: "OPEN_TIMEOUT" });
  assert.equal((await progress(missedQr.id)).stage, "OPEN_TIMEOUT");
  assert.equal((await scan(missedQr.qr)).status, 409);
  assert.equal(h.writes(), 5, "a missed opening cannot send another pulse automatically");
  const retryable = await scan((await ticket(second.trackingNumber)).qr);
  assert.equal(retryable.status, 201);
  const emptyDelivery = (await retryable.json()).session.id;
  h.open();
  h.frames(31, "CLOSED", "READY", 1100);
  await monitor.checkOnce();
  assert.equal((await prisma.accessSession.findUniqueOrThrow({ where: { id: emptyDelivery } })).status, "FAILED");
  assert.equal((await prisma.parcel.findUniqueOrThrow({ where: { id: second.id } })).status, "VERIFIED");
  assert.deepEqual(await display(), { stage: "INCOMPLETE" });
  assert.equal((await scan((await ticket(second.trackingNumber)).qr)).status, 201, "an eligible retry can start once a closed, empty box is confirmed");
  assert.equal(h.writes(), 7);
  h.board.disconnect();
  const disconnected = await issue(second.trackingNumber);
  assert.equal(disconnected.status, 503);
  assert.equal((await disconnected.json()).error.code, "BOX_DISCONNECTED");
  assert.equal(h.writes(), 7);
});
