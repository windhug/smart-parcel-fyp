import { useEffect, useRef, useState, type FormEvent } from "react"
import { Alert, Button } from "../ui/common"
import { Phase3ApiError, courierApi, type DeliveryQr, type DeliveryQrProgress } from "./api"
import TrackingNumberField from "../ui/TrackingNumberField"
import { CloseLidGuide, OpeningCountdown } from "../ui/DoorGuidance"

const deliveryInstructions = {
  OPEN: ["Open the box now", "Pull the front door open while the lock is released."],
  DEPOSIT: ["Place the parcel inside", "Put it underneath the sensor, then close the door."],
  CHECKING: ["Checking the box", "Keep the door closed while the box checks for the parcel."],
  RELOCKING: ["Checking that the box has locked", "The opening time has ended. Wait for the box to check the door and lock."],
  OPEN_TIMEOUT: ["Opening time expired", "The door didn’t open in time. Get a new QR, then open the front door as soon as the box unlocks."],
  COMPLETE: ["Delivery complete", "The resident can now collect the parcel."],
  INCOMPLETE: ["Delivery still unconfirmed", "Close the door if it’s open and ask the resident to check the box."],
}

// Only remember a consumed ticket for progress checks in this tab. No
// tracking number, QR image or unlock request is restored after reload.
const progressKey = "guardian.accepted-delivery"

function resumeProgress(): DeliveryQr | null {
  try {
    const id = sessionStorage.getItem(progressKey)
    if (id && /^[a-zA-Z0-9_-]{32}$/.test(id)) return { id, image: "", expiresAt: "" }
  } catch { /* Private browsing can disable storage. */ }
  return null
}

export default function LiveCourierFlow() {
  const [trackingNumber, setTrackingNumber] = useState("")
  const [ticket, setTicket] = useState<DeliveryQr | null>(resumeProgress)
  const [progress, setProgress] = useState<DeliveryQrProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [connectionError, setConnectionError] = useState(false)
  const [clock, setClock] = useState(Date.now)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const attempt = useRef<{ number: string; id: string } | null>(null)
  const submitting = useRef(false)
  const [pollVersion, setPollVersion] = useState(0)
  const [openedAt, setOpenedAt] = useState<number>()
  const [deadline, setDeadline] = useState(0)
  const current = useRef<{ id: string; state: DeliveryQrProgress["state"] } | null>(null)
  current.current = ticket?.image ? { id: ticket.id, state: progress?.state ?? "WAITING" } : null
  const accepted = progress?.state === "ACCEPTED"
  const expired = progress?.state === "EXPIRED"
  const rejected = progress?.state === "REJECTED"
  const cancelled = progress?.state === "CANCELLED"
  const ended = expired || rejected || cancelled
  const seconds = Math.max(0, Math.ceil((deadline - clock) / 1_000))
  const recovering = ticket && !ticket.image && !progress
  const deliveryStage = accepted && progress.stage && progress.stage in deliveryInstructions
    ? progress.stage as keyof typeof deliveryInstructions : null
  const doorGuide = connectionError ? undefined : progress?.doorGuide
  const waitingForClosure = progress?.doorGuide?.door === "OPEN"
  // Hide a timed-out instruction even if the next box update is still in flight.
  // Only the server can decide whether the delivery itself has timed out.
  const openingDeadline = deliveryStage === "OPEN" && openedAt != null
    ? openedAt + (progress?.openingRemainingMs ?? 0) : null
  const [, tick] = useState(0)
  useEffect(() => {
    if (openingDeadline == null) return
    const timer = window.setTimeout(() => tick(n => n + 1), Math.max(0, Math.ceil(openingDeadline - performance.now())))
    return () => window.clearTimeout(timer)
  }, [openingDeadline])
  const instructionStage = deliveryStage !== "OPEN" ? deliveryStage
    : doorGuide?.door === "OPEN" ? "DEPOSIT"
      : openingDeadline == null || performance.now() >= openingDeadline ? "RELOCKING" : "OPEN"
  const paused = connectionError || (accepted && doorGuide?.door === "UNKNOWN" &&
    deliveryStage !== "COMPLETE" && deliveryStage !== "INCOMPLETE" && deliveryStage !== "OPEN_TIMEOUT")
  const title = paused ? "Checking the connection" : recovering ? "Checking your delivery"
    : instructionStage ? deliveryInstructions[instructionStage][0]
    : accepted ? "QR accepted"
      : ended ? expired ? "QR expired" : cancelled ? "QR closed" : "The box couldn’t open"
        : ticket ? "Show this delivery QR" : "Enter the tracking number"

  useEffect(() => {
    if (ticket) titleRef.current?.focus({ preventScroll: true })
  }, [ticket?.id, title])

  useEffect(() => {
    if (!ticket || !progress) return
    try {
      if (accepted && deliveryStage !== "COMPLETE" && deliveryStage !== "INCOMPLETE" && deliveryStage !== "OPEN_TIMEOUT")
        sessionStorage.setItem(progressKey, ticket.id)
      else if (sessionStorage.getItem(progressKey) === ticket.id) sessionStorage.removeItem(progressKey)
    } catch { /* Continue with in-memory progress. */ }
  }, [ticket?.id, progress?.state, deliveryStage])

  useEffect(() => {
    const cancel = () => {
      const open = current.current
      if (open?.state === "WAITING") void courierApi.cancelDeliveryQr(open.id, true).catch(() => {})
    }
    window.addEventListener("pagehide", cancel)
    return () => { window.removeEventListener("pagehide", cancel); cancel() }
  }, [])

  useEffect(() => {
    if (!ticket || ended || deliveryStage === "COMPLETE" || deliveryStage === "OPEN_TIMEOUT" ||
      (deliveryStage === "INCOMPLETE" && !waitingForClosure)) return
    const controller = new AbortController()
    let retry: number | undefined
    async function poll(id: string) {
      const started = performance.now()
      try {
        const result = await courierApi.deliveryQrProgress(id, controller.signal)
        if (!controller.signal.aborted) {
          if (result.stage === "OPEN") setOpenedAt(started)
          if (result.state === "ACCEPTED") setError("")
          setProgress(result)
          setConnectionError(false)
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          if (failure instanceof Phase3ApiError && failure.code === "DELIVERY_QR_GONE") {
            setProgress({ state: "EXPIRED", cameraReady: false })
            setConnectionError(false)
          } else {
            setConnectionError(true)
          }
        }
      } finally {
        if (!controller.signal.aborted) retry = window.setTimeout(() => void poll(id), 650)
      }
    }
    void poll(ticket.id)
    const countdown = window.setInterval(() => setClock(Date.now()), 500)
    return () => { controller.abort(); window.clearTimeout(retry); window.clearInterval(countdown) }
  }, [ticket?.id, ended, deliveryStage, waitingForClosure, pollVersion])

  useEffect(() => {
    if (!ticket || ended || deliveryStage === "COMPLETE" || deliveryStage === "OPEN_TIMEOUT" ||
      deliveryStage === "INCOMPLETE") return
    function resume() {
      setConnectionError(true)
      if (!document.hidden) setPollVersion(value => value + 1)
    }
    window.addEventListener("online", resume)
    window.addEventListener("offline", resume)
    document.addEventListener("visibilitychange", resume)
    return () => {
      window.removeEventListener("online", resume)
      window.removeEventListener("offline", resume)
      document.removeEventListener("visibilitychange", resume)
    }
  }, [ticket?.id, ended, deliveryStage])

  function submitTracking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void showQr()
  }

  async function showQr() {
    if (submitting.current || busy) return
    const number = trackingNumber.trim()
    if (!number) { setError("Enter the tracking number first."); return }
    submitting.current = true
    setBusy(true)
    setError("")
    try {
      if (attempt.current?.number !== number) attempt.current = { number, id: crypto.randomUUID() }
      const next = await courierApi.createDeliveryQr(number, attempt.current.id)
      attempt.current = null
      setTicket(next)
      setDeadline(Date.parse(next.expiresAt))
      setClock(Date.now())
      setProgress(null)
      setConnectionError(false)
    } catch (failure) {
      const lost = failure instanceof Phase3ApiError &&
        ["BACKEND_UNAVAILABLE", "INVALID_RESPONSE", "INTERNAL_ERROR"].includes(failure.code)
      if (!lost) attempt.current = null
      setError(lost ? "We didn’t receive the QR. Check your connection, then try the same tracking number again."
        : failure instanceof Error ? failure.message : "The delivery QR could not be created. Try again.")
    } finally { submitting.current = false; setBusy(false) }
  }

  async function closeQr() {
    if (!ticket || busy) return
    setBusy(true)
    setError("")
    try {
      if (!accepted && !ended) await courierApi.cancelDeliveryQr(ticket.id)
      if (accepted && deliveryStage === "COMPLETE") setTrackingNumber("")
      setTicket(null)
      setProgress(null)
      setConnectionError(false)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The QR could not be closed. Check the connection and try again.")
    } finally { setBusy(false) }
  }

  return (
    <div className="courier-flow">
      <ol className="courier-flow-steps" aria-label="Delivery steps">
        {["Tracking number", "Show QR", "Put parcel inside"].map((label, index) => (
          <li key={label} aria-current={index === (accepted ? 2 : ticket ? 1 : 0) ? "step" : undefined}>
            <span>{index + 1}</span> {label}
          </li>
        ))}
      </ol>
      <h1 className="page-arrival" key={title} ref={titleRef} tabIndex={-1}>{title}</h1>
      {!ticket ? (
        <form className="courier-credential-form" onSubmit={submitTracking}>
          <TrackingNumberField value={trackingNumber} disabled={busy}
            hint="Use the number the resident registered. Then show the QR to the camera on the box." error={error}
            onChange={value => { setTrackingNumber(value); setError("") }} />
          <Button type="submit" disabled={busy} aria-busy={busy}>{busy ? "Checking the tracking number…" : "Show delivery QR"}</Button>
        </form>
      ) : paused || recovering ? (
        <div className="courier-delivery-feedback">
          <Alert kind={paused ? "error" : "info"}>
            {paused ? "We can’t check the box right now. If the door is open, close it. Wait for an update before scanning again."
              : "Checking the last scan. You don’t need to show the QR again."}
          </Alert>
          {paused && <Button variant="secondary" onClick={() => setPollVersion(value => value + 1)}>Check again</Button>}
        </div>
      ) : accepted ? (
        <div className="courier-delivery-feedback">
          <p className="inline-progress">The box accepted the QR.</p>
          <p className="courier-instruction">{instructionStage ? deliveryInstructions[instructionStage][1] : "Waiting for the box to respond."}</p>
          {instructionStage === "OPEN" && !connectionError && (
            <>
              <OpeningCountdown remainingMs={progress?.openingRemainingMs} checkedAt={doorGuide?.checkedAt} startedAt={openedAt} />
              {doorGuide && <p className="text-small">If the door stays open for {doorGuide.alarmDelayMs / 1_000} seconds, the alarm will sound.</p>}
            </>
          )}
          {doorGuide?.door === "OPEN" && <CloseLidGuide guide={doorGuide} action="deliver" />}
          {deliveryStage === "OPEN_TIMEOUT" && trackingNumber &&
            <Button disabled={busy} aria-busy={busy} onClick={() => void showQr()}>{busy ? "Getting a new QR…" : "Get a new QR"}</Button>}
          {(deliveryStage === "COMPLETE" || deliveryStage === "INCOMPLETE" || deliveryStage === "OPEN_TIMEOUT") &&
            <Button variant="secondary" onClick={() => void closeQr()}>{deliveryStage === "COMPLETE" ? "Start another delivery" : "Return to tracking number"}</Button>}
        </div>
      ) : ended ? (
        <div className="courier-delivery-feedback">
          <Alert kind={rejected ? "error" : "info"}>
            {rejected ? "Check the tracking number and ask the Resident to confirm that the box can receive a parcel."
              : "Create a new QR from the tracking number when you are ready."}
          </Alert>
          <Button variant="secondary" onClick={() => void closeQr()}>Return to tracking number</Button>
        </div>
      ) : (
        <div className="courier-qr-card">
          <img src={ticket.image} alt="Temporary delivery QR for the box camera" width={480} height={480} />
          <p className="courier-instruction">Show the whole QR on your phone to the camera on the box.</p>
          <p className="inline-progress" role="status">
            {progress?.state === "VERIFYING" ? "QR read. Checking whether the box can open…"
              : progress?.cameraReady ? "The camera is ready. Hold the QR in front of it."
                : "Waiting for the box camera…"}
          </p>
          <p className="text-small text-muted">QR expires in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</p>
          <Button variant="secondary" disabled={busy || progress?.state === "VERIFYING"}
            onClick={() => void closeQr()}>{busy ? "Closing QR…" : "Close QR"}</Button>
        </div>
      )}
      {ticket && error && <Alert kind="error">{error}</Alert>}

    </div>
  )
}
