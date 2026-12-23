import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createGuardianShareProxy } from "./guardian-share-proxy.mjs";

const loopback = "127.0.0.1";
const appOrigin = `http://${loopback}:3000`;
const bridgePort = 3010;
const httpsPort = 443;
const local = fileURLToPath(new URL("../../.guardian-local/", import.meta.url));

function savedInvite() {
  mkdirSync(local, { recursive: true });
  const path = join(local, "https-invite.key");
  try { writeFileSync(path, randomBytes(32).toString("base64url"), { flag: "wx", mode: 0o600 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  return readFileSync(path, "utf8").trim();
}

function usesPort(config, host) {
  return !!(config?.TCP?.[httpsPort] || config?.Web?.[`${host}:${httpsPort}`] ||
    config?.AllowFunnel?.[`${host}:${httpsPort}`] ||
    Object.values(config?.Foreground ?? {}).some(item => usesPort(item, host)));
}

function readOwnerEmail(databasePath, residentId) {
  if (!residentId) return undefined;
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const owner = db.prepare('SELECT email FROM "Resident" WHERE id = ?').get(residentId);
    if (!owner) throw new Error("The configured box owner could not be verified locally.");
    return owner.email;
  } finally { db.close(); }
}

async function waitForPublicPage(publicOrigin, checkId, signal) {
  const until = Date.now() + 120_000;
  do {
    try {
      const response = await fetch(`${publicOrigin}/join`, { redirect: "error", cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(4_000)]) });
      await response.body?.cancel();
      if (response.ok && response.headers.get("X-Guardian-Share-Check") === checkId) return;
    } catch { signal.throwIfAborted(); }
    await delay(2_000, undefined, { signal });
  } while (Date.now() < until);
  throw new Error("The public HTTPS page could not be verified. Check Tailscale Funnel setup and the internet connection, then retry.");
}

async function main() {
  const [runMode, databaseOrRun, ownerId] = process.argv.slice(2);
  if (!["Live", "Rehearsal"].includes(runMode) || !databaseOrRun) {
    throw new Error("Start sharing from the Parcel Guardian window.");
  }
  const rehearsalId = runMode === "Rehearsal" ? databaseOrRun : undefined;
  const tailscale = join(process.env.ProgramFiles ?? "C:/Program Files", "Tailscale", "tailscale.exe");
  if (!existsSync(tailscale)) throw new Error("Install and sign in to Tailscale on this computer to start HTTPS sharing.");
  const runStatus = args => {
    const output = execFileSync(tailscale, args, { encoding: "utf8", timeout: 6_000, windowsHide: true }).trim();
    return output ? JSON.parse(output) : {};
  };
  const status = runStatus(["status", "--json"]);
  const host = status.Self?.DNSName?.replace(/\.$/, "");
  if (status.BackendState !== "Running" || !/^[a-z0-9.-]+\.ts\.net$/i.test(host ?? "")) {
    throw new Error("Sign in to Tailscale and enable its DNS name before starting HTTPS sharing.");
  }
  if (usesPort(runStatus(["serve", "status", "--json"]), host)) {
    throw new Error("Tailscale already has an HTTPS service on port 443. Its settings were left in place.");
  }
  const mode = await fetch(`${appOrigin}/api/courier/device-mode`, { signal: AbortSignal.timeout(3_000) });
  if (!mode.ok || (await mode.json()).mode !== (rehearsalId ? "MOCK" : "DEVICE")) {
    throw new Error("The website has changed. Stop the demo and start your chosen mode again.");
  }
  if (rehearsalId) {
    const health = await fetch(`${appOrigin}/health`, { signal: AbortSignal.timeout(3_000) });
    if (!health.ok || (await health.json()).rehearsalId !== rehearsalId) {
      throw new Error("This practice session has ended. Start Rehearsal again.");
    }
  }

  const publicOrigin = `https://${host.toLowerCase()}`;
  const inviteKey = savedInvite();
  const checkId = randomBytes(16).toString("hex");
  const ownerEmail = rehearsalId ? undefined : readOwnerEmail(databaseOrRun, ownerId);
  const bridge = createGuardianShareProxy({ publicOrigin, inviteKey, ownerEmail, checkId, rehearsalId });
  bridge.listen(bridgePort, loopback);
  await once(bridge, "listening");
  const control = new AbortController();
  let tunnel;
  const stop = () => {
    if (control.signal.aborted) return;
    control.abort();
    tunnel?.kill();
    bridge.close();
    bridge.closeAllConnections();
  };
  process.stdin.once("end", stop);
  process.stdin.resume();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    tunnel = spawn(tailscale, ["funnel", "--yes", `--https=${httpsPort}`, `http://${loopback}:${bridgePort}`],
      { stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
    const ended = once(tunnel, "exit").then(([code]) => {
      if (!control.signal.aborted) throw new Error(`Tailscale Funnel ended (exit ${code}). Review its message above.`);
    });
    await Promise.race([waitForPublicPage(publicOrigin, checkId, control.signal), ended]);
    if (!control.signal.aborted) {
      console.log(`GUARDIAN_SHARE_READY ${publicOrigin}/join#${inviteKey}`);
      await ended;
    }
  } catch (error) {
    if (!control.signal.aborted) throw error;
  } finally {
    stop();
    process.stdin.pause();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
