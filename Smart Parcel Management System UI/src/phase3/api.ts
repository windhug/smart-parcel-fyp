import type { DeviceState, ParcelStatus } from "../phase2/api";

export class Phase3ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = "Phase3ApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api${path}`, { ...init, headers, credentials: "include" });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof payload === "object" && payload !== null && "error" in payload ? payload.error : null;
    const message = typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
      ? error.message
      : "The request could not be completed.";
    const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : "REQUEST_FAILED";
    throw new Phase3ApiError(message, response.status, code);
  }
  return payload as T;
}

export type CourierSession = {
  id: string;
  type: "DELIVERY";
  status: string;
  expiresAt: string;
  awaitingConfirmation: false;
  accessToken: string;
};

export const courierApi = {
  verify: (trackingNumber: string) => request<{
    delivery: { trackingNumber: string };
    session: CourierSession;
    box: { state: "UNLOCKED"; source: "MOCK" | "DEVICE" | "NOT_CONFIGURED" };
  }>("/courier/verify", { method: "POST", body: JSON.stringify({ trackingNumber }) }),
  event: (accessToken: string, event: "DOOR_OPEN" | "PARCEL_PRESENT" | "DOOR_CLOSED") => request<{
    completed?: boolean;
    parcelStatus?: ParcelStatus;
    session: { id: string; status: string; expiresAt: string; awaitingConfirmation: boolean };
    deviceState: DeviceState;
  }>("/courier/session/events", {
    method: "POST",
    headers: { "X-Access-Session-Token": accessToken },
    body: JSON.stringify({ event }),
  }),
};
