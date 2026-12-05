import { randomUUID } from "node:crypto";
import { Router } from "express";
import { hasCurrentDeviceState, type DeviceAdapter } from "../device/DeviceAdapter.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { sendApiError } from "../http/errors.js";

export function createBoxOwnerRouter(database: PrismaClient, device: DeviceAdapter, now: () => Date, ownerId?: string) {
  const router = Router();
  let manualUnlockPending = false;
  const mayControl = (residentId: unknown) => !!ownerId && residentId === ownerId && device.source !== "NOT_CONFIGURED";

  router.get("/", (_request, response) => {
    response.set("Cache-Control", "no-store").json({ enabled: mayControl(response.locals.residentId) });
  });

  router.post("/:action", async (request, response) => {
    const residentId = response.locals.residentId as string;
    if (!mayControl(residentId)) {
      sendApiError(response, 403, "BOX_OWNER_REQUIRED", "Only the configured box owner can use this control.");
      return;
    }
    const action = request.params.action;
    if (action !== "unlock" && action !== "mute") {
      sendApiError(response, 404, "UNKNOWN_BOX_CONTROL", "This box control does not exist.");
      return;
    }
    const unlocking = action === "unlock";
    if (unlocking && manualUnlockPending) {
      sendApiError(response, 409, "BOX_NOT_READY", "A manual unlock is already in progress.");
      return;
    }
    if (unlocking) manualUnlockPending = true;
    try {
      const state = await device.readState();
      // The physical adapter reports CONNECTED only while its serial frame is fresh.
      // An open door has no reliable parcel echo, but can still be silenced.
      const openPhysicalDoor = !unlocking && state.source === "DEVICE" &&
        state.connectionStatus === "CONNECTED" && state.doorState === "OPEN";
      if ((!hasCurrentDeviceState(state) && !openPhysicalDoor) || state.doorState === "UNKNOWN") {
        sendApiError(response, 409, "BOX_STATE_UNKNOWN", "Check the box connection and door state first.");
        return;
      }
      if (unlocking) {
        const active = await database.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
        if (active) {
          sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "Finish the current delivery or collection first.");
          return;
        }
        if (state.doorState !== "CLOSED" || state.lockState !== "LOCKED" || state.parcelPresent === null || state.unlockReady === false) {
          sendApiError(response, 409, "BOX_NOT_READY", "Wait for the closed box to report a confirmed state.");
          return;
        }
      }

      const commandId = randomUUID();
      const result = await device.executeCommand({ commandId, accessSessionId: commandId,
        action: unlocking ? "MANUAL_UNLOCK" : "MUTE_DOOR_ALARM", expiresAt: new Date(now().getTime() + 5000),
        ...(unlocking ? { expectedParcelPresent: state.parcelPresent ?? undefined } : {}) });
      await database.auditLog.create({ data: {
        eventType: unlocking ? "BOX_OWNER_MANUAL_UNLOCK" : "BOX_OWNER_MUTE_DOOR_ALARM", actorType: "RESIDENT",
        actorResidentId: residentId, details: JSON.stringify({ commandId, outcome: result.status, source: device.source }),
      } });
      if (result.status !== "ACKNOWLEDGED") {
        sendApiError(response, 503, "BOX_CONTROL_UNCONFIRMED", "The box did not confirm the command. Check the box before trying again.");
        return;
      }
      response.json({ acknowledged: true });
    } finally {
      if (unlocking) manualUnlockPending = false;
    }
  });
  return router;
}
