import assert from "node:assert/strict";
import test from "node:test";
import { MockDeviceAdapter } from "./MockDeviceAdapter.js";
import type { DeviceCommand } from "./DeviceAdapter.js";

const command = (overrides: Partial<DeviceCommand> = {}): DeviceCommand => ({
  commandId: "cmd-1",
  accessSessionId: "session-1",
  action: "UNLOCK",
  expiresAt: new Date("2030-01-01T00:00:00.000Z"),
  ...overrides,
});

test("mock device defaults to unknown state and rejects commands while disconnected", async () => {
  const adapter = new MockDeviceAdapter();
  const state = await adapter.readState();
  assert.equal(state.connectionStatus, "UNKNOWN");
  assert.equal(state.parcelPresent, null);
  assert.equal(state.lockState, "UNKNOWN");

  const result = await adapter.executeCommand(command());
  assert.equal(result.status, "UNAVAILABLE");
  assert.equal("reason" in result ? result.reason : undefined, "DEVICE_NOT_CONNECTED");
});

test("mock device acknowledges an unexpired command once and rejects replay", async () => {
  const now = new Date("2026-10-11T00:00:00.000Z");
  const adapter = new MockDeviceAdapter({
    now: () => now,
    initialState: { connectionStatus: "CONNECTED", lockState: "LOCKED" },
  });

  const first = await adapter.executeCommand(command({ expiresAt: new Date("2026-10-11T00:01:00.000Z") }));
  assert.equal(first.status, "ACKNOWLEDGED");
  assert.equal((await adapter.readState()).lockState, "UNLOCKED");

  const replay = await adapter.executeCommand(command({ expiresAt: new Date("2026-10-11T00:01:00.000Z") }));
  assert.equal(replay.status, "REJECTED");
  assert.equal("reason" in replay ? replay.reason : undefined, "DUPLICATE");
});

test("mock device rejects expired commands", async () => {
  const now = new Date("2026-10-11T00:00:00.000Z");
  const adapter = new MockDeviceAdapter({
    now: () => now,
    initialState: { connectionStatus: "CONNECTED" },
  });

  const result = await adapter.executeCommand(command({ expiresAt: now }));
  assert.equal(result.status, "REJECTED");
  assert.equal("reason" in result ? result.reason : undefined, "EXPIRED");
});

test("only an active launcher rehearsal reports the simulated state after an idle pause", async () => {
  let at = new Date("2026-12-14T04:00:00Z");
  const now = () => at;
  const practice = new MockDeviceAdapter({ now, rehearsal: true });
  const ordinary = new MockDeviceAdapter({ now });
  for (const adapter of [practice, ordinary]) {
    adapter.setState({ connectionStatus: "CONNECTED", doorState: "CLOSED", lockState: "LOCKED", parcelPresent: true });
  }
  const original = at;
  at = new Date(+at + 180_000);
  const current = await practice.readState();
  assert.deepEqual(current.receivedAt, at);
  assert.equal(current.parcelPresent, true);
  assert.equal(current.lockState, "LOCKED");
  assert.deepEqual((await ordinary.readState()).receivedAt, original);
  practice.setState({ connectionStatus: "DISCONNECTED" });
  at = new Date(+at + 180_000);
  assert.notDeepEqual((await practice.readState()).receivedAt, at);
});
