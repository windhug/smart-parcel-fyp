import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import test from "node:test";
import QRCode from "qrcode";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import type { DeviceCommand, DeviceCommandResult } from "../device/DeviceAdapter.js";
import { MockDeviceAdapter } from "../device/MockDeviceAdapter.js";
import { createApp } from "../app.js";
import { prisma } from "../lib/prisma.js";

const emptyLockedState = {
  source: "MOCK" as const,
  connectionStatus: "CONNECTED" as const,
  parcelPresent: false,
  doorState: "CLOSED" as const,
  lockState: "LOCKED" as const,
  buzzerState: "OFF" as const,
};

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
  return `courier-qr-${randomBytes(6).toString("hex")}@example.test`;
}

function createTestAppWithPolicy(
  nodeEnvironment: string | undefined,
  enableFlag: string | undefined,
  options: Parameters<typeof createApp>[0],
) {
  const previousNodeEnvironment = process.env.NODE_ENV;
  const previousMockDeviceFlag = process.env.ENABLE_MOCK_DEVICE_EVENTS;
  if (nodeEnvironment === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = nodeEnvironment;
  if (enableFlag === undefined) delete process.env.ENABLE_MOCK_DEVICE_EVENTS;
  else process.env.ENABLE_MOCK_DEVICE_EVENTS = enableFlag;
  try {
    return createApp(options);
  } finally {
    if (previousNodeEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnvironment;
    if (previousMockDeviceFlag === undefined) delete process.env.ENABLE_MOCK_DEVICE_EVENTS;
    else process.env.ENABLE_MOCK_DEVICE_EVENTS = previousMockDeviceFlag;
  }
}

function extractCookie(response: Response): string {
  const cookie = response.headers.get("set-cookie");
  assert.ok(cookie);
  return cookie.split(";", 1)[0];
}

type ResidentFixture = { id: string; cookie: string };

async function registerResident(baseUrl: string, email = uniqueEmail()): Promise<ResidentFixture> {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName: "QR Test Resident", email, password: "qr-test-password" }),
  });
  assert.equal(response.status, 201);
  const body = (await response.json()) as { resident: { id: string } };
  return { id: body.resident.id, cookie: extractCookie(response) };
}

async function createParcel(
  baseUrl: string,
  resident: ResidentFixture,
  trackingNumber?: string,
): Promise<{ id: string; trackingNumber: string }> {
  const tracking = trackingNumber ?? `QR-${randomBytes(6).toString("hex").toUpperCase()}`;
  const response = await fetch(`${baseUrl}/api/parcels`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: resident.cookie },
    body: JSON.stringify({
      trackingNumber: tracking,
      senderName: "Camera Test Sender",
      courierService: "ESP32-CAM Service",
    }),
  });
  assert.equal(response.status, 201);
  const body = (await response.json()) as { parcel: { id: string; trackingNumber: string } };
  return body.parcel;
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

function harness(options: {
  initialState?: Partial<Awaited<ReturnType<MockDeviceAdapter["readState"]>>>;
} = {}) {
  let currentTime = new Date("2026-11-09T10:00:00.000Z");
  const now = () => new Date(currentTime);
  const device = new MockDeviceAdapter({ now });
  device.setState({ ...emptyLockedState, ...options.initialState });
  const app = createTestAppWithPolicy("test", "true", {
    deviceAdapter: device,
    now,
    accessSessionTtlMs: 10_000,
    doorOpenTimeoutMs: 1_000,
    deviceStateFreshnessMs: 120_000,
  });
  return {
    app,
    device,
    now,
    async start() {
      return startTestServer(app);
    },
  };
}

async function makeQrPngBuffer(payload: string): Promise<Buffer> {
  return QRCode.toBuffer(payload, { errorCorrectionLevel: "M", width: 250 });
}

async function makeQrJpegBuffer(payload: string, quality = 85): Promise<Buffer> {
  const pngBuffer = await makeQrPngBuffer(payload);
  const png = PNG.sync.read(pngBuffer);
  const jpegImage = jpeg.encode({ data: png.data, width: png.width, height: png.height }, quality);
  return jpegImage.data;
}

function makeBlankPngBuffer(): Buffer {
  const blank = new PNG({ width: 100, height: 100 });
  blank.data.fill(255);
  return PNG.sync.write(blank);
}

test("POST /api/courier/verify-qr accepts ESP32-CAM raw JPEG binary buffer and authorizes delivery", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();
  const resident = await registerResident(baseUrl);
  const parcel = await createParcel(baseUrl, resident);

  try {
    const jpegBuffer = await makeQrJpegBuffer(parcel.trackingNumber);

    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(jpegBuffer),
    });

    assert.equal(response.status, 201);
    const body = (await response.json()) as {
      delivery: { trackingNumber: string };
      session: { id: string; status: string; type: string; accessToken: string };
      box: { state: string };
      qr?: { decoded: boolean; format?: string };
    };

    assert.equal(body.delivery.trackingNumber, parcel.trackingNumber);
    assert.equal(body.session.status, "ACTIVE");
    assert.equal(body.session.type, "DELIVERY");
    assert.ok(typeof body.session.accessToken === "string" && body.session.accessToken.length > 20);
    assert.equal(body.box.state, "UNLOCKED");
    assert.equal(body.qr?.decoded, true);
    assert.equal(body.qr?.format, "JPEG");

    // Check device state
    const deviceState = await h.device.readState();
    assert.equal(deviceState.lockState, "UNLOCKED");

    // Check database parcel status
    const updatedParcel = await prisma.parcel.findUnique({ where: { id: parcel.id } });
    assert.equal(updatedParcel?.status, "VERIFIED");

    // Check audit logs
    const auditLogs = await prisma.auditLog.findMany({
      where: { parcelId: parcel.id },
      orderBy: { createdAt: "desc" },
    });
    const verifySuccess = auditLogs.find((log) => log.eventType === "DELIVERY_VERIFICATION_SUCCEEDED");
    assert.ok(verifySuccess);
    assert.ok(verifySuccess.details?.includes("QR_IMAGE"));
  } finally {
    await cleanResidents([resident.id]);
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr accepts raw PNG buffer and JSON structured QR payload", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();
  const resident = await registerResident(baseUrl);
  const parcel = await createParcel(baseUrl, resident);

  try {
    const jsonPayload = JSON.stringify({ trackingNumber: parcel.trackingNumber, courier: "DHL" });
    const pngBuffer = await makeQrPngBuffer(jsonPayload);

    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: new Uint8Array(pngBuffer),
    });

    assert.equal(response.status, 201);
    const body = (await response.json()) as {
      delivery: { trackingNumber: string };
      session: { id: string; status: string };
      qr?: { decoded: boolean; format?: string };
    };

    assert.equal(body.delivery.trackingNumber, parcel.trackingNumber);
    assert.equal(body.session.status, "ACTIVE");
    assert.equal(body.qr?.decoded, true);
    assert.equal(body.qr?.format, "PNG");
  } finally {
    await cleanResidents([resident.id]);
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr accepts multipart/form-data upload", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();
  const resident = await registerResident(baseUrl);
  const parcel = await createParcel(baseUrl, resident);

  try {
    const jpegBuffer = await makeQrJpegBuffer(parcel.trackingNumber);
    const formData = new FormData();
    formData.append("image", new Blob([new Uint8Array(jpegBuffer)], { type: "image/jpeg" }), "esp32cam.jpg");

    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      body: formData,
    });

    assert.equal(response.status, 201);
    const body = (await response.json()) as {
      delivery: { trackingNumber: string };
      session: { id: string; status: string };
    };
    assert.equal(body.delivery.trackingNumber, parcel.trackingNumber);
    assert.equal(body.session.status, "ACTIVE");
  } finally {
    await cleanResidents([resident.id]);
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr accepts base64 image in JSON body", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();
  const resident = await registerResident(baseUrl);
  const parcel = await createParcel(baseUrl, resident);

  try {
    const pngBuffer = await makeQrPngBuffer(parcel.trackingNumber);
    const base64Data = `data:image/png;base64,${pngBuffer.toString("base64")}`;

    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: base64Data }),
    });

    assert.equal(response.status, 201);
    const body = (await response.json()) as {
      delivery: { trackingNumber: string };
      session: { status: string };
    };
    assert.equal(body.delivery.trackingNumber, parcel.trackingNumber);
    assert.equal(body.session.status, "ACTIVE");
  } finally {
    await cleanResidents([resident.id]);
    await closeTestServer(server);
  }
});

test("Existing POST /api/courier/verify accepts base64 image and preserves plain trackingNumber JSON", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();
  const resident = await registerResident(baseUrl);
  const parcel1 = await createParcel(baseUrl, resident);
  const parcel2 = await createParcel(baseUrl, resident);

  try {
    // 1. Plain trackingNumber contract
    const res1 = await fetch(`${baseUrl}/api/courier/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackingNumber: parcel1.trackingNumber }),
    });
    assert.equal(res1.status, 201);
    const body1 = (await res1.json()) as { delivery: { trackingNumber: string } };
    assert.equal(body1.delivery.trackingNumber, parcel1.trackingNumber);

    // Cancel / expire session 1 so session 2 can proceed
    await prisma.accessSession.updateMany({
      where: { parcelId: parcel1.id },
      data: { status: "COMPLETED" },
    });
    // Relock box
    h.device.setState(emptyLockedState);

    // 2. Base64 image payload on /verify
    const jpegBuffer = await makeQrJpegBuffer(parcel2.trackingNumber);
    const res2 = await fetch(`${baseUrl}/api/courier/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: jpegBuffer.toString("base64") }),
    });
    assert.equal(res2.status, 201);
    const body2 = (await res2.json()) as { delivery: { trackingNumber: string } };
    assert.equal(body2.delivery.trackingNumber, parcel2.trackingNumber);
  } finally {
    await cleanResidents([resident.id]);
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr rejects empty payload with 400 BAD_REQUEST", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();

  try {
    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(0),
    });

    assert.equal(response.status, 400);
    const body = (await response.json()) as { error: { code: string; message: string } };
    assert.equal(body.error.code, "BAD_REQUEST");

    const audit = await prisma.auditLog.findFirst({
      where: { eventType: "DELIVERY_VERIFICATION_REJECTED" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(audit?.details?.includes("NO_IMAGE_PROVIDED"));
  } finally {
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr rejects corrupt image with 400 BAD_REQUEST", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();

  try {
    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(Buffer.from("NOT_A_REAL_JPEG_IMAGE_CONTENT")),
    });

    assert.equal(response.status, 400);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "BAD_REQUEST");

    const audit = await prisma.auditLog.findFirst({
      where: { eventType: "DELIVERY_VERIFICATION_REJECTED" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(audit?.details?.includes("INVALID_IMAGE_FORMAT"));
  } finally {
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr returns 422 QR_NOT_DETECTED for blank image", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();

  try {
    const blankPng = makeBlankPngBuffer();
    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: new Uint8Array(blankPng),
    });

    assert.equal(response.status, 422);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "QR_NOT_DETECTED");

    const audit = await prisma.auditLog.findFirst({
      where: { eventType: "DELIVERY_VERIFICATION_REJECTED" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(audit?.details?.includes("QR_NOT_DETECTED"));
  } finally {
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr returns 404 when decoded tracking number does not exist", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();

  try {
    const jpegBuffer = await makeQrJpegBuffer("NON-EXISTENT-PARCEL-12345");
    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(jpegBuffer),
    });

    assert.equal(response.status, 404);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "PARCEL_NOT_FOUND");
  } finally {
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr returns 409 when parcel is ineligible (e.g. COLLECTED)", async () => {
  const h = harness();
  const { server, baseUrl } = await h.start();
  const resident = await registerResident(baseUrl);
  const parcel = await createParcel(baseUrl, resident);

  try {
    await prisma.parcel.update({
      where: { id: parcel.id },
      data: { status: "COLLECTED" },
    });

    const jpegBuffer = await makeQrJpegBuffer(parcel.trackingNumber);
    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(jpegBuffer),
    });

    assert.equal(response.status, 409);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "PARCEL_NOT_ELIGIBLE");
  } finally {
    await cleanResidents([resident.id]);
    await closeTestServer(server);
  }
});

test("POST /api/courier/verify-qr returns 409 when box is already occupied", async () => {
  const h = harness({
    initialState: {
      ...emptyLockedState,
      parcelPresent: true, // Occupied!
    },
  });
  const { server, baseUrl } = await h.start();
  const resident = await registerResident(baseUrl);
  const parcel = await createParcel(baseUrl, resident);

  try {
    const jpegBuffer = await makeQrJpegBuffer(parcel.trackingNumber);
    const response = await fetch(`${baseUrl}/api/courier/verify-qr`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: new Uint8Array(jpegBuffer),
    });

    assert.equal(response.status, 409);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "BOX_OCCUPIED");
  } finally {
    await cleanResidents([resident.id]);
    await closeTestServer(server);
  }
});
