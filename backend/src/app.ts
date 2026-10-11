import express, { type Express } from "express";
import type { PrismaClient } from "./generated/prisma/client.js";
import { prisma } from "./lib/prisma.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
import type { DeviceAdapter } from "./device/DeviceAdapter.js";
import { mockDeviceEventsEnabled as readMockDevicePolicy } from "./device/mockDevicePolicy.js";
import { createAuthRouter } from "./auth/authRoutes.js";
import { requireResident } from "./auth/residentSession.js";
import { sendApiError } from "./http/errors.js";
import { createNotificationRouter } from "./routes/notificationRoutes.js";
import { createParcelRouter } from "./routes/parcelRoutes.js";
import { createProfileRouter } from "./routes/profileRoutes.js";
import { createCourierRouter } from "./routes/courierRoutes.js";
import { createCollectionRouter } from "./routes/collectionRoutes.js";
import { TelegramBotApiSender, type TelegramSender } from "./notifications/telegram.js";
import { DoorOpenMonitor } from "./phase3/DoorOpenMonitor.js";
import { assessBoxState } from "./phase3/boxState.js";
import { createMockDeviceRouter } from "./routes/mockDeviceRoutes.js";

export type AppDependencies = {
  database?: PrismaClient;
  checkDatabase?: () => Promise<void>;
  deviceAdapter?: DeviceAdapter;
  now?: () => Date;
  sessionCookieSecure?: boolean;
  accessSessionTtlMs?: number;
  doorOpenTimeoutMs?: number;
  telegramSender?: TelegramSender;
};

function configuredPositiveInteger(value: number | undefined, envName: string, defaultValue: number): number {
  const configured = value ?? (process.env[envName] === undefined ? defaultValue : Number(process.env[envName]));
  if (!Number.isSafeInteger(configured) || configured <= 0) {
    throw new Error(`${envName} must be a positive integer.`);
  }
  return configured;
}

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const database = dependencies.database ?? prisma;
  const now = dependencies.now ?? (() => new Date());
  const secureCookie = dependencies.sessionCookieSecure ?? process.env.NODE_ENV === "production";
  const checkDatabase = dependencies.checkDatabase ?? (async () => database.$queryRaw`SELECT 1`);
  const accessSessionTtlMs = configuredPositiveInteger(dependencies.accessSessionTtlMs, "ACCESS_SESSION_TTL_MS", 10 * 60 * 1000);
  const doorOpenTimeoutMs = configuredPositiveInteger(dependencies.doorOpenTimeoutMs, "DOOR_OPEN_TIMEOUT_MS", 60 * 1000);

  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  const deviceAdapter = dependencies.deviceAdapter ?? new MockDeviceAdapter();
  app.locals.deviceAdapter = deviceAdapter;
  const telegramSender = dependencies.telegramSender ?? new TelegramBotApiSender(process.env.TELEGRAM_BOT_TOKEN);
  const doorOpenMonitor = new DoorOpenMonitor(database, deviceAdapter, telegramSender, now, doorOpenTimeoutMs);
  app.locals.doorOpenMonitor = doorOpenMonitor;
  const allowMockDeviceEvents = readMockDevicePolicy(
    process.env.NODE_ENV,
    process.env.ENABLE_MOCK_DEVICE_EVENTS,
  );

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/ready", async (_request, response) => {
    try {
      await checkDatabase();
      response.status(200).json({ status: "ready" });
    } catch {
      response.status(503).json({ status: "not_ready" });
    }
  });

  app.use("/api/auth", createAuthRouter({ database, now, secureCookie }));
  app.use("/api/courier", createCourierRouter({
    database, deviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents,
    checkDoorTimeout: () => doorOpenMonitor.checkOnce(),
  }));
  app.use("/api", requireResident(database, now, secureCookie));
  app.use("/api", createCollectionRouter({
    database, deviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents,
    checkDoorTimeout: () => doorOpenMonitor.checkOnce(),
  }));
  app.use("/api/mock-device", createMockDeviceRouter(database, deviceAdapter, allowMockDeviceEvents, now));
  app.use("/api/profile", createProfileRouter(database));
  app.use("/api/parcels", createParcelRouter(database, now));
  app.use("/api/notifications", createNotificationRouter(database, now));
  app.get("/api/device-state", async (_request, response) => {
    try {
      const snapshot = await deviceAdapter.readState();
      response.status(200).json({
        deviceState: snapshot,
        boxAvailability: assessBoxState(snapshot, false),
        mockControlsEnabled: allowMockDeviceEvents && deviceAdapter instanceof MockDeviceAdapter,
      });
    } catch {
      sendApiError(response, 503, "DEVICE_STATE_UNAVAILABLE", "Device state is currently unavailable.");
    }
  });

  app.use((_request, response) => {
    sendApiError(response, 404, "ROUTE_NOT_FOUND", "The requested route was not found.");
  });

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    const status =
      typeof error === "object" && error !== null && "status" in error && typeof error.status === "number"
        ? error.status
        : 500;
    if (status < 500) {
      sendApiError(response, status, "INVALID_REQUEST", "The request could not be processed.");
      return;
    }
    sendApiError(response, 500, "INTERNAL_ERROR", "An unexpected server error occurred.");
  });

  return app;
}
