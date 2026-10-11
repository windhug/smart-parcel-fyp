import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "./app.js";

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
