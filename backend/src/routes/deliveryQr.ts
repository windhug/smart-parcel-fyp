import { randomBytes } from "node:crypto";

const prefix = "PGD1_";
const lifetimeMs = 120_000;
const retentionMs = 300_000;

export type DeliveryQrState = "WAITING" | "VERIFYING" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "CANCELLED";
export type DeliveryQrTicket = {
  id: string;
  trackingNumber: string;
  requestId?: string;
  expiresAt: number;
  state: DeliveryQrState;
  cameraReady: boolean;
  sessionId?: string;
  grantedAt?: number;
  errorCode?: string;
};

export function createDeliveryQrRegistry(now: () => Date) {
  const tickets = new Map<string, DeliveryQrTicket>();
  let windowStart = -Infinity;
  let attempts = 0;
  let maintenance = false;
  let revision = 0;

  function refresh() {
    const time = now().getTime();
    for (const [id, ticket] of tickets) {
      if (ticket.state === "WAITING" && time >= ticket.expiresAt) ticket.state = "EXPIRED";
      if (ticket.state !== "VERIFYING" && time >= ticket.expiresAt + retentionMs) tickets.delete(id);
    }
    return time;
  }

  function active() {
    refresh();
    return [...tickets.values()].find(ticket => ticket.state === "WAITING" || ticket.state === "VERIFYING");
  }

  return {
    active,
    get revision() { return revision; },
    beginMaintenance() {
      if (maintenance || active()?.state === "VERIFYING") return false;
      maintenance = true;
      revision++;
      return true;
    },
    finishMaintenance(cancel: boolean, trackingNumber?: string) {
      const ticket = active();
      if (cancel && ticket?.state === "WAITING" && (!trackingNumber || ticket.trackingNumber === trackingNumber)) {
        ticket.state = "CANCELLED";
      }
      maintenance = false;
    },
    allowRequest() {
      const time = refresh();
      if (time - windowStart >= 60_000) { windowStart = time; attempts = 0; }
      return ++attempts <= 20;
    },
    issue(trackingNumber: string, expectedRevision = revision, requestId?: string) {
      if (maintenance || expectedRevision !== revision) return null;
      const current = active();
      // Only the same attempt can retrieve a lost response. A tracking
      // number alone must never reveal someone else's waiting ticket.
      if (requestId) {
        const previous = [...tickets.values()].find(t => t.requestId === requestId);
        if (previous) {
          if (previous.trackingNumber !== trackingNumber || previous.state !== "WAITING") return null;
          return { ticket: previous, payload: prefix + previous.id };
        }
      }
      if (current) return null;
      const ticket: DeliveryQrTicket = { id: randomBytes(24).toString("base64url"), trackingNumber,
        requestId, expiresAt: now().getTime() + lifetimeMs, state: "WAITING", cameraReady: false };
      tickets.set(ticket.id, ticket);
      return { ticket, payload: prefix + ticket.id };
    },
    get(id: string) {
      refresh();
      return tickets.get(id);
    },
    claim(payload: string) {
      if (maintenance || !payload.startsWith(prefix)) return undefined;
      refresh();
      const ticket = tickets.get(payload.slice(prefix.length));
      if (ticket?.state !== "WAITING") return undefined;
      ticket.state = "VERIFYING";
      return ticket;
    },
  };
}
