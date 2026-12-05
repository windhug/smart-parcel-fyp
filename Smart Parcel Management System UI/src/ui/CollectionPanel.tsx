import type { DeviceState, ParcelDetail } from "../phase2/api"
import type { CollectionEvent } from "../phase2/useResidentApp"
import { Alert, Button, formatDate } from "./common"
import useSessionExpired from "./useSessionExpired"
import { collectionBlockers } from "./deviceFeedback"

export default function CollectionPanel({
  parcel,
  state,
  unavailable,
  mockControlsEnabled,
  busy,
  onStart,
  onEvent,
  onConfirm,
}: {
  parcel: ParcelDetail
  state: DeviceState | null
  unavailable: boolean
  mockControlsEnabled: boolean
  busy: boolean
  onStart: (id: string) => Promise<void>
  onEvent: (id: string, event: CollectionEvent) => Promise<void>
  onConfirm: (parcelId: string, sessionId: string) => Promise<void>
}) {
  const session = parcel.collectionSession
  const expired = useSessionExpired(session?.status === "ACTIVE" ? session.expiresAt : undefined)
  const active =
    session?.status === "ACTIVE" &&
    !expired
  const current =
    !unavailable &&
    state?.freshness === "CURRENT" &&
    state.connectionStatus === "CONNECTED"
  const closedLocked =
    current && state.doorState === "CLOSED" && state.lockState === "LOCKED"
  const canStart = closedLocked && state.parcelPresent === true
  const confirmationReady =
    session?.status === "COMPLETED" &&
    session.awaitingConfirmation &&
    session.parcelRemovedAt &&
    session.lockSucceededAt
  const canConfirm = Boolean(
    confirmationReady && closedLocked && state.parcelPresent === false,
  )
  const blockers = collectionBlockers(state, unavailable, Boolean(session?.awaitingConfirmation))
  const step = session?.lockSucceededAt
    ? 3
    : session?.parcelRemovedAt
      ? 2
      : session?.doorOpenedAt
        ? 1
        : 0
  const labels = ["Open door", "Remove parcel", "Close and relock"]
  const needsClosure = session && !session.awaitingConfirmation && !active &&
    session.doorOpenedAt && !session.lockSucceededAt && !closedLocked

  return (
    <section className="panel">
      <div className="section-header">
        <h2 className="section-title">Collection</h2>
        {active && <span className="badge badge-verified">Session active</span>}
      </div>
      <div className="panel-body">
        {session?.awaitingConfirmation ? (
          <>
            <p className="text-sm font-semibold">{confirmationReady ? "Removal and relock recorded" : "Collection evidence incomplete"}</p>
            <p className="mt-1 text-xs text-muted">
              Confirm collection to update the parcel status.
            </p>
            {!canConfirm && (
              <div className="mt-3">
                <Alert title="Collection confirmation blocked">
                  {!confirmationReady
                    ? "The collection session has not recorded all required removal and relock evidence. Use Refresh to check the session before attempting confirmation again."
                    : <ul className="list-disc pl-5 space-y-1">{blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
                </Alert>
              </div>
            )}
            <Button
              className="mt-4"
              onClick={() => onConfirm(parcel.id, session.id)}
              disabled={busy || !canConfirm}
            >
              {busy ? "Confirming…" : "Confirm collection"}
            </Button>
          </>
        ) : active && session ? (
          <>
            <p className="text-xs text-muted">
              Access expires {formatDate(session.expiresAt, true)}.
            </p>
            {!mockControlsEnabled && !session.doorOpenedAt && (
              <p role="status" className="text-sm">Open the door now. The lock pulse lasts 5 seconds.</p>
            )}
            {!mockControlsEnabled && session.doorOpenedAt && !session.lockSucceededAt && (
              <p role="status" className="text-sm">Take your parcel and close the door. The box checks several readings before you can confirm.</p>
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
                <span className="dev-label">Development simulation</span>
                <p className="text-xs text-muted mb-3">
                  These buttons simulate sensor events. Close the door manually
                  in the physical prototype.
                </p>
                {step === 0 && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onEvent(session.id, "DOOR_OPEN")}
                  >
                    {busy ? "Processing…" : "Simulate manual door opening"}
                  </Button>
                )}
                {step === 1 && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onEvent(session.id, "PARCEL_REMOVED")}
                  >
                    {busy ? "Processing…" : "Simulate parcel removal"}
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
                      : "Simulate manual door closing and relock"}
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted">
                Open the door, remove your parcel, then close the door.
                Completion requires confirmed device events.
              </p>
            )}
          </>
        ) : needsClosure ? (
          <>
            <Alert kind="error" title="Collection access ended">
              Close the door manually so the system can relock. Collection
              has not been completed.
            </Alert>
            {mockControlsEnabled && (
              <div className="mt-4 border-t border-border pt-4">
                <span className="dev-label">Development simulation</span>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => onEvent(session.id, "DOOR_CLOSED")}
                >
                  {busy ? "Processing…" : "Simulate manual door closing and relock"}
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            {canStart ? <p className="text-sm">The parcel is present and the door is closed and locked. The server will check session availability when you request access.</p> : (
              <Alert title="Collection access blocked">
                <ul className="list-disc pl-5 space-y-1">{blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              </Alert>
            )}
            {session && !active && (
              <p className="mt-2 text-xs text-muted">
                {expired || session.status === "EXPIRED"
                  ? "The previous collection access expired. A new request needs a current report confirming the parcel is present and the door is closed and locked."
                  : "The previous collection session ended. Use Refresh to check the parcel and box state before requesting access again."}
              </p>
            )}
            <Button
              className="mt-4"
              onClick={() => onStart(parcel.id)}
              disabled={busy || !canStart}
            >
              {busy ? "Requesting access…" : "Unlock box for collection"}
            </Button>
          </>
        )}
      </div>
    </section>
  )
}
