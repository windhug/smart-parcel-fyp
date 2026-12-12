import { Router } from "express";
import { ParcelStatus, type PrismaClient } from "../generated/prisma/client.js";
import { isUniqueConstraintError, sendApiError } from "../http/errors.js";
import { canConfirmPickupManually } from "../phase3/boxState.js";

const statuses = Object.values(ParcelStatus);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined) return null;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text.length <= maxLength ? text || null : undefined;
}

function parseExpectedDate(value: unknown): Date | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 40) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function parcelSummary(parcel: {
  id: string;
  trackingNumber: string;
  senderName: string;
  courierService: string;
  category: string | null;
  expectedDeliveryAt: Date | null;
  comments: string | null;
  status: ParcelStatus;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: parcel.id,
    trackingNumber: parcel.trackingNumber,
    senderName: parcel.senderName,
    courierService: parcel.courierService,
    category: parcel.category,
    expectedDeliveryAt: parcel.expectedDeliveryAt,
    comments: parcel.comments,
    status: parcel.status,
    createdAt: parcel.createdAt,
    updatedAt: parcel.updatedAt,
  };
}

export function createParcelRouter(database: PrismaClient, now: () => Date): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const residentId = response.locals.residentId as string;
    const statusValue = typeof request.query.status === "string" ? request.query.status : undefined;
    const search = typeof request.query.q === "string" ? request.query.q.trim() : "";
    if (statusValue && !statuses.includes(statusValue as ParcelStatus)) {
      sendApiError(response, 400, "INVALID_STATUS", "Use one of the four supported parcel statuses.");
      return;
    }
    if (search.length > 100) {
      sendApiError(response, 400, "SEARCH_TOO_LONG", "Search text must be 100 characters or fewer.");
      return;
    }

    const parcels = await database.parcel.findMany({
      where: {
        residentId,
        archivedAt: null,
        ...(statusValue ? { status: statusValue as ParcelStatus } : {}),
        ...(search
          ? {
              OR: [
                { trackingNumber: { contains: search } },
                { senderName: { contains: search } },
                { courierService: { contains: search } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
    });

    response.status(200).json({ parcels: parcels.map(parcelSummary) });
  });

  router.post("/", async (request, response) => {
    const body: unknown = request.body;
    if (!isRecord(body)) {
      sendApiError(response, 400, "INVALID_REQUEST", "Provide parcel details.");
      return;
    }

    const trackingNumber = typeof body.trackingNumber === "string" ? body.trackingNumber.trim() : "";
    const senderName = typeof body.senderName === "string" ? body.senderName.trim() : "";
    const courierService = typeof body.courierService === "string" ? body.courierService.trim() : "";
    const category = optionalText(body.category, 80);
    const comments = optionalText(body.comments, 1000);
    const expectedDeliveryAt = parseExpectedDate(body.expectedDeliveryAt);

    if (
      trackingNumber.length < 1 || trackingNumber.length > 128 ||
      senderName.length < 1 || senderName.length > 120 ||
      courierService.length < 1 || courierService.length > 120 ||
      category === undefined || comments === undefined || expectedDeliveryAt === undefined
    ) {
      sendApiError(response, 400, "INVALID_PARCEL_DETAILS", "Check the parcel fields and try again.");
      return;
    }

    const residentId = response.locals.residentId as string;
    const createdAt = now();
    try {
      const parcel = await database.$transaction(async (transaction) => {
        const createdParcel = await transaction.parcel.create({
          data: {
            residentId,
            trackingNumber,
            senderName,
            courierService,
            category,
            expectedDeliveryAt,
            comments,
            status: ParcelStatus.PENDING,
          },
        });
        await transaction.parcelStatusHistory.create({
          data: {
            parcelId: createdParcel.id,
            status: ParcelStatus.PENDING,
            changedAt: createdAt,
            note: "Expected parcel registered by Resident.",
          },
        });
        await transaction.notification.create({
          data: {
            residentId,
            parcelId: createdParcel.id,
            channel: "WEBSITE",
            category: "SYSTEM",
            status: "SENT",
            title: "Parcel registered",
            message: `Expected parcel ${trackingNumber} was registered with status PENDING.`,
            createdAt,
            sentAt: createdAt,
          },
        });
        await transaction.auditLog.create({
          data: {
            eventType: "PARCEL_REGISTERED",
            actorType: "RESIDENT",
            actorResidentId: residentId,
            parcelId: createdParcel.id,
          },
        });
        return createdParcel;
      });

      response.status(201).json({ parcel: parcelSummary(parcel) });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        sendApiError(response, 409, "TRACKING_NUMBER_ALREADY_USED", "That tracking number has already been registered.");
        return;
      }
      throw error;
    }
  });

  router.get("/:parcelId", async (request, response) => {
    const residentId = response.locals.residentId as string;
    const parcel = await database.parcel.findFirst({
      where: { id: request.params.parcelId, residentId, archivedAt: null },
      include: {
        statusHistory: { orderBy: { changedAt: "asc" } },
        accessSessions: {
          where: { type: "COLLECTION" },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
        },
      },
    });
    if (!parcel) {
      sendApiError(response, 404, "PARCEL_NOT_FOUND", "Parcel not found.");
      return;
    }

    response.status(200).json({
      parcel: {
        ...parcelSummary(parcel),
        statusHistory: parcel.statusHistory.map((history) => ({
          id: history.id,
          status: history.status,
          changedAt: history.changedAt,
          note: history.note,
        })),
        collectionSession: parcel.accessSessions[0]
          ? {
              id: parcel.accessSessions[0].id,
              status: parcel.accessSessions[0].status,
              expiresAt: parcel.accessSessions[0].expiresAt,
              awaitingConfirmation: parcel.accessSessions[0].awaitingConfirmation,
              manualConfirmationAvailable: canConfirmPickupManually(parcel.accessSessions[0]),
              missedOpening: parcel.accessSessions[0].failureReason === "OPEN_WINDOW_EXPIRED",
              doorOpenedAt: parcel.accessSessions[0].doorOpenedAt,
              doorClosedAt: parcel.accessSessions[0].doorClosedAt,
              parcelRemovedAt: parcel.accessSessions[0].parcelRemovedAt,
              lockSucceededAt: parcel.accessSessions[0].lockSucceededAt,
            }
          : null,
      },
    });
  });

  return router;
}
