import express, { type Express } from "express";
import type { PrismaClient } from "./generated/prisma/client.js";
import { prisma } from "./lib/prisma.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
import type { DeviceAdapter } from "./device/DeviceAdapter.js";
import { createAuthRouter } from "./auth/authRoutes.js";
import { requireResident } from "./auth/residentSession.js";
import { sendApiError } from "./http/errors.js";
import { createNotificationRouter } from "./routes/notificationRoutes.js";
import { createParcelRouter } from "./routes/parcelRoutes.js";
import { createProfileRouter } from "./routes/profileRoutes.js";

export type AppDependencies = {
  database?: PrismaClient;
  checkDatabase?: () => Promise<void>;
  deviceAdapter?: DeviceAdapter;
  now?: () => Date;
  sessionCookieSecure?: boolean;
};

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const database = dependencies.database ?? prisma;
  const now = dependencies.now ?? (() => new Date());
  const secureCookie = dependencies.sessionCookieSecure ?? process.env.NODE_ENV === "production";
  const checkDatabase = dependencies.checkDatabase ?? (async () => database.$queryRaw`SELECT 1`);

  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  const deviceAdapter = dependencies.deviceAdapter ?? new MockDeviceAdapter();
  app.locals.deviceAdapter = deviceAdapter;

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
  app.use("/api", requireResident(database, now, secureCookie));
  app.use("/api/profile", createProfileRouter(database));
  app.use("/api/parcels", createParcelRouter(database, now));
  app.use("/api/notifications", createNotificationRouter(database, now));
  app.get("/api/device-state", async (_request, response) => {
    try {
      const snapshot = await deviceAdapter.readState();
      response.status(200).json({ deviceState: snapshot });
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
