import assert from "node:assert/strict"
import test from "node:test"
import { ApiError, requestApi } from "../src/phase2/apiRequest.ts"
import { collectionBlockers, deviceReportProblem } from "../src/ui/deviceFeedback.ts"
import type { DeviceState } from "../src/phase2/api.ts"

const current: DeviceState = {
  source: "MOCK", connectionStatus: "CONNECTED", parcelPresent: true,
  doorState: "CLOSED", lockState: "LOCKED", buzzerState: "OFF",
  observedAt: "2026-10-21T00:00:00Z", receivedAt: "2026-10-21T00:00:00Z",
  freshness: "CURRENT", errorCode: null,
}

test("waiting parcel with an empty simulator gets a specific recovery explanation", () => {
  const reasons = collectionBlockers({ ...current, parcelPresent: false }, false, false)
  assert.equal(reasons.length, 1)
  assert.match(reasons[0], /waiting for collection.*simulator reports an empty box/)
  assert.match(reasons[0], /parcel record does not prove physical occupancy/)
  assert.match(reasons[0], /Development tools.*Restore occupied mock scenario/)
  assert.deepEqual(collectionBlockers(current, false, false), [])
})

test("confirmation requires empty state and reports independent door and lock blockers", () => {
  const reasons = collectionBlockers({ ...current, doorState: "OPEN", lockState: "UNLOCKED" }, false, true)
  assert.equal(reasons.length, 3)
  assert.match(reasons[0], /still reported inside/)
  assert.match(reasons[1], /door is reported open/)
  assert.match(reasons[2], /lock is reported unlocked/)
  assert.deepEqual(collectionBlockers({ ...current, parcelPresent: false }, false, true), [])
})

test("stale or failed reads never describe old absence as current parcel evidence", () => {
  const stale = { ...current, freshness: "STALE" as const, parcelPresent: false }
  const reasons = collectionBlockers(stale, false, false)
  assert.equal(reasons.length, 1)
  assert.match(reasons[0], /too old/)
  assert.doesNotMatch(reasons[0], /simulator reports an empty box/)
  assert.match(collectionBlockers(current, true, false)[0], /could not be loaded/)
  assert.match(deviceReportProblem({ ...current, source: "NOT_CONFIGURED" }, false)!, /No device integration/)
  assert.match(deviceReportProblem({ ...current, connectionStatus: "DISCONNECTED" }, false)!, /disconnected/)
})

test("lost write response states uncertainty without claiming no change occurred", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("network") })
  await assert.rejects(requestApi("/parcels/1/collection/confirm", { method: "POST" }), (e: unknown) => {
    assert.ok(e instanceof ApiError)
    assert.equal(e.code, "BACKEND_UNAVAILABLE")
    assert.match(e.message, /result is unknown/)
    assert.match(e.message, /before repeating/)
    assert.doesNotMatch(e.message, /port 3000|not running|No collection was recorded/)
    return true
  })
  await assert.rejects(requestApi("/parcels"), /Displayed data may be out of date/)
})

test("proxy errors and malformed success responses cannot appear as success", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("proxy unavailable", { status: 502 }))
  await assert.rejects(requestApi("/courier/verify", { method: "POST" }), /result is unknown/)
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
    assert.match(e.message, /could not be confirmed/)
    return true
  })
})

test("authentication and ownership failures offer appropriate actions without exposing another Resident", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "SESSION_EXPIRED", message: "expired" } }, { status: 401 }))
  await assert.rejects(requestApi("/parcels"), /Sign in again/)
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "PARCEL_NOT_FOUND", message: "not found" } }, { status: 404 }))
  await assert.rejects(requestApi("/parcels/1"), /unavailable to your signed-in account/)
  await assert.rejects(requestApi("/courier/verify", { method: "POST" }), /ask the Resident to confirm registration/)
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
