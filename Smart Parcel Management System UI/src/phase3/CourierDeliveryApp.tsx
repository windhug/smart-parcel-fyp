import { useState, type FormEvent } from "react"
import type { DeviceState } from "../phase2/api"
import {
  Alert,
  Brand,
  Button,
  Field,
  StatusBadge,
  formatDate,
} from "../ui/common"
import { courierApi, Phase3ApiError, type CourierSession } from "./api"
import useSessionExpired from "../ui/useSessionExpired"

type Step = "verify" | "door" | "presence" | "close" | "complete"

export default function CourierDeliveryApp() {
  const [trackingNumber, setTrackingNumber] = useState("")
  const [session, setSession] = useState<CourierSession | null>(null)
  const [source, setSource] = useState<DeviceState["source"]>("NOT_CONFIGURED")
  const [step, setStep] = useState<Step>("verify")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [errorCode, setErrorCode] = useState("")
  const [sessionEnded, setSessionEnded] = useState(false)
  const [sessionInactive, setSessionInactive] = useState(false)
  const expired = useSessionExpired(step === "complete" ? undefined : session?.expiresAt)
  const accessExpired = expired || sessionInactive
  const responseUnconfirmed = ["BACKEND_UNAVAILABLE", "INVALID_RESPONSE", "INTERNAL_ERROR"].includes(errorCode)

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError("")
    setErrorCode("")
    setSessionEnded(false)
    setSessionInactive(false)
    try {
      const result = await courierApi.verify(trackingNumber.trim())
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
        if (result.completed && result.parcelStatus === "READY_FOR_COLLECTION")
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
      detail: "Close the door manually. The system then requests relocking.",
      event: "DOOR_CLOSED" as const,
      button: "Simulate manual door closing",
    },
  }
  const action =
    step === "door" || step === "presence" || step === "close"
      ? actions[step]
      : null

  return (
    <main className="courier-page">
      <div className="courier-wrap">
        <header className="courier-header">
          <Brand caption="Temporary delivery" />
          {step === "verify" && (
            <a href="/" className="text-link">
              Resident sign in
            </a>
          )}
        </header>
        <div className="courier-progress" aria-label="Delivery progress">
          {stages.map((label, index) => (
            <div
              key={label}
              className={`courier-stage ${
                index < stage ? "is-done" : index === stage ? "is-active" : ""
              }`}
              aria-current={index === stage ? "step" : undefined}
            >
              <span>0{index + 1}</span>
              {label}
            </div>
          ))}
        </div>
        <section className="panel courier-card">
          <h1>
            {step === "complete" ? "Delivery complete" : "Courier delivery"}
          </h1>
          {step === "verify" ? (
            <>
              <p className="mt-2 text-[13px] text-muted">
                Enter the parcel identifier to request temporary delivery
                access.
              </p>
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
              <div className="session-details">
                <p className="text-muted">Parcel identifier</p>
                <p className="mono font-semibold">{trackingNumber}</p>
                {step !== "complete" && (
                  <p className="text-muted">
                    Access expires{" "}
                    {formatDate(session?.expiresAt ?? null, true)}
                  </p>
                )}
              </div>
              {step === "complete" ? (
                <>
                  <Alert kind="success" title="Deposit confirmed">
                    Parcel presence, door closure and relock were confirmed.
                  </Alert>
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
                  ) : (
                    <Alert title="Access granted">
                      Unlock acknowledged for this delivery.
                    </Alert>
                  )}
                  {sessionEnded || (accessExpired && step === "door") ? (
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
                      <h2>Close the box door</h2>
                      <p className="mt-2 text-[13px] text-muted">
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
                      <div
                        className="collection-steps"
                        aria-label="Deposit steps"
                      >
                        {["Open door", "Deposit parcel", "Close door"].map(
                          (label, index) => (
                            <div
                              key={label}
                              className={`collection-step ${
                                index < deliveryStep
                                  ? "is-done"
                                  : index === deliveryStep
                                    ? "is-active"
                                    : ""
                              }`}
                            >
                              <span>
                                0{index + 1}
                                {index < deliveryStep ? " · Recorded" : ""}
                              </span>
                              {label}
                            </div>
                          ),
                        )}
                      </div>
                      {action && (
                        <div className="courier-action">
                          <h2>{action.title}</h2>
                          <p className="mt-2 text-[13px] text-muted">
                            {action.detail}
                          </p>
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
            </>
          )}
        </section>
        <p className="courier-footer">
          No Courier account is required. Prototype identifiers match parcel
          records; they do not establish Courier identity. QR scanner
          integration is pending.
        </p>
      </div>
    </main>
  )
}
