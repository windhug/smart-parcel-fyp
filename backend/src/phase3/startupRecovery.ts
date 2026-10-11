import type { PrismaClient } from "../generated/prisma/client.js";

/**
 * Active capabilities cannot safely survive a backend process restart. Mark
 * them failed without making claims about or changing physical device state.
 */
export async function failInterruptedAccessSessions(database: PrismaClient, restartedAt: Date): Promise<number> {
  const activeSessions = await database.accessSession.findMany({
    where: { status: "ACTIVE" },
    include: { parcel: { select: { residentId: true, trackingNumber: true } } },
  });

  let failedCount = 0;
  for (const session of activeSessions) {
    const changed = await database.$transaction(async (transaction) => {
      const result = await transaction.accessSession.updateMany({
        where: { id: session.id, status: "ACTIVE" },
        data: { status: "FAILED", failureReason: "BACKEND_RESTART" },
      });
      if (result.count !== 1) return false;

      await transaction.auditLog.create({
        data: {
          eventType: "ACCESS_SESSION_INTERRUPTED_BY_RESTART",
          actorType: "SYSTEM",
          actorResidentId: session.parcel.residentId,
          parcelId: session.parcelId,
          accessSessionId: session.id,
          details: JSON.stringify({ reason: "BACKEND_RESTART", physicalState: "NOT_REESTABLISHED" }),
          createdAt: restartedAt,
        },
      });
      return true;
    });
    if (changed) {
      failedCount += 1;
      await database.notification.create({
        data: {
          residentId: session.parcel.residentId,
          parcelId: session.parcelId,
          channel: "WEBSITE",
          category: "SECURITY",
          status: "SENT",
          title: "Box access was interrupted",
          message: `The system restarted during access for parcel ${session.parcel.trackingNumber}. No parcel status was advanced. Box state must be re-established before another access attempt.`,
          createdAt: restartedAt,
          sentAt: restartedAt,
        },
      }).catch(() => undefined);
    }
  }
  return failedCount;
}
