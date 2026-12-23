export type DeviceConnectionStatus = "CONNECTED" | "DISCONNECTED" | "UNKNOWN";
export type DoorState = "OPEN" | "CLOSED" | "UNKNOWN";
export type LockState = "LOCKED" | "UNLOCKED" | "UNKNOWN";
export type BuzzerState = "ON" | "OFF" | "UNKNOWN";
export type DeviceStateSource = "MOCK" | "DEVICE" | "NOT_CONFIGURED";
export type DeviceStateFreshness = "CURRENT" | "STALE" | "UNKNOWN";
export type DeviceStateError = "NOT_CONFIGURED" | "READ_FAILED" | "DISCONNECTED" | null;

export type DeviceSnapshot = {
  source: DeviceStateSource;
  connectionStatus: DeviceConnectionStatus;
  parcelPresent: boolean | null;
  doorState: DoorState;
  lockState: LockState;
  buzzerState: BuzzerState;
  doorOpenedAt?: Date | null;
  doorAlarmMuted?: boolean;
  observedAt: Date | null;
  receivedAt: Date;
  /** Added by the application boundary; raw adapters may omit it. */
  freshness?: DeviceStateFreshness;
  /** Door contact and lock output can be current even when the distance reading is uncertain. */
  doorLockCurrent?: boolean;
  /** A safe logical error code. Transport details must not be included. */
  errorCode?: DeviceStateError;
  unlockReady?: boolean;
  /** Local owner inspection only. Never use this to authorize parcel access. */
  inspectionReady?: boolean;
  inspectionNeedsFirmware?: boolean;
};

export type DeviceCommandAction = "UNLOCK" | "MANUAL_UNLOCK" | "CONSOLE_UNLOCK" | "RELOCK" | "BUZZER_ON" | "BUZZER_OFF" | "MUTE_DOOR_ALARM";

export type DeviceCommand = {
  commandId: string;
  accessSessionId: string;
  action: DeviceCommandAction;
  expiresAt: Date;
  expectedParcelPresent?: boolean;
};

export type DeviceCommandResult =
  | {
      status: "ACKNOWLEDGED";
      commandId: string;
      acknowledgedAt: Date;
    }
  | {
      status: "REJECTED" | "UNAVAILABLE";
      commandId: string;
      reason: "INVALID_COMMAND" | "DUPLICATE" | "EXPIRED" | "DEVICE_NOT_CONNECTED" | "NOT_CONFIGURED" | "DEVICE_ERROR";
      acknowledgedAt: null;
    };

export function hasCurrentDeviceState(snapshot: DeviceSnapshot): boolean {
  return snapshot.freshness === "CURRENT" && snapshot.connectionStatus === "CONNECTED";
}

export function hasFreshCommandReadback(snapshot: DeviceSnapshot, result: DeviceCommandResult): boolean {
  return result.status === "ACKNOWLEDGED" &&
    hasCurrentDeviceState(snapshot) &&
    snapshot.receivedAt.getTime() >= result.acknowledgedAt.getTime();
}

/** Logical device boundary. Transport and hardware details remain intentionally unspecified. */
export interface DeviceAdapter {
  readonly source: DeviceStateSource;
  readState(): Promise<DeviceSnapshot>;
  acknowledgedUnlock?(commandId: string): DeviceSnapshot | null;
  executeCommand(command: DeviceCommand): Promise<DeviceCommandResult>;
}
