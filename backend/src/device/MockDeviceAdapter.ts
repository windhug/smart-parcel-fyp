import type {
  DeviceAdapter,
  DeviceCommand,
  DeviceCommandResult,
  DeviceSnapshot,
} from "./DeviceAdapter.js";

export type MockDeviceAdapterOptions = {
  initialState?: Partial<DeviceSnapshot>;
  now?: () => Date;
};

export class MockDeviceAdapter implements DeviceAdapter {
  readonly source = "MOCK" as const;
  private readonly now: () => Date;
  private readonly handledCommandIds = new Set<string>();
  private state: DeviceSnapshot;

  constructor(options: MockDeviceAdapterOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.state = {
      source: this.source,
      connectionStatus: "UNKNOWN",
      parcelPresent: null,
      doorState: "UNKNOWN",
      lockState: "UNKNOWN",
      buzzerState: "UNKNOWN",
      observedAt: null,
      receivedAt: this.now(),
      ...options.initialState,
    };
  }

  async readState(): Promise<DeviceSnapshot> {
    return {
      ...this.state,
      observedAt: this.state.observedAt ? new Date(this.state.observedAt) : null,
      receivedAt: new Date(this.state.receivedAt),
    };
  }

  setState(state: Partial<DeviceSnapshot>): void {
    const reportedStateChanged = [
      "connectionStatus",
      "parcelPresent",
      "doorState",
      "lockState",
      "buzzerState",
    ].some((key) => Object.hasOwn(state, key));
    this.state = {
      ...this.state,
      ...state,
      receivedAt: state.receivedAt ? new Date(state.receivedAt) : this.now(),
      observedAt:
        state.observedAt === undefined
          ? reportedStateChanged ? this.now() : this.state.observedAt
          : state.observedAt === null
            ? null
            : new Date(state.observedAt),
    };
  }

  async executeCommand(command: DeviceCommand): Promise<DeviceCommandResult> {
    if (!command.commandId.trim() || !command.accessSessionId.trim()) {
      return this.reject(command.commandId, "INVALID_COMMAND");
    }

    if (this.handledCommandIds.has(command.commandId)) {
      return this.reject(command.commandId, "DUPLICATE");
    }

    if (command.expiresAt.getTime() <= this.now().getTime()) {
      return this.reject(command.commandId, "EXPIRED");
    }

    if (this.state.connectionStatus !== "CONNECTED") {
      return {
        status: "UNAVAILABLE",
        commandId: command.commandId,
        reason: "DEVICE_NOT_CONNECTED",
        acknowledgedAt: null,
      };
    }

    this.handledCommandIds.add(command.commandId);
    const acknowledgedAt = this.now();

    switch (command.action) {
      case "UNLOCK":
        this.state.lockState = "UNLOCKED";
        break;
      case "RELOCK":
        this.state.lockState = "LOCKED";
        break;
      case "BUZZER_ON":
        this.state.buzzerState = "ON";
        break;
      case "BUZZER_OFF":
        this.state.buzzerState = "OFF";
        break;
    }

    this.state.observedAt = acknowledgedAt;
    this.state.receivedAt = acknowledgedAt;

    return { status: "ACKNOWLEDGED", commandId: command.commandId, acknowledgedAt };
  }

  private reject(
    commandId: string,
    reason: "INVALID_COMMAND" | "DUPLICATE" | "EXPIRED",
  ): DeviceCommandResult {
    return { status: "REJECTED", commandId, reason, acknowledgedAt: null };
  }
}
