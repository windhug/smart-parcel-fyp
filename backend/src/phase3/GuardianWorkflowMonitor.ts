import type { PrismaClient } from "../generated/prisma/client.js";
import type { SerialGuardianAdapter } from "../device/SerialGuardianAdapter.js";
import { dispatchTelegramAlert, type TelegramSender } from "../notifications/telegram.js";
import { boxUnlockMs } from "./doorGuidance.js";

// The hardware adapter supplies only session-bound, ordered sensor evidence.
// The same database and transition rules used by the web flow own business state.
export class GuardianWorkflowMonitor {
  constructor(private readonly db: PrismaClient, private readonly hardware: SerialGuardianAdapter,
    private readonly telegram: TelegramSender, private readonly now = () => new Date()) {}

  async checkOnce(): Promise<void> {
    const id = this.hardware.activeCycleId;
    if (!id) return;
    const session = await this.db.accessSession.findUnique({ where: { id }, include: {
      parcel: { select: { residentId: true, trackingNumber: true } },
    } });
    if (!session) { this.hardware.release(id); return; }
    const evidence = this.hardware.evidence(id);
    if (!evidence) return; // Command is still in flight.
    const delivery = session.type === "DELIVERY";
    const residentId = session.parcel.residentId;
    const parcelId = session.parcelId;
    if (session.status === "ACTIVE" && evidence.openedAt && !session.doorOpenedAt) {
      await this.db.$transaction(async tx => {
        const updated = await tx.accessSession.updateMany({ where: { id, status: "ACTIVE", doorOpenedAt: null },
          data: { doorOpenedAt: evidence.openedAt } });
        if (updated.count) await tx.auditLog.create({ data: { eventType: "BOX_DOOR_OPENED", actorType: "DEVICE",
          actorResidentId: residentId, parcelId, accessSessionId: id } });
      });
    }
    if (evidence.closedAt && !session.doorClosedAt) {
      await this.db.accessSession.updateMany({ where: { id, doorClosedAt: null }, data: { doorClosedAt: evidence.closedAt } });
    }
    if (session.status !== "ACTIVE") {
      if (this.hardware.isClosedAndIdle() && (!evidence.openedAt || evidence.closedAt)) this.hardware.release(id);
      return;
    }

    // A missed five-second opening must also release a pickup. Never infer a
    // missed opening from elapsed time alone (including a lost serial link).
    if (!session.doorOpenedAt && !evidence.openedAt && evidence.acknowledgedAt &&
      this.now().getTime() - evidence.acknowledgedAt.getTime() >= boxUnlockMs) {
      const deadline = evidence.acknowledgedAt.getTime() + boxUnlockMs;
      const relockedAt = this.hardware.unopenedRelockAt(id);
      if (!relockedAt || relockedAt.getTime() < deadline) return;
      const expired = await this.db.$transaction(async tx => {
        const proof = this.hardware.unopenedRelockAt(id);
        if (!proof || proof.getTime() < deadline) return false;
        const changed = await tx.accessSession.updateMany({
          where: { id, status: "ACTIVE", doorOpenedAt: null, doorClosedAt: null },
          data: { status: "EXPIRED", expiresAt: proof, failureReason: "OPEN_WINDOW_EXPIRED" },
        });
        if (!changed.count) return false;
        await tx.auditLog.create({ data: {
          eventType: "ACCESS_SESSION_EXPIRED", actorType: "DEVICE", actorResidentId: residentId,
          parcelId, accessSessionId: id, details: JSON.stringify({
            reason: "OPEN_WINDOW_EXPIRED", proof: "CLOSED_CONTACT_RELAY_OFF_UNCHANGED_OPEN_COUNT",
          }),
        } });
        return true;
      });
      if (expired && this.hardware.isClosedAndIdle()) this.hardware.release(id);
      return;
    }

    const observed = this.hardware.evidence(id);
    if (!observed?.closedAt || !observed.openedAt) return;
    if (!observed.confirmedAt) {
      // Allow time for the pulse to finish and the closed-door range to settle.
      if (this.now().getTime() - observed.closedAt.getTime() >= 15_000) {
        const failed = await this.db.$transaction(async tx => {
          const changed = await tx.accessSession.updateMany({ where: { id, status: "ACTIVE", expiresAt: { gt: this.now() } },
            data: { status: "FAILED", failureReason: delivery ? "NO_PARCEL_CONFIRMED" : "REMOVAL_NOT_CONFIRMED" } });
          if (!changed.count) return false;
          const details = delivery ? "Parcel presence was not confirmed." : "Parcel removal was not confirmed.";
          await tx.auditLog.create({ data: { eventType: "DEVICE_WORKFLOW_FAILED", actorType: "DEVICE",
            actorResidentId: residentId, parcelId, accessSessionId: id, details } });
          await tx.notification.create({ data: { residentId, parcelId, channel: "WEBSITE", category: "SECURITY", status: "SENT",
            title: "Box reading not confirmed", message: details + " The parcel status was not changed.", sentAt: this.now() } });
          return true;
        });
        if (failed && this.hardware.isClosedAndIdle()) this.hardware.release(id);
      }
      return;
    }
    const at = this.now();
    if (session.expiresAt <= at) return; // The normal monitor will expire the session.
    const outcome = await this.db.$transaction(async tx => {
      const proof = this.hardware.evidence(id);
      if (!proof?.confirmedAt || !proof.closedAt || !proof.openedAt) return false;
      const completedAt = this.now();
      const requiredStatus = delivery ? "VERIFIED" : "READY_FOR_COLLECTION";
      const parcel = await tx.parcel.findFirst({ where: { id: parcelId, residentId, status: requiredStatus } });
      if (!parcel) return false;
      const claim = await tx.accessSession.updateMany({ where: { id, status: "ACTIVE", expiresAt: { gt: completedAt } },
        data: { status: "COMPLETED", completedAt, awaitingConfirmation: !delivery,
          doorOpenedAt: proof.openedAt, doorClosedAt: proof.closedAt, lockSucceededAt: proof.confirmedAt,
          ...(delivery ? { parcelDetectedAt: proof.confirmedAt } : { parcelRemovedAt: proof.confirmedAt }) } });
      if (!claim.count) return false;
      if (delivery) {
        const changed = await tx.parcel.updateMany({ where: { id: parcelId, status: requiredStatus }, data: { status: "READY_FOR_COLLECTION" } });
        if (!changed.count) throw new Error("Delivery status changed during completion.");
        await tx.parcelStatusHistory.create({ data: { parcelId, status: "READY_FOR_COLLECTION", changedAt: completedAt,
          note: "Three consecutive post-closure occupied samples with relay output off." } });
        await tx.notification.create({ data: { residentId, parcelId, channel: "WEBSITE", category: "DELIVERY", status: "SENT",
          title: "Parcel ready for collection", message: "Parcel " + parcel.trackingNumber + " is ready for collection.",
          createdAt: completedAt, sentAt: completedAt } });
      }
      await tx.auditLog.createMany({ data: [
        { eventType: delivery ? "PARCEL_PRESENCE_DETECTED" : "PARCEL_PRESENCE_CLEARED", actorType: "DEVICE", actorResidentId: residentId, parcelId, accessSessionId: id },
        { eventType: "BOX_RELOCKED", actorType: "DEVICE", actorResidentId: residentId, parcelId, accessSessionId: id,
          details: JSON.stringify({ proof: "CLOSED_CONTACT_AND_RELAY_OUTPUT_OFF", samples: 3 }) },
        { eventType: delivery ? "PARCEL_READY_FOR_COLLECTION" : "COLLECTION_AWAITING_RESIDENT_CONFIRMATION",
          actorType: "SYSTEM", actorResidentId: residentId, parcelId, accessSessionId: id },
      ] });
      return true;
    });
    if (!outcome) return;
    this.hardware.release(id);
    if (delivery) await dispatchTelegramAlert(this.db, this.telegram, this.now, { residentId, parcelId,
      category: "DELIVERY", title: "Parcel ready for collection",
      message: "Parcel " + session.parcel.trackingNumber + " is ready for collection." });
  }
}
