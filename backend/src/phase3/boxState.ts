import type { DeviceSnapshot } from "../device/DeviceAdapter.js";
import type { AccessSession } from "../generated/prisma/client.js";

type PickupAttempt = Pick<AccessSession, "status" | "awaitingConfirmation" | "failureReason" | "doorOpenedAt" | "doorClosedAt">;

export function canConfirmPickupManually(session: PickupAttempt): boolean {
  if (!session.doorOpenedAt || !session.doorClosedAt || session.doorClosedAt <= session.doorOpenedAt) return false;
  return session.status === "ACTIVE" ||
    (session.status === "COMPLETED" && session.awaitingConfirmation) ||
    (session.status === "FAILED" && session.failureReason === "REMOVAL_NOT_CONFIRMED") ||
    (session.status === "EXPIRED" && session.failureReason === "SESSION_EXPIRED");
}

export type BoxAssessment = {
  available: boolean;
  state: "AVAILABLE" | "OCCUPIED" | "EMPTY" | "UNAVAILABLE" | "UNKNOWN";
  reason: string;
};

export function assessBoxState(
  snapshot: DeviceSnapshot,
  expectedPresence: boolean,
): BoxAssessment {
  if (
    snapshot.freshness !== "CURRENT" ||
    snapshot.connectionStatus !== "CONNECTED" ||
    snapshot.parcelPresent === null ||
    snapshot.doorState === "UNKNOWN" ||
    snapshot.lockState === "UNKNOWN"
  ) {
    return {
      available: false,
      state: "UNKNOWN",
      reason: "Box state is unknown or unavailable.",
    };
  }

  if (snapshot.parcelPresent !== expectedPresence) {
    return {
      available: false,
      state: snapshot.parcelPresent ? "OCCUPIED" : "EMPTY",
      reason: expectedPresence ? "No parcel is currently detected in the box." : "The box is occupied.",
    };
  }

  if (snapshot.doorState !== "CLOSED" || snapshot.lockState !== "LOCKED") {
    return {
      available: false,
      state: "UNAVAILABLE",
      reason: "The door and electronic lock are not confirmed closed and locked.",
    };
  }

  return { available: true, state: "AVAILABLE", reason: "The reported box state meets the requested workflow." };
}

export function hasKnownOpenSessionState(snapshot: DeviceSnapshot): boolean {
  return snapshot.freshness === "CURRENT" &&
    snapshot.connectionStatus === "CONNECTED" &&
    snapshot.doorState !== "UNKNOWN" &&
    snapshot.lockState !== "UNKNOWN" &&
    snapshot.parcelPresent !== null;
}
