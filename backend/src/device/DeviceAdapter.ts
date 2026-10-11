export type DeviceConnectionStatus = "CONNECTED" | "DISCONNECTED" | "UNKNOWN";
export type DoorState = "OPEN" | "CLOSED" | "UNKNOWN";
export type LockState = "LOCKED" | "UNLOCKED" | "UNKNOWN";
export type BuzzerState = "ON" | "OFF" | "UNKNOWN";
export type DeviceStateSource = "MOCK" | "DEVICE";

export type DeviceSnapshot = {
  source: DeviceStateSource;
  connectionStatus: DeviceConnectionStatus;
  parcelPresent: boolean | null;
  doorState: DoorState;
  lockState: LockState;
  buzzerState: BuzzerState;
  observedAt: Date | null;
  receivedAt: Date;
};

export type DeviceCommandAction = "UNLOCK" | "RELOCK" | "BUZZER_ON" | "BUZZER_OFF";

export type DeviceCommand = {
  commandId: string;
  accessSessionId: string;
  action: DeviceCommandAction;
  expiresAt: Date;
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
      reason: "INVALID_COMMAND" | "DUPLICATE" | "EXPIRED" | "DEVICE_NOT_CONNECTED";
      acknowledgedAt: null;
    };

/** Logical device boundary. Transport and hardware details remain intentionally unspecified. */
export interface DeviceAdapter {
  readState(): Promise<DeviceSnapshot>;
  executeCommand(command: DeviceCommand): Promise<DeviceCommandResult>;
}
