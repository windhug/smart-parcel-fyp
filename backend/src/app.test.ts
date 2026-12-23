import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "./app.js";
import { mockDeviceEventsEnabled } from "./device/mockDevicePolicy.js";

async function startTestServer(app: ReturnType<typeof createApp>): Promise<{
  server: Server;
  baseUrl: string;
}> {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Test server did not bind to a TCP port.");
  }

  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeTestServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function createAppWithMockEnvironment(nodeEnvironment: string | undefined, enableFlag: string | undefined) {
  const previousNodeEnvironment = process.env.NODE_ENV;
  const previousMockDeviceFlag = process.env.ENABLE_MOCK_DEVICE_EVENTS;
  if (nodeEnvironment === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = nodeEnvironment;
  if (enableFlag === undefined) delete process.env.ENABLE_MOCK_DEVICE_EVENTS;
  else process.env.ENABLE_MOCK_DEVICE_EVENTS = enableFlag;
  try {
    return createApp();
  } finally {
    if (previousNodeEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnvironment;
    if (previousMockDeviceFlag === undefined) delete process.env.ENABLE_MOCK_DEVICE_EVENTS;
    else process.env.ENABLE_MOCK_DEVICE_EVENTS = previousMockDeviceFlag;
  }
}

test("a replacement server refuses an old practice page and a mismatched share before accepting writes", async () => {
  const { server, baseUrl } = await startTestServer(createAppWithMockEnvironment("development", "true"));
  try {
    for (const name of ["x-guardian-rehearsal", "x-guardian-live-share"]) {
      const response = await fetch(baseUrl + "/api/courier/verify", {
        method: "POST", headers: { [name]: name === "x-guardian-rehearsal" ? "a".repeat(32) : "1" },
      });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error.code, "MODE_CHANGED");
    }
  } finally {
    await closeTestServer(server);
  }
});

test("mock device controls require an explicit development or test environment and opt-in flag", () => {
  const cases: Array<{ nodeEnvironment: string | undefined; enableFlag: string | undefined; expected: boolean }> = [
    { nodeEnvironment: undefined, enableFlag: undefined, expected: false },
    { nodeEnvironment: undefined, enableFlag: "true", expected: false },
    { nodeEnvironment: "production", enableFlag: "true", expected: false },
    { nodeEnvironment: "staging", enableFlag: "true", expected: false },
    { nodeEnvironment: "unknown", enableFlag: "true", expected: false },
    { nodeEnvironment: "development", enableFlag: undefined, expected: false },
    { nodeEnvironment: "development", enableFlag: "false", expected: false },
    { nodeEnvironment: "test", enableFlag: undefined, expected: false },
    { nodeEnvironment: "development", enableFlag: "true", expected: true },
    { nodeEnvironment: "test", enableFlag: "true", expected: true },
  ];

  for (const policyCase of cases) {
    assert.equal(
      mockDeviceEventsEnabled(policyCase.nodeEnvironment, policyCase.enableFlag),
      policyCase.expected,
      `Unexpected mock-device policy for NODE_ENV=${String(policyCase.nodeEnvironment)}, ENABLE_MOCK_DEVICE_EVENTS=${String(policyCase.enableFlag)}`,
    );
  }
});

test("mock event route is disabled outside explicit development/test opt-in", async () => {
  const cases = [
    { nodeEnvironment: undefined, enableFlag: "true", expectedStatus: 404 },
    { nodeEnvironment: "production", enableFlag: "true", expectedStatus: 404 },
    { nodeEnvironment: "staging", enableFlag: "true", expectedStatus: 404 },
    { nodeEnvironment: "unknown", enableFlag: "true", expectedStatus: 404 },
    { nodeEnvironment: "development", enableFlag: undefined, expectedStatus: 404 },
    { nodeEnvironment: "development", enableFlag: "true", expectedStatus: 401 },
    { nodeEnvironment: "test", enableFlag: "true", expectedStatus: 401 },
  ];

  for (const policyCase of cases) {
    const { server, baseUrl } = await startTestServer(
      createAppWithMockEnvironment(policyCase.nodeEnvironment, policyCase.enableFlag),
    );
    try {
      const response = await fetch(`${baseUrl}/api/courier/session/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "DOOR_OPEN" }),
      });
      assert.equal(response.status, policyCase.expectedStatus);
    } finally {
      await closeTestServer(server);
    }
  }
});

test("GET /health reports that the API process is running", async (context) => {
  const { server, baseUrl } = await startTestServer(createApp());
  context.after(() => closeTestServer(server));

  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("GET /ready reports database availability without exposing errors", async (context) => {
  const { server, baseUrl } = await startTestServer(
    createApp({ checkDatabase: async () => { throw new Error("private database detail"); } }),
  );
  context.after(() => closeTestServer(server));

  const response = await fetch(`${baseUrl}/ready`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "not_ready" });
});

test("GET /ready reports that the configured SQLite database is reachable", async (context) => {
  const { server, baseUrl } = await startTestServer(createApp());
  context.after(() => closeTestServer(server));

  const response = await fetch(`${baseUrl}/ready`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ready" });
});
