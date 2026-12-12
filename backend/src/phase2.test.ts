import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { EventEmitter, once } from "node:events";
import test from "node:test";
import { prisma } from "./lib/prisma.js";
import { createApp } from "./app.js";
import { REMEMBERED_RESIDENT_SESSION_TTL_MS, RESIDENT_SESSION_TTL_MS } from "./auth/residentSession.js";

async function startTestServer(app: ReturnType<typeof createApp>): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeTestServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

function uniqueEmail(): string {
  return `phase2-${randomBytes(6).toString("hex")}@example.test`;
}

function extractCookie(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "expected a session cookie");
  return setCookie.split(";", 1)[0];
}

async function registerResident(baseUrl: string, email: string): Promise<{ id: string; cookie: string }> {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName: "Phase Two Resident", email, password: "phase-two-password" }),
  });
  assert.equal(response.status, 201);
  const body = await response.json() as { resident: { id: string; email: string; fullName: string } };
  return { id: body.resident.id, cookie: extractCookie(response) };
}

async function cleanResidents(residentIds: string[]): Promise<void> {
  for (const residentId of residentIds) {
    const parcels = await prisma.parcel.findMany({ where: { residentId }, select: { id: true } });
    const parcelIds = parcels.map((parcel) => parcel.id);
    await prisma.auditLog.deleteMany({
      where: { OR: [{ actorResidentId: residentId }, ...(parcelIds.length ? [{ parcelId: { in: parcelIds } }] : [])] },
    });
    await prisma.accessSession.deleteMany({
      where: { OR: [{ residentId }, ...(parcelIds.length ? [{ parcelId: { in: parcelIds } }] : [])] },
    });
    await prisma.notification.deleteMany({ where: { residentId } });
    if (parcelIds.length) {
      await prisma.parcelStatusHistory.deleteMany({ where: { parcelId: { in: parcelIds } } });
      await prisma.parcel.deleteMany({ where: { id: { in: parcelIds } } });
    }
    await prisma.residentSession.deleteMany({ where: { residentId } });
    await prisma.resident.deleteMany({ where: { id: residentId } });
  }
}

test("Resident registration stores only a token hash and supports session/logout", async (context) => {
  const { server, baseUrl } = await startTestServer(createApp({ sessionCookieSecure: true }));
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });

  const email = uniqueEmail();
  const registerResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName: "Session Resident", email, password: "resident-password" }),
  });
  assert.equal(registerResponse.status, 201);
  const registerBody = await registerResponse.json() as { resident: { id: string; email: string; fullName: string; passwordHash?: string } };
  residentIds.push(registerBody.resident.id);
  assert.equal(registerBody.resident.email, email);
  assert.equal("passwordHash" in registerBody.resident, false);

  const cookieHeader = registerResponse.headers.get("set-cookie");
  assert.ok(cookieHeader);
  assert.match(cookieHeader, /HttpOnly/i);
  assert.match(cookieHeader, /SameSite=Lax/i);
  assert.match(cookieHeader, /Secure/i);
  assert.doesNotMatch(cookieHeader, /Expires=|Max-Age=/i);
  const cookie = cookieHeader.split(";", 1)[0];
  const rawToken = cookie.slice(cookie.indexOf("=") + 1);
  const session = await prisma.residentSession.findFirst({ where: { residentId: registerBody.resident.id } });
  assert.ok(session);
  assert.notEqual(session.tokenHash, rawToken);
  assert.equal(session.tokenHash.length, 64);

  const sessionResponse = await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: cookie } });
  assert.equal(sessionResponse.status, 200);
  const sessionBody = await sessionResponse.json() as { resident: { id: string; email: string; fullName: string; createdAt: string } };
  assert.equal(sessionBody.resident.id, registerBody.resident.id);
  assert.equal(sessionBody.resident.email, email);
  assert.equal(sessionBody.resident.fullName, "Session Resident");
  assert.ok(sessionBody.resident.createdAt);

  const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST", headers: { Cookie: cookie } });
  assert.equal(logoutResponse.status, 204);
  assert.match(logoutResponse.headers.get("set-cookie") ?? "", /Max-Age=0/i);
  assert.equal((await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: cookie } })).status, 401);
});

test("password reset hides account existence, expires, can be used once, and revokes existing sessions", async (context) => {
  let time = Date.now();
  const sent = new EventEmitter();
  const { server, baseUrl } = await startTestServer(createApp({ now: () => new Date(time),
    passwordResetDelivery: async (email, token) => { sent.emit("reset", { email, token }); } }));
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const email = uniqueEmail();
  const resident = await registerResident(baseUrl, email);
  residentIds.push(resident.id);
  const post = (path: string, body: unknown) => fetch(`${baseUrl}/api/auth/${path}`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const unknown = await post("forgot-password", { email: uniqueEmail() });
  assert.equal(unknown.status, 202);
  assert.deepEqual(await unknown.json(), { accepted: true });

  async function requestLink() {
    const delivery = once(sent, "reset", { signal: AbortSignal.timeout(5000) });
    const response = await post("forgot-password", { email });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { accepted: true });
    const [message] = await delivery;
    assert.equal(message.email, email);
    const grant = await prisma.residentPasswordReset.findUniqueOrThrow({ where: { residentId: resident.id } });
    assert.notEqual(grant.tokenHash, message.token);
    assert.equal(grant.tokenHash.length, 64);
    return message.token as string;
  }

  const expired = await requestLink();
  const password = "new-phase-two-password";
  time += 30 * 60 * 1000 + 1;
  assert.equal((await post("reset-password", { token: expired, password })).status, 400);
  const token = await requestLink();
  const attempts = await Promise.all([post("reset-password", { token, password }), post("reset-password", { token, password })]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [204, 400]);
  const prior = await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: resident.cookie } });
  assert.equal(prior.status, 401);
  assert.equal((await post("login", { email, password: "phase-two-password" })).status, 401);
  assert.equal((await post("login", { email, password })).status, 200);
});

test("registration rejects duplicate email and login rejects invalid credentials", async (context) => {
  const { server, baseUrl } = await startTestServer(createApp());
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const email = uniqueEmail();
  const resident = await registerResident(baseUrl, email);
  residentIds.push(resident.id);

  const duplicate = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName: "Duplicate Resident", email, password: "resident-password" }),
  });
  assert.equal(duplicate.status, 409);

  const invalidLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "incorrect-password" }),
  });
  assert.equal(invalidLogin.status, 401);
  assert.deepEqual(await invalidLogin.json(), { error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." } });

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.toUpperCase(), password: "phase-two-password" }),
  });
  assert.equal(login.status, 200);
  const loginCookie = extractCookie(login);
  const profileResponse = await fetch(`${baseUrl}/api/profile`, { headers: { Cookie: loginCookie } });
  assert.equal(profileResponse.status, 200);
  const profile = await profileResponse.json() as { resident: { fullName: string; email: string } };
  assert.equal(profile.resident.fullName, "Phase Two Resident");
  const updateProfile = await fetch(`${baseUrl}/api/profile`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: loginCookie },
    body: JSON.stringify({ fullName: "Updated Resident Name" }),
  });
  assert.equal(updateProfile.status, 200);
  const updatedProfile = await updateProfile.json() as { resident: { fullName: string } };
  assert.equal(updatedProfile.resident.fullName, "Updated Resident Name");
});

test("Resident login uses a browser session unless Remember me opts into seven days", async (context) => {
  const loginTime = new Date("2026-10-11T12:00:00.000Z");
  let currentTime = loginTime;
  const { server, baseUrl } = await startTestServer(createApp({ now: () => currentTime, sessionCookieSecure: false }));
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const email = uniqueEmail();
  const resident = await registerResident(baseUrl, email);
  residentIds.push(resident.id);

  const login = (rememberMe: boolean) => fetch(`${baseUrl}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "phase-two-password", rememberMe }),
  });
  const session = (cookie: string) => fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: cookie } });
  const normalLogin = await login(false);
  const rememberedLogin = await login(true);
  assert.equal(normalLogin.status, 200);
  assert.equal(rememberedLogin.status, 200);
  assert.doesNotMatch(normalLogin.headers.get("set-cookie") ?? "", /Expires=|Max-Age=/i);
  assert.match(rememberedLogin.headers.get("set-cookie") ?? "", /Max-Age=604800/i);
  assert.ok(rememberedLogin.headers.get("set-cookie")?.includes(
    `Expires=${new Date(loginTime.getTime() + REMEMBERED_RESIDENT_SESSION_TTL_MS).toUTCString()}`,
  ));
  const normal = extractCookie(normalLogin);
  const remembered = extractCookie(rememberedLogin);
  assert.equal((await session(normal)).status, 200);

  currentTime = new Date(loginTime.getTime() + RESIDENT_SESSION_TTL_MS);
  for (const cookie of [resident.cookie, normal]) {
    const expired = await session(cookie);
    assert.equal(expired.status, 401);
    assert.match(expired.headers.get("set-cookie") ?? "", /Max-Age=0/i);
  }
  assert.equal((await session(remembered)).status, 200);

  currentTime = new Date(loginTime.getTime() + REMEMBERED_RESIDENT_SESSION_TTL_MS);
  assert.equal((await session(remembered)).status, 401);
  assert.equal(await prisma.residentSession.count({ where: { residentId: resident.id } }), 0);
});

test("parcel creation starts at PENDING, records history and website notification, and reserves tracking number", async (context) => {
  const { server, baseUrl } = await startTestServer(createApp());
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl, uniqueEmail());
  residentIds.push(resident.id);
  const input = {
    trackingNumber: `TRACK-${randomBytes(5).toString("hex")}`,
    senderName: "Academic Prototype Sender",
    courierService: "Example Courier",
    category: "Documents",
    expectedDeliveryAt: "2026-11-01",
    comments: "Test parcel",
  };

  const createdResponse = await fetch(`${baseUrl}/api/parcels`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: resident.cookie },
    body: JSON.stringify(input),
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json() as { parcel: { id: string; trackingNumber: string; status: string; category: string } };
  assert.equal(created.parcel.trackingNumber, input.trackingNumber);
  assert.equal(created.parcel.status, "PENDING");
  assert.equal(created.parcel.category, input.category);

  const saved = await prisma.parcel.findUnique({
    where: { id: created.parcel.id },
    include: { statusHistory: true, notifications: true },
  });
  assert.ok(saved);
  assert.equal(saved.residentId, resident.id);
  assert.deepEqual(saved.statusHistory.map((entry) => entry.status), ["PENDING"]);
  assert.equal(saved.notifications.length, 1);
  assert.equal(saved.notifications[0].channel, "WEBSITE");

  const notificationList = await fetch(`${baseUrl}/api/notifications`, { headers: { Cookie: resident.cookie } });
  assert.equal(notificationList.status, 200);
  const notificationBody = await notificationList.json() as { notifications: Array<{ id: string; readAt: string | null }> };
  assert.equal(notificationBody.notifications.length, 1);
  assert.equal(notificationBody.notifications[0].readAt, null);
  const markRead = await fetch(`${baseUrl}/api/notifications/${notificationBody.notifications[0].id}/read`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: resident.cookie },
    body: JSON.stringify({ read: true }),
  });
  assert.equal(markRead.status, 200);

  const duplicateResponse = await fetch(`${baseUrl}/api/parcels`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: resident.cookie },
    body: JSON.stringify(input),
  });
  assert.equal(duplicateResponse.status, 409);

  const otherResident = await registerResident(baseUrl, uniqueEmail());
  residentIds.push(otherResident.id);
  const crossResidentDuplicate = await fetch(`${baseUrl}/api/parcels`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: otherResident.cookie },
    body: JSON.stringify(input),
  });
  assert.equal(crossResidentDuplicate.status, 409);

  const detailResponse = await fetch(`${baseUrl}/api/parcels/${created.parcel.id}`, { headers: { Cookie: resident.cookie } });
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json() as { parcel: { statusHistory: Array<{ status: string }> } };
  assert.deepEqual(detail.parcel.statusHistory.map((entry) => entry.status), ["PENDING"]);
});

test("Resident parcel routes enforce ownership and authentication", async (context) => {
  const { server, baseUrl } = await startTestServer(createApp());
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const owner = await registerResident(baseUrl, uniqueEmail());
  const other = await registerResident(baseUrl, uniqueEmail());
  residentIds.push(owner.id, other.id);

  const createResponse = await fetch(`${baseUrl}/api/parcels`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: owner.cookie },
    body: JSON.stringify({ trackingNumber: `OWNER-${randomBytes(5).toString("hex")}`, senderName: "Owner Parcel", courierService: "Courier" }),
  });
  assert.equal(createResponse.status, 201);
  const created = await createResponse.json() as { parcel: { id: string } };

  const otherDetail = await fetch(`${baseUrl}/api/parcels/${created.parcel.id}`, { headers: { Cookie: other.cookie } });
  assert.equal(otherDetail.status, 404);
  const otherList = await fetch(`${baseUrl}/api/parcels`, { headers: { Cookie: other.cookie } });
  assert.equal(otherList.status, 200);
  assert.deepEqual(await otherList.json(), { parcels: [] });

  for (const route of ["/api/profile", "/api/parcels", "/api/notifications", "/api/device-state"]) {
    const response = await fetch(`${baseUrl}${route}`);
    assert.equal(response.status, 401, `${route} should require a Resident session`);
  }
});

test("device-state endpoint returns the unconfigured adapter's unknown state without claiming live hardware", async (context) => {
  const { server, baseUrl } = await startTestServer(createApp());
  const residentIds: string[] = [];
  context.after(async () => { await closeTestServer(server); await cleanResidents(residentIds); });
  const resident = await registerResident(baseUrl, uniqueEmail());
  residentIds.push(resident.id);

  const response = await fetch(`${baseUrl}/api/device-state`, { headers: { Cookie: resident.cookie } });
  assert.equal(response.status, 200);
  const body = await response.json() as { deviceState: { source: string; connectionStatus: string; parcelPresent: boolean | null; doorState: string; lockState: string } };
  assert.equal(body.deviceState.source, "NOT_CONFIGURED");
  assert.equal(body.deviceState.connectionStatus, "UNKNOWN");
  assert.equal(body.deviceState.parcelPresent, null);
  assert.equal(body.deviceState.doorState, "UNKNOWN");
  assert.equal(body.deviceState.lockState, "UNKNOWN");
});
