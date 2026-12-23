import type {
  DeviceAdapter,
  DeviceCommand,
  DeviceCommandResult,
  DeviceSnapshot,
} from "./DeviceAdapter.js";

export type MockDeviceAdapterOptions = {
  initialState?: Partial<DeviceSnapshot>;
  now?: () => Date;
  rehearsal?: boolean;
};

export class MockDeviceAdapter implements DeviceAdapter {
  readonly source = "MOCK" as const;
  private readonly now: () => Date;
  private readonly rehearsal: boolean;
  private readonly handledCommandIds = new Set<string>();
  private state: DeviceSnapshot;
  private manualPulse: ReturnType<typeof setTimeout> | null = null;
  private doorAlarmMuted = false;
  private doorOpenedAt: Date | null = null;

  constructor(options: MockDeviceAdapterOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.rehearsal = options.rehearsal === true;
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
    // The running rehearsal is the simulated device. Report its current state
    // on demand even after a pause, without changing the door or parcel.
    if (this.rehearsal && this.state.connectionStatus === "CONNECTED" && this.state.observedAt) {
      const at = this.now();
      if (at.getTime() - this.state.receivedAt.getTime() >= 30_000) {
        this.state.observedAt = at;
        this.state.receivedAt = at;
      }
    }
    return {
      ...this.state,
      doorOpenedAt: this.doorOpenedAt,
      doorAlarmMuted: this.doorAlarmMuted,
      observedAt: this.state.observedAt ? new Date(this.state.observedAt) : null,
      receivedAt: new Date(this.state.receivedAt),
    };
  }

  setState(state: Partial<DeviceSnapshot>): void {
    if (state.doorState === "CLOSED") {
      this.doorAlarmMuted = false;
      this.doorOpenedAt = null;
    } else if (state.doorState === "OPEN" && this.state.doorState !== "OPEN") {
      this.doorOpenedAt = this.now();
    }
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
    if (this.manualPulse && command.action === "UNLOCK") return this.reject(command.commandId, "DUPLICATE");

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
      case "CONSOLE_UNLOCK":
        return this.reject(command.commandId, "INVALID_COMMAND");
      case "MANUAL_UNLOCK":
        if (this.state.doorState !== "CLOSED" || this.state.lockState !== "LOCKED" || this.manualPulse ||
            this.state.parcelPresent === null || this.state.parcelPresent !== command.expectedParcelPresent) {
          return this.reject(command.commandId, "INVALID_COMMAND");
        }
        this.state.lockState = "UNLOCKED";
        this.manualPulse = setTimeout(() => {
          this.manualPulse = null;
          this.setState({ lockState: "LOCKED" });
        }, 5000);
        this.manualPulse.unref();
        break;
      case "BUZZER_ON":
        if (!this.doorAlarmMuted) this.state.buzzerState = "ON";
        break;
      case "BUZZER_OFF":
        this.state.buzzerState = "OFF";
        break;
      case "MUTE_DOOR_ALARM":
        this.doorAlarmMuted = this.state.doorState === "OPEN";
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
