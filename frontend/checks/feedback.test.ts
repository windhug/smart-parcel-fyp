import assert from "node:assert/strict"
import test from "node:test"
import { ApiError, requestApi } from "../src/phase2/apiRequest.ts"
import { collectionBlockers, deviceReportProblem } from "../src/ui/deviceFeedback.ts"
import type { DeviceState } from "../src/phase2/api.ts"
import { trackingNumbers } from "../../backend/src/ocr/trackingText.ts"

const current: DeviceState = {
  source: "MOCK", connectionStatus: "CONNECTED", parcelPresent: true,
  doorState: "CLOSED", lockState: "LOCKED", buzzerState: "OFF",
  observedAt: "2026-10-21T00:00:00Z", receivedAt: "2026-10-21T00:00:00Z",
  freshness: "CURRENT", errorCode: null,
}

test("tracking OCR picks out a number beside other text using the number’s own confidence", () => {
  const result = trackingNumbers({
    text: "Tracking No. 3322 Deliver today",
    confidence: 30,
    blocks: [{ paragraphs: [{ lines: [{
      text: "Tracking No. 3322 Deliver today", confidence: 32,
      words: [{ text: "Tracking", confidence: 22 }, { text: "No.", confidence: 41 },
        { text: "3322", confidence: 91 }, { text: "Deliver", confidence: 27 }],
    }] }] }],
  })
  assert.deepEqual([...result], [["3322", 91]])
})

test("tracking OCR keeps different plausible numbers separate and ignores dates", () => {
  const result = trackingNumbers({
    text: "TRACKING:SPX1234567890\nREF:3322\n2026/12/06\nSPX1234567890",
    confidence: 87,
  })
  assert.deepEqual([...result.keys()], ["SPX1234567890", "3322"])
})

test("tracking OCR ignores a false word that reaches the edge of the scan", () => {
  const line = {
    text: "10R0S 3322", confidence: 60,
    words: [
      { text: "10R0S", confidence: 42, bbox: { x0: 560, y0: 0, x1: 923, y1: 357 } },
      { text: "3322", confidence: 95, bbox: { x0: 150, y0: 80, x1: 300, y1: 170 } },
    ],
  }
  const result = trackingNumbers({
    ...line,
    blocks: [{ paragraphs: [{ lines: [line] }] }],
  }, { width: 1200, height: 357 })
  assert.deepEqual([...result], [["3322", 95]])
})

test("waiting parcel with an empty simulator gets a specific recovery explanation", () => {
  const reasons = collectionBlockers({ ...current, parcelPresent: false }, false, false)
  assert.equal(reasons.length, 1)
  assert.match(reasons[0], /waiting for collection.*simulator reports an empty box/)
  assert.match(reasons[0], /parcel record does not prove physical occupancy/)
  assert.match(reasons[0], /Development tools.*Restore occupied mock scenario/)
  assert.deepEqual(collectionBlockers(current, false, false), [])
})

test("live pickup distinguishes a pending echo from a lost connection and explains a busy lock", () => {
  const pending: DeviceState = { ...current, source: "DEVICE", doorLockCurrent: true, freshness: "UNKNOWN", parcelPresent: null }
  assert.match(deviceReportProblem(pending, false)!, /door is closed.*checking/)
  assert.match(deviceReportProblem({ ...pending, doorState: "OPEN" }, false)!, /door is open/)
  assert.match(deviceReportProblem({ ...pending, freshness: "STALE" }, false)!, /recently/)
  assert.match(collectionBlockers({ ...current, source: "DEVICE", unlockReady: false }, false, false)[0], /Wait for the lock/)
})

test("confirmation requires empty state and reports independent door and lock blockers", () => {
  const reasons = collectionBlockers({ ...current, doorState: "OPEN", lockState: "UNLOCKED" }, false, true)
  assert.equal(reasons.length, 3)
  assert.match(reasons[0], /still detects a parcel/)
  assert.match(reasons[1], /door is open/)
  assert.match(reasons[2], /box is unlocked/)
  assert.deepEqual(collectionBlockers({ ...current, parcelPresent: false }, false, true), [])
})

test("stale or failed reads never describe old absence as current parcel evidence", () => {
  const stale = { ...current, freshness: "STALE" as const, parcelPresent: false }
  const reasons = collectionBlockers(stale, false, false)
  assert.equal(reasons.length, 1)
  assert.match(reasons[0], /hasn’t sent an update recently/)
  assert.doesNotMatch(reasons[0], /simulator reports an empty box/)
  assert.match(collectionBlockers(current, true, false)[0], /couldn’t check the box/)
  assert.match(deviceReportProblem({ ...current, source: "NOT_CONFIGURED" }, false)!, /box hasn’t been set up/)
  assert.match(deviceReportProblem({ ...current, connectionStatus: "DISCONNECTED" }, false)!, /disconnected/)
})

test("lost write response states uncertainty without claiming no change occurred", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("network") })
  await assert.rejects(requestApi("/parcels/1/collection/confirm", { method: "POST" }), (e: unknown) => {
    assert.ok(e instanceof ApiError)
    assert.equal(e.code, "BACKEND_UNAVAILABLE")
    assert.match(e.message, /may have gone through/)
    assert.match(e.message, /before retrying/)
    assert.doesNotMatch(e.message, /port 3000|not running|No collection was recorded/)
    return true
  })
  await assert.rejects(requestApi("/parcels"), /information on this page may be out of date/)
})

test("a stalled status read times out, and a lost write is never replayed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  let requests = 0
  t.mock.method(globalThis, "fetch", (_path: string, init: RequestInit) => {
    requests++
    return new Promise<Response>((_, reject) => {
      init.signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true })
    })
  })
  const read = requestApi("/courier/delivery-qr/test")
  t.mock.timers.tick(3000)
  await assert.rejects(read, /out of date/)
  const write = requestApi("/box-owner/unlock", { method: "POST" })
  t.mock.timers.tick(20000)
  await assert.rejects(write, /may have gone through/)
  assert.equal(requests, 2)
})

test("the caller can still cancel a status read before its timeout", async (t) => {
  const controller = new AbortController()
  t.mock.method(globalThis, "fetch", (_path: string, init: RequestInit) =>
    new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("cancelled")))))
  const read = requestApi("/courier/delivery-qr/test", { signal: controller.signal })
  controller.abort()
  await assert.rejects(read, (e: unknown) => e instanceof ApiError && e.code === "BACKEND_UNAVAILABLE")
})

test("an empty box with an unfinished pickup points to resident confirmation", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    error: { code: "BOX_AWAITING_COLLECTION", message: "waiting" },
  }, { status: 409 }))
  await assert.rejects(requestApi("/courier/delivery-qr", { method: "POST" }), /finish pickup in Parcels/)
})

test("proxy errors and malformed success responses cannot appear as success", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("proxy unavailable", { status: 502 }))
  await assert.rejects(requestApi("/courier/verify", { method: "POST" }), /may have gone through/)
  t.mock.method(globalThis, "fetch", async () => new Response("<html>wrong service</html>", { status: 200 }))
  await assert.rejects(requestApi("/parcels"), (e: unknown) => e instanceof ApiError && e.code === "INVALID_RESPONSE")
})

test("structured server errors preserve code, hide internal details and explain uncertain writes", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "INTERNAL_ERROR", message: "private database path" } }, { status: 500 }))
  await assert.rejects(requestApi("/parcels", { method: "POST" }), (e: unknown) => {
    assert.ok(e instanceof ApiError)
    assert.equal(e.status, 500)
    assert.equal(e.code, "INTERNAL_ERROR")
    assert.doesNotMatch(e.message, /private database/)
    assert.match(e.message, /couldn’t confirm what happened/)
    return true
  })
})

test("authentication and ownership failures offer appropriate actions without exposing another Resident", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "SESSION_EXPIRED", message: "expired" } }, { status: 401 }))
  await assert.rejects(requestApi("/parcels"), /Sign in again/)
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "PARCEL_NOT_FOUND", message: "not found" } }, { status: 404 }))
  await assert.rejects(requestApi("/parcels/1"), /isn’t available in your account/)
  await assert.rejects(requestApi("/courier/verify", { method: "POST" }), /ask the resident if they’ve added the parcel/)
})

test("specific expired-close evidence survives added recovery guidance", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "ACCESS_SESSION_EXPIRED", message: "The door was safely relocked, but this expired session cannot complete collection." } }, { status: 410 }))
  await assert.rejects(requestApi("/collection-sessions/1/events", { method: "POST" }), (e: unknown) => {
    assert.ok(e instanceof ApiError)
    assert.match(e.message, /door was safely relocked/)
    assert.equal(e.code, "ACCESS_SESSION_EXPIRED")
    return true
  })
})

test("late session errors cannot sign out a newly signed-in Resident", async (t) => {
  const events = new EventTarget()
  let expired = 0
  events.addEventListener("guardian:session-ended", () => { expired++ })
  let finish!: (response: Response) => void
  const delayed = new Promise<Response>(resolve => { finish = resolve })
  const failure = () => Response.json({ error: { code: "SESSION_EXPIRED", message: "expired" } }, { status: 401 })
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/parcels") return delayed
    if (path === "/api/auth/login") return Response.json({ resident: { id: "new" } })
    return failure()
  })
  Object.defineProperty(globalThis, "window", { value: events, configurable: true })
  try {
    const old = requestApi("/parcels")
    await requestApi("/auth/login", { method: "POST" })
    finish(failure())
    await assert.rejects(old, /Sign in again/)
    assert.equal(expired, 0)
    await assert.rejects(requestApi("/notifications"), /Sign in again/)
    assert.equal(expired, 1)
  } finally {
    Reflect.deleteProperty(globalThis, "window")
  }
})
