import "dotenv/config";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createApp } from "./app.js";
import { openGuardianDevKit, type RangeCalibration } from "./device/SerialGuardianAdapter.js";
import { GuardianWorkflowMonitor } from "./phase3/GuardianWorkflowMonitor.js";
import { TelegramBotApiSender } from "./notifications/telegram.js";
import { prisma } from "./lib/prisma.js";
import { failInterruptedAccessSessions } from "./phase3/startupRecovery.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST;
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port number.");
}

const webRoot = process.env.GUARDIAN_WEB_ROOT;
if (webRoot && (host !== "127.0.0.1" || !isAbsolute(webRoot) || !existsSync(join(webRoot, "index.html")))) {
  throw new Error("Guardian demo requires loopback and a built web interface.");
}
await failInterruptedAccessSessions(prisma, new Date());
const hardwareEnabled = process.env.GUARDIAN_HARDWARE === "1";
const consoleKey = hardwareEnabled && process.env.GUARDIAN_LAUNCHED === "1" ? process.env.GUARDIAN_CONSOLE_KEY : undefined;
delete process.env.GUARDIAN_CONSOLE_KEY;
const hardwarePort = hardwareEnabled ? process.env.GUARDIAN_DEVKIT_PORT : undefined;
if (hardwareEnabled && !hardwarePort) throw new Error("GUARDIAN_DEVKIT_PORT is required in hardware mode.");
if (hardwarePort && host !== "127.0.0.1") throw new Error("Guardian hardware mode requires HOST=127.0.0.1.");
function loadRangeCalibration(): RangeCalibration {
  const reference = process.env.GUARDIAN_EMPTY_BASELINE_CM;
  if (reference) return { emptyBaselineCm: JSON.parse(reference) as number[] };
  return { presentMax: Number(process.env.GUARDIAN_PRESENT_MAX_CM),
    emptyMin: Number(process.env.GUARDIAN_EMPTY_MIN_CM), emptyMax: Number(process.env.GUARDIAN_EMPTY_MAX_CM) };
}
// Forward only PG1 measurements to the parent control panel, never to the web API.
const panelReading = process.env.GUARDIAN_LAUNCHED === "1" ? (line: string) => console.log(line) : undefined;
const hardware = hardwarePort ? openGuardianDevKit(hardwarePort, loadRangeCalibration(), panelReading) : null;
const telegramSender = new TelegramBotApiSender(process.env.TELEGRAM_BOT_TOKEN);
const rehearsalId = process.env.GUARDIAN_LAUNCHED === "1" && host === "127.0.0.1" && webRoot &&
  !hardwareEnabled && process.env.ENABLE_MOCK_DEVICE_EVENTS === "true" &&
  /^[a-f0-9]{32}$/.test(process.env.GUARDIAN_REHEARSAL_ID ?? "") ? process.env.GUARDIAN_REHEARSAL_ID : undefined;
const app = createApp({
  deviceAdapter: hardware?.adapter, webRoot, rehearsalId, telegramSender, consoleKey,
  localConsoleEnabled: !!consoleKey && process.env.GUARDIAN_LOCAL_CONSOLE === "1",
  courierCameraDisabled: hardwareEnabled && process.env.GUARDIAN_COURIER_CAMERA_DISABLED === "1",
  requireDeliveryQr: hardwareEnabled, doorOpenTimeoutMs: hardware ? 10_000 : undefined,
});
const hardwareMonitor = hardware ? new GuardianWorkflowMonitor(prisma, hardware.adapter, telegramSender) : null;
const monitorIntervalMs = Number(process.env.DEVICE_MONITOR_INTERVAL_MS ?? 1_000);
if (!Number.isSafeInteger(monitorIntervalMs) || monitorIntervalMs <= 0) {
  throw new Error("DEVICE_MONITOR_INTERVAL_MS must be a positive integer.");
}
let checking = false;
const monitorTimer = setInterval(() => {
  if (checking) return;
  checking = true;
  void (async () => {
    await hardwareMonitor?.checkOnce();
    await app.locals.doorOpenMonitor.checkOnce();
  })().catch(error => console.error("Guardian monitor check failed:", error instanceof Error ? error.name : "UnknownError"))
    .finally(() => { checking = false; });
}, hardware ? 250 : monitorIntervalMs);
monitorTimer.unref();
const onListening = () => {
  console.log(`Smart Parcel API listening on ${host ? `${host}:` : "port "}${port}`);
};
const server = host ? app.listen(port, host, onListening) : app.listen(port, onListening);
server.once("error", error => {
  hardware?.close();
  clearInterval(monitorTimer);
  console.error(error.message);
  process.exitCode = 1;
  void prisma.$disconnect();
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received; shutting down.`);
  clearInterval(monitorTimer);
  hardware?.close();
  server.close(async (error) => {
    if (error) {
      console.error("HTTP server shutdown failed.", error);
      process.exitCode = 1;
    }

    await prisma.$disconnect();
  });
}

if (process.env.GUARDIAN_LAUNCHED === "1") {
  process.stdin.once("end", () => void shutdown("Launcher closed"));
  process.stdin.resume();
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
