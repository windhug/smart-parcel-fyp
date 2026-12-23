import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { hasCurrentDeviceState, type DeviceAdapter } from "../device/DeviceAdapter.js";
import { ParcelStatus, type Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { sendApiError } from "../http/errors.js";
import { assessBoxState } from "../phase3/boxState.js";
import type { createDeliveryQrRegistry } from "./deliveryQr.js";

const managedParcel = {
  id: true, trackingNumber: true, courierService: true, status: true, createdAt: true,
  resident: { select: { fullName: true, email: true } },
} satisfies Prisma.ParcelSelect;
const waitingParcel = { archivedAt: null, status: ParcelStatus.READY_FOR_COLLECTION };

function boxResetProblem(state: Awaited<ReturnType<DeviceAdapter["readState"]>>) {
  if (state.connectionStatus !== "CONNECTED" || state.freshness === "STALE") {
    return "Check the box’s USB connection and wait for a fresh update. Restart Live Box if it stays offline.";
  }
  if (state.doorState === "OPEN") return "Close the door and wait for the box to lock.";
  if (state.parcelPresent === true) return "The box still detects a parcel. Take it out and close the door before trying again.";
  if (!assessBoxState(state, false).available || state.unlockReady === false) {
    return "Wait for the box to confirm that it’s empty, closed and locked.";
  }
  return null;
}

export function createBoxOwnerControls(
  database: PrismaClient, device: DeviceAdapter, now: () => Date,
  deliveryQr: ReturnType<typeof createDeliveryQrRegistry>, ownerId?: string, consoleKey?: string,
) {
  const router = Router();
  let manualUnlockPending = false;
  let maintenancePending = false;
  const mayControl = (residentId: unknown) => !!ownerId && residentId === ownerId && device.source !== "NOT_CONFIGURED";

  router.get("/", (_request, response) => {
    response.set("Cache-Control", "no-store").json({ enabled: mayControl(response.locals.residentId) });
  });

  router.use("/management", (_request, response, next) => {
    if (!mayControl(response.locals.residentId)) {
      sendApiError(response, 403, "BOX_OWNER_REQUIRED", "Sign in with the box owner account to manage the box.");
      return;
    }
    response.set("Cache-Control", "no-store");
    next();
  });

  router.get("/management", async (_request, response) => {
    const [parcels, session, state] = await Promise.all([
      database.parcel.findMany({
        where: { archivedAt: null }, orderBy: { createdAt: "desc" }, select: managedParcel,
      }),
      database.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } }),
      device.readState(),
    ]);
    const qr = deliveryQr.active();
    response.json({
      parcels,
      boxProblem: boxResetProblem(state),
      accessInProgress: Boolean(session || manualUnlockPending || qr?.state === "VERIFYING"),
      qrWaiting: qr?.state === "WAITING",
    });
  });

  async function recover(response: Response, parcelId?: string, residentOnly = false) {
    const residentId = response.locals.residentId as string;
    const parcelScope = residentOnly ? { residentId } : {};
    const parcel = parcelId ? await database.parcel.findUnique({
      where: { id: parcelId, archivedAt: null, ...parcelScope },
      select: { id: true, status: true, trackingNumber: true },
    }) : null;
    if (parcelId && !parcel) {
      sendApiError(response, 404, residentOnly ? "PARCEL_NOT_FOUND" : "MANAGED_PARCEL_GONE", "This parcel record isn’t available. Refresh the list.");
      return;
    }
    const needsEmptyBox = !parcel || parcel.status === ParcelStatus.READY_FOR_COLLECTION ||
      (residentOnly && parcel.status === ParcelStatus.VERIFIED);
    if (manualUnlockPending || !deliveryQr.beginMaintenance()) {
      sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Wait until the current use of the box finishes.");
      return;
    }
    maintenancePending = true;
    let applied = false;
    try {
      if (needsEmptyBox) {
        const state = await device.readState();
        const problem = residentOnly && state.connectionStatus !== "CONNECTED"
          ? "Ask the box owner to check the connection, then try again."
          : boxResetProblem(state);
        if (problem) {
          sendApiError(response, 409, "BOX_RECOVERY_BLOCKED", problem);
          return;
        }
      }

      const outcome = await database.$transaction(async (tx) => {
        const active = await tx.accessSession.findFirst({
          where: { status: "ACTIVE", ...(residentOnly && !needsEmptyBox ? { parcelId } : {}) },
          select: { id: true },
        });
        if (active) return "ACTIVE";
        if (!parcel && await tx.parcel.findFirst({ where: waitingParcel, select: { id: true } })) return "WAITING";
        if (parcel) {
          const changed = await tx.parcel.updateMany({
            where: { id: parcel.id, status: parcel.status, archivedAt: null, ...parcelScope },
            data: { archivedAt: now() },
          });
          if (!changed.count) return "CHANGED";
          await tx.accessSession.updateMany({
            where: { parcelId: parcel.id, awaitingConfirmation: true }, data: { awaitingConfirmation: false },
          });
        }
        await tx.auditLog.create({ data: {
          eventType: residentOnly ? "RESIDENT_PARCEL_DELETED" : parcel ? "BOX_OWNER_PARCEL_DELETED" : "BOX_OWNER_RESET",
          actorType: "RESIDENT", actorResidentId: residentId, parcelId: parcel?.id,
          details: parcel ? JSON.stringify({ previousStatus: parcel.status }) : undefined,
          createdAt: now(),
        } });
        return "APPLIED";
      });
      if (outcome === "ACTIVE") {
        sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Wait until the current delivery or pickup finishes.");
      } else if (outcome === "WAITING") {
        sendApiError(response, 409, "BOX_RECOVERY_WAITING", "A parcel record is still waiting for pickup. Finish pickup or choose that record below and delete it.");
      } else if (outcome === "CHANGED") {
        sendApiError(response, 409, "MANAGED_PARCEL_CHANGED", "The parcel changed while you were working. Refresh the list and check it again.");
      } else {
        applied = true;
        response.sendStatus(204);
      }
    } finally {
      deliveryQr.finishMaintenance(applied, parcel?.trackingNumber);
      maintenancePending = false;
    }
  }

  router.post("/management/reset", (_request, response) => recover(response));
  router.delete("/management/parcels/:id", (request, response) => recover(response, request.params.id));

  function fromConsole(request: Request): boolean {
    return device.source === "DEVICE" && !!consoleKey && request.get("x-guardian-console") === consoleKey &&
      request.get("origin") === undefined && request.get("x-guardian-live-share") === undefined &&
      request.get("sec-fetch-site") === undefined && request.socket.remoteAddress === "127.0.0.1";
  }

  // Separate from the resident router. This capability cannot access records or create a session.
  async function localControl(request: Request, response: Response) {
    if (!ownerId || !fromConsole(request) || request.get("cookie") !== undefined ||
        !(await database.resident.findUnique({ where: { id: ownerId }, select: { id: true } }))) {
      sendApiError(response, 403, "CONSOLE_REQUIRED", "Restart Live Box on the PC plugged into the box.");
      return;
    }
    return control(request, response, null);
  }

  async function control(request: Request, response: Response, residentId: string | null) {
    const action = request.params.action;
    if (action !== "unlock" && action !== "mute") {
      sendApiError(response, 404, "UNKNOWN_BOX_CONTROL", "This box control does not exist.");
      return;
    }
    const unlocking = action === "unlock";
    const cardTest = unlocking && request.body?.purpose === "OWNER_CARD_TEST";
    const inspection = unlocking && request.body?.purpose === "OWNER_CONSOLE";
    if (residentId === null && unlocking && !inspection && !cardTest) {
      sendApiError(response, 400, "UNKNOWN_BOX_CONTROL", "Choose a control in the Live Box window.");
      return;
    }
    if (inspection && !fromConsole(request)) {
      sendApiError(response, 403, "CONSOLE_REQUIRED", "Use the owner controls on the PC plugged into the box.");
      return;
    }
    if (unlocking && (manualUnlockPending || maintenancePending)) {
      sendApiError(response, 409, "BOX_NOT_READY", "A manual unlock is already in progress.");
      return;
    }
    if (cardTest && (device.source !== "DEVICE" || deliveryQr.active() || !deliveryQr.beginMaintenance())) {
      sendApiError(response, 409, "CARD_TEST_UNAVAILABLE", "Use Live Box and finish any waiting delivery QR before testing the card.");
      return;
    }
    if (inspection && (deliveryQr.active() || !deliveryQr.beginMaintenance())) {
      sendApiError(response, 409, "DELIVERY_IN_PROGRESS", "Finish or cancel the delivery QR before opening the box.");
      return;
    }
    if (unlocking) manualUnlockPending = true;
    try {
      const state = await device.readState();
      // The physical adapter reports CONNECTED only while its serial frame is fresh.
      // An open door has no reliable parcel echo, but can still be silenced.
      const openPhysicalDoor = !unlocking && state.source === "DEVICE" &&
        state.connectionStatus === "CONNECTED" && state.doorState === "OPEN";
      if (inspection) {
        if (state.source !== "DEVICE" || state.connectionStatus !== "CONNECTED" || !state.doorLockCurrent) {
          sendApiError(response, 409, "BOX_STATE_UNKNOWN", "Check the lock board USB cable and wait for a door update.");
          return;
        }
        if (state.doorState !== "CLOSED" || state.lockState !== "LOCKED") {
          sendApiError(response, 409, "BOX_NOT_READY", "Close the door and wait for it to lock before trying again.");
          return;
        }
        if (!state.inspectionReady) {
          sendApiError(response, 409, "BOX_NOT_READY", state.inspectionNeedsFirmware
            ? "The parcel sensor is not responding. This lock board needs an update to open without a reading."
            : "The lock board is busy. Wait for it to be ready before trying again.");
          return;
        }
      } else if ((!hasCurrentDeviceState(state) && !openPhysicalDoor) || state.doorState === "UNKNOWN") {
        sendApiError(response, 409, "BOX_STATE_UNKNOWN", "Check the box connection and door state first.");
        return;
      }
      if (unlocking) {
        if (cardTest && state.parcelPresent !== false) {
          sendApiError(response, 409, "CARD_TEST_NOT_EMPTY", "Use an empty box for the card test. Check its contents and close the door.");
          return;
        }
        const active = await database.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
        if (active) {
          sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Finish the current delivery or collection first.");
          return;
        }
        if (!inspection && (state.doorState !== "CLOSED" || state.lockState !== "LOCKED" || state.parcelPresent === null || state.unlockReady === false)) {
          sendApiError(response, 409, "BOX_NOT_READY", "Wait for the closed box to report a confirmed state.");
          return;
        }
      }

      const commandId = randomUUID();
      const result = await device.executeCommand({ commandId, accessSessionId: commandId,
        action: inspection ? "CONSOLE_UNLOCK" : unlocking ? "MANUAL_UNLOCK" : "MUTE_DOOR_ALARM",
        expiresAt: new Date(now().getTime() + 5000),
        ...(unlocking && !inspection ? { expectedParcelPresent: state.parcelPresent ?? undefined } : {}) });
      await database.auditLog.create({ data: {
        eventType: unlocking ? "BOX_OWNER_MANUAL_UNLOCK" : "BOX_OWNER_MUTE_DOOR_ALARM",
        actorType: residentId === null ? "LOCAL_CONSOLE" : "RESIDENT",
        actorResidentId: residentId, details: JSON.stringify({ commandId, outcome: result.status, source: device.source,
          ...(cardTest ? { purpose: "OWNER_CARD_TEST" } : {}),
          ...(inspection ? { purpose: "OWNER_CONSOLE", parcelPresent: state.parcelPresent } : {}) }),
      } });
      if (result.status !== "ACKNOWLEDGED") {
        sendApiError(response, 503, "BOX_CONTROL_UNCONFIRMED", "The box did not confirm the command. Check the box before trying again.");
        return;
      }
      response.json({ acknowledged: true });
    } finally {
      if (cardTest || inspection) deliveryQr.finishMaintenance(false);
      if (unlocking) manualUnlockPending = false;
    }
  }
  router.post("/:action", async (request, response) => {
    const residentId = response.locals.residentId as string;
    if (!mayControl(residentId)) {
      sendApiError(response, 403, "BOX_OWNER_REQUIRED", "Only the configured box owner can use this control.");
      return;
    }
    return control(request, response, residentId);
  });
  return {
    router, localControl,
    deleteOwnParcel: (parcelId: string, response: Response) => recover(response, parcelId, true),
  };
}
