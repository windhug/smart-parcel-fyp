import { useId, useRef, useState } from "react"
import type { DeviceState, ObservedOpeningTime, ParcelDetail } from "../phase2/api"
import type { CollectionEvent } from "../phase2/useResidentApp"
import { Alert, Button, formatDate } from "./common"
import useSessionExpired from "./useSessionExpired"
import { collectionBlockers } from "./deviceFeedback"
import { CloseLidGuide, OpeningCountdown } from "./DoorGuidance"

export default function CollectionPanel({
  parcel,
  state,
  unavailable,
  mockControlsEnabled,
  busy,
  openingTime,
  onStart,
  onEvent,
  onConfirm,
}: {
  parcel: ParcelDetail
  state: DeviceState | null
  unavailable: boolean
  mockControlsEnabled: boolean
  busy: boolean
  openingTime?: ObservedOpeningTime | null
  onStart: (id: string) => Promise<void>
  onEvent: (id: string, event: CollectionEvent) => Promise<void>
  onConfirm: (parcelId: string, sessionId: string, confirmRemoved?: boolean) => Promise<void>
}) {
  const confirmationDialog = useRef<HTMLDialogElement>(null)
  const cancelConfirmation = useRef<HTMLButtonElement>(null)
  const confirmationTitleId = useId()
  const confirmationTextId = useId()
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    parcelId: string
    sessionId: string
    manual: boolean
  } | null>(null)
  const session = parcel.collectionSession
  const expired = useSessionExpired(session?.status === "ACTIVE" ? session.expiresAt : undefined)
  const active =
    session?.status === "ACTIVE" &&
    !expired
  const current =
    !unavailable &&
    state?.freshness === "CURRENT" &&
    state.connectionStatus === "CONNECTED"
  const doorLockCurrent = !unavailable && Boolean(state?.doorLockCurrent || current)
  const closedLocked =
    doorLockCurrent && state?.doorState === "CLOSED" && state.lockState === "LOCKED"
  const parcelStillInside = current && closedLocked && state.parcelPresent === true
  const canStart = parcelStillInside && state?.unlockReady !== false
  const confirmationReady =
    session?.status === "COMPLETED" &&
    session.awaitingConfirmation &&
    session.parcelRemovedAt &&
    session.lockSucceededAt
  const canConfirm = Boolean(
    confirmationReady && current && closedLocked && state.parcelPresent === false,
  )
  const canConfirmManually = !mockControlsEnabled && state?.source === "DEVICE" && closedLocked &&
    Boolean(session?.manualConfirmationAvailable && session.doorClosedAt && state.observedAt &&
      Date.parse(state.observedAt) >= Date.parse(session.doorClosedAt))
  const blockers = collectionBlockers(state, unavailable, Boolean(session?.awaitingConfirmation))
  const step = session?.lockSucceededAt
    ? 3
    : session?.parcelRemovedAt
      ? 2
      : session?.doorOpenedAt
        ? 1
        : 0
  const labels = ["Open the door", "Take the parcel", "Close the door"]
  const needsClosure = session && !session.awaitingConfirmation && !active &&
    session.doorOpenedAt && !session.lockSucceededAt && !closedLocked
  const doorGuide = unavailable ? undefined : state?.doorGuide
  const lidOpen = doorGuide?.door === "OPEN"
  const closedAfterOpening = Boolean(session?.doorClosedAt || (session?.doorOpenedAt &&
    doorGuide?.door === "CLOSED" && state?.observedAt && Date.parse(state.observedAt) >= Date.parse(session.doorOpenedAt)))
  const missedOpening = session?.status === "EXPIRED" && session.missedOpening
  const retryPickup = Boolean((missedOpening || session?.doorOpenedAt) && parcelStillInside && !active)
  const confirmationAvailable = pendingConfirmation?.parcelId === parcel.id &&
    pendingConfirmation.sessionId === session?.id &&
    (pendingConfirmation.manual ? canConfirmManually : canConfirm)

  function reviewCollection(manual: boolean) {
    const dialog = confirmationDialog.current
    if (!dialog || dialog.open || !session || busy || !(manual ? canConfirmManually : canConfirm)) return
    setPendingConfirmation({ parcelId: parcel.id, sessionId: session.id, manual })
    dialog.showModal()
    cancelConfirmation.current?.focus()
  }

  function submitCollection() {
    const dialog = confirmationDialog.current
    if (!dialog?.open || !pendingConfirmation || !confirmationAvailable || busy) return
    dialog.close()
    void onConfirm(pendingConfirmation.parcelId, pendingConfirmation.sessionId, pendingConfirmation.manual)
  }

  const unlockButton = (
    <Button className="mt-4" onClick={() => onStart(parcel.id)} disabled={busy || !canStart}>
      {busy ? "Unlocking…" : retryPickup ? "Unlock again" : "Unlock box for collection"}
    </Button>
  )

  return (
    <section className="panel">
      <div className="section-header">
        <h2 className="section-title">Collection</h2>
        {active && <span className="badge badge-verified">Pickup in progress</span>}
      </div>
      <div className="panel-body">
        <dialog
          ref={confirmationDialog}
          className="tracking-dialog collection-confirm-dialog"
          aria-labelledby={confirmationTitleId}
          aria-describedby={confirmationTextId}
          onClose={() => { if (!confirmationDialog.current?.open) setPendingConfirmation(null) }}
        >
          <h2 id={confirmationTitleId} className="section-title">Have you taken your parcel?</h2>
          <p id={confirmationTextId} className="mt-3 break-words">
            Confirm that you’ve taken parcel <strong>{parcel.trackingNumber}</strong> out of the box. This marks it as collected.
          </p>
          {pendingConfirmation && !confirmationAvailable && (
            <div className="mt-3">
              <Alert kind="error">The box status changed. Cancel and check the collection status before trying again.</Alert>
            </div>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button ref={cancelConfirmation} variant="secondary" onClick={() => confirmationDialog.current?.close()}>Cancel</Button>
            <Button disabled={busy || !confirmationAvailable} onClick={submitCollection}>Yes, confirm collection</Button>
          </div>
        </dialog>
        {(active || needsClosure) && lidOpen && <CloseLidGuide guide={doorGuide} action="collect" />}
        {active && !mockControlsEnabled && !doorLockCurrent ? (
          <Alert kind="error" title="Waiting for a fresh update">
            If the door is open, close it. Check the connection and tap Refresh. Don’t try to unlock again yet.
          </Alert>
        ) : session && canConfirmManually && !canConfirm ? (
          <>
            <p className="text-sm font-semibold">The door is closed and locked.</p>
            <p className="mt-1 text-sm">
              {parcelStillInside ? "The box still detects something inside. "
                : state?.parcelPresent === false ? ""
                  : "The box can’t tell whether anything is inside. "}
              If you’ve taken your parcel, you can mark it picked up.
            </p>
            {state?.parcelPresent !== false && <p className="mt-2 text-xs text-muted">
              New deliveries will wait until the box confirms it’s empty.
            </p>}
            <div className="flex flex-wrap gap-3 items-end">
              <Button className="mt-4" disabled={busy} onClick={() => reviewCollection(true)}>
                {busy ? "Confirming…" : "I’ve taken my parcel"}
              </Button>
              {retryPickup && unlockButton}
            </div>
          </>
        ) : session?.awaitingConfirmation ? (
          canConfirm ? (
            <>
              <p className="text-sm font-semibold">The box reports that it’s empty and locked.</p>
              <p className="mt-1 text-xs text-muted">Confirm once you’ve taken your parcel.</p>
              <Button className="mt-4" onClick={() => reviewCollection(false)} disabled={busy}>
                {busy ? "Confirming…" : "Confirm collection"}
              </Button>
            </>
          ) : parcelStillInside ? (
            <>
              <Alert title="The box still detects a parcel">
                Your parcel is still waiting for pickup. Unlock the box again, take the parcel, then close the door.
              </Alert>
              {unlockButton}
            </>
          ) : (
            <Alert title="Can’t confirm pickup yet">
              {!confirmationReady
                ? "Take the parcel and close the door. The box needs to show it’s empty and locked before you can confirm."
                : <ul className="list-disc pl-5 space-y-1">{blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
            </Alert>
          )
        ) : active && session ? (
          <>
            <p className="text-xs text-muted">
              Finish picking up by {formatDate(session.expiresAt, true)}.
            </p>
            {!mockControlsEnabled && !session.doorOpenedAt && !lidOpen && (
              <div role="status" className="collection-instruction">
                {openingTime
                  ? <OpeningCountdown remainingMs={openingTime.remainingMs} checkedAt={openingTime.checkedAt} startedAt={openingTime.localStartedAt} />
                  : state?.lockState === "UNLOCKED" ? <p><strong>Pull the front door open now.</strong></p>
                    : <p>Checking whether the door opened. Wait for the next update.</p>}
                {doorGuide && <p>Once the door is open, close it within {doorGuide.alarmDelayMs / 1_000} seconds to avoid the alarm.</p>}
              </div>
            )}
            {!mockControlsEnabled && session.doorOpenedAt && !session.lockSucceededAt && !lidOpen && (
              <p role="status" className="text-sm">{closedAfterOpening
                ? "The door was closed. Waiting for the box to report that it’s locked."
                : "Take your parcel, then close the door."}</p>
            )}
            <ol className="collection-steps" aria-label="Collection progress">
              {labels.map((label, index) => (
                <li
                  key={label}
                  className={`collection-step ${
                    index < step ? "is-done" : index === step ? "is-active" : ""
                  }`}
                  aria-current={index === step ? "step" : undefined}
                >
                  <span>
                    0{index + 1}
                    {index < step ? " · Recorded" : ""}
                    {index === step ? " · Current" : ""}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
            {mockControlsEnabled ? (
              <div className="border-t border-border pt-4">
                <span className="dev-label">Practice pickup</span>
                <p className="text-xs text-muted mb-3">
                  Follow each step on screen. No real door will open.
                </p>
                {step === 0 && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onEvent(session.id, "DOOR_OPEN")}
                  >
                    {busy ? "Processing…" : "Open the practice door"}
                  </Button>
                )}
                {step === 1 && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onEvent(session.id, "PARCEL_REMOVED")}
                  >
                    {busy ? "Processing…" : "Take the parcel out"}
                  </Button>
                )}
                {step === 2 && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onEvent(session.id, "DOOR_CLOSED")}
                  >
                    {busy
                      ? "Processing…"
                      : "Close the practice door"}
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted">
                Confirm pickup once you’ve taken the parcel and the box reports that the door is closed and locked.
              </p>
            )}
          </>
        ) : needsClosure ? (
          <>
            <Alert kind="error" title={lidOpen ? "The door is open" : "Can’t confirm pickup yet"}>
              {lidOpen ? "Close the door and wait for it to lock."
                : doorLockCurrent ? "Wait for the box to report that the door is locked."
                  : "We can’t check the door and lock right now. Check the box connection and tap Refresh."}
            </Alert>
            {mockControlsEnabled && (
              <div className="mt-4 border-t border-border pt-4">
                <span className="dev-label">Practice pickup</span>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => onEvent(session.id, "DOOR_CLOSED")}
                >
                  {busy ? "Processing…" : "Close the practice door"}
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            {missedOpening && canStart ? <Alert title="The door didn’t open in time">
              Tap Unlock again when you’re ready. Pull the front door open within five seconds.
            </Alert> : retryPickup && canStart ? <Alert title="The box still detects a parcel">
              Your parcel is still waiting for pickup. Unlock the box again to take it.
            </Alert> : canStart ? <p className="text-sm">{mockControlsEnabled
              ? "Tap Unlock to start your practice pickup, then follow the steps on screen."
              : "Stand next to the box before tapping Unlock. Take your parcel, then close the door."}</p> : (
              <Alert title="Collection access blocked">
                <ul className="list-disc pl-5 space-y-1">{blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              </Alert>
            )}
            {session && !active && !retryPickup && !missedOpening && (
              <p className="mt-2 text-xs text-muted">
                {expired || session.status === "EXPIRED"
                  ? "The previous collection access expired. A new request needs a current report confirming the parcel is present and the door is closed and locked."
                  : "The previous collection session ended. Use Refresh to check the parcel and box state before requesting access again."}
              </p>
            )}
            {unlockButton}
          </>
        )}
      </div>
    </section>
  )
}
