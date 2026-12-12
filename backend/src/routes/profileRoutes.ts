import type { TelegramLinks } from "../notifications/telegramLinks.js";
import { privateTelegramId, type TelegramSender } from "../notifications/telegram.js";
import { Router } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { isUniqueConstraintError, sendApiError } from "../http/errors.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function createProfileRouter(database: PrismaClient, sender: TelegramSender, links?: TelegramLinks): Router {
  const router = Router();

  router.post("/telegram", async (request, response) => {
    response.set("Cache-Control", "no-store");
    const { residentId, residentSessionId } = response.locals;
    if (!links) {
      sendApiError(response, 503, "TELEGRAM_OFF", "Telegram alerts are not set up yet. Ask the box owner to turn them on.");
      return;
    }
    try {
      const body = request.body;
      if (body?.action === "start") {
        response.json(await links.start(residentId, residentSessionId));
        return;
      }
      if (body?.action === "check" && typeof body.key === "string") {
        const result = await links.check(residentId, residentSessionId, body.key);
        if (!result) {
          sendApiError(response, 409, "LINK_ENDED", "This link is no longer available. Connect Telegram again.");
          return;
        }
        response.json(result);
        return;
      }
      sendApiError(response, 400, "INVALID_REQUEST", "Choose Connect Telegram to start again.");
    } catch {
      sendApiError(response, 503, "TELEGRAM_UNAVAILABLE", "Could not reach Telegram. Wait a moment and try again.");
    }
  });

  router.get("/", async (_request, response) => {
    const resident = response.locals.resident as {
      id: string;
      email: string;
      fullName: string;
      createdAt: Date;
    };
    response.status(200).json({ resident });
  });

  router.patch("/", async (request, response) => {
    const body: unknown = request.body;
    if (!isRecord(body)) {
      sendApiError(response, 400, "INVALID_REQUEST", "Provide profile fields to update.");
      return;
    }

    const allowedKeys = new Set(["fullName", "email", "telegramChatId", "telegramLink"]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      sendApiError(response, 400, "UNSUPPORTED_PROFILE_FIELD", "Only name, email, and Telegram destination can be updated here.");
      return;
    }

    const data: { fullName?: string; email?: string; telegramChatId?: string | null } = {};
    if (Object.hasOwn(body, "fullName")) {
      const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
      if (fullName.length < 2 || fullName.length > 100) {
        sendApiError(response, 400, "INVALID_NAME", "Name must be between 2 and 100 characters.");
        return;
      }
      data.fullName = fullName;
    }
    if (Object.hasOwn(body, "email")) {
      const email = normalizeEmail(body.email);
      if (!email) {
        sendApiError(response, 400, "INVALID_EMAIL", "Enter a valid email address.");
        return;
      }
      data.email = email;
    }
    const residentId = response.locals.residentId as string;
    if (Object.hasOwn(body, "telegramChatId")) {
      if (body.telegramChatId !== null || Object.hasOwn(body, "telegramLink")) {
        sendApiError(response, 400, "INVALID_TELEGRAM_DESTINATION", "Use Connect Telegram in Profile. Never enter a bot token here.");
        return;
      }
      data.telegramChatId = null;
      links?.clear(residentId);
    }
    if (Object.hasOwn(body, "telegramLink")) {
      const chat = typeof body.telegramLink === "string"
        ? links?.take(residentId, response.locals.residentSessionId, body.telegramLink) : null;
      if (!chat) {
        sendApiError(response, 409, "LINK_ENDED", "This link is no longer available. Connect Telegram again.");
        return;
      }
      data.telegramChatId = chat;
    }
    if (Object.keys(data).length === 0) {
        sendApiError(response, 400, "NO_PROFILE_FIELDS", "Provide a name, email address, or Telegram destination to update.");
      return;
    }

    try {
      const resident = await database.$transaction(async (transaction) => {
        const updatedResident = await transaction.resident.update({
          where: { id: residentId },
          data,
          select: { id: true, email: true, fullName: true, telegramChatId: true, createdAt: true },
        });
        await transaction.auditLog.create({
          data: {
            eventType: "RESIDENT_PROFILE_UPDATED",
            actorType: "RESIDENT",
            actorResidentId: residentId,
            details: JSON.stringify({ updatedFields: Object.keys(data) }),
          },
        });
        return { ...updatedResident, telegramChatId: privateTelegramId(updatedResident.telegramChatId) };
      });
      let testAccepted: boolean | undefined;
      if (data.telegramChatId) {
        try {
          await sender.sendMessage(data.telegramChatId, "Parcel Guardian is connected. This is a test message. No parcel or door status changed.");
          testAccepted = true;
        } catch { testAccepted = false; }
      }
      response.status(200).json({ resident, testAccepted });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        sendApiError(response, 409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists.");
        return;
      }
      throw error;
    }
  });

  return router;
}
