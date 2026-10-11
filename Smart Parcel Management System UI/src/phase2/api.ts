export type ParcelStatus = "PENDING" | "VERIFIED" | "READY_FOR_COLLECTION" | "COLLECTED";
export type NotificationCategory = "SYSTEM" | "DELIVERY" | "COLLECTION" | "SECURITY";

export type Resident = {
  id: string;
  email: string;
  fullName: string;
  createdAt: string;
};

export type Parcel = {
  id: string;
  trackingNumber: string;
  senderName: string;
  courierService: string;
  category: string | null;
  expectedDeliveryAt: string | null;
  comments: string | null;
  status: ParcelStatus;
  createdAt: string;
  updatedAt: string;
};

export type ParcelDetail = Parcel & {
  statusHistory: Array<{
    id: string;
    status: ParcelStatus;
    changedAt: string;
    note: string | null;
  }>;
};

export type WebsiteNotification = {
  id: string;
  parcelId: string | null;
  category: NotificationCategory;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};

export type DeviceState = {
  source: "MOCK" | "DEVICE";
  connectionStatus: "CONNECTED" | "DISCONNECTED" | "UNKNOWN";
  parcelPresent: boolean | null;
  doorState: "OPEN" | "CLOSED" | "UNKNOWN";
  lockState: "LOCKED" | "UNLOCKED" | "UNKNOWN";
  buzzerState: "ON" | "OFF" | "UNKNOWN";
  observedAt: string | null;
  receivedAt: string;
};

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  if (response.status === 204) return undefined as T;

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof payload === "object" && payload !== null && "error" in payload &&
      typeof payload.error === "object" && payload.error !== null && "message" in payload.error &&
      typeof payload.error.message === "string"
        ? payload.error.message
        : "The request could not be completed.";
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

export const api = {
  register: (input: { fullName: string; email: string; password: string }) =>
    request<{ resident: Resident }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  login: (input: { email: string; password: string }) =>
    request<{ resident: Resident }>("/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  session: () => request<{ resident: Resident }>("/auth/session"),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  parcels: () => request<{ parcels: Parcel[] }>("/parcels"),
  parcel: (id: string) => request<{ parcel: ParcelDetail }>(`/parcels/${encodeURIComponent(id)}`),
  createParcel: (input: {
    trackingNumber: string;
    senderName: string;
    courierService: string;
    category: string | null;
    expectedDeliveryAt: string | null;
    comments: string | null;
  }) => request<{ parcel: Parcel }>("/parcels", { method: "POST", body: JSON.stringify(input) }),
  notifications: () => request<{ notifications: WebsiteNotification[] }>("/notifications"),
  markNotificationRead: (id: string, read: boolean) =>
    request<{ id: string; readAt: string | null }>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: "PATCH",
      body: JSON.stringify({ read }),
    }),
  markAllNotificationsRead: () =>
    request<{ updatedCount: number }>("/notifications/read-all", { method: "POST" }),
  profile: () => request<{ resident: Resident }>("/profile"),
  updateProfile: (input: { fullName?: string; email?: string }) =>
    request<{ resident: Resident }>("/profile", { method: "PATCH", body: JSON.stringify(input) }),
  deviceState: () => request<{ deviceState: DeviceState }>("/device-state"),
};
