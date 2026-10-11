import "dotenv/config";
import { createApp } from "./app.js";
import { MockDeviceAdapter } from "./device/MockDeviceAdapter.js";
import { prisma } from "./lib/prisma.js";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port number.");
}

const app = createApp({ deviceAdapter: new MockDeviceAdapter() });
const server = app.listen(port, () => {
  console.log(`Smart Parcel API listening on port ${port}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received; shutting down.`);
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
