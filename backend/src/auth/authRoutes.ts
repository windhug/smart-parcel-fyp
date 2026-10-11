import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { isUniqueConstraintError, sendApiError } from "../http/errors.js";
import {
  clearResidentSessionCookie,
  hashSessionToken,
  readResidentSessionToken,
  requireResident,
  RESIDENT_SESSION_TTL_MS,
  residentSessionCookie,
} from "./residentSession.js";

export type AuthRouteOptions = {
  database: PrismaClient;
  now: () => Date;
  secureCookie: boolean;
};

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
    telegramChatId: resident.telegramChatId ?? null,
    createdAt: resident.createdAt,
  };
}

export function createAuthRouter(options: AuthRouteOptions): Router {
  const { database, now, secureCookie } = options;
  const router = Router();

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
    const expiresAt = new Date(currentTime.getTime() + RESIDENT_SESSION_TTL_MS);
    await database.$transaction([
      database.residentSession.create({
        data: {
          tokenHash: hashSessionToken(rawToken),
          residentId: resident.id,
          expiresAt,
        },
      }),
      database.auditLog.create({
        data: {
          eventType: "RESIDENT_LOGIN",
          actorType: "RESIDENT",
          actorResidentId: resident.id,
        },
      }),
    ]);

    response.setHeader("Set-Cookie", residentSessionCookie(rawToken, expiresAt, secureCookie, currentTime));
    response.status(200).json({ resident: publicResident(resident) });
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
