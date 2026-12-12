import type { PrismaClient } from "../generated/prisma/client.js";
import type {
  DeviceAdapter,
  DeviceCommand,
  DeviceCommandResult,
  DeviceSnapshot,
  DeviceStateFreshness,
  DeviceStateSource,
} from "./DeviceAdapter.js";

export const DEVICE_STATE_ROW_ID = "guardian-box";

export function classifyDeviceFreshness(
  snapshot: DeviceSnapshot,
  now: Date,
  processStartedAt: Date,
  maxAgeMs: number,
): DeviceStateFreshness {
  if (snapshot.parcelPresent === null) return "UNKNOWN";
  return classifyDoorLockFreshness(snapshot, now, processStartedAt, maxAgeMs);
}

function classifyDoorLockFreshness(
  snapshot: DeviceSnapshot,
  now: Date,
  processStartedAt: Date,
  maxAgeMs: number,
): DeviceStateFreshness {
  if (
    snapshot.connectionStatus !== "CONNECTED" ||
    snapshot.doorState === "UNKNOWN" ||
    snapshot.lockState === "UNKNOWN" ||
    snapshot.observedAt === null
  ) return "UNKNOWN";

  const receivedAt = snapshot.receivedAt?.getTime();
  const observedAt = snapshot.observedAt.getTime();
  const currentTime = now.getTime();
  const startedAt = processStartedAt.getTime();
  if (![receivedAt, observedAt, currentTime, startedAt].every(Number.isFinite)) return "UNKNOWN";
  if (receivedAt > currentTime || observedAt > currentTime) return "UNKNOWN";
  if (receivedAt < startedAt || observedAt < startedAt || currentTime - receivedAt > maxAgeMs) return "STALE";
  return "CURRENT";
}

/**
 * Adds restart-aware freshness and last-known persistence without putting
 * persistence or transport details into the parcel workflow contract.
 */
export class DeviceStateBoundary implements DeviceAdapter {
  readonly source: DeviceStateSource;
  private readonly processStartedAt: Date;
  private latestReceivedAt: Date;
  private latestObservedAt: Date;

  constructor(
    private readonly adapter: DeviceAdapter,
    private readonly database: PrismaClient,
    private readonly now: () => Date,
    private readonly maxAgeMs: number,
  ) {
    this.source = adapter.source;
    this.processStartedAt = new Date(now());
    this.latestReceivedAt = new Date(this.processStartedAt);
    this.latestObservedAt = new Date(this.processStartedAt);
  }

  async readState(): Promise<DeviceSnapshot> {
    let snapshot: DeviceSnapshot;
    try {
      snapshot = await this.adapter.readState();
    } catch {
      return {
        source: this.source,
        connectionStatus: "UNKNOWN",
        parcelPresent: null,
        doorState: "UNKNOWN",
        lockState: "UNKNOWN",
        buzzerState: "UNKNOWN",
        observedAt: null,
        receivedAt: this.now(),
        freshness: "UNKNOWN",
        errorCode: "READ_FAILED",
      };
    }

    const currentTime = this.now();
    const doorLockFreshness = classifyDoorLockFreshness(snapshot, currentTime, this.processStartedAt, this.maxAgeMs);
    let freshness = snapshot.parcelPresent === null ? "UNKNOWN" : doorLockFreshness;
    const receivedAtMs = snapshot.receivedAt?.getTime();
    const observedAtMs = snapshot.observedAt?.getTime();
    const currentTimeMs = currentTime.getTime();
    if (typeof receivedAtMs === "number" && Number.isFinite(receivedAtMs) && receivedAtMs <= currentTimeMs) {
      if (receivedAtMs < this.latestReceivedAt.getTime()) freshness = "STALE";
      else this.latestReceivedAt = new Date(receivedAtMs);
    }
    if (typeof observedAtMs === "number" && Number.isFinite(observedAtMs) && observedAtMs <= currentTimeMs) {
      if (observedAtMs < this.latestObservedAt.getTime()) freshness = "STALE";
      else this.latestObservedAt = new Date(observedAtMs);
    }
    const report = {
      ...snapshot,
      freshness,
      doorLockCurrent: doorLockFreshness === "CURRENT" && freshness !== "STALE",
      errorCode: snapshot.errorCode ?? (
        snapshot.source === "NOT_CONFIGURED" ? "NOT_CONFIGURED" :
          snapshot.connectionStatus === "DISCONNECTED" ? "DISCONNECTED" : null
      ),
    } satisfies DeviceSnapshot;
    if (freshness === "CURRENT") await this.persistLastKnown(report);
    return report;
  }

  acknowledgedUnlock(commandId: string): DeviceSnapshot | null {
    const receipt = this.adapter.acknowledgedUnlock?.(commandId);
    if (!receipt) return null;
    const freshness = classifyDeviceFreshness(receipt, this.now(), this.processStartedAt, this.maxAgeMs);
    return { ...receipt, freshness };
  }

  async executeCommand(command: DeviceCommand): Promise<DeviceCommandResult> {
    try {
      return await this.adapter.executeCommand(command);
    } catch {
      return {
        status: "UNAVAILABLE",
        commandId: command.commandId,
        reason: "DEVICE_ERROR",
        acknowledgedAt: null,
      };
    }
  }

  async readLastKnownState() {
    return this.database.deviceState.findUnique({ where: { id: DEVICE_STATE_ROW_ID } });
  }

  private async persistLastKnown(snapshot: DeviceSnapshot): Promise<void> {
    if (snapshot.source === "NOT_CONFIGURED") return;
    const state = {
      connectionStatus: snapshot.connectionStatus,
      parcelPresent: snapshot.parcelPresent,
      doorState: snapshot.doorState,
      lockState: snapshot.lockState,
      buzzerState: snapshot.buzzerState,
      source: snapshot.source,
      observedAt: snapshot.observedAt,
      receivedAt: snapshot.receivedAt,
    };
    await this.database.$transaction(async (transaction) => {
      const existing = await transaction.deviceState.findUnique({ where: { id: DEVICE_STATE_ROW_ID } });
      if (existing && existing.receivedAt.getTime() > snapshot.receivedAt.getTime()) return;
      if (
        existing &&
        existing.receivedAt.getTime() === snapshot.receivedAt.getTime() &&
        existing.connectionStatus === state.connectionStatus &&
        existing.parcelPresent === state.parcelPresent &&
        existing.doorState === state.doorState &&
        existing.lockState === state.lockState &&
        existing.buzzerState === state.buzzerState &&
        existing.source === state.source &&
        existing.observedAt?.getTime() === state.observedAt?.getTime()
      ) return;
      if (existing) {
        await transaction.deviceState.update({ where: { id: DEVICE_STATE_ROW_ID }, data: state });
      } else {
        await transaction.deviceState.create({ data: { id: DEVICE_STATE_ROW_ID, ...state } });
      }
    });
  }
}
