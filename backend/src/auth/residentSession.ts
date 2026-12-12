import { privateTelegramId } from "../notifications/telegram.js";
import { createHash, randomBytes } from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { sendApiError } from "../http/errors.js";

export const RESIDENT_SESSION_COOKIE = "resident_session";
export const RESIDENT_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const REMEMBERED_RESIDENT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function secureCookiesByDefault(nodeEnvironment: string | undefined): boolean {
  return nodeEnvironment !== "development" && nodeEnvironment !== "test";
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readResidentSessionToken(request: Request): string | null {
  const cookies = request.headers.cookie?.split(";") ?? [];
  const cookie = cookies.find((part) => part.trim().startsWith(`${RESIDENT_SESSION_COOKIE}=`));
  if (!cookie) return null;

  const value = cookie.trim().slice(RESIDENT_SESSION_COOKIE.length + 1);
  return /^[A-Za-z0-9_-]{32,}$/.test(value) ? value : null;
}

export function residentSessionCookie(
  token: string,
  expiresAt: Date,
  secure: boolean,
  currentTime = new Date(),
  rememberMe = false,
): string {
  const attributes = [
    `${RESIDENT_SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (rememberMe) {
    attributes.push(
      `Expires=${expiresAt.toUTCString()}`,
      `Max-Age=${Math.max(0, Math.floor((expiresAt.getTime() - currentTime.getTime()) / 1000))}`,
    );
  }
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function clearResidentSessionCookie(secure: boolean): string {
  const attributes = [
    `${RESIDENT_SESSION_COOKIE}=`,
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function requireResident(
  database: PrismaClient,
  now: () => Date,
  secureCookie: boolean,
): RequestHandler {
  return async (request, response, next) => {
    const token = readResidentSessionToken(request);
    if (!token) {
      sendApiError(response, 401, "AUTHENTICATION_REQUIRED", "Please log in to continue.");
      return;
    }

    const tokenHash = hashSessionToken(token);
    const session = await database.residentSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        residentId: true,
        expiresAt: true,
        resident: { select: { id: true, email: true, fullName: true, telegramChatId: true, createdAt: true } },
      },
    });

    if (!session || session.expiresAt.getTime() <= now().getTime()) {
      if (session) {
        await database.residentSession.deleteMany({ where: { id: session.id } });
      }
      response.setHeader("Set-Cookie", clearResidentSessionCookie(secureCookie));
      sendApiError(response, 401, "SESSION_EXPIRED", "Your session has expired. Please log in again.");
      return;
    }

    response.locals.resident = { ...session.resident, telegramChatId: privateTelegramId(session.resident.telegramChatId) };
    response.locals.residentId = session.residentId;
    response.locals.residentSessionId = session.id;
    next();
  };
}
