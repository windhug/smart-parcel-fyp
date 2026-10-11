import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import type { DeviceAdapter, DeviceCommand, DeviceCommandResult, DeviceSnapshot } from "./device/DeviceAdapter.js";
import { DeviceStateBoundary, DEVICE_STATE_ROW_ID, classifyDeviceFreshness } from "./device/DeviceStateBoundary.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
import { NotConfiguredDeviceAdapter } from "./device/NotConfiguredDeviceAdapter.js";
import { secureCookiesByDefault } from "./auth/residentSession.js";
import { prisma } from "./lib/prisma.js";
import { assessBoxState } from "./phase3/boxState.js";
import { failInterruptedAccessSessions } from "./phase3/startupRecovery.js";

const reportTime = new Date("2026-10-11T12:00:00.000Z");
const confirmedState: Partial<DeviceSnapshot> = {
  connectionStatus: "CONNECTED",
  parcelPresent: false,
  doorState: "CLOSED",
  lockState: "LOCKED",
  buzzerState: "OFF",
  observedAt: reportTime,
  receivedAt: reportTime,
};

test("device freshness blocks old, post-restart, and incomplete reports", () => {
  const current = {
    source: "MOCK" as const,
    connectionStatus: "CONNECTED" as const,
    parcelPresent: false,
    doorState: "CLOSED" as const,
    lockState: "LOCKED" as const,
    buzzerState: "OFF" as const,
    observedAt: reportTime,
    receivedAt: reportTime,
  };
  assert.equal(classifyDeviceFreshness(current, reportTime, reportTime, 30_000), "CURRENT");
  assert.equal(classifyDeviceFreshness(current, new Date(reportTime.getTime() + 30_001), reportTime, 30_000), "STALE");
  assert.equal(classifyDeviceFreshness(current, reportTime, new Date(reportTime.getTime() + 1), 30_000), "STALE");
  assert.equal(classifyDeviceFreshness({ ...current, connectionStatus: "DISCONNECTED" }, reportTime, reportTime, 30_000), "UNKNOWN");
  assert.equal(classifyDeviceFreshness({ ...current, parcelPresent: null }, reportTime, reportTime, 30_000), "UNKNOWN");
});

test("persisted device state remains stale information after a new backend boundary starts", async (context) => {
  await prisma.deviceState.deleteMany({ where: { id: DEVICE_STATE_ROW_ID } });
  context.after(async () => { await prisma.deviceState.deleteMany({ where: { id: DEVICE_STATE_ROW_ID } }); });
  const now = () => new Date(reportTime);
  const mock = new MockDeviceAdapter({ now, initialState: confirmedState });
  const firstProcess = new DeviceStateBoundary(mock, prisma, now, 30_000);
  const current = await firstProcess.readState();
  assert.equal(current.freshness, "CURRENT");
  assert.ok(await prisma.deviceState.findUnique({ where: { id: DEVICE_STATE_ROW_ID } }));

  const restartedProcess = new DeviceStateBoundary(new NotConfiguredDeviceAdapter(now), prisma, now, 30_000);
  const afterRestart = await restartedProcess.readState();
  assert.equal(afterRestart.freshness, "UNKNOWN");
  assert.equal(afterRestart.source, "NOT_CONFIGURED");
  assert.equal(assessBoxState(afterRestart, false).available, false);
  const lastKnown = await restartedProcess.readLastKnownState();
  assert.equal(lastKnown?.parcelPresent, false);
  assert.equal(lastKnown?.doorState, "CLOSED");
  assert.equal(lastKnown?.lockState, "LOCKED");
});

test("out-of-order device reports cannot replace a newer current report", async (context) => {
  await prisma.deviceState.deleteMany({ where: { id: DEVICE_STATE_ROW_ID } });
  context.after(async () => { await prisma.deviceState.deleteMany({ where: { id: DEVICE_STATE_ROW_ID } }); });
  let currentTime = new Date(reportTime);
  const now = () => new Date(currentTime);
  const mock = new MockDeviceAdapter({ now, initialState: confirmedState });
  const boundary = new DeviceStateBoundary(mock, prisma, now, 30_000);
  assert.equal((await boundary.readState()).freshness, "CURRENT");

  currentTime = new Date(reportTime.getTime() + 10_000);
  mock.setState({ parcelPresent: true, observedAt: currentTime, receivedAt: currentTime });
  assert.equal((await boundary.readState()).freshness, "CURRENT");

  const delayedTime = new Date(reportTime.getTime() + 5_000);
  mock.setState({ parcelPresent: false, observedAt: delayedTime, receivedAt: delayedTime });
  assert.equal((await boundary.readState()).freshness, "STALE");
  const lastKnown = await boundary.readLastKnownState();
  assert.equal(lastKnown?.parcelPresent, true);
  assert.equal(lastKnown?.receivedAt.getTime(), currentTime.getTime());
});

test("device read and command exceptions become safe unavailable results", async () => {
  const brokenAdapter: DeviceAdapter = {
    source: "DEVICE",
    async readState() { throw new Error("transport detail must not escape"); },
    async executeCommand(_command: DeviceCommand): Promise<DeviceCommandResult> { throw new Error("transport detail"); },
  };
  const boundary = new DeviceStateBoundary(brokenAdapter, prisma, () => new Date(reportTime), 30_000);
  const snapshot = await boundary.readState();
  assert.equal(snapshot.freshness, "UNKNOWN");
  assert.equal(snapshot.errorCode, "READ_FAILED");
  assert.equal(snapshot.connectionStatus, "UNKNOWN");
  const command = await boundary.executeCommand({
    commandId: "command-1",
    accessSessionId: "session-1",
    action: "UNLOCK",
    expiresAt: new Date(reportTime.getTime() + 60_000),
  });
  assert.equal(command.status, "UNAVAILABLE");
  assert.equal("reason" in command ? command.reason : undefined, "DEVICE_ERROR");
});

test("backend restart fails incomplete access sessions without advancing parcel status", async (context) => {
  const email = `phase4-recovery-${randomBytes(8).toString("hex")}@example.test`;
  const resident = await prisma.resident.create({ data: { email, passwordHash: "not-used", fullName: "Recovery Test" } });
  const parcel = await prisma.parcel.create({
    data: {
      residentId: resident.id,
      trackingNumber: `P4-${randomBytes(8).toString("hex")}`,
      senderName: "Test sender",
      courierService: "Test courier",
      status: "READY_FOR_COLLECTION",
    },
  });
  const session = await prisma.accessSession.create({
    data: {
      parcelId: parcel.id,
      residentId: resident.id,
      type: "COLLECTION",
      status: "ACTIVE",
      createdAt: reportTime,
      expiresAt: new Date(reportTime.getTime() + 60_000),
    },
  });
  context.after(async () => {
    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { parcelId: parcel.id } }),
      prisma.auditLog.deleteMany({ where: { parcelId: parcel.id } }),
      prisma.accessSession.deleteMany({ where: { parcelId: parcel.id } }),
      prisma.parcelStatusHistory.deleteMany({ where: { parcelId: parcel.id } }),
      prisma.parcel.deleteMany({ where: { id: parcel.id } }),
      prisma.residentSession.deleteMany({ where: { residentId: resident.id } }),
      prisma.resident.deleteMany({ where: { id: resident.id } }),
    ]);
  });

  assert.equal(await failInterruptedAccessSessions(prisma, new Date(reportTime.getTime() + 1_000)), 1);
  const recoveredSession = await prisma.accessSession.findUnique({ where: { id: session.id } });
  const unchangedParcel = await prisma.parcel.findUnique({ where: { id: parcel.id } });
  assert.equal(recoveredSession?.status, "FAILED");
  assert.equal(recoveredSession?.failureReason, "BACKEND_RESTART");
  assert.equal(unchangedParcel?.status, "READY_FOR_COLLECTION");
  assert.equal(await prisma.auditLog.count({ where: { eventType: "ACCESS_SESSION_INTERRUPTED_BY_RESTART", accessSessionId: session.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { residentId: resident.id, parcelId: parcel.id, category: "SECURITY" } }), 1);
});

test("session cookies default secure outside explicit development and test environments", () => {
  assert.equal(secureCookiesByDefault(undefined), true);
  assert.equal(secureCookiesByDefault("production"), true);
  assert.equal(secureCookiesByDefault("staging"), true);
  assert.equal(secureCookiesByDefault("unknown"), true);
  assert.equal(secureCookiesByDefault("development"), false);
  assert.equal(secureCookiesByDefault("test"), false);
});
