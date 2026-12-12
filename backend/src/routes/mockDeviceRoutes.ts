import { Router, type Response } from "express";
import { ParcelStatus, type PrismaClient } from "../generated/prisma/client.js";
import { MockDeviceAdapter } from "../device/MockDeviceAdapter.js";
import type { DeviceAdapter } from "../device/DeviceAdapter.js";
import { sendApiError } from "../http/errors.js";
import { assessBoxState } from "../phase3/boxState.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createMockDeviceRouter(
  database: PrismaClient,
  deviceAdapter: DeviceAdapter,
  mockDeviceAdapter: MockDeviceAdapter | null,
  allowMockDeviceEvents: boolean,
  now: () => Date,
): Router {
  const router = Router();

  async function rejectIfSessionActive(response: Response): Promise<boolean> {
    const active = await database.accessSession.findFirst({
      where: { status: "ACTIVE" },
      select: { id: true },
    });
    if (!active) return false;
    sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "The simulated box cannot be initialized while an access session is active.");
    return true;
  }

  async function rejectIfInterruptedDoorOpen(response: Response): Promise<boolean> {
    const interrupted = await database.accessSession.findFirst({
      where: {
        status: { in: ["EXPIRED", "FAILED", "CANCELLED"] },
        doorOpenedAt: { not: null },
        doorClosedAt: null,
      },
      select: { id: true },
    });
    if (!interrupted) return false;
    sendApiError(
      response,
      409,
      "MOCK_INTERRUPTED_SESSION",
      "A prior access session recorded an open door without a recorded close. No mock state was changed. Complete the authorized safe-close flow or inspect the scenario; recovery will not close or revive a failed, expired, or cancelled session.",
    );
    return true;
  }

  async function rejectIfReportedUnsafe(response: Response): Promise<boolean> {
    const snapshot = await deviceAdapter.readState();
    if (snapshot.doorState !== "OPEN" && snapshot.lockState !== "UNLOCKED") return false;
    sendApiError(
      response,
      409,
      "MOCK_BOX_NOT_SECURED",
      "The mock currently reports an open door or unlocked lock. No state was changed. Complete an authorized close/relock action and refresh before initializing a mock scenario.",
    );
    return true;
  }

  router.post("/initialize-empty-box", async (_request, response) => {
    if (!allowMockDeviceEvents || !mockDeviceAdapter) {
      sendApiError(response, 404, "MOCK_EVENTS_DISABLED", "Mock device controls are not enabled.");
      return;
    }
    if (await rejectIfSessionActive(response)) return;
    if (await rejectIfInterruptedDoorOpen(response)) return;
    const waitingParcels = await database.parcel.findMany({
      where: { status: ParcelStatus.READY_FOR_COLLECTION, archivedAt: null },
      select: { id: true },
    });
    if (waitingParcels.length > 0) {
      sendApiError(
        response,
        409,
        "MOCK_EMPTY_INIT_CONFLICT",
        waitingParcels.length === 1
          ? "A parcel is waiting for collection. Empty initialization was not applied. Use Restore occupied mock scenario in Development tools for that parcel after its completed delivery record is validated."
          : "Multiple parcels are waiting for collection. Empty initialization was not applied, and occupied recovery supports only one waiting parcel in this single-box demo. Resolve the conflicting records before retrying.",
      );
      return;
    }
    if (await rejectIfReportedUnsafe(response)) return;

    const at = now();
    await database.auditLog.create({
      data: {
        eventType: "MOCK_DEVICE_STATE_INITIALIZED",
        actorType: "RESIDENT",
        actorResidentId: response.locals.residentId as string,
        details: JSON.stringify({
          source: "MOCK",
          action: "EMPTY_BOX_SIMULATION",
          state: "EMPTY_CLOSED_LOCKED",
          physicalOccupancyConfirmed: false,
        }),
      },
    });
    mockDeviceAdapter.setState({
      connectionStatus: "CONNECTED",
      parcelPresent: false,
      doorState: "CLOSED",
      lockState: "LOCKED",
      buzzerState: "OFF",
      observedAt: at,
    });
    const deviceState = await deviceAdapter.readState();
    response.status(200).json({ deviceState, boxAvailability: assessBoxState(deviceState, false), simulated: true });
  });

  router.post("/restore-occupied-scenario", async (request, response) => {
    if (!allowMockDeviceEvents || !mockDeviceAdapter) {
      sendApiError(response, 404, "MOCK_EVENTS_DISABLED", "Mock device controls are not enabled.");
      return;
    }
    if (!isRecord(request.body) || typeof request.body.parcelId !== "string" || !request.body.parcelId.trim()) {
      sendApiError(response, 400, "MOCK_RECOVERY_TARGET_REQUIRED", "Select the parcel waiting for collection before restoring its occupied mock scenario.");
      return;
    }
    if (await rejectIfSessionActive(response)) return;
    if (await rejectIfInterruptedDoorOpen(response)) return;

    const residentId = response.locals.residentId as string;
    const parcelId = request.body.parcelId.trim();
    const parcel = await database.parcel.findFirst({
      where: { id: parcelId, residentId, status: ParcelStatus.READY_FOR_COLLECTION, archivedAt: null },
      select: { id: true, trackingNumber: true, status: true },
    });
    if (!parcel) {
      sendApiError(response, 404, "PARCEL_NOT_FOUND", "The selected waiting parcel is unavailable to this signed-in Resident.");
      return;
    }

    const waitingParcels = await database.parcel.findMany({
      where: { status: ParcelStatus.READY_FOR_COLLECTION, archivedAt: null },
      select: { id: true },
    });
    if (waitingParcels.length !== 1 || waitingParcels[0]?.id !== parcel.id) {
      sendApiError(
        response,
        409,
        "MOCK_RECOVERY_AMBIGUOUS",
        "Occupied recovery supports exactly one parcel waiting for collection in this single-box demo. No mock state was changed. Resolve the conflicting parcel records before retrying.",
      );
      return;
    }

    const completedDeliveries = await database.accessSession.findMany({
      where: { parcelId: parcel.id, type: "DELIVERY", status: "COMPLETED" },
      select: {
        id: true,
        completedAt: true,
        doorOpenedAt: true,
        doorClosedAt: true,
        parcelDetectedAt: true,
        lockSucceededAt: true,
      },
    });
    const completedDelivery = completedDeliveries[0];
    if (
      completedDeliveries.length !== 1 ||
      !completedDelivery?.completedAt ||
      !completedDelivery.doorOpenedAt ||
      !completedDelivery.doorClosedAt ||
      !completedDelivery.parcelDetectedAt ||
      !completedDelivery.lockSucceededAt
    ) {
      sendApiError(
        response,
        409,
        "MOCK_RECOVERY_DELIVERY_NOT_CONFIRMED",
        "This parcel must have exactly one completed delivery session with recorded presence, door closure, and relock. Recovery will not create or repair delivery evidence.",
      );
      return;
    }

    const completedCollection = await database.accessSession.findFirst({
      where: { parcelId: parcel.id, type: "COLLECTION", status: "COMPLETED" },
      select: { id: true },
    });
    if (completedCollection) {
      sendApiError(
        response,
        409,
        "MOCK_RECOVERY_COLLECTION_CONFLICT",
        "A collection session for this parcel is already completed. Recovery will not overwrite its removal/confirmation workflow. Refresh the parcel and resolve that session first.",
      );
      return;
    }

    if (await rejectIfReportedUnsafe(response)) return;

    const at = now();
    await database.auditLog.create({
      data: {
        eventType: "MOCK_OCCUPIED_SCENARIO_RESTORED",
        actorType: "RESIDENT",
        actorResidentId: residentId,
        parcelId: parcel.id,
        accessSessionId: completedDelivery.id,
        details: JSON.stringify({
          source: "MOCK",
          action: "EXPLICIT_OCCUPIED_COLLECTION_SIMULATION",
          parcelStatus: ParcelStatus.READY_FOR_COLLECTION,
          deliverySessionStatus: "COMPLETED",
          physicalOccupancyConfirmed: false,
        }),
      },
    });
    mockDeviceAdapter.setState({
      connectionStatus: "CONNECTED",
      parcelPresent: true,
      doorState: "CLOSED",
      lockState: "LOCKED",
      buzzerState: "OFF",
      observedAt: at,
    });

    const deviceState = await deviceAdapter.readState();
    response.status(200).json({
      deviceState,
      boxAvailability: assessBoxState(deviceState, true),
      parcel: { id: parcel.id, trackingNumber: parcel.trackingNumber, status: parcel.status },
      simulated: true,
    });
  });

  return router;
}
