import type { DeviceState, ParcelStatus } from "../phase2/api";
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
