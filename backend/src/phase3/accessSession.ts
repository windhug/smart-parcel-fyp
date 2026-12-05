import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client.js";
import { hasFreshCommandReadback, hasCurrentDeviceState, type DeviceAdapter, type DeviceCommandAction, type DeviceCommandResult } from "../device/DeviceAdapter.js";

export function hashAccessToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readAccessToken(header: string | undefined): string | null {
  if (!header || !/^[A-Za-z0-9_-]{32,}$/.test(header)) return null;
  return header;
}

export async function expireAccessSessions(database: PrismaClient, now: Date, deviceAdapter?: DeviceAdapter): Promise<void> {
  const expired = await database.accessSession.findMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    select: { id: true, parcelId: true, residentId: true, expiresAt: true },
  });
  for (const session of expired) {
    let relockResult = "NOT_ATTEMPTED";
    if (deviceAdapter) {
      const snapshot = await deviceAdapter.readState().catch(() => null);
      if (snapshot && hasCurrentDeviceState(snapshot) && snapshot.doorState === "CLOSED" && snapshot.lockState === "UNLOCKED") {
        const result = await executeDeviceCommand(deviceAdapter, session, "RELOCK", now).catch(() => null);
        const after = await deviceAdapter.readState().catch(() => null);
        relockResult = result && after && hasFreshCommandReadback(after, result) && after.doorState === "CLOSED" && after.lockState === "LOCKED"
          ? "ACKNOWLEDGED"
          : "FAILED";
      }
    }
    await database.$transaction(async (transaction) => {
      const changed = await transaction.accessSession.updateMany({
        where: { id: session.id, status: "ACTIVE", expiresAt: { lte: now } },
        data: { status: "EXPIRED", failureReason: "SESSION_EXPIRED" },
      });
      if (changed.count === 0) return;
      await transaction.auditLog.create({
        data: {
          eventType: "ACCESS_SESSION_EXPIRED",
          actorType: session.residentId ? "RESIDENT" : "COURIER",
          actorResidentId: session.residentId,
          parcelId: session.parcelId,
          accessSessionId: session.id,
          details: JSON.stringify({ relock: relockResult }),
        },
      });
    });
  }
}

export async function executeDeviceCommand(
  adapter: DeviceAdapter,
  session: { id: string; expiresAt: Date },
  action: DeviceCommandAction,
  now: Date,
  expectedParcelPresent?: boolean,
): Promise<DeviceCommandResult> {
  const safeCloseExpiry = new Date(now.getTime() + 1_000);
  const expiresAt = session.expiresAt.getTime() > now.getTime() ? session.expiresAt : safeCloseExpiry;
  return adapter.executeCommand({
    commandId: randomUUID(),
    accessSessionId: session.id,
    action,
    expiresAt,
    expectedParcelPresent,
  });
}

export async function recordAccessAudit(
  database: PrismaClient,
  input: {
    eventType: string;
    actorType: string;
    parcelId?: string | null;
    residentId?: string | null;
    accessSessionId?: string | null;
    details?: string | null;
  },
): Promise<void> {
  await database.auditLog.create({
    data: {
      eventType: input.eventType,
      actorType: input.actorType,
      parcelId: input.parcelId ?? null,
      actorResidentId: input.residentId ?? null,
      accessSessionId: input.accessSessionId ?? null,
      details: input.details ?? null,
    },
  });
}
