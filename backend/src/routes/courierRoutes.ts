import { randomBytes } from "node:crypto";
import { Router } from "express";
import { ParcelStatus, type PrismaClient } from "../generated/prisma/client.js";
import { hasCurrentDeviceState, hasFreshCommandReadback, type DeviceAdapter } from "../device/DeviceAdapter.js";
import { MockDeviceAdapter } from "../device/MockDeviceAdapter.js";
import { isUniqueConstraintError, sendApiError } from "../http/errors.js";
import { dispatchTelegramAlert, type TelegramSender } from "../notifications/telegram.js";
import { assessBoxState, hasKnownOpenSessionState } from "../phase3/boxState.js";
import {
  executeDeviceCommand,
  expireAccessSessions,
  hashAccessToken,
  readAccessToken,
  recordAccessAudit,
} from "../phase3/accessSession.js";

type MockEvent = "DOOR_OPEN" | "PARCEL_PRESENT" | "PARCEL_REMOVED" | "DOOR_CLOSED";

export type CourierRouteOptions = {
  database: PrismaClient;
  deviceAdapter: DeviceAdapter;
  mockDeviceAdapter: MockDeviceAdapter | null;
  telegramSender: TelegramSender;
  now: () => Date;
  accessSessionTtlMs: number;
  allowMockDeviceEvents: boolean;
  checkDoorTimeout: () => Promise<void>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMockEvent(value: unknown): MockEvent | null {
  return value === "DOOR_OPEN" || value === "PARCEL_PRESENT" || value === "PARCEL_REMOVED" || value === "DOOR_CLOSED"
    ? value
    : null;
}

function sessionView(session: {
  id: string;
  type: "DELIVERY" | "COLLECTION";
  status: string;
  expiresAt: Date;
  awaitingConfirmation: boolean;
}) {
  return {
    id: session.id,
    type: session.type,
    status: session.status,
    expiresAt: session.expiresAt,
    awaitingConfirmation: session.awaitingConfirmation,
  };
}

async function failSession(
  database: PrismaClient,
  telegramSender: TelegramSender,
  now: () => Date,
  session: { id: string; parcelId: string; residentId: string | null; status: string; trackingNumber: string },
  reason: string,
): Promise<void> {
  const failedAt = now();
  const changed = await database.$transaction(async (transaction) => {
    let didChange = false;
    if (session.status === "ACTIVE") {
      const result = await transaction.accessSession.updateMany({
        where: { id: session.id, status: "ACTIVE" },
        data: { status: "FAILED", failureReason: reason },
      });
      didChange = result.count === 1;
    }
    if (!didChange) return false;
    await transaction.auditLog.create({
      data: {
        eventType: "DEVICE_WORKFLOW_FAILED",
        actorType: session.residentId ? "RESIDENT" : "COURIER",
        actorResidentId: session.residentId,
        parcelId: session.parcelId,
        accessSessionId: session.id,
        details: JSON.stringify({ reason }),
      },
    });
    if (session.residentId) {
      await transaction.notification.create({
        data: {
          residentId: session.residentId,
          parcelId: session.parcelId,
          channel: "WEBSITE",
          category: "SECURITY",
          status: "SENT",
          title: "Delivery access stopped",
          message: `A delivery attempt for parcel ${session.trackingNumber} stopped before completion. The parcel status was not advanced; check the box state before retrying.`,
          createdAt: failedAt,
          sentAt: failedAt,
        },
      });
    }
    return true;
  });
  if (changed && session.residentId) {
    await dispatchTelegramAlert(database, telegramSender, now, {
      residentId: session.residentId,
      parcelId: session.parcelId,
      category: "SECURITY",
      title: "Delivery access stopped",
      message: `A delivery attempt for parcel ${session.trackingNumber} stopped before completion. Please check the Guardian Box state.`,
    });
  }
}

export function createCourierRouter(options: CourierRouteOptions): Router {
  const { database, deviceAdapter, mockDeviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents } = options;
  const router = Router();

  router.post("/verify", async (request, response) => {
    const body: unknown = request.body;
    const trackingNumber = isRecord(body) && typeof body.trackingNumber === "string" ? body.trackingNumber.trim() : "";
    if (!trackingNumber || trackingNumber.length > 128) {
      sendApiError(response, 400, "INVALID_IDENTIFIER", "Enter a valid parcel identifier.");
      return;
    }

    await expireAccessSessions(database, now(), deviceAdapter);
    const parcel = await database.parcel.findUnique({ where: { trackingNumber } });
    if (!parcel) {
      await recordAccessAudit(database, { eventType: "DELIVERY_VERIFICATION_REJECTED", actorType: "COURIER", details: JSON.stringify({ reason: "UNKNOWN_IDENTIFIER" }) });
      sendApiError(response, 404, "PARCEL_NOT_FOUND", "This parcel identifier could not be verified.");
      return;
    }
    if (parcel.status !== ParcelStatus.PENDING && parcel.status !== ParcelStatus.VERIFIED) {
      await recordAccessAudit(database, {
        eventType: "DELIVERY_VERIFICATION_REJECTED", actorType: "COURIER", parcelId: parcel.id,
        residentId: parcel.residentId, details: JSON.stringify({ reason: "INELIGIBLE_PARCEL", status: parcel.status }),
      });
      sendApiError(response, 409, "PARCEL_NOT_ELIGIBLE", "This parcel is not eligible for delivery access.");
      return;
    }
    const parcelWaitingForCollection = await database.parcel.findFirst({
      where: { status: ParcelStatus.READY_FOR_COLLECTION },
      select: { id: true },
    });
    if (parcelWaitingForCollection) {
      await recordAccessAudit(database, {
        eventType: "DELIVERY_VERIFICATION_REJECTED",
        actorType: "COURIER",
        parcelId: parcel.id,
        residentId: parcel.residentId,
        details: JSON.stringify({ reason: "BOX_AWAITING_COLLECTION" }),
      });
      sendApiError(response, 409, "BOX_AWAITING_COLLECTION", "A parcel is still waiting for Resident collection.");
      return;
    }

    const priorCompletedSession = await database.accessSession.findFirst({
      where: { parcelId: parcel.id, type: "DELIVERY", status: "COMPLETED" },
      select: { id: true },
    });
    if (priorCompletedSession) {
      await recordAccessAudit(database, { eventType: "DELIVERY_REPLAY_REJECTED", actorType: "COURIER", parcelId: parcel.id, residentId: parcel.residentId });
      sendApiError(response, 409, "DELIVERY_ALREADY_COMPLETED", "This parcel already has a completed delivery session.");
      return;
    }

    const active = await database.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
    if (active) {
      await recordAccessAudit(database, {
        eventType: "DELIVERY_VERIFICATION_REJECTED",
        actorType: "COURIER",
        parcelId: parcel.id,
        residentId: parcel.residentId,
        details: JSON.stringify({ reason: "ACCESS_SESSION_ACTIVE" }),
      });
      sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Another access session is already active.");
      return;
    }

    const snapshot = await deviceAdapter.readState();
    const box = assessBoxState(snapshot, false);
    if (!box.available) {
      await recordAccessAudit(database, {
        eventType: "DELIVERY_VERIFICATION_REJECTED", actorType: "COURIER", parcelId: parcel.id,
        residentId: parcel.residentId, details: JSON.stringify({ reason: box.state }),
      });
      if (box.state === "OCCUPIED") {
        sendApiError(response, 409, "BOX_OCCUPIED", "The box is occupied. Delivery access is unavailable.");
      } else if (box.state === "UNAVAILABLE") {
        sendApiError(response, 409, "BOX_UNAVAILABLE", "The box is not closed and locked, so delivery access is unavailable.");
      } else {
        sendApiError(response, 503, "BOX_STATE_UNKNOWN", "The box state cannot be confirmed, so new access is temporarily blocked.");
      }
      return;
    }

    const token = randomBytes(32).toString("base64url");
    const createdAt = now();
    const expiresAt = new Date(createdAt.getTime() + accessSessionTtlMs);
    let session;
    try {
      session = await database.$transaction(async (transaction) => {
        const currentParcel = await transaction.parcel.findUnique({ where: { id: parcel.id } });
        if (!currentParcel || (currentParcel.status !== ParcelStatus.PENDING && currentParcel.status !== ParcelStatus.VERIFIED)) {
          throw new Error("PARCEL_NOT_ELIGIBLE");
        }
        const waitingForCollection = await transaction.parcel.findFirst({ where: { status: ParcelStatus.READY_FOR_COLLECTION }, select: { id: true } });
        if (waitingForCollection) throw new Error("BOX_AWAITING_COLLECTION");
        const activeSession = await transaction.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
        if (activeSession) throw new Error("ACCESS_SESSION_ACTIVE");
        const completed = await transaction.accessSession.findFirst({
          where: { parcelId: parcel.id, type: "DELIVERY", status: "COMPLETED" }, select: { id: true },
        });
        if (completed) throw new Error("DELIVERY_ALREADY_COMPLETED");

        if (currentParcel.status === ParcelStatus.PENDING) {
          const changed = await transaction.parcel.updateMany({
            where: { id: parcel.id, status: ParcelStatus.PENDING },
            data: { status: ParcelStatus.VERIFIED },
          });
          if (changed.count !== 1) throw new Error("PARCEL_NOT_ELIGIBLE");
          await transaction.parcelStatusHistory.create({
            data: { parcelId: parcel.id, status: ParcelStatus.VERIFIED, changedAt: createdAt, note: "Controlled delivery identifier verified." },
          });
        }

        const created = await transaction.accessSession.create({
          data: {
            parcelId: parcel.id,
            type: "DELIVERY",
            status: "ACTIVE",
            tokenHash: hashAccessToken(token),
            createdAt,
            expiresAt,
          },
        });
        await transaction.auditLog.createMany({
          data: [
            { eventType: "DELIVERY_VERIFICATION_SUCCEEDED", actorType: "COURIER", parcelId: parcel.id, actorResidentId: parcel.residentId, accessSessionId: created.id },
            { eventType: "ACCESS_SESSION_CREATED", actorType: "COURIER", parcelId: parcel.id, actorResidentId: parcel.residentId, accessSessionId: created.id, details: JSON.stringify({ type: "DELIVERY", expiresAt }) },
          ],
        });
        if (currentParcel.status === ParcelStatus.PENDING) {
          await transaction.notification.create({
            data: {
              residentId: parcel.residentId,
              parcelId: parcel.id,
              channel: "WEBSITE",
              category: "DELIVERY",
              status: "SENT",
              title: "Delivery verified",
              message: `A temporary delivery session was verified for parcel ${parcel.trackingNumber}.`,
              createdAt,
              sentAt: createdAt,
            },
          });
        }
        return created;
      });
    } catch (error) {
      if (isUniqueConstraintError(error) || (error instanceof Error && error.message === "ACCESS_SESSION_ACTIVE")) {
        sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Another access session is already active.");
        return;
      }
      if (error instanceof Error && error.message === "BOX_AWAITING_COLLECTION") {
        sendApiError(response, 409, "BOX_AWAITING_COLLECTION", "A parcel is still waiting for Resident collection.");
        return;
      }
      if (error instanceof Error && error.message === "DELIVERY_ALREADY_COMPLETED") {
        sendApiError(response, 409, "DELIVERY_ALREADY_COMPLETED", "This parcel already has a completed delivery session.");
        return;
      }
      if (error instanceof Error && error.message === "PARCEL_NOT_ELIGIBLE") {
        sendApiError(response, 409, "PARCEL_NOT_ELIGIBLE", "This parcel is not eligible for delivery access.");
        return;
      }
      throw error;
    }

    const unlock = await executeDeviceCommand(deviceAdapter, session, "UNLOCK", now());
    const unlockedState = await deviceAdapter.readState();
    const unlockConfirmed = hasFreshCommandReadback(unlockedState, unlock) &&
      unlockedState.lockState === "UNLOCKED" && unlockedState.doorState === "CLOSED" && unlockedState.parcelPresent === false;
    if (!unlockConfirmed) {
      if (hasCurrentDeviceState(unlockedState) && unlockedState.doorState === "CLOSED" && unlockedState.lockState === "UNLOCKED") {
        await executeDeviceCommand(deviceAdapter, session, "RELOCK", now()).catch(() => undefined);
      }
      await failSession(database, telegramSender, now, { id: session.id, parcelId: parcel.id, residentId: parcel.residentId, status: "ACTIVE", trackingNumber: parcel.trackingNumber }, "UNLOCK_FAILED");
      sendApiError(response, 503, "UNLOCK_FAILED", "The box did not acknowledge the unlock request. The parcel remains VERIFIED and may be retried when the box is available.");
      return;
    }
    await recordAccessAudit(database, {
      eventType: "BOX_UNLOCK_COMMAND_ACKNOWLEDGED",
      actorType: "DEVICE",
      parcelId: parcel.id,
      residentId: parcel.residentId,
      accessSessionId: session.id,
      details: JSON.stringify({ source: unlockedState.source }),
    });

    response.status(201).json({
      delivery: { trackingNumber: parcel.trackingNumber },
      session: { ...sessionView(session), accessToken: token },
      box: { state: "UNLOCKED", source: unlockedState.source },
    });
  });

  router.post("/session/events", async (request, response) => {
    if (!allowMockDeviceEvents || !mockDeviceAdapter) {
      sendApiError(response, 404, "MOCK_EVENTS_DISABLED", "Mock device events are not enabled.");
      return;
    }
    const event = isRecord(request.body) ? parseMockEvent(request.body.event) : null;
    if (!event || event === "PARCEL_REMOVED") {
      sendApiError(response, 400, "INVALID_MOCK_EVENT", "Provide a supported delivery simulation event.");
      return;
    }
    const token = readAccessToken(request.header("x-access-session-token"));
    if (!token) {
      sendApiError(response, 401, "ACCESS_SESSION_REQUIRED", "A valid temporary delivery session is required.");
      return;
    }
    const session = await database.accessSession.findUnique({
      where: { tokenHash: hashAccessToken(token) },
      include: { parcel: { select: { id: true, residentId: true, trackingNumber: true, status: true } } },
    });
    if (!session || session.type !== "DELIVERY") {
      sendApiError(response, 401, "ACCESS_SESSION_INVALID", "This temporary delivery session is invalid.");
      return;
    }

    const currentTime = now();
    let snapshot = await deviceAdapter.readState();
    const safeClose = event === "DOOR_CLOSED" && session.doorOpenedAt !== null && snapshot.doorState === "OPEN";
    const isExpired = session.expiresAt.getTime() <= currentTime.getTime() || session.status === "EXPIRED";
    if (isExpired && !safeClose) {
      if (session.status === "ACTIVE") await expireAccessSessions(database, currentTime, deviceAdapter);
      sendApiError(response, 410, "ACCESS_SESSION_EXPIRED", "This delivery session has expired. Start a new verification when the box is available.");
      return;
    }
    if (session.status !== "ACTIVE" && !safeClose) {
      sendApiError(response, 410, "ACCESS_SESSION_INACTIVE", "This delivery session is no longer active.");
      return;
    }
    if (safeClose && snapshot.freshness === "STALE" && snapshot.connectionStatus === "CONNECTED") {
      // In the mock flow, the session-authorized door-close event is a new logical report.
      mockDeviceAdapter.setState({ observedAt: currentTime });
      snapshot = await deviceAdapter.readState();
    }
    if (!hasKnownOpenSessionState(snapshot)) {
      await failSession(database, telegramSender, now, { ...session, trackingNumber: session.parcel.trackingNumber }, "DEVICE_STATE_UNKNOWN");
      sendApiError(response, 503, "DEVICE_STATE_UNKNOWN", "Device state became unknown. The workflow stopped safely and the box must be re-established before new access.");
      return;
    }

    if (event === "DOOR_OPEN") {
      if (session.status !== "ACTIVE" || snapshot.lockState !== "UNLOCKED" || snapshot.doorState !== "CLOSED" || snapshot.parcelPresent !== false) {
        sendApiError(response, 409, "DOOR_OPEN_NOT_ALLOWED", "The door can only be opened for this active delivery session while the box is confirmed empty and unlocked.");
        return;
      }
      const at = now();
      mockDeviceAdapter.setState({ doorState: "OPEN", observedAt: at });
      await database.$transaction([
        database.accessSession.update({ where: { id: session.id }, data: { doorOpenedAt: at } }),
        database.auditLog.create({ data: { eventType: "BOX_DOOR_OPENED", actorType: "COURIER", parcelId: session.parcelId, actorResidentId: session.parcel.residentId, accessSessionId: session.id } }),
      ]);
      await options.checkDoorTimeout();
      response.status(200).json({ session: { ...sessionView(session), status: "ACTIVE", doorOpenedAt: at }, deviceState: await deviceAdapter.readState() });
      return;
    }

    if (event === "PARCEL_PRESENT") {
      if (session.status !== "ACTIVE" || !session.doorOpenedAt || snapshot.doorState !== "OPEN" || snapshot.parcelPresent !== false) {
        sendApiError(response, 409, "PARCEL_DETECTION_NOT_ALLOWED", "Parcel presence can only be simulated while the authorized delivery door is open and empty.");
        return;
      }
      const at = now();
      mockDeviceAdapter.setState({ parcelPresent: true, observedAt: at });
      await database.$transaction([
        database.accessSession.update({ where: { id: session.id }, data: { parcelDetectedAt: at } }),
        database.auditLog.create({ data: { eventType: "PARCEL_PRESENCE_DETECTED", actorType: "DEVICE", parcelId: session.parcelId, actorResidentId: session.parcel.residentId, accessSessionId: session.id } }),
      ]);
      response.status(200).json({ session: { ...sessionView(session), status: "ACTIVE", parcelDetectedAt: at }, deviceState: await deviceAdapter.readState() });
      return;
    }

    if (snapshot.doorState !== "OPEN" || !session.doorOpenedAt) {
      sendApiError(response, 409, "DOOR_CLOSE_NOT_ALLOWED", "The box door is not open for this delivery session.");
      return;
    }
    const closedAt = now();
    mockDeviceAdapter.setState({ doorState: "CLOSED", observedAt: closedAt });
    await database.accessSession.updateMany({ where: { id: session.id, doorClosedAt: null }, data: { doorClosedAt: closedAt } });
    const buzzerOff = snapshot.buzzerState === "ON"
      ? await executeDeviceCommand(deviceAdapter, session, "BUZZER_OFF", closedAt)
      : null;
    const relock = await executeDeviceCommand(deviceAdapter, session, "RELOCK", closedAt);
    const lockedState = await deviceAdapter.readState();
    const relockSucceeded = hasFreshCommandReadback(lockedState, relock) &&
      lockedState.doorState === "CLOSED" && lockedState.lockState === "LOCKED" && lockedState.parcelPresent !== null;
    if (!relockSucceeded) {
      await failSession(database, telegramSender, now, { ...session, trackingNumber: session.parcel.trackingNumber }, "RELOCK_FAILED");
      sendApiError(response, 503, "RELOCK_FAILED", "The box could not confirm relocking. The parcel workflow was not completed.");
      return;
    }
    await database.auditLog.create({
      data: { eventType: "BOX_RELOCKED", actorType: "DEVICE", parcelId: session.parcelId, actorResidentId: session.parcel.residentId, accessSessionId: session.id, details: JSON.stringify({ buzzerOff: buzzerOff?.status ?? "NOT_REQUIRED" }) },
    });

    if (isExpired || session.status !== "ACTIVE") {
      if (session.status === "ACTIVE") await expireAccessSessions(database, now(), deviceAdapter);
      await recordAccessAudit(database, { eventType: "EXPIRED_SESSION_SAFELY_RELOCKED", actorType: "DEVICE", parcelId: session.parcelId, residentId: session.parcel.residentId, accessSessionId: session.id });
      sendApiError(response, 410, "ACCESS_SESSION_EXPIRED", "The door was safely relocked, but this expired session cannot complete a delivery.");
      return;
    }

    if (!session.parcelDetectedAt || lockedState.parcelPresent !== true) {
      await failSession(database, telegramSender, now, { ...session, trackingNumber: session.parcel.trackingNumber }, "NO_PARCEL_CONFIRMED");
      response.status(409).json({
        error: { code: "DEPOSIT_NOT_CONFIRMED", message: "The box was relocked, but parcel presence was not confirmed. The parcel remains VERIFIED and can be retried." },
        deviceState: lockedState,
      });
      return;
    }

    const completedAt = now();
    let outcome: { residentId: string; parcelId: string; trackingNumber: string };
    try {
      outcome = await database.$transaction(async (transaction) => {
      const sessionClaim = await transaction.accessSession.updateMany({
        where: { id: session.id, status: "ACTIVE", expiresAt: { gt: completedAt } },
        data: { status: "COMPLETED", completedAt, lockSucceededAt: completedAt, failureReason: null },
      });
      if (sessionClaim.count !== 1) throw new Error("ACCESS_SESSION_INACTIVE");
      const changed = await transaction.parcel.updateMany({
        where: { id: session.parcelId, status: ParcelStatus.VERIFIED },
        data: { status: ParcelStatus.READY_FOR_COLLECTION },
      });
      if (changed.count !== 1) throw new Error("PARCEL_TRANSITION_REJECTED");
      await transaction.parcelStatusHistory.create({
        data: { parcelId: session.parcelId, status: ParcelStatus.READY_FOR_COLLECTION, changedAt: completedAt, note: "Parcel presence was confirmed, the door was closed, and the electronic lock was confirmed locked." },
      });
      await transaction.notification.create({
        data: {
          residentId: session.parcel.residentId,
          parcelId: session.parcelId,
          channel: "WEBSITE",
          category: "DELIVERY",
          status: "SENT",
          title: "Parcel ready for collection",
          message: `Parcel ${session.parcel.trackingNumber} was deposited and the box was relocked. It is ready for collection.`,
          createdAt: completedAt,
          sentAt: completedAt,
        },
      });
      await transaction.auditLog.create({
        data: { eventType: "PARCEL_READY_FOR_COLLECTION", actorType: "SYSTEM", parcelId: session.parcelId, actorResidentId: session.parcel.residentId, accessSessionId: session.id },
      });
      return { residentId: session.parcel.residentId, parcelId: session.parcelId, trackingNumber: session.parcel.trackingNumber };
      });
    } catch (error) {
      if (error instanceof Error && error.message === "ACCESS_SESSION_INACTIVE") {
        sendApiError(response, 410, "ACCESS_SESSION_EXPIRED", "The delivery session expired before completion. The parcel status was not advanced.");
        return;
      }
      if (error instanceof Error && error.message === "PARCEL_TRANSITION_REJECTED") {
        sendApiError(response, 409, "PARCEL_TRANSITION_REJECTED", "The parcel is no longer eligible for this delivery transition.");
        return;
      }
      throw error;
    }
    await dispatchTelegramAlert(database, telegramSender, now, {
      residentId: outcome.residentId,
      parcelId: outcome.parcelId,
      category: "DELIVERY",
      title: "Parcel ready for collection",
      message: `Parcel ${outcome.trackingNumber} is ready for collection.`,
    });
    response.status(200).json({
      completed: true,
      parcelStatus: ParcelStatus.READY_FOR_COLLECTION,
      session: { ...sessionView(session), status: "COMPLETED", completedAt, awaitingConfirmation: false },
      deviceState: lockedState,
    });
  });

  return router;
}
