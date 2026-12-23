// Run from the UI directory after a production build with Playwright available.
// All requests are intercepted. The test never uses a live device or database.
const fs = require("fs"),
  assert = require("node:assert/strict")
const pw = require("playwright")
;(async () => {
  const browser = await pw.chromium.launch({
    channel: process.env.PG_BROWSER_CHANNEL || undefined,
    headless: true,
  })
  try {
    for (const widthPx of [320, 390, 1280]) {
      console.log("Viewport", widthPx)
      const page = await browser.newPage({
        viewport: { width: widthPx, height: 844 },
        serviceWorkers: "block",
      })
      page.setDefaultTimeout(9000)
      const now = new Date().toISOString()
      const resident = {
        id: "r1",
        email: "resident@example.test",
        fullName: "Test Resident",
        createdAt: now,
      }
      const parcel = {
        id: "p1",
        trackingNumber: "UAT-3489",
        senderName: "Alex",
        courierService: "J&T",
        createdAt: now,
        updatedAt: now,
        status: "READY_FOR_COLLECTION",
        statusHistory: [],
        collectionSession: {
          id: "s",
          status: "COMPLETED",
          awaitingConfirmation: true,
          doorOpenedAt: now,
          doorClosedAt: now,
          parcelRemovedAt: now,
          lockSucceededAt: now,
        },
      }
      const d = {
        source: "DEVICE",
        connectionStatus: "CONNECTED",
        doorLockCurrent: true,
        unlockReady: true,
        doorState: "CLOSED",
        lockState: "LOCKED",
        buzzerState: "OFF",
        parcelPresent: false,
        observedAt: now,
        receivedAt: now,
        freshness: "CURRENT",
        doorGuide: {
          door: "CLOSED",
          alarm: "OFF",
          checkedAt: now,
          alarmDelayMs: 10000,
        },
      }
      const id = "a".repeat(32)
      let mode = "waiting",
        session = true,
        failedRead = false,
        confirms = 0,
        attempts = [],
        writes = [],
        errors = []
      page.on("pageerror", (e) => errors.push(e.message))
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          p = url.pathname
        const send = (json, status = 200) => route.fulfill({ json, status })
        if (url.host !== "localhost:59021") return route.abort()
        if (!p.startsWith("/api/")) {
          if (p === "/" || p === "/courier")
            return route.fulfill({
              path: "dist/index.html",
              contentType: "text/html",
            })
          if (p.startsWith("/assets/") && fs.existsSync("dist" + p))
            return route.fulfill({ path: "dist" + p })
          return route.abort()
        }
        if (req.method() !== "GET") writes.push(p)
        if (p === "/api/courier/device-mode") return send({ mode: d.source })
        if (p === "/api/courier/verify-qr" && d.source === "MOCK") {
          return send({
            delivery: { trackingNumber: parcel.trackingNumber },
            session: { id, expiresAt: new Date(Date.now() + 60000).toISOString() },
            box: { source: "MOCK", state: "UNLOCKED" },
          })
        }
        if (p === "/api/courier/delivery-qr") {
          attempts.push(req.postDataJSON().requestId)
          if (attempts.length === 1) return route.abort()
          return send(
            {
              id,
              expiresAt: new Date(Date.now() + 120000).toISOString(),
              image:
                "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
            },
            201,
          )
        }
        if (p === "/api/courier/delivery-qr/" + id) {
          if (mode === "offline") return route.abort()
          if (mode === "delay") {
            await new Promise((resolve) => setTimeout(resolve, 1600))
            return route.abort()
          }
          if (mode === "waiting")
            return send({ state: "WAITING", cameraReady: true })
          return send({
            state: "ACCEPTED",
            cameraReady: true,
            stage: mode,
            doorGuide: d.doorGuide,
            openingRemainingMs: 800,
          })
        }
        if (!session)
          return send(
            { error: { code: "SESSION_EXPIRED", message: "expired" } },
            401,
          )
        if (p === "/api/auth/session") return send({ resident })
        if (p === "/api/parcels") return send({ parcels: [parcel] })
        if (p === "/api/parcels/p1")
          return failedRead ? route.abort() : send({ parcel })
        if (p === "/api/box-owner") return send({ enabled: false })
        if (p === "/api/device-state")
          return send({
            deviceState: d,
            boxAvailability: {
              available: false,
              state: "UNAVAILABLE",
              reason: "Check pickup.",
            },
            mockControlsEnabled: false,
          })
        if (p === "/api/notifications") return send({ notifications: [] })
        if (p === "/api/parcels/p1/collection/confirm") {
          confirms++
          failedRead = confirms === 1
          parcel.status = "COLLECTED"
          if (confirms === 2) return route.abort()
          return send({ parcelStatus: "COLLECTED", completedAt: now })
        }
        return send({}, 404)
      })
      const find = (t) => page.getByText(t, { exact: false }).first().waitFor()
      const click = (name) =>
        page.getByRole("button", { name, exact: true }).first().click()
      const width = async () =>
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
          true,
        )
      try {
        await page.goto("http://localhost:59021/")
        await page
          .getByRole("button", { name: "Review pickup" })
          .first()
          .waitFor()
        await width()
        await click("Review pickup")
        await click("Confirm collection")
        await width()
        await click("Cancel")
        assert.equal(confirms, 0)
        await click("Confirm collection")
        await click("Yes, confirm collection")
        await find("Parcel marked as picked up")
        await find("Some information may be out of date")
        assert.equal(confirms, 1)
        assert.equal(
          await page
            .getByRole("button", { name: "Confirm collection" })
            .count(),
          0,
        )
        await width()
        console.log(
          "PASS: missing follow-up read after pickup, cancel and single write",
        )

        // Second case: the write reached the server but its receipt never arrived.
        failedRead = false
        parcel.status = "READY_FOR_COLLECTION"
        await page.reload()
        await click("Review pickup")
        await click("Confirm collection")
        await click("Yes, confirm collection")
        await find("Pickup confirmed. The parcel is marked as collected.")
        assert.equal(await page.getByText(/may have gone through/).count(), 0)
        assert.equal(confirms, 2)
        console.log(
          "PASS: lost pickup receipt reconciled without repeating confirmation",
        )

        session = false
        await page.evaluate(() => window.dispatchEvent(new Event("focus")))
        await find("Your sign-in expired")
        assert(!(await page.locator("body").innerText()).includes("UAT-3489"))
        console.log("PASS: expired account data removed")
        await page.goto("http://localhost:59021/courier")
        await page.locator('input[name="trackingNumber"]').fill("UAT-3489")
        const chooseCard = page.getByRole("button", { name: "Choose practice QR card" })
        assert.equal(await chooseCard.count(), 0)
        await click("Show delivery QR")
        await find("We didn’t receive")
        await click("Show delivery QR")
        await find("The camera is ready")
        assert(attempts[0] && attempts[0] === attempts[1])
        await width()
        mode = "OPEN"
        await find("Open the box now")
        mode = "delay"
        await find("Checking that the box has locked")
        assert.equal(await page.getByText("Open the box now").count(), 0)
        mode = "offline"
        await find("Checking the connection")
        await width()
        assert.equal(await page.getByText("Open the box now").count(), 0)
        mode = "CHECKING"
        await click("Check again")
        await find("Checking the box")
        await page.reload()
        await find("Checking the box")
        mode = "COMPLETE"
        await find("Delivery complete")
        await width()
        await click("Start another delivery")
        assert.equal(
          await page.locator('input[name="trackingNumber"]').inputValue(),
          "",
        )
        assert.equal(attempts.length, 2)
        assert.equal(writes.length, 4)
        assert.deepEqual(errors, [])
        console.log(
          "PASS: retry key, stale instructions hidden, reconnect, refresh, completion, no extra writes",
          writes,
        )
        d.source = "MOCK"
        await page.reload()
        await chooseCard.waitFor()
        await width()
        assert.equal(await page.locator('input[type="file"]:visible').count(), 0)
        assert((await chooseCard.boundingBox()).height >= 44)
        const [picker] = await Promise.all([
          page.waitForEvent("filechooser"),
          chooseCard.click(),
        ])
        await picker.setFiles({
          name: "practice.png",
          mimeType: "image/png",
          buffer: Buffer.from("89504e470d0a1a0a", "hex"),
        })
        await find("Open the practice door")
        assert.deepEqual(writes.slice(4), ["/api/courier/verify-qr"])
        assert.deepEqual(errors, [])
        console.log("PASS: practice-only file picker submits once")
      } catch (e) {
        console.error(
          e,
          errors,
          (await page.locator("body").innerText()).slice(0, 730),
        )
        process.exitCode = 1
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
