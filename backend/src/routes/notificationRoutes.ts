import { Router } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { sendApiError } from "../http/errors.js";

export function createNotificationRouter(database: PrismaClient, now: () => Date): Router {
  const router = Router();

  router.get("/", async (_request, response) => {
    const residentId = response.locals.residentId as string;
    const notifications = await database.notification.findMany({
      where: { residentId, channel: "WEBSITE" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        parcelId: true,
        category: true,
        title: true,
        message: true,
        createdAt: true,
        readAt: true,
      },
    });
    response.status(200).json({ notifications });
  });

  router.patch("/:notificationId/read", async (request, response) => {
    const residentId = response.locals.residentId as string;
    const body: unknown = request.body;
    const read = typeof body === "object" && body !== null && "read" in body
      ? (body as { read?: unknown }).read
      : undefined;
    if (typeof read !== "boolean") {
      sendApiError(response, 400, "INVALID_READ_STATE", "Provide a true or false read value.");
      return;
    }

    const readAt = read ? now() : null;
    const updated = await database.notification.updateMany({
      where: {
        id: request.params.notificationId,
        residentId,
        channel: "WEBSITE",
      },
      data: { readAt },
    });
    if (updated.count === 0) {
      sendApiError(response, 404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
      return;
    }
    response.status(200).json({ id: request.params.notificationId, readAt });
  });

  router.post("/read-all", async (_request, response) => {
    const residentId = response.locals.residentId as string;
    const readAt = now();
    const result = await database.notification.updateMany({
      where: { residentId, channel: "WEBSITE", readAt: null },
      data: { readAt },
    });
    response.status(200).json({ updatedCount: result.count });
  });

  return router;
}
