import express, { type Express } from "express";
import { prisma } from "./lib/prisma.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
import type { DeviceAdapter } from "./device/DeviceAdapter.js";

export type AppDependencies = {
  checkDatabase?: () => Promise<void>;
  deviceAdapter?: DeviceAdapter;
};

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const checkDatabase = dependencies.checkDatabase ?? (async () => {
    await prisma.$queryRaw`SELECT 1`;
  });

  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  app.locals.deviceAdapter = dependencies.deviceAdapter ?? new MockDeviceAdapter();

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

  return app;
}
