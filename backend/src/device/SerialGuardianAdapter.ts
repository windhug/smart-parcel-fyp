import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { DeviceAdapter, DeviceCommand, DeviceCommandResult, DeviceSnapshot } from "./DeviceAdapter.js";

export type RangeCalibration = { emptyBaselineCm: readonly number[] } |
  { presentMax: number; emptyMin: number; emptyMax: number };
const emptyEchoToleranceCm = 1;
const pickupFartherEchoToleranceCm = 2;
const nearerEchoMarginCm = 1.5;
const maxAge = 1500;
const timing = /^PG_TIMING_V1 pulse_ms=5000 cooldown_ms=(?:(?:0|180000) state=(?:READY|PULSE|DOOR_NOT_CLOSED|NO_ECHO)|180000 state=COOLDOWN)$/;
const reading = /^PG1 (\d{1,10}) (\d{1,10}) (CLOSED|OPEN|UNKNOWN) (READY|COOLDOWN|PULSE|DOOR_NOT_CLOSED|NO_ECHO) (ON|OFF) (\d{1,5})$/;
type Frame = { seq: number; openings: number; door: "OPEN" | "CLOSED" | "UNKNOWN"; relay: string; buzzer: "ON" | "OFF"; echo: number; at: Date };
type Cycle = { id: string; baseline: number; doorCount: number; desired: boolean; openedAt: Date | null;
  closedAt: Date | null; confirmedAt: Date | null; acknowledgedAt: Date | null; occupiedEcho: number | null;
  closingSince: Date | null; closedSamples: number; count: number; invalid: boolean };
type Reply = "ack" | "refused" | "uncertain";

export function validateCalibration(calibration: RangeCalibration): void {
  if ("emptyBaselineCm" in calibration) {
    const samples = calibration.emptyBaselineCm;
    if (!Array.isArray(samples) || samples.length < 12 || samples.length > 120 ||
        !samples.every(cm => Number.isFinite(cm) && cm > 2 + nearerEchoMarginCm && cm <= 400)) {
      throw new Error("Record at least 12 valid closed, empty Guardian Box echoes before starting Live Box.");
    }
    return;
  }
  const { presentMax, emptyMin, emptyMax } = calibration;
  if (![presentMax, emptyMin, emptyMax].every(Number.isFinite) || presentMax < 2 ||
      presentMax >= emptyMin || emptyMin >= emptyMax || emptyMax > 400) {
    throw new Error("Configure measured Guardian distance bands: 2 <= presentMax < emptyMin < emptyMax <= 400 cm.");
  }
}

export class SerialGuardianAdapter implements DeviceAdapter {
  readonly source = "DEVICE" as const;
  private frame: Frame | null = null;
  private verified = false;
  private healthy = true;
  private cycle: Cycle | null = null;
  private presence: boolean | null = null;
  private readonly nearestEmptyCm: number | undefined;
  private candidate: boolean | null = null;
  private count = 0;
  private pending: ((reply: Reply) => void) | null = null;
  private pendingExpectedPresence: boolean | "inspection" | null = null;
  private inspectionSupported = false;
  private pendingMute: ((received: boolean) => void) | null = null;
  private muteSupported = false;
  private doorOpenedAt: Date | null = null;
  private doorAlarmMuted = false;
  private unlockReceipt: { commandId: string; snapshot: DeviceSnapshot } | null = null;

  constructor(private readonly write: (message: "pulse" | "mute" | "inspect") => void,
      private readonly calibration: RangeCalibration, private readonly now = () => new Date()) {
    validateCalibration(calibration);
    this.nearestEmptyCm = "emptyBaselineCm" in calibration ? Math.min(...calibration.emptyBaselineCm) : undefined;
  }

  private classify(echo: number): boolean | null {
    const cm = echo * 0.0343 / 2;
    if ("emptyBaselineCm" in this.calibration) {
      if (cm < 2 || cm > 400) return null;
      if (this.nearestEmptyCm !== undefined && cm <= this.nearestEmptyCm - nearerEchoMarginCm) return true;
      if (this.calibration.emptyBaselineCm.some(sample => Math.abs(cm - sample) <= emptyEchoToleranceCm)) return false;
      return null;
    }
    if (cm >= 2 && cm <= this.calibration.presentMax) return true;
    if (cm >= this.calibration.emptyMin && cm <= this.calibration.emptyMax) return false;
    return null;
  }

  private isPickupEchoNearEmpty(echo: number, occupiedEcho: number | null): boolean {
    if (occupiedEcho === null || !("emptyBaselineCm" in this.calibration)) return false;
    const cm = echo * 0.0343 / 2;
    if (cm > 400 || (echo - occupiedEcho) * 0.0343 / 2 < nearerEchoMarginCm) return false;
    // The extra tolerance applies only to a slightly farther echo after pickup.
    // A shorter echo or no echo cannot substitute for observed removal.
    return this.calibration.emptyBaselineCm.some(sample => cm >= sample && cm <= sample + pickupFartherEchoToleranceCm);
  }

  ingest(line: string): void {
    if (!this.healthy) return;
    if (timing.test(line)) { this.verified = true; return; }
    if (line.startsWith("PG_TIMING_V1 ")) { this.disconnect(); return; }
    if (line === "PG_CAPS_V1 mute=1") { this.muteSupported = true; return; }
    if (line === "PG_CAPS_V1 inspection=1") { this.inspectionSupported = true; return; }
    if (line === "PG_BUZZER_ACK OFF" && this.pendingMute) {
      const frame = this.current();
      if (frame) this.frame = { ...frame, buzzer: "OFF" };
      if (frame?.door === "OPEN") this.doorAlarmMuted = true;
      this.pendingMute(!!frame);
      return;
    }
    const match = reading.exec(line);
    if (!match) {
      if (line === "PG_ACK 5000" && this.pending) {
        const frame = this.current();
        if (!frame || frame.door !== "CLOSED" || this.pendingExpectedPresence === null ||
            (this.pendingExpectedPresence !== "inspection" && this.presence !== this.pendingExpectedPresence)) {
          this.disconnect();
          return;
        }
        if (this.cycle) {
          this.cycle.baseline = frame.seq;
          this.cycle.doorCount = frame.openings;
          this.cycle.acknowledgedAt = this.now();
          if (!this.cycle.desired) this.cycle.occupiedEcho = frame.echo;
        }
        this.frame = { ...frame, relay: "PULSE" };
        this.pending("ack");
      } else if (line.startsWith("PG_REFUSED ")) this.pending?.("refused");
      else if (line.startsWith("PG_ACK ")) this.disconnect();
      return;
    }
    const at = this.now();
    const frame: Frame = { seq: Number(match[1]), openings: Number(match[2]),
      door: match[3] as Frame["door"], relay: match[4]!, buzzer: match[5] as Frame["buzzer"], echo: Number(match[6]), at };
    const previous = this.frame;
    if (previous && (frame.seq < previous.seq || frame.openings < previous.openings)) { this.disconnect(); return; }
    if (previous && frame.seq === previous.seq) return;
    const gap = previous !== null && (frame.seq !== previous.seq + 1 || frame.at.getTime() - previous.at.getTime() > maxAge);
    this.frame = frame;
    if (frame.door === "CLOSED") {
      this.doorOpenedAt = null;
      this.doorAlarmMuted = false;
    } else if (frame.openings !== previous?.openings) {
      this.doorAlarmMuted = false;
      // The switch changed between samples. Use the earlier bound so the countdown does not promise extra time.
      this.doorOpenedAt = previous && !gap && frame.openings === previous.openings + 1 ? previous.at : null;
    }
    const value = frame.door === "CLOSED" ? this.classify(frame.echo) : null;
    if (gap || previous?.openings !== frame.openings || value === null || value !== this.candidate) this.count = 0;
    this.candidate = value;
    if (value !== null) this.count++;
    this.presence = this.count >= 3 ? value : null;

    const cycle = this.cycle;
    if (!cycle || this.pending || frame.seq <= cycle.baseline) return;
    if (gap || frame.openings > cycle.doorCount + 1) cycle.invalid = true;
    if (frame.door === "OPEN" && frame.openings === cycle.doorCount + 1 && !cycle.closedAt) cycle.openedAt ??= at;
    if (!cycle.openedAt || !this.verified) return;
    // A short CLOSED contact during a lift must not finish the session or
    // arm manual confirmation. Keep the opening counter guard above even
    // when a second opening looks like contact chatter.
    if (gap || previous?.openings !== frame.openings || frame.door !== "CLOSED" || frame.relay === "PULSE") {
      cycle.closingSince = null;
      cycle.closedSamples = 0;
      cycle.count = 0;
      cycle.confirmedAt = null;
      if (frame.door !== "CLOSED" || frame.relay === "PULSE") return;
    }
    cycle.closingSince ??= at;
    if (++cycle.closedSamples >= 3) cycle.closedAt ??= cycle.closingSince;
    const matches = value === cycle.desired || (value === null && this.isPickupEchoNearEmpty(frame.echo, cycle.occupiedEcho));
    if (!cycle.invalid && matches) {
      if (++cycle.count >= 3) cycle.confirmedAt = at;
    } else { cycle.count = 0; cycle.confirmedAt = null; }
  }

  disconnect(): void {
    this.healthy = false;
    this.pending?.("uncertain");
    this.pendingMute?.(false);
    if (this.cycle) this.cycle.invalid = true;
  }

  private current(): Frame | null {
    if (!this.healthy || !this.verified || !this.frame) return null;
    const age = this.now().getTime() - this.frame.at.getTime();
    return age >= 0 && age <= maxAge ? this.frame : null;
  }

  private canInspect(frame: Frame): boolean {
    return frame.door === "CLOSED" && !this.cycle && !this.pending &&
      (frame.relay === "READY" || (frame.relay === "NO_ECHO" && this.inspectionSupported));
  }

  async readState(): Promise<DeviceSnapshot> {
    const frame = this.current();
    return { source: this.source, connectionStatus: frame ? "CONNECTED" : "DISCONNECTED",
      inspectionReady: !!frame && this.canInspect(frame),
      inspectionNeedsFirmware: frame?.relay === "NO_ECHO" && !this.inspectionSupported,
      unlockReady: frame?.relay === "READY" && !this.cycle && !this.pending, doorState: frame?.door ?? "UNKNOWN", parcelPresent: frame ? this.presence : null,
      // Electrical command output only, not independent mechanical bolt feedback.
      lockState: !frame ? "UNKNOWN" : frame.relay === "PULSE" ? "UNLOCKED" : "LOCKED",
      buzzerState: frame?.buzzer ?? "UNKNOWN",
      doorOpenedAt: frame?.door === "OPEN" ? this.doorOpenedAt : null,
      doorAlarmMuted: frame?.door === "OPEN" && this.doorAlarmMuted,
      observedAt: frame?.at ?? null, receivedAt: frame?.at ?? this.now() };
  }

  acknowledgedUnlock(commandId: string): DeviceSnapshot | null {
    const receipt = this.unlockReceipt;
    return receipt?.commandId === commandId && this.current() &&
      this.now().getTime() - receipt.snapshot.receivedAt.getTime() <= maxAge
      ? receipt.snapshot : null;
  }

  get activeCycleId(): string | undefined { return this.cycle?.id; }

  evidence(id: string): Readonly<Cycle> | null {
    const c = this.cycle;
    if (!c || c.id !== id || this.pending) return null;
    return { ...c, confirmedAt: this.current() && !c.invalid ? c.confirmedAt : null };
  }

  isClosedAndIdle(): boolean {
    const frame = this.current();
    return !!frame && frame.door === "CLOSED" && frame.relay !== "PULSE";
  }

  unopenedRelockAt(id: string): Date | null {
    const cycle = this.cycle;
    const frame = this.current();
    if (!cycle || cycle.id !== id || this.pending || !cycle.acknowledgedAt || cycle.openedAt ||
      !frame || frame.seq <= cycle.baseline || frame.door !== "CLOSED" || frame.relay === "PULSE" ||
      frame.openings !== cycle.doorCount) return null;
    return frame.at;
  }

  release(id: string): void { if (this.cycle?.id === id) this.cycle = null; }

  async executeCommand(command: DeviceCommand): Promise<DeviceCommandResult> {
    const reject = (reason: Extract<DeviceCommandResult,{status:"REJECTED" | "UNAVAILABLE"}>["reason"]): DeviceCommandResult =>
      ({ status: reason === "DEVICE_NOT_CONNECTED" || reason === "DEVICE_ERROR" ? "UNAVAILABLE" : "REJECTED",
        reason, commandId: command.commandId, acknowledgedAt: null });
    const ack = (at: Date): DeviceCommandResult => ({ status: "ACKNOWLEDGED", commandId: command.commandId, acknowledgedAt: at });
    if (command.expiresAt.getTime() <= this.now().getTime()) return reject("EXPIRED");
    const frame = this.current();
    if (!frame) return reject("DEVICE_NOT_CONNECTED");
    if (command.action === "RELOCK") return frame.door === "CLOSED" && frame.relay !== "PULSE" ? ack(frame.at) : reject("INVALID_COMMAND");
    if (command.action === "BUZZER_ON" || command.action === "BUZZER_OFF") {
      return frame.buzzer === (command.action === "BUZZER_ON" ? "ON" : "OFF") ? ack(frame.at) : reject("INVALID_COMMAND");
    }
    if (command.action === "MUTE_DOOR_ALARM") {
      if (frame.door === "UNKNOWN") return reject("INVALID_COMMAND");
      if (frame.door === "CLOSED" && frame.buzzer === "OFF") return ack(frame.at);
      if (!this.muteSupported) return reject("DEVICE_ERROR");
      if (this.pendingMute) return reject("DUPLICATE");
      const muted = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => this.pendingMute?.(false), 1500);
        this.pendingMute = (received) => { clearTimeout(timer); this.pendingMute = null; resolve(received); };
        try { this.write("mute"); } catch { this.pendingMute?.(false); }
      });
      return muted ? ack(this.now()) : reject("DEVICE_ERROR");
    }
    if (this.pending || this.cycle) return reject("DUPLICATE");
    const inspection = command.action === "CONSOLE_UNLOCK";
    const expected = command.expectedParcelPresent ?? null;
    if (inspection) {
      if (!this.canInspect(frame)) return reject("INVALID_COMMAND");
    } else if (frame.door !== "CLOSED" || frame.relay !== "READY" ||
        typeof expected !== "boolean" || this.presence !== expected) {
      return reject("INVALID_COMMAND");
    }
    if (command.action === "UNLOCK") {
      this.cycle = { id: command.accessSessionId, baseline: frame.seq, doorCount: frame.openings,
        desired: !expected, openedAt: null, closedAt: null, confirmedAt: null, acknowledgedAt: null,
        occupiedEcho: null, closingSince: null, closedSamples: 0, count: 0, invalid: false };
    }
    this.pendingExpectedPresence = inspection ? "inspection" : expected;
    const reply = await new Promise<Reply>((resolve) => {
      const timer = setTimeout(() => this.pending?.("uncertain"), 1500);
      this.pending = (status) => {
        clearTimeout(timer);
        this.pending = null;
        this.pendingExpectedPresence = null;
        resolve(status);
      };
      // Existing PG1 can pulse when the echo is outside calibration. Never retry a refusal.
      try { this.write(inspection && this.inspectionSupported ? "inspect" : "pulse"); } catch { this.pending?.("uncertain"); }
    });
    if (reply !== "ack" || !this.healthy) {
      this.release(command.accessSessionId);
      if (reply === "uncertain") this.disconnect(); // Never retry an unacknowledged serial write.
      return reject(reply === "refused" ? "INVALID_COMMAND" : "DEVICE_ERROR");
    }
    const at = this.now();
    if (command.action === "MANUAL_UNLOCK" || inspection) return ack(at);
    // ACK is tied to this single write. Firmware double-checks the debounced closed door.
    this.unlockReceipt = { commandId: command.commandId, snapshot: { source: this.source, connectionStatus: "CONNECTED",
      doorState: "CLOSED", parcelPresent: expected, lockState: "UNLOCKED", buzzerState: frame.buzzer,
      observedAt: at, receivedAt: at } };
    return ack(at);
  }
}

export function openGuardianDevKit(port: string, calibration: RangeCalibration, onReading?: (line: string) => void) {
  if (process.platform !== "win32" || !/^COM[1-9]\d*$/i.test(port)) throw new Error("Guardian hardware mode requires a Windows COM port.");
  validateCalibration(calibration);
  const script = fileURLToPath(new URL("../../scripts/guardian-devkit-serial.ps1", import.meta.url));
  const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Port", port],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const adapter = new SerialGuardianAdapter(message => { child.stdin.write(message + "\n"); }, calibration);
  const lines = createInterface({ input: child.stdout });
  lines.on("line", line => {
    adapter.ingest(line);
    if (onReading && reading.test(line)) onReading(line);
  });
  child.stderr.on("data", bytes => process.stderr.write(bytes));
  child.on("error", error => { console.error("Guardian serial transport:", error.message); adapter.disconnect(); });
  child.on("exit", () => { console.error("Guardian serial transport closed; access blocked."); adapter.disconnect(); });
  child.stdin.on("error", () => adapter.disconnect());
  const probes = setInterval(() => { if (!child.stdin.destroyed) child.stdin.write("probe\n"); }, 1000);
  probes.unref();
  return { adapter, close() { clearInterval(probes); lines.close(); child.stdin.end(); child.kill(); adapter.disconnect(); } };
}
