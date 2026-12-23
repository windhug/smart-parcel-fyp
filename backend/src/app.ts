import express, { type Express } from "express";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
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
import { createTrackingPhotoRouter } from "./routes/trackingPhotoRoutes.js";
import { createCollectionRouter } from "./routes/collectionRoutes.js";
import { TelegramLinks } from "./notifications/telegramLinks.js";
import { TelegramBotApiSender, type TelegramSender } from "./notifications/telegram.js";
import { DoorOpenMonitor } from "./phase3/DoorOpenMonitor.js";
import { doorGuidance } from "./phase3/doorGuidance.js";
import { assessBoxState } from "./phase3/boxState.js";
import { createMockDeviceRouter } from "./routes/mockDeviceRoutes.js";
import { createBoxOwnerControls } from "./routes/boxOwnerRoutes.js";
import { createDeliveryQrRegistry } from "./routes/deliveryQr.js";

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
  telegramLinks?: TelegramLinks;
  passwordResetDelivery?: PasswordResetDelivery;
  boxOwnerResidentId?: string;
  consoleKey?: string;
  localConsoleEnabled?: boolean;
  requireDeliveryQr?: boolean;
  courierCameraDisabled?: boolean;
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
    allowMockDeviceEvents ? new MockDeviceAdapter({ now, rehearsal: !!dependencies.rehearsalId }) : new NotConfiguredDeviceAdapter(now)
  );
  const mockDeviceAdapter = rawDeviceAdapter instanceof MockDeviceAdapter ? rawDeviceAdapter : null;
  const rehearsalId = mockDeviceAdapter && allowMockDeviceEvents ? dependencies.rehearsalId : undefined;
  if (rehearsalId && !/^[a-f0-9]{32}$/.test(rehearsalId)) throw new Error("Invalid rehearsal ID.");
  const deviceAdapter = new DeviceStateBoundary(rawDeviceAdapter, database, now, deviceStateFreshnessMs);

  app.disable("x-powered-by");
  // A stale page or bridge must never apply practice actions to a replacement server.
  app.use("/api", (request, response, next) => {
    const run = request.get("x-guardian-rehearsal");
    if ((run !== undefined && run !== rehearsalId) ||
        (request.get("x-guardian-live-share") && rawDeviceAdapter.source !== "DEVICE")) {
      sendApiError(response, 409, "MODE_CHANGED", "This session ended. Reopen the website to continue.");
      return;
    }
    next();
  });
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
      ...(rehearsalId ? { rehearsalId } : {}),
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
  const deliveryQr = createDeliveryQrRegistry(now);
  app.use("/api/auth", createAuthRouter({ database, now, secureCookie, passwordResetDelivery }));
  if (rawDeviceAdapter.source === "DEVICE" && dependencies.webRoot) {
    app.use("/api/courier", createTrackingPhotoRouter(dependencies.webRoot));
  }
  if (dependencies.courierCameraDisabled) {
    app.use("/api/courier", (_request, response) => {
      sendApiError(response, 503, "BOX_CAMERA_UNAVAILABLE", "The box camera is unavailable. Ask the box owner to reconnect it before retrying delivery.");
    });
  }
  app.use("/api/courier", createCourierRouter({
    database, deviceAdapter, mockDeviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents,
    requireDeliveryQr: dependencies.requireDeliveryQr ?? false,
    doorOpenTimeoutMs,
    checkDoorTimeout: () => doorOpenMonitor.checkOnce(),
  }, deliveryQr));
  const boxOwner = createBoxOwnerControls(database, deviceAdapter, now, deliveryQr,
    dependencies.boxOwnerResidentId ?? process.env.GUARDIAN_BOX_OWNER_ID, dependencies.consoleKey);
  if (dependencies.localConsoleEnabled && rawDeviceAdapter.source === "DEVICE" && dependencies.consoleKey) {
    app.post("/api/local-console/:action", boxOwner.localControl);
  }
  app.use("/api", requireResident(database, now, secureCookie));
  app.use("/api/box-owner", boxOwner.router);
  app.delete("/api/parcels/:parcelId", (request, response) => boxOwner.deleteOwnParcel(request.params.parcelId, response));
  app.use("/api", createCollectionRouter({
    database, deviceAdapter, mockDeviceAdapter, telegramSender, now, accessSessionTtlMs, allowMockDeviceEvents,
    checkDoorTimeout: () => doorOpenMonitor.checkOnce(),
  }));
  app.use("/api/mock-device", createMockDeviceRouter(database, deviceAdapter, mockDeviceAdapter, allowMockDeviceEvents, now));
  const telegramLinks = dependencies.telegramLinks ?? (process.env.TELEGRAM_BOT_TOKEN && !dependencies.rehearsalId
    ? new TelegramLinks(process.env.TELEGRAM_BOT_TOKEN, now) : undefined);
  app.use("/api/profile", createProfileRouter(database, telegramSender, telegramLinks));
  app.use("/api/parcels", createParcelRouter(database, now));
  app.use("/api/notifications", createNotificationRouter(database, now));
  app.get("/api/device-state", async (_request, response) => {
    try {
      const snapshot = await deviceAdapter.readState();
      const lastKnown = await deviceAdapter.readLastKnownState();
        let boxAvailability = assessBoxState(snapshot, false);
        if (snapshot.source === "DEVICE" && boxAvailability.available) {
          const waiting = await database.parcel.findFirst({
            where: { archivedAt: null, status: "READY_FOR_COLLECTION" }, select: { residentId: true },
          });
          const active = await database.accessSession.findFirst({
            where: { status: "ACTIVE" }, select: { id: true },
          });
          const reason = dependencies.courierCameraDisabled ? "Deliveries are paused. Reconnect the box camera and restart Live Box."
            : active || snapshot.unlockReady === false ? "Please wait until the current box operation finishes."
            : waiting?.residentId === response.locals.residentId ? "The box looks empty. If you took your parcel, open it in Parcels and confirm pickup."
            : waiting ? "A previous pickup is still waiting for confirmation." : null;
          if (reason) boxAvailability = { available: false, state: "UNAVAILABLE", reason };
        }
      response.status(200).json({
        deviceState: { ...snapshot, doorGuide: doorGuidance(snapshot, now(), doorOpenTimeoutMs) },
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
          boxAvailability,
        mockControlsEnabled: allowMockDeviceEvents && mockDeviceAdapter !== null,
      });
    } catch {
      sendApiError(response, 503, "DEVICE_STATE_UNAVAILABLE", "Device state is currently unavailable.");
    }
  });

  if (dependencies.webRoot) {
    const webRoot = dependencies.webRoot;
    app.use(express.static(webRoot, { index: false, redirect: false, dotfiles: "ignore" }));
    app.get(["/", "/courier"], async (_request, response) => {
      response.setHeader("Cache-Control", "no-store");
      if (rehearsalId) {
        const page = await readFile(join(webRoot, "index.html"), "utf8");
        response.type("html").send(page.replace("</head>", `<meta name="guardian-practice" content="${rehearsalId}"></head>`));
        return;
      }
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
