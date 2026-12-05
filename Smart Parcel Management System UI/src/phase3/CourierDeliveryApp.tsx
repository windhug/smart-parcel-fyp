import { useEffect, useRef, useState, type FormEvent } from "react"
import type { DeviceState } from "../phase2/api"
import {
  Alert,
  Brand,
  Button,
  Field,
  StatusBadge,
  formatDate,
} from "../ui/common"
import { courierApi, Phase3ApiError, type CourierSession, type LiveDeliveryStage } from "./api"
import useSessionExpired from "../ui/useSessionExpired"

type Step = "verify" | "door" | "presence" | "close" | "complete"

const liveInstructions = {
  SCAN: ["Scan the parcel QR", "Keep the whole QR code in front of the box camera."],
  REJECTED: ["Delivery access was not granted", "Check the parcel label and ask the Resident to confirm registration and box availability."],
  OPEN: ["Open the box now", "The box granted access. Open the door during the five-second unlock pulse."],
  DEPOSIT: ["Place the parcel inside", "Place it beneath the sensor, then close the door by hand."],
  CHECKING: ["Checking the deposit", "Keep the door closed while the box checks for the parcel."],
  COMPLETE: ["Delivery complete", "The parcel is ready for the Resident to collect."],
  INCOMPLETE: ["Delivery was not confirmed", "Close the door if it is open and contact the Resident before trying again."],
  UNAVAILABLE: ["Waiting for the box status", "If the door is open, close it by hand. Check the box connection before continuing."],
} satisfies Record<LiveDeliveryStage | "UNAVAILABLE", [string, string]>

function CourierHeader({ showSignIn }: { showSignIn: boolean }) {
  return (
    <header className="brand-masthead courier-header">
      <div className="courier-header-inner">
        <Brand caption="Courier delivery" />
        {showSignIn && <a href="/" className="text-link">Resident sign in</a>}
      </div>
    </header>
  )
}

function LiveCourierInstructions() {
  const [stage, setStage] = useState<LiveDeliveryStage | "UNAVAILABLE">("UNAVAILABLE")
  useEffect(() => {
    const controller = new AbortController()
    let next: number | undefined
    async function poll() {
      try {
        const status = await courierApi.liveDisplay(controller.signal)
        if (!controller.signal.aborted) setStage(status.stage)
      } catch {
        if (!controller.signal.aborted) setStage("UNAVAILABLE")
      } finally {
        if (!controller.signal.aborted) next = window.setTimeout(poll, 500)
      }
    }
    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(next)
    }
  }, [])
  const [title, instruction] = liveInstructions[stage]

  return (
    <>
      <div role="status" aria-atomic="true">
        <h1>{title}</h1>
        <p className="courier-instruction">{instruction}</p>
      </div>
      {stage === "SCAN" && (
        <p className="courier-scan-tip">
          <strong>Label reflecting sunlight?</strong> Shade it or tilt it slightly. Keep the code visible.
        </p>
      )}
    </>
  )
}

export default function CourierDeliveryApp() {
  const [deviceMode, setDeviceMode] = useState<DeviceState["source"] | null>(null)
  const rehearsal = deviceMode === "MOCK" && new URLSearchParams(window.location.search).get("rehearsal") === "1"
  const [trackingNumber, setTrackingNumber] = useState("")
  const [session, setSession] = useState<CourierSession | null>(null)
  const [source, setSource] = useState<DeviceState["source"]>("NOT_CONFIGURED")
  const [step, setStep] = useState<Step>("verify")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [errorCode, setErrorCode] = useState("")
  const [sessionEnded, setSessionEnded] = useState(false)
  const [sessionInactive, setSessionInactive] = useState(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const expired = useSessionExpired(step === "complete" ? undefined : session?.expiresAt)
  const accessExpired = expired || sessionInactive
  const responseUnconfirmed = ["BACKEND_UNAVAILABLE", "INVALID_RESPONSE", "INTERNAL_ERROR"].includes(errorCode)
  useEffect(() => {
    if (step !== "verify") titleRef.current?.focus()
  }, [step, accessExpired, sessionEnded])

  useEffect(() => {
    let active = true
    void courierApi.deviceMode().then(({ mode }) => {
      if (active) setDeviceMode(mode)
    }).catch(() => {
      if (active) setDeviceMode("NOT_CONFIGURED")
    })
    return () => { active = false }
  }, [])

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await submitVerification(() => courierApi.verify(trackingNumber.trim()))
  }

  async function submitVerification(run: () => ReturnType<typeof courierApi.verify>) {
    if (busy) return
    setBusy(true)
    setError("")
    setErrorCode("")
    setSessionEnded(false)
    setSessionInactive(false)
    try {
      const result = await run()
      setSession(result.session)
      setTrackingNumber(result.delivery.trackingNumber)
      setSource(result.box.source)
      setStep("door")
    } catch (requestError) {
      setErrorCode(
        requestError instanceof Phase3ApiError ? requestError.code : "",
      )
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not verify this parcel identifier.",
      )
    } finally {
      setBusy(false)
    }
  }

  async function sendEvent(
    event: "DOOR_OPEN" | "PARCEL_PRESENT" | "DOOR_CLOSED",
  ) {
    if (!session || busy) return
    if (accessExpired && event !== "DOOR_CLOSED") return
    setBusy(true)
    setError("")
    setErrorCode("")
    try {
      const result = await courierApi.event(session.accessToken, event)
      if (event === "DOOR_OPEN") setStep("presence")
      if (event === "PARCEL_PRESENT") setStep("close")
      if (event === "DOOR_CLOSED") {
        if (result.completed === true && result.parcelStatus === "READY_FOR_COLLECTION")
          setStep("complete")
        else setError("Delivery completion was not confirmed.")
      }
    } catch (requestError) {
      setErrorCode(
        requestError instanceof Phase3ApiError ? requestError.code : "",
      )
      if (requestError instanceof Phase3ApiError && requestError.status === 410)
        setSessionInactive(true)
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The delivery step could not be completed.",
      )
      if (
        requestError instanceof Phase3ApiError &&
        event === "DOOR_CLOSED" &&
        (requestError.status === 410 ||
          requestError.code === "DEPOSIT_NOT_CONFIRMED" ||
          requestError.code === "RELOCK_FAILED")
      )
        setSessionEnded(true)
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setSession(null)
    setStep("verify")
    setTrackingNumber("")
    setError("")
    setErrorCode("")
    setSessionEnded(false)
    setSessionInactive(false)
  }
  const stage = step === "verify" ? (busy ? 1 : 0) : step === "complete" ? 3 : 2
  const deliveryStep =
    step === "door" ? 0 : step === "presence" ? 1 : step === "close" ? 2 : 3
  const stages = ["Identifier", "Verify", "Delivery", "Complete"]
  const actions = {
    door: {
      title: "Open the box door",
      detail: "Access has been granted for this parcel.",
      event: "DOOR_OPEN" as const,
      button: "Simulate manual door opening",
    },
    presence: {
      title: "Deposit the parcel",
      detail: "Place the parcel inside the box. Presence must be confirmed.",
      event: "PARCEL_PRESENT" as const,
      button: "Simulate parcel presence",
    },
    close: {
      title: "Close the box door",
      detail: "Close it by hand. Wait for delivery confirmation.",
      event: "DOOR_CLOSED" as const,
      button: "Simulate manual door closing",
    },
  }
  const action =
    step === "door" || step === "presence" || step === "close"
      ? actions[step]
      : null
  const returnToVerification = sessionEnded || (accessExpired && step === "door")
  const confirmingDelivery = busy && step === "close" && !accessExpired
  const title =
    step === "complete" ? "Delivery complete"
      : step === "verify" ? "Courier delivery"
        : returnToVerification ? "Delivery not completed"
          : accessExpired ? "Close the box door"
            : action?.title

  if (deviceMode === null || deviceMode === "DEVICE") return (
    <main className="courier-page">
      <CourierHeader showSignIn />
      <div className="courier-wrap">
        <section className="panel courier-card">
          {deviceMode === null ? (
            <h1 role="status">Loading delivery mode…</h1>
          ) : <LiveCourierInstructions />}
        </section>
      </div>
    </main>
  )

  return (
    <main className="courier-page">
      <CourierHeader showSignIn={step === "verify"} />
      <div className="courier-wrap">
        <section className="panel courier-card">
          <div className="courier-title">
            {step === "complete" && (
              <svg className="delivery-check" width="38" height="38" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="m5 12 4 4L19 6" pathLength="1" />
              </svg>
            )}
            <h1 ref={titleRef} tabIndex={-1}>{title}</h1>
          </div>
          {step === "verify" ? (
            <>
              <p className="courier-instruction">
                Enter the parcel identifier to request temporary delivery
                access.
              </p>
              {rehearsal && (
                <div className="mt-4 grid gap-2">
                  <p className="text-sm text-muted">Rehearsal only. Use <strong>Rehearsal QR</strong> in the launcher, then upload the unregistered card first and the registered card second. No physical lock will move.</p>
                  <label className="grid gap-1 text-sm font-medium">
                    Upload a practice QR card (PNG)
                    <input type="file" accept="image/png,.png" disabled={busy}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0]
                        event.currentTarget.value = ""
                        if (file) void submitVerification(() => courierApi.verifyQr(file))
                      }} />
                  </label>
                </div>
              )}
              <form className="mt-6 grid gap-5" onSubmit={verify}>
                <Field label="Parcel identifier">
                  <input
                    className="field-input mono"
                    autoFocus
                    required
                    maxLength={128}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={trackingNumber}
                    onChange={(event) => setTrackingNumber(event.target.value)}
                    placeholder="Tracking number"
                  />
                </Field>
                {error && (
                  <Alert
                    kind="error"
                    title={
                      responseUnconfirmed
                        ? "Request result not confirmed"
                        : "Access denied"
                    }
                  >
                    {error}
                  </Alert>
                )}
                <Button type="submit" disabled={busy}>
                  {busy ? "Verifying…" : "Verify and request access"}
                </Button>
              </form>
            </>
          ) : (
            <>
              {step === "complete" ? (
                <>
                  <p className="courier-instruction">Parcel presence, door closure and the relock action were confirmed.</p>
                  <div className="mt-4">
                    <StatusBadge status="READY_FOR_COLLECTION" />
                  </div>
                  <Button className="mt-6" variant="secondary" onClick={reset}>
                    Finish
                  </Button>
                </>
              ) : (
                <>
                  {error ? (
                    <Alert
                      kind="error"
                      title={
                        responseUnconfirmed
                          ? "Request result not confirmed"
                          : "Delivery not completed"
                      }
                    >
                      {error}
                    </Alert>
                  ) : accessExpired ? (
                    <Alert kind="error" title="Delivery access expired">
                      This session can no longer complete a delivery. If the
                      door is open, close it manually so the system can relock.
                    </Alert>
                  ) : step === "door" ? (
                    <Alert title="Access granted">
                      Unlock acknowledged for this delivery.
                    </Alert>
                  ) : null}
                  {returnToVerification ? (
                    <div className="mt-5">
                      <p className="text-xs text-muted mb-4">
                        A new attempt requires an available box. This attempt
                        did not complete the parcel delivery.
                      </p>
                      <Button variant="secondary" onClick={reset}>
                        Return to verification
                      </Button>
                    </div>
                  ) : accessExpired ? (
                    <div className="courier-action">
                      <p className="courier-instruction">
                        Closing the door does not confirm delivery. A new
                        attempt requires verification and an available box.
                      </p>
                      {source === "MOCK" && (
                        <div className="mt-5 border-t border-border pt-4">
                          <span className="dev-label">Development simulation</span>
                          <p className="text-xs text-muted mb-3">
                            Simulated sensor event; no physical device is connected.
                          </p>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => sendEvent("DOOR_CLOSED")}
                          >
                            {busy ? "Processing…" : "Simulate manual door closing"}
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {action && <p className="courier-instruction">{action.detail}</p>}
                      {confirmingDelivery && (
                        <p className="courier-pending" role="status">Confirming delivery…</p>
                      )}
                      <ol
                        className="collection-steps"
                        aria-label="Deposit steps"
                      >
                        {["Open door", "Deposit parcel", "Close door"].map(
                          (label, index) => (
                            <li
                              key={label}
                              className={`collection-step ${
                                index < deliveryStep
                                  ? "is-done"
                                  : index === deliveryStep
                                    ? "is-active"
                                    : ""
                              }`}
                              aria-current={index === deliveryStep ? "step" : undefined}
                            >
                              <span>
                                0{index + 1}
                                {index < deliveryStep ? " · Recorded" : ""}
                                {index === deliveryStep ? " · Current" : ""}
                              </span>
                              {label}
                            </li>
                          ),
                        )}
                      </ol>
                      {action && (
                        <div className="courier-action">
                          {source === "MOCK" && (
                            <div className="mt-5 border-t border-border pt-4">
                              <span className="dev-label">
                                Development simulation
                              </span>
                              <p className="text-xs text-muted mb-3">
                                Simulated sensor events; no physical device is
                                connected.
                              </p>
                              <Button
                                variant="secondary"
                                disabled={busy}
                                onClick={() => sendEvent(action.event)}
                              >
                                {busy ? "Processing…" : action.button}
                              </Button>
                              {error && step === "presence" && (
                                <div className="mt-3">
                                  <Button
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => sendEvent("DOOR_CLOSED")}
                                  >
                                    Simulate manual door closing
                                  </Button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
              <dl className="session-details">
                <div>
                  <dt>Parcel identifier</dt>
                  <dd className="mono font-semibold">{trackingNumber}</dd>
                </div>
                {step !== "complete" && (
                  <div>
                    <dt>Access expires</dt>
                    <dd><time dateTime={session?.expiresAt}>{formatDate(session?.expiresAt ?? null, true)}</time></dd>
                  </div>
                )}
              </dl>
            </>
          )}
        </section>
        <ol className="courier-progress" aria-label="Delivery progress">
          {stages.map((label, index) => (
            <li
              key={label}
              className={`courier-stage ${
                index < stage ? "is-done" : index === stage ? "is-active" : ""
              }`}
              aria-current={index === stage ? "step" : undefined}
            >
              <span>0{index + 1}{index < stage ? " · Done" : index === stage ? " · Current" : ""}</span>
              {label}
            </li>
          ))}
        </ol>
        <p className="courier-footer">
          No Courier account is required. The parcel identifier verifies a parcel record.
        </p>
      </div>
    </main>
  )
}
