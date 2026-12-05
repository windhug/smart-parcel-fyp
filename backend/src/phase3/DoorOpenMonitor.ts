import type { PrismaClient } from "../generated/prisma/client.js";
import type { DeviceAdapter } from "../device/DeviceAdapter.js";
import { hasCurrentDeviceState } from "../device/DeviceAdapter.js";
import { dispatchTelegramAlert, type TelegramSender } from "../notifications/telegram.js";
import { executeDeviceCommand, expireAccessSessions } from "./accessSession.js";

export class DoorOpenMonitor {
  constructor(
    private readonly database: PrismaClient,
    private readonly deviceAdapter: DeviceAdapter,
    private readonly telegramSender: TelegramSender,
    private readonly now: () => Date,
    private readonly timeoutMs: number,
  ) {}

  async checkOnce(): Promise<void> {
    const currentTime = this.now();
    await expireAccessSessions(this.database, currentTime, this.deviceAdapter);
    const snapshot = await this.deviceAdapter.readState().catch(() => null);
    if (!snapshot || snapshot.doorState !== "OPEN") return;
    // The physical alarm cares about fresh door contact, independently of open-door sonar.
    const isLiveContact = snapshot.source === "DEVICE" && snapshot.connectionStatus === "CONNECTED";
    if (!isLiveContact && !hasCurrentDeviceState(snapshot)) return;
    const sessions = await this.database.accessSession.findMany({
      where: {
        status: { in: ["ACTIVE", "EXPIRED", "FAILED"] },
        doorOpenedAt: { not: null },
        doorClosedAt: null,
        doorWarningAt: null,
      },
      include: { parcel: { select: { trackingNumber: true, residentId: true } } },
    });
    for (const session of sessions) {
      if (!session.doorOpenedAt || currentTime.getTime() - session.doorOpenedAt.getTime() < this.timeoutMs) continue;
      const buzzerResult = snapshot.buzzerState === "ON"
        ? { status: "ACKNOWLEDGED" as const }
        : await executeDeviceCommand(
            this.deviceAdapter,
            { id: session.id, expiresAt: session.expiresAt },
            "BUZZER_ON",
            currentTime,
          ).catch(() => ({ status: "UNAVAILABLE" as const }));

      const warningAt = this.now();
      const created = await this.database.$transaction(async (transaction) => {
        const updated = await transaction.accessSession.updateMany({
          where: { id: session.id, status: { in: ["ACTIVE", "EXPIRED", "FAILED"] }, doorClosedAt: null, doorWarningAt: null },
          data: { doorWarningAt: warningAt },
        });
        if (updated.count === 0) return false;
        await transaction.notification.create({
          data: {
            residentId: session.parcel.residentId,
            parcelId: session.parcelId,
            channel: "WEBSITE",
            category: "SECURITY",
            status: "SENT",
            title: "Guardian Box door is still open",
            message: "The box door has remained open beyond the configured warning interval. Please close it so the system can relock the box.",
            createdAt: warningAt,
            sentAt: warningAt,
          },
        });
        await transaction.auditLog.create({
          data: {
            eventType: "DOOR_OPEN_TOO_LONG",
            actorType: "SYSTEM",
            actorResidentId: session.parcel.residentId,
            parcelId: session.parcelId,
            accessSessionId: session.id,
            details: JSON.stringify({ buzzer: buzzerResult.status }),
          },
        });
        return true;
      });
      if (!created) continue;
      await dispatchTelegramAlert(this.database, this.telegramSender, this.now, {
        residentId: session.parcel.residentId,
        parcelId: session.parcelId,
        category: "SECURITY",
        title: "Guardian Box door is still open",
        message: `The Guardian Box door for parcel ${session.parcel.trackingNumber} is still open. Please close it so the box can relock.`,
      });
    }
  }
}
