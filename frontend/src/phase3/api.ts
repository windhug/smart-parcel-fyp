import type { DeviceState, DoorGuide, ParcelStatus } from "../phase2/api";
import { requestApi as request } from "../phase2/apiRequest";

export { ApiError as Phase3ApiError } from "../phase2/apiRequest";

export type CourierSession = {
  id: string;
  type: "DELIVERY";
  status: string;
  expiresAt: string;
  awaitingConfirmation: false;
  accessToken: string;
};

export type LiveDeliveryStage = "SCAN" | "REJECTED" | "OPEN" | "DEPOSIT" | "CHECKING" | "RELOCKING" | "OPEN_TIMEOUT" | "COMPLETE" | "INCOMPLETE";
export type DeliveryQr = { id: string; expiresAt: string; image: string };
export type DeliveryQrProgress = {
  state: "WAITING" | "VERIFYING" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "CANCELLED";
  cameraReady: boolean;
  stage?: LiveDeliveryStage;
  doorGuide?: DoorGuide;
  openingRemainingMs?: number;
  errorCode?: string;
};

export const courierApi = {
  deviceMode: () => request<{ mode: DeviceState["source"] }>("/courier/device-mode"),
  liveDisplay: (signal: AbortSignal) => request<{ stage: LiveDeliveryStage }>("/courier/live-display", { signal }),
  createDeliveryQr: (trackingNumber: string, requestId: string) => request<DeliveryQr>("/courier/delivery-qr", {
    method: "POST", body: JSON.stringify({ trackingNumber, requestId }),
  }),
  deliveryQrProgress: (id: string, signal: AbortSignal) =>
    request<DeliveryQrProgress>(`/courier/delivery-qr/${encodeURIComponent(id)}`, { signal }),
  cancelDeliveryQr: (id: string, keepalive = false) =>
    request<void>(`/courier/delivery-qr/${encodeURIComponent(id)}/cancel`, { method: "POST", keepalive }),
  verifyQr: (file: File) => request<{
    delivery: { trackingNumber: string };
    session: CourierSession;
    box: { state: "UNLOCKED"; source: "MOCK" | "DEVICE" | "NOT_CONFIGURED" };
  }>("/courier/verify-qr", { method: "POST", headers: { "Content-Type": "image/png" }, body: file }),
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
