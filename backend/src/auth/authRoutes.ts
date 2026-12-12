import { privateTelegramId } from "../notifications/telegram.js";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { isUniqueConstraintError, sendApiError } from "../http/errors.js";
import type { PasswordResetDelivery } from "./passwordResetMail.js";
import {
  clearResidentSessionCookie,
  hashSessionToken,
  readResidentSessionToken,
  REMEMBERED_RESIDENT_SESSION_TTL_MS,
  requireResident,
  RESIDENT_SESSION_TTL_MS,
  residentSessionCookie,
} from "./residentSession.js";

export type AuthRouteOptions = {
  database: PrismaClient;
  now: () => Date;
  secureCookie: boolean;
  passwordResetDelivery?: PasswordResetDelivery;
};

const resetTtlMs = 30 * 60 * 1000;
const resetEmailIntervalMs = 60 * 1000;
const resetRequestWindowMs = 15 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function publicResident(resident: {
  id: string;
  email: string;
  fullName: string;
  telegramChatId?: string | null;
  createdAt: Date;
}) {
  return {
    id: resident.id,
    email: resident.email,
    fullName: resident.fullName,
    telegramChatId: privateTelegramId(resident.telegramChatId),
    createdAt: resident.createdAt,
  };
}

export function createAuthRouter(options: AuthRouteOptions): Router {
  const { database, now, secureCookie, passwordResetDelivery } = options;
  const router = Router();
  const resetRequests = new Map<string, { until: number; count: number }>();

  router.post("/register", async (request, response) => {
    const body: unknown = request.body;
    if (!isRecord(body)) {
      sendApiError(response, 400, "INVALID_REQUEST", "Provide a valid account request.");
      return;
    }

    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    if (fullName.length < 2 || fullName.length > 100 || !email || password.length < 8 || password.length > 128) {
      sendApiError(
        response,
        400,
        "INVALID_ACCOUNT_DETAILS",
        "Enter a name, valid email address, and password between 8 and 128 characters.",
      );
      return;
    }

    const currentTime = now();
    const rawToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(currentTime.getTime() + RESIDENT_SESSION_TTL_MS);
    try {
      const passwordHash = await bcrypt.hash(password, 12);
      const resident = await database.$transaction(async (transaction) => {
        const createdResident = await transaction.resident.create({
          data: { email, fullName, passwordHash },
          select: { id: true, email: true, fullName: true, telegramChatId: true, createdAt: true },
        });
        await transaction.residentSession.create({
          data: {
            tokenHash: hashSessionToken(rawToken),
            residentId: createdResident.id,
            expiresAt,
          },
        });
        await transaction.auditLog.create({
          data: {
            eventType: "RESIDENT_REGISTERED",
            actorType: "RESIDENT",
            actorResidentId: createdResident.id,
          },
        });
        return createdResident;
      });

      response.setHeader("Set-Cookie", residentSessionCookie(rawToken, expiresAt, secureCookie, currentTime));
      response.status(201).json({ resident: publicResident(resident) });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        sendApiError(response, 409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists.");
        return;
      }
      throw error;
    }
  });

  router.post("/login", async (request, response) => {
    const body: unknown = request.body;
    if (!isRecord(body)) {
      sendApiError(response, 400, "INVALID_REQUEST", "Provide an email address and password.");
      return;
    }

    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || password.length === 0 || password.length > 128) {
      sendApiError(response, 401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      return;
    }

    const resident = await database.resident.findUnique({ where: { email } });
    const passwordMatches = resident ? await bcrypt.compare(password, resident.passwordHash) : false;
    if (!resident || !passwordMatches) {
      sendApiError(response, 401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      return;
    }

    const currentTime = now();
    const rawToken = randomBytes(32).toString("base64url");
    const rememberMe = body.rememberMe === true;
    const expiresAt = new Date(currentTime.getTime() + (rememberMe ? REMEMBERED_RESIDENT_SESSION_TTL_MS : RESIDENT_SESSION_TTL_MS));
    const sessionCreated = await database.$transaction(async (transaction) => {
      const current = await transaction.resident.findFirst({ where: { id: resident.id, passwordHash: resident.passwordHash }, select: { id: true } });
      if (!current) return false;
      await transaction.residentSession.create({
        data: {
          tokenHash: hashSessionToken(rawToken),
          residentId: resident.id,
          expiresAt,
        },
      });
      await transaction.auditLog.create({
        data: {
          eventType: "RESIDENT_LOGIN",
          actorType: "RESIDENT",
          actorResidentId: resident.id,
        },
      });
      return true;
    });
    if (!sessionCreated) {
      sendApiError(response, 401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      return;
    }

    response.setHeader("Set-Cookie", residentSessionCookie(rawToken, expiresAt, secureCookie, currentTime, rememberMe));
    response.status(200).json({ resident: publicResident(resident) });
  });

  router.post("/forgot-password", async (request, response) => {
    if (!passwordResetDelivery) {
      sendApiError(response, 503, "PASSWORD_RESET_UNAVAILABLE", "Password reset email is unavailable. Contact the system operator.");
      return;
    }
    const email = isRecord(request.body) ? normalizeEmail(request.body.email) : null;
    if (!email) {
      sendApiError(response, 400, "INVALID_EMAIL", "Enter a valid email address.");
      return;
    }
    const at = now();
    const ip = request.ip ?? "unknown";
    const existing = resetRequests.get(ip);
    const bucket = existing && existing.until > at.getTime() ? existing : { until: at.getTime() + resetRequestWindowMs, count: 0 };
    if (resetRequests.size >= 1024) {
      for (const [key, value] of resetRequests) if (value.until <= at.getTime()) resetRequests.delete(key);
    }
    const canSend = ++bucket.count <= 12 && (resetRequests.has(ip) || resetRequests.size < 1024);
    if (resetRequests.has(ip) || resetRequests.size < 1024) resetRequests.set(ip, bucket);
    // All valid addresses get the same response, regardless of account existence or rate limits.
    response.status(202).json({ accepted: true });
    if (!canSend) return;

    try {
      const resident = await database.resident.findUnique({ where: { email }, select: { id: true } });
      if (!resident) return;
      const token = randomBytes(32).toString("base64url");
      const tokenHash = hashSessionToken(token);
      await database.$transaction(async (transaction) => {
        await transaction.residentPasswordReset.deleteMany({ where: { residentId: resident.id,
          requestedAt: { lte: new Date(at.getTime() - resetEmailIntervalMs) } } });
        await transaction.residentPasswordReset.create({ data: { residentId: resident.id, email, tokenHash,
          requestedAt: at, expiresAt: new Date(at.getTime() + resetTtlMs) } });
      });
      try { await passwordResetDelivery(email, token); }
      catch {
        await database.residentPasswordReset.deleteMany({ where: { tokenHash } });
        console.error("Resident password reset email delivery failed.");
      }
    } catch (error) {
      if (!isUniqueConstraintError(error)) console.error("Resident password reset request could not be processed.");
    }
  });

  router.post("/reset-password", async (request, response) => {
    const body: unknown = request.body;
    const token = isRecord(body) && typeof body.token === "string" ? body.token : "";
    const password = isRecord(body) && typeof body.password === "string" ? body.password : "";
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      sendApiError(response, 400, "INVALID_PASSWORD", "Use at least 8 characters and no more than 72 UTF-8 bytes.");
      return;
    }
    const tokenHash = /^[A-Za-z0-9_-]{43}$/.test(token) ? hashSessionToken(token) : null;
    const grant = tokenHash ? await database.residentPasswordReset.findUnique({ where: { tokenHash } }) : null;
    if (!grant || grant.expiresAt <= now()) {
      sendApiError(response, 400, "INVALID_RESET_LINK", "This password reset link is invalid or expired.");
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const changed = await database.$transaction(async (transaction) => {
      const used = await transaction.residentPasswordReset.deleteMany({ where: { tokenHash: grant.tokenHash, expiresAt: { gt: now() } } });
      if (used.count !== 1) return false;
      const updated = await transaction.resident.updateMany({ where: { id: grant.residentId, email: grant.email }, data: { passwordHash } });
      if (updated.count !== 1) return false;
      await transaction.residentSession.deleteMany({ where: { residentId: grant.residentId } });
      await transaction.auditLog.create({ data: { eventType: "RESIDENT_PASSWORD_RESET", actorType: "RESIDENT", actorResidentId: grant.residentId } });
      return true;
    });
    if (!changed) {
      sendApiError(response, 400, "INVALID_RESET_LINK", "This password reset link is invalid or expired.");
      return;
    }
    response.setHeader("Set-Cookie", clearResidentSessionCookie(secureCookie));
    response.status(204).end();
  });

  router.get("/session", requireResident(database, now, secureCookie), (_request, response) => {
    response.status(200).json({ resident: response.locals.resident });
  });

  router.post("/logout", async (request, response) => {
    const token = readResidentSessionToken(request);
    if (token) {
      const tokenHash = hashSessionToken(token);
      const session = await database.residentSession.findUnique({
        where: { tokenHash },
        select: { id: true, residentId: true },
      });
      if (session) {
        await database.$transaction([
          database.auditLog.create({
            data: {
              eventType: "RESIDENT_LOGOUT",
              actorType: "RESIDENT",
              actorResidentId: session.residentId,
            },
          }),
          database.residentSession.delete({ where: { id: session.id } }),
        ]);
      }
    }

    response.setHeader("Set-Cookie", clearResidentSessionCookie(secureCookie));
    response.status(204).end();
  });

  return router;
}
