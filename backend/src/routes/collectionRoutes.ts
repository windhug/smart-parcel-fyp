import { Router } from "express";
import { ParcelStatus, type PrismaClient } from "../generated/prisma/client.js";
import { hasCurrentDeviceState, hasFreshCommandReadback, type DeviceAdapter } from "../device/DeviceAdapter.js";
import { MockDeviceAdapter } from "../device/MockDeviceAdapter.js";
import { isUniqueConstraintError, sendApiError } from "../http/errors.js";
import { dispatchTelegramAlert, type TelegramSender } from "../notifications/telegram.js";
import { assessBoxState, canConfirmPickupManually, hasKnownOpenSessionState } from "../phase3/boxState.js";
import { boxUnlockMs } from "../phase3/doorGuidance.js";
import { executeDeviceCommand, expireAccessSessions, recordAccessAudit } from "../phase3/accessSession.js";

type MockEvent = "DOOR_OPEN" | "PARCEL_REMOVED" | "DOOR_CLOSED";

export type CollectionRouteOptions = {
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
  return value === "DOOR_OPEN" || value === "PARCEL_REMOVED" || value === "DOOR_CLOSED" ? value : null;
}

function viewSession(session: {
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

async function failCollection(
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
        actorType: "RESIDENT",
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
          title: "Collection access stopped",
          message: `The collection attempt for parcel ${session.trackingNumber} stopped before completion. The parcel status remains READY_FOR_COLLECTION.`,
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
      title: "Collection access stopped",
      message: `The collection attempt for parcel ${session.trackingNumber} stopped before completion. Please check the Guardian Box state.`,
    });
  }
}

export function createCollectionRouter(options: CollectionRouteOptions): Router {
  const { database, deviceAdapter, mockDeviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents } = options;
  const router = Router();

  router.post("/parcels/:parcelId/collection", async (request, response) => {
    const residentId = response.locals.residentId as string;
    await expireAccessSessions(database, now(), deviceAdapter);
    const parcel = await database.parcel.findFirst({
      where: { id: request.params.parcelId, residentId, archivedAt: null },
      select: { id: true, trackingNumber: true, status: true, residentId: true },
    });
    if (!parcel) {
      await recordAccessAudit(database, {
        eventType: "COLLECTION_REQUEST_REJECTED",
        actorType: "RESIDENT",
        residentId,
        details: JSON.stringify({ reason: "PARCEL_NOT_FOUND_OR_NOT_OWNED" }),
      });
      sendApiError(response, 404, "PARCEL_NOT_FOUND", "Parcel not found.");
      return;
    }
    if (parcel.status !== ParcelStatus.READY_FOR_COLLECTION) {
      await recordAccessAudit(database, {
        eventType: "COLLECTION_REQUEST_REJECTED",
        actorType: "RESIDENT",
        residentId,
        parcelId: parcel.id,
        details: JSON.stringify({ reason: "PARCEL_NOT_READY", status: parcel.status }),
      });
      sendApiError(response, 409, "PARCEL_NOT_READY", "Only a parcel that is ready for collection can be collected.");
      return;
    }

    const snapshot = await deviceAdapter.readState();
    const box = assessBoxState(snapshot, true);
    if (box.available && snapshot.unlockReady === false) {
      sendApiError(response, 409, "BOX_NOT_READY", "Wait until the device reports that the lock is ready before requesting access.");
      return;
    }
    if (!box.available) {
      await recordAccessAudit(database, {
        eventType: "COLLECTION_REQUEST_REJECTED",
        actorType: "RESIDENT",
        residentId,
        parcelId: parcel.id,
        details: JSON.stringify({ reason: box.state }),
      });
      if (box.state === "UNKNOWN") {
        sendApiError(response, 503, "BOX_STATE_UNKNOWN", "The box state cannot be confirmed, so collection access is temporarily blocked.");
      } else if (box.state === "UNAVAILABLE") {
        sendApiError(response, 409, "BOX_UNAVAILABLE", "The box is not closed and locked, so collection access is unavailable.");
      } else {
        sendApiError(response, 409, "PARCEL_NOT_PRESENT", "The parcel is not currently confirmed inside the box.");
      }
      return;
    }
    const active = await database.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
    if (active) {
      await recordAccessAudit(database, {
        eventType: "COLLECTION_REQUEST_REJECTED",
        actorType: "RESIDENT",
        residentId,
        parcelId: parcel.id,
        details: JSON.stringify({ reason: "ACCESS_SESSION_ACTIVE" }),
      });
      sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Another access session is already active.");
      return;
    }

    const createdAt = now();
    const expiresAt = new Date(createdAt.getTime() + accessSessionTtlMs);
    let session;
    try {
      session = await database.$transaction(async (transaction) => {
        const currentParcel = await transaction.parcel.findFirst({ where: { id: parcel.id, residentId, archivedAt: null } });
        if (!currentParcel || currentParcel.status !== ParcelStatus.READY_FOR_COLLECTION) throw new Error("PARCEL_NOT_READY");
        if (await transaction.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } })) {
          throw new Error("ACCESS_SESSION_ACTIVE");
        }
        // A new pickup starts from an occupied box, so an older empty reading can no longer be confirmed.
        await transaction.accessSession.updateMany({
          where: { parcelId: parcel.id, residentId, type: "COLLECTION", status: "COMPLETED", awaitingConfirmation: true },
          data: { awaitingConfirmation: false },
        });
        const created = await transaction.accessSession.create({
          data: { parcelId: parcel.id, residentId, type: "COLLECTION", status: "ACTIVE", createdAt, expiresAt },
        });
        await transaction.auditLog.createMany({
          data: [
            { eventType: "COLLECTION_REQUESTED", actorType: "RESIDENT", actorResidentId: residentId, parcelId: parcel.id, accessSessionId: created.id },
            { eventType: "ACCESS_SESSION_CREATED", actorType: "RESIDENT", actorResidentId: residentId, parcelId: parcel.id, accessSessionId: created.id, details: JSON.stringify({ type: "COLLECTION", expiresAt }) },
          ],
        });
        return created;
      });
    } catch (error) {
      if (error instanceof Error && error.message === "PARCEL_NOT_READY") {
        sendApiError(response, 409, "PARCEL_NOT_READY", "Only a parcel that is ready for collection can be collected.");
        return;
      }
      if (error instanceof Error && error.message === "ACCESS_SESSION_ACTIVE") {
        sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Another access session is already active.");
        return;
      }
      if (isUniqueConstraintError(error)) {
        sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Another access session is already active.");
        return;
      }
      throw error;
    }

    const unlock = await executeDeviceCommand(deviceAdapter, session, "UNLOCK", now(), true);
    const unlockedState = deviceAdapter.acknowledgedUnlock?.(unlock.commandId) ?? await deviceAdapter.readState();
    const unlockConfirmed = hasFreshCommandReadback(unlockedState, unlock) &&
      unlockedState.lockState === "UNLOCKED" && unlockedState.doorState === "CLOSED" && unlockedState.parcelPresent === true;
    if (!unlockConfirmed) {
      if (hasCurrentDeviceState(unlockedState) && unlockedState.doorState === "CLOSED" && unlockedState.lockState === "UNLOCKED") {
        await executeDeviceCommand(deviceAdapter, session, "RELOCK", now()).catch(() => undefined);
      }
      await failCollection(database, telegramSender, now, { id: session.id, parcelId: parcel.id, residentId, status: "ACTIVE", trackingNumber: parcel.trackingNumber }, "UNLOCK_FAILED");
      sendApiError(response, 503, "UNLOCK_FAILED", "The box did not acknowledge the unlock request. No collection was recorded.");
      return;
    }
    await recordAccessAudit(database, {
      eventType: "BOX_UNLOCK_COMMAND_ACKNOWLEDGED",
      actorType: "DEVICE",
      parcelId: parcel.id,
      residentId,
      accessSessionId: session.id,
      details: JSON.stringify({ source: unlockedState.source }),
    });
    const checkedAt = now();
    const openingTime = unlockedState.source === "DEVICE" && unlock.acknowledgedAt
      ? { remainingMs: Math.max(0, boxUnlockMs - (checkedAt.getTime() - unlock.acknowledgedAt.getTime())), checkedAt }
      : undefined;
    response.status(201).json({
      session: viewSession(session),
      parcel: { id: parcel.id, trackingNumber: parcel.trackingNumber, status: parcel.status },
      box: { state: "UNLOCKED", source: unlockedState.source },
      openingTime,
    });
  });

  router.post("/collection-sessions/:sessionId/events", async (request, response) => {
    if (!allowMockDeviceEvents || !mockDeviceAdapter) {
      sendApiError(response, 404, "MOCK_EVENTS_DISABLED", "Mock device events are not enabled.");
      return;
    }
    const event = isRecord(request.body) ? parseMockEvent(request.body.event) : null;
    if (!event) {
      sendApiError(response, 400, "INVALID_MOCK_EVENT", "Provide a supported collection simulation event.");
      return;
    }
    const residentId = response.locals.residentId as string;
    const session = await database.accessSession.findFirst({
      where: { id: request.params.sessionId, residentId },
      include: { parcel: { select: { id: true, residentId: true, trackingNumber: true, status: true } } },
    });
    if (!session || session.type !== "COLLECTION") {
      sendApiError(response, 404, "COLLECTION_SESSION_NOT_FOUND", "Collection session not found.");
      return;
    }
    const currentTime = now();
    let snapshot = await deviceAdapter.readState();
    const safeClose = event === "DOOR_CLOSED" && session.doorOpenedAt !== null && snapshot.doorState === "OPEN";
    const isExpired = session.expiresAt.getTime() <= currentTime.getTime() || session.status === "EXPIRED";
    if ((isExpired || session.status !== "ACTIVE") && !safeClose) {
      if (session.status === "ACTIVE") await expireAccessSessions(database, currentTime, deviceAdapter);
      sendApiError(response, 410, "ACCESS_SESSION_INACTIVE", "This collection session is no longer active.");
      return;
    }
    if (safeClose && snapshot.freshness === "STALE" && snapshot.connectionStatus === "CONNECTED") {
      // In the mock flow, the session-authorized door-close event is a new logical report.
      mockDeviceAdapter.setState({ observedAt: currentTime });
      snapshot = await deviceAdapter.readState();
    }
    if (!hasKnownOpenSessionState(snapshot)) {
      await failCollection(database, telegramSender, now, { ...session, trackingNumber: session.parcel.trackingNumber }, "DEVICE_STATE_UNKNOWN");
      sendApiError(response, 503, "DEVICE_STATE_UNKNOWN", "Device state became unknown. The collection stopped safely.");
      return;
    }

    if (event === "DOOR_OPEN") {
      if (session.status !== "ACTIVE" || snapshot.lockState !== "UNLOCKED" || snapshot.doorState !== "CLOSED" || snapshot.parcelPresent !== true) {
        sendApiError(response, 409, "DOOR_OPEN_NOT_ALLOWED", "Open the door only during this active collection session while the parcel is confirmed present.");
        return;
      }
      const at = now();
      mockDeviceAdapter.setState({ doorState: "OPEN", observedAt: at });
      await database.$transaction([
        database.accessSession.update({ where: { id: session.id }, data: { doorOpenedAt: at } }),
        database.auditLog.create({ data: { eventType: "BOX_DOOR_OPENED", actorType: "RESIDENT", actorResidentId: residentId, parcelId: session.parcelId, accessSessionId: session.id } }),
      ]);
      await options.checkDoorTimeout();
      response.status(200).json({ session: { ...viewSession(session), status: "ACTIVE", doorOpenedAt: at }, deviceState: await deviceAdapter.readState() });
      return;
    }

    if (event === "PARCEL_REMOVED") {
      if (session.status !== "ACTIVE" || !session.doorOpenedAt || snapshot.doorState !== "OPEN" || snapshot.parcelPresent !== true) {
        sendApiError(response, 409, "PARCEL_REMOVAL_NOT_ALLOWED", "Parcel removal can only be simulated while the authorized collection door is open and the parcel is detected.");
        return;
      }
      const at = now();
      mockDeviceAdapter.setState({ parcelPresent: false, observedAt: at });
      await database.$transaction([
        database.accessSession.update({ where: { id: session.id }, data: { parcelRemovedAt: at } }),
        database.auditLog.create({ data: { eventType: "PARCEL_PRESENCE_CLEARED", actorType: "DEVICE", actorResidentId: residentId, parcelId: session.parcelId, accessSessionId: session.id } }),
      ]);
      response.status(200).json({ session: { ...viewSession(session), status: "ACTIVE", parcelRemovedAt: at }, deviceState: await deviceAdapter.readState() });
      return;
    }

    if (snapshot.doorState !== "OPEN" || !session.doorOpenedAt) {
      sendApiError(response, 409, "DOOR_CLOSE_NOT_ALLOWED", "The box door is not open for this collection session.");
      return;
    }
    const closedAt = now();
    mockDeviceAdapter.setState({ doorState: "CLOSED", observedAt: closedAt });
    await database.accessSession.updateMany({ where: { id: session.id, doorClosedAt: null }, data: { doorClosedAt: closedAt } });
    if (snapshot.buzzerState === "ON") await executeDeviceCommand(deviceAdapter, session, "BUZZER_OFF", closedAt);
    const relock = await executeDeviceCommand(deviceAdapter, session, "RELOCK", closedAt);
    const lockedState = await deviceAdapter.readState();
    const relockSucceeded = hasFreshCommandReadback(lockedState, relock) &&
      lockedState.doorState === "CLOSED" && lockedState.lockState === "LOCKED" && lockedState.parcelPresent !== null;
    if (!relockSucceeded) {
      await failCollection(database, telegramSender, now, { ...session, trackingNumber: session.parcel.trackingNumber }, "RELOCK_FAILED");
      sendApiError(response, 503, "RELOCK_FAILED", "The box could not confirm relocking. Collection was not completed.");
      return;
    }
    await recordAccessAudit(database, { eventType: "BOX_RELOCKED", actorType: "DEVICE", residentId, parcelId: session.parcelId, accessSessionId: session.id });
    if (isExpired || session.status !== "ACTIVE") {
      if (session.status === "ACTIVE") await expireAccessSessions(database, now(), deviceAdapter);
      await recordAccessAudit(database, { eventType: "EXPIRED_SESSION_SAFELY_RELOCKED", actorType: "DEVICE", residentId, parcelId: session.parcelId, accessSessionId: session.id });
      sendApiError(response, 410, "ACCESS_SESSION_EXPIRED", "The door was safely relocked, but this expired session cannot complete collection.");
      return;
    }
    if (!session.parcelRemovedAt || lockedState.parcelPresent !== false) {
      await failCollection(database, telegramSender, now, { ...session, trackingNumber: session.parcel.trackingNumber }, "PARCEL_STILL_PRESENT");
      sendApiError(response, 409, "COLLECTION_NOT_CONFIRMED", "The parcel is still detected. Collection was not completed and the parcel status remains READY_FOR_COLLECTION.");
      return;
    }

    const completedAt = now();
    let completedSession;
    try {
      completedSession = await database.$transaction(async (transaction) => {
        const updated = await transaction.accessSession.updateMany({
          where: { id: session.id, status: "ACTIVE", expiresAt: { gt: completedAt } },
          data: { status: "COMPLETED", completedAt, lockSucceededAt: completedAt, awaitingConfirmation: true },
        });
        if (updated.count !== 1) throw new Error("ACCESS_SESSION_INACTIVE");
        await transaction.auditLog.create({
          data: { eventType: "COLLECTION_AWAITING_RESIDENT_CONFIRMATION", actorType: "SYSTEM", actorResidentId: residentId, parcelId: session.parcelId, accessSessionId: session.id },
        });
        return transaction.accessSession.findUniqueOrThrow({ where: { id: session.id } });
      });
    } catch (error) {
      if (error instanceof Error && error.message === "ACCESS_SESSION_INACTIVE") {
        sendApiError(response, 410, "ACCESS_SESSION_EXPIRED", "The collection session expired before completion. The parcel remains READY_FOR_COLLECTION.");
        return;
      }
      throw error;
    }
    response.status(200).json({
      completed: true,
      awaitingConfirmation: true,
      message: "The parcel is no longer detected and the box is relocked. Confirm collection to update the parcel record.",
      session: viewSession(completedSession),
      deviceState: lockedState,
    });
  });

  router.post("/parcels/:parcelId/collection/confirm", async (request, response) => {
    const residentId = response.locals.residentId as string;
    const sessionId = isRecord(request.body) && typeof request.body.sessionId === "string" ? request.body.sessionId : "";
    const manual = isRecord(request.body) && request.body.confirmRemoved === true;
    if (!sessionId) {
      sendApiError(response, 400, "COLLECTION_SESSION_REQUIRED", "Confirm the completed collection session.");
      return;
    }
    const parcel = await database.parcel.findFirst({
      where: { id: request.params.parcelId, residentId, archivedAt: null },
      select: { id: true, residentId: true, trackingNumber: true, status: true },
    });
    if (!parcel) {
      sendApiError(response, 404, "PARCEL_NOT_FOUND", "Parcel not found.");
      return;
    }
    if (parcel.status !== ParcelStatus.READY_FOR_COLLECTION) {
      sendApiError(response, 409, "PARCEL_NOT_READY", "This parcel does not have a collection awaiting confirmation.");
      return;
    }
    const attempts = {
      where: { parcelId: parcel.id, residentId, type: "COLLECTION" as const },
      orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    };
    const session = await database.accessSession.findFirst(attempts);
    const hasSensorConfirmation = session?.status === "COMPLETED" && session.awaitingConfirmation &&
      Boolean(session.parcelRemovedAt && session.lockSucceededAt);
    if (!session || session.id !== sessionId ||
        (manual ? !canConfirmPickupManually(session) : !hasSensorConfirmation)) {
      sendApiError(response, 409, "COLLECTION_NOT_PHYSICALLY_CONFIRMED", manual
        ? "We can’t confirm that the door opened and closed for this pickup. Refresh the parcel and try again."
        : "The box hasn’t confirmed pickup and locking yet.");
      return;
    }
    const snapshot = await deviceAdapter.readState();
    const closedAt = session.doorClosedAt;
    const observedAt = snapshot.observedAt;
    if (manual && (snapshot.source !== "DEVICE" || !snapshot.doorLockCurrent ||
      snapshot.doorState !== "CLOSED" || snapshot.lockState !== "LOCKED" ||
      !closedAt || !observedAt || observedAt < closedAt)) {
      sendApiError(response, 409, "PICKUP_LOCK_NOT_CONFIRMED", snapshot.doorLockCurrent && snapshot.doorState === "OPEN"
        ? "Close the door, then try again."
        : "We’re waiting for the box to report that the door is closed and locked. Refresh and try again.");
      return;
    }
    if (!manual && !assessBoxState(snapshot, false).available) {
      sendApiError(response, 409, "BOX_NOT_CONFIRMED_EMPTY", "The box must be confirmed empty, closed, and locked before collection can be recorded.");
      return;
    }

    const completedAt = now();
    let outcome: { residentId: string; parcelId: string; trackingNumber: string };
    try {
      outcome = await database.$transaction(async (transaction) => {
      const latest = await transaction.accessSession.findFirst({ ...attempts, select: { id: true } });
      if (latest?.id !== session.id) throw new Error("COLLECTION_ALREADY_CONFIRMED");
      if (manual && await transaction.accessSession.findFirst({
        where: { id: { not: session.id }, status: "ACTIVE" }, select: { id: true },
      })) throw new Error("ACCESS_SESSION_ACTIVE");
      const confirmedSession = await transaction.accessSession.updateMany({
        where: { id: session.id, status: session.status, awaitingConfirmation: session.awaitingConfirmation },
        data: manual ? { status: "COMPLETED", completedAt: session.completedAt ?? completedAt,
          awaitingConfirmation: false, lockSucceededAt: session.lockSucceededAt ?? observedAt, failureReason: null }
          : { awaitingConfirmation: false },
      });
      if (confirmedSession.count !== 1) throw new Error("COLLECTION_ALREADY_CONFIRMED");
      const changed = await transaction.parcel.updateMany({
        where: { id: parcel.id, residentId, status: ParcelStatus.READY_FOR_COLLECTION, archivedAt: null },
        data: { status: ParcelStatus.COLLECTED },
      });
      if (changed.count !== 1) throw new Error("COLLECTION_ALREADY_CONFIRMED");
      await transaction.parcelStatusHistory.create({
        data: { parcelId: parcel.id, status: ParcelStatus.COLLECTED, changedAt: completedAt, note: manual
          ? "Resident marked the parcel as picked up after the box reported the door closed and locked."
          : "Resident confirmed collection after parcel removal and electronic relocking." },
      });
      await transaction.notification.create({
        data: {
          residentId,
          parcelId: parcel.id,
          channel: "WEBSITE",
          category: "COLLECTION",
          status: "SENT",
          title: "Parcel collected",
          message: manual ? `You marked parcel ${parcel.trackingNumber} as picked up.`
            : `Parcel ${parcel.trackingNumber} was marked collected after the box was confirmed empty and locked.`,
          createdAt: completedAt,
          sentAt: completedAt,
        },
      });
      await transaction.auditLog.create({
        data: { eventType: "PARCEL_COLLECTED", actorType: "RESIDENT", actorResidentId: residentId,
          parcelId: parcel.id, accessSessionId: session.id, details: manual ? JSON.stringify({
            method: "RESIDENT_ATTESTATION", occupancy: snapshot.parcelPresent, previousFailure: session.failureReason,
          }) : undefined },
      });
      return { residentId, parcelId: parcel.id, trackingNumber: parcel.trackingNumber };
      });
    } catch (error) {
      if (error instanceof Error && error.message === "COLLECTION_ALREADY_CONFIRMED") {
        sendApiError(response, 409, "COLLECTION_ALREADY_CONFIRMED", "This collection has already been confirmed.");
        return;
      }
      if (error instanceof Error && error.message === "ACCESS_SESSION_ACTIVE") {
        sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Wait until the current use of the box finishes, then try again.");
        return;
      }
      throw error;
    }
    await dispatchTelegramAlert(database, telegramSender, now, {
      residentId: outcome.residentId,
      parcelId: outcome.parcelId,
      category: "COLLECTION",
      title: "Parcel collected",
      message: `Parcel ${outcome.trackingNumber} was collected.`,
    });
    response.status(200).json({ parcelStatus: ParcelStatus.COLLECTED, completedAt });
  });

  return router;
}
