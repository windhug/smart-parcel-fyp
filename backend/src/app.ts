import express, { type Express } from "express";
import type { PrismaClient } from "./generated/prisma/client.js";
import { prisma } from "./lib/prisma.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
import { NotConfiguredDeviceAdapter } from "./device/NotConfiguredDeviceAdapter.js";
import { DeviceStateBoundary } from "./device/DeviceStateBoundary.js";
import type { DeviceAdapter } from "./device/DeviceAdapter.js";
import { mockDeviceEventsEnabled as readMockDevicePolicy } from "./device/mockDevicePolicy.js";
import { createAuthRouter } from "./auth/authRoutes.js";
import { configuredPasswordResetDelivery, type PasswordResetDelivery } from "./auth/passwordResetMail.js";
import { requireResident, secureCookiesByDefault } from "./auth/residentSession.js";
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
import { createBoxOwnerRouter } from "./routes/boxOwnerRoutes.js";

export type AppDependencies = {
  database?: PrismaClient;
  checkDatabase?: () => Promise<void>;
  deviceAdapter?: DeviceAdapter;
  webRoot?: string;
  rehearsalId?: string;
  now?: () => Date;
  sessionCookieSecure?: boolean;
  accessSessionTtlMs?: number;
  doorOpenTimeoutMs?: number;
  deviceStateFreshnessMs?: number;
  telegramSender?: TelegramSender;
  passwordResetDelivery?: PasswordResetDelivery;
  boxOwnerResidentId?: string;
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
  const secureCookie = dependencies.sessionCookieSecure ?? secureCookiesByDefault(process.env.NODE_ENV);
  const checkDatabase = dependencies.checkDatabase ?? (async () => database.$queryRaw`SELECT 1`);
  const accessSessionTtlMs = configuredPositiveInteger(dependencies.accessSessionTtlMs, "ACCESS_SESSION_TTL_MS", 10 * 60 * 1000);
  const doorOpenTimeoutMs = configuredPositiveInteger(dependencies.doorOpenTimeoutMs, "DOOR_OPEN_TIMEOUT_MS", 60 * 1000);
  const deviceStateFreshnessMs = configuredPositiveInteger(dependencies.deviceStateFreshnessMs, "DEVICE_STATE_FRESHNESS_MS", 120 * 1000);
  const allowMockDeviceEvents = readMockDevicePolicy(
    process.env.NODE_ENV,
    process.env.ENABLE_MOCK_DEVICE_EVENTS,
  );
  const rawDeviceAdapter = dependencies.deviceAdapter ?? (
    allowMockDeviceEvents ? new MockDeviceAdapter({ now }) : new NotConfiguredDeviceAdapter(now)
  );
  const mockDeviceAdapter = rawDeviceAdapter instanceof MockDeviceAdapter ? rawDeviceAdapter : null;
  const deviceAdapter = new DeviceStateBoundary(rawDeviceAdapter, database, now, deviceStateFreshnessMs);

  app.disable("x-powered-by");
  if (rawDeviceAdapter.source === "DEVICE") {
    app.use("/api", (request, response, next) => {
      const origin = request.get("origin");
      if (!/^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(request.get("host") ?? "") || (!["GET", "HEAD", "OPTIONS"].includes(request.method) &&
        (request.get("sec-fetch-site") === "cross-site" ||
          (origin && !/^http:\/\/(?:127\.0\.0\.1|localhost):(?:3000|8443)$/.test(origin))))) {
        sendApiError(response, 403, "LOCAL_DEVICE_ONLY", "Use the local Guardian Box application.");
        return;
      }
      next();
    });
  }
  app.use(express.raw({ type: ["image/*", "application/octet-stream"], limit: "10mb" }));
  app.use(express.json({ limit: "5mb" }));
  app.locals.deviceAdapter = deviceAdapter;
  app.locals.rawDeviceAdapter = rawDeviceAdapter;
  const telegramSender = dependencies.telegramSender ?? new TelegramBotApiSender(process.env.TELEGRAM_BOT_TOKEN);
  const doorOpenMonitor = new DoorOpenMonitor(database, deviceAdapter, telegramSender, now, doorOpenTimeoutMs);
  app.locals.doorOpenMonitor = doorOpenMonitor;

  app.get("/health", (_request, response) => {
    response.status(200).json({
      status: "ok",
      ...(mockDeviceAdapter && dependencies.rehearsalId ? { rehearsalId: dependencies.rehearsalId } : {}),
    });
  });

  app.get("/ready", async (_request, response) => {
    try {
      await checkDatabase();
      response.status(200).json({ status: "ready" });
    } catch {
      response.status(503).json({ status: "not_ready" });
    }
  });

  const passwordResetDelivery = dependencies.passwordResetDelivery ?? configuredPasswordResetDelivery(process.env);
  app.use("/api/auth", createAuthRouter({ database, now, secureCookie, passwordResetDelivery }));
  app.use("/api/courier", createCourierRouter({
    database, deviceAdapter, mockDeviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents,
    checkDoorTimeout: () => doorOpenMonitor.checkOnce(),
  }));
  app.use("/api", requireResident(database, now, secureCookie));
  app.use("/api/box-owner", createBoxOwnerRouter(database, deviceAdapter, now, dependencies.boxOwnerResidentId ?? process.env.GUARDIAN_BOX_OWNER_ID));
  app.use("/api", createCollectionRouter({
    database, deviceAdapter, mockDeviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents,
    checkDoorTimeout: () => doorOpenMonitor.checkOnce(),
  }));
  app.use("/api/mock-device", createMockDeviceRouter(database, deviceAdapter, mockDeviceAdapter, allowMockDeviceEvents, now));
  app.use("/api/profile", createProfileRouter(database));
  app.use("/api/parcels", createParcelRouter(database, now));
  app.use("/api/notifications", createNotificationRouter(database, now));
  app.get("/api/device-state", async (_request, response) => {
    try {
      const snapshot = await deviceAdapter.readState();
      const lastKnown = await deviceAdapter.readLastKnownState();
      response.status(200).json({
        deviceState: snapshot,
        lastKnownDeviceState: lastKnown ? {
          source: lastKnown.source,
          connectionStatus: lastKnown.connectionStatus,
          parcelPresent: lastKnown.parcelPresent,
          doorState: lastKnown.doorState,
          lockState: lastKnown.lockState,
          buzzerState: lastKnown.buzzerState,
          observedAt: lastKnown.observedAt,
          receivedAt: lastKnown.receivedAt,
          freshness: "STALE",
          errorCode: null,
        } : null,
        boxAvailability: assessBoxState(snapshot, false),
        mockControlsEnabled: allowMockDeviceEvents && mockDeviceAdapter !== null,
      });
    } catch {
      sendApiError(response, 503, "DEVICE_STATE_UNAVAILABLE", "Device state is currently unavailable.");
    }
  });

  if (dependencies.webRoot) {
    const webRoot = dependencies.webRoot;
    app.use(express.static(webRoot, { index: false, redirect: false, dotfiles: "ignore" }));
    app.get(["/", "/courier"], (_request, response) => {
      response.setHeader("Cache-Control", "no-store");
      response.sendFile("index.html", { root: webRoot });
    });
  }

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
