import "dotenv/config";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { failInterruptedAccessSessions } from "./phase3/startupRecovery.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST;
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port number.");
}

await failInterruptedAccessSessions(prisma, new Date());
const app = createApp();
const monitorIntervalMs = Number(process.env.DEVICE_MONITOR_INTERVAL_MS ?? 1_000);
if (!Number.isSafeInteger(monitorIntervalMs) || monitorIntervalMs <= 0) {
  throw new Error("DEVICE_MONITOR_INTERVAL_MS must be a positive integer.");
}
const monitorTimer = setInterval(() => {
  void app.locals.doorOpenMonitor.checkOnce().catch(() => undefined);
}, monitorIntervalMs);
monitorTimer.unref();
const onListening = () => {
  console.log(`Smart Parcel API listening on ${host ? `${host}:` : "port "}${port}`);
};
const server = host ? app.listen(port, host, onListening) : app.listen(port, onListening);

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received; shutting down.`);
  clearInterval(monitorTimer);
  server.close(async (error) => {
    if (error) {
      console.error("HTTP server shutdown failed.", error);
      process.exitCode = 1;
    }

    await prisma.$disconnect();
  });
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
