import { useEffect, useRef, useState, type FormEvent } from "react"
import type { DeviceState } from "../phase2/api"
import {
  Alert,
  Brand,
  Button,
  Field,
  PortalSwitch,
  StatusBadge,
  formatDate,
} from "../ui/common"
import { courierApi, Phase3ApiError, type CourierSession } from "./api"
import useSessionExpired from "../ui/useSessionExpired"
import LiveCourierFlow from "./LiveCourierFlow"

type Step = "verify" | "door" | "presence" | "close" | "complete"

function CourierHeader({ showResidentLink }: { showResidentLink: boolean }) {
  return (
    <header className="brand-masthead courier-header">
      <div className="courier-header-inner">
        <Brand caption="Courier delivery" />
        {showResidentLink && <PortalSwitch href="/" className="role-switch" ariaLabel="Switch to Resident" label="Resident" pending="Opening Resident…" />}
      </div>
    </header>
  )
}

export default function CourierDeliveryApp() {
  const [deviceMode, setDeviceMode] = useState<DeviceState["source"] | null>(null)
  const [modeFailed, setModeFailed] = useState(false)
  const [modeAttempt, setModeAttempt] = useState(0)
  const cardInput = useRef<HTMLInputElement>(null)
  const [checkingCard, setCheckingCard] = useState(false)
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
      if (active) setModeFailed(true)
    })
    return () => { active = false }
  }, [modeAttempt])

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await submitVerification(() => courierApi.verify(trackingNumber.trim()))
  }

  async function submitVerification(run: () => ReturnType<typeof courierApi.verify>, fromCard = false) {
    if (busy) return
    setCheckingCard(fromCard)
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
          : "We couldn’t check this parcel. Try again.",
      )
    } finally {
      setCheckingCard(false)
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
  const stages = ["Parcel", "Check", "Delivery", "Complete"]
  const actions = {
    door: {
      title: "Open the box door",
      detail: "Access has been granted for this parcel.",
      event: "DOOR_OPEN" as const,
      button: "Open the practice door",
    },
    presence: {
      title: "Deposit the parcel",
      detail: "Place the parcel inside the box. Presence must be confirmed.",
      event: "PARCEL_PRESENT" as const,
      button: "Put the parcel inside",
    },
    close: {
      title: "Close the box door",
      detail: "Close it by hand. Wait for delivery confirmation.",
      event: "DOOR_CLOSED" as const,
      button: "Close the practice door",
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

  if (deviceMode === null || deviceMode === "DEVICE" || deviceMode === "NOT_CONFIGURED") return (
    <main className="courier-page">
      <CourierHeader showResidentLink />
      <div className="courier-wrap">
        <section className="panel courier-card">
          {deviceMode === "DEVICE" ? <LiveCourierFlow /> : modeFailed || deviceMode === "NOT_CONFIGURED" ? (
            <div className="courier-delivery-feedback">
              <Alert kind="error">Could not connect to the box. Ask the Resident to check Live Box and try again.</Alert>
              <Button variant="secondary" onClick={() => {
                setDeviceMode(null)
                setModeFailed(false)
                setModeAttempt(attempt => attempt + 1)
              }}>Retry connection</Button>
            </div>
          ) : (
            <p className="inline-progress" role="status">Checking box connection…</p>
          )}
        </section>
      </div>
    </main>
  )

  return (
    <main className="courier-page">
      <CourierHeader showResidentLink={step === "verify"} />
      <div className="courier-wrap">
        <section className="panel courier-card page-arrival" key={step}>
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
                Enter the tracking number the resident registered for practice.
              </p>
              <form className="mt-6 grid gap-5" onSubmit={verify}>
                <Field label="Tracking number">
                  <input
                    className="field-input mono"
                    disabled={busy}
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
                <Button type="submit" disabled={busy} aria-busy={busy && !checkingCard}>
                  {busy && !checkingCard ? "Checking…" : "Check tracking number"}
                </Button>
              </form>
              {deviceMode === "MOCK" && (
                <div className="mt-4 grid gap-3 text-center">
                  <div className="flex items-center gap-3 text-sm text-muted">
                    <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
                  </div>
                  <input ref={cardInput} type="file" accept="image/png,.png" hidden disabled={busy}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0]
                      event.currentTarget.value = ""
                      if (file) void submitVerification(() => courierApi.verifyQr(file), true)
                    }} />
                  <Button variant="secondary" className="practice-qr-button" disabled={busy}
                    aria-busy={checkingCard} aria-describedby="practice-card-hint" onClick={() => cardInput.current?.click()}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
                    </svg>
                    {checkingCard ? "Checking QR card…" : "Choose practice QR card"}
                  </Button>
                  <p id="practice-card-hint" className="text-sm text-muted">Select the PNG file the box owner sent you. It will be checked automatically.</p>
                </div>
              )}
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
                          <span className="dev-label">Practice delivery</span>
                          <p className="text-xs text-muted mb-3">
                            Close the practice door before trying again.
                          </p>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => sendEvent("DOOR_CLOSED")}
                          >
                            {busy ? "Processing…" : "Close the practice door"}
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
                                Practice delivery
                              </span>
                              <p className="text-xs text-muted mb-3">
                                Follow each step on screen. No real door will open.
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
                                    Close the practice door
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
          You don’t need an account to deliver a parcel.
        </p>
      </div>
    </main>
  )
}
