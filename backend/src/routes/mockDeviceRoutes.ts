import { Router } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { MockDeviceAdapter } from "../device/MockDeviceAdapter.js";
import type { DeviceAdapter } from "../device/DeviceAdapter.js";
import { sendApiError } from "../http/errors.js";
import { assessBoxState } from "../phase3/boxState.js";

export function createMockDeviceRouter(
  database: PrismaClient,
  deviceAdapter: DeviceAdapter,
  mockDeviceAdapter: MockDeviceAdapter | null,
  allowMockDeviceEvents: boolean,
  now: () => Date,
): Router {
  const router = Router();
  router.post("/initialize-empty-box", async (_request, response) => {
    if (!allowMockDeviceEvents || !mockDeviceAdapter) {
      sendApiError(response, 404, "MOCK_EVENTS_DISABLED", "Mock device controls are not enabled.");
      return;
    }
    const active = await database.accessSession.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
    if (active) {
      sendApiError(response, 409, "ACCESS_SESSION_ACTIVE", "The simulated box cannot be reset while an access session is active.");
      return;
    }
    const at = now();
    mockDeviceAdapter.setState({
      connectionStatus: "CONNECTED",
      parcelPresent: false,
      doorState: "CLOSED",
      lockState: "LOCKED",
      buzzerState: "OFF",
      observedAt: at,
    });
    await database.accessSession.updateMany({
      where: { status: { in: ["EXPIRED", "FAILED"] }, doorOpenedAt: { not: null }, doorClosedAt: null },
      data: { doorClosedAt: at },
    });
    await database.auditLog.create({
      data: {
        eventType: "MOCK_DEVICE_STATE_INITIALIZED",
        actorType: "RESIDENT",
        actorResidentId: response.locals.residentId as string,
        details: JSON.stringify({ source: "MOCK", state: "EMPTY_CLOSED_LOCKED" }),
      },
    });
    const deviceState = await deviceAdapter.readState();
    response.status(200).json({ deviceState, boxAvailability: assessBoxState(deviceState, false), simulated: true });
  });
  return router;
}
