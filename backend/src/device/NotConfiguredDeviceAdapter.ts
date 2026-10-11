import type { DeviceAdapter, DeviceCommand, DeviceCommandResult, DeviceSnapshot } from "./DeviceAdapter.js";

/** Safe default until a real adapter and transport have been explicitly selected. */
export class NotConfiguredDeviceAdapter implements DeviceAdapter {
  readonly source = "NOT_CONFIGURED" as const;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async readState(): Promise<DeviceSnapshot> {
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
      errorCode: "NOT_CONFIGURED",
    };
  }

  async executeCommand(command: DeviceCommand): Promise<DeviceCommandResult> {
    return {
      status: "UNAVAILABLE",
      commandId: command.commandId,
      reason: "NOT_CONFIGURED",
      acknowledgedAt: null,
    };
  }
}
