import type { DeviceSnapshot } from "../device/DeviceAdapter.js";

export const boxUnlockMs = 5_000;

export function doorGuidance(snapshot: DeviceSnapshot, now: Date, alarmDelayMs: number) {
  const connected = snapshot.connectionStatus === "CONNECTED" && snapshot.freshness !== "STALE" &&
    (snapshot.source === "DEVICE" || snapshot.freshness === "CURRENT");
  const door = connected ? snapshot.doorState : "UNKNOWN";
  const openedAt = snapshot.doorOpenedAt?.getTime();
  const time = now.getTime();
  const remainingMs = door === "OPEN" && !snapshot.doorAlarmMuted && snapshot.buzzerState === "OFF" &&
    openedAt !== undefined && openedAt <= time ? Math.max(0, alarmDelayMs - (time - openedAt)) : null;

  return {
    door,
    alarm: door !== "OPEN" ? "UNKNOWN" : snapshot.buzzerState === "ON" ? "ON"
      : snapshot.doorAlarmMuted ? "MUTED" : snapshot.buzzerState,
    alarmDelayMs,
    remainingMs,
    checkedAt: now.toISOString(),
  };
}
