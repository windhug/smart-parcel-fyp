import { useEffect, useRef, useState, type ReactNode } from "react"
import type { BoxAvailability, DeviceState } from "../phase2/api"
import { requestApi } from "../phase2/apiRequest"
import { Button, formatDate } from "./common"
import { deviceReportProblem } from "./deviceFeedback"

export type DeviceStatusProps = {
  state: DeviceState | null
  lastKnownDeviceState: DeviceState | null
  availability: BoxAvailability | null
  unavailable: boolean
  onManage?: () => void
}

function BoxOwnerControls({ onManage, state, unavailable }: Pick<DeviceStatusProps, "onManage" | "state" | "unavailable">) {
  const inFlight = useRef(false)
  const [unlockUntil, setUnlockUntil] = useState(0)
  useEffect(() => {
    if (!unlockUntil) return
    const timer = window.setTimeout(() => {
      setUnlockUntil(0)
      setMessage("")
    }, Math.max(0, unlockUntil - Date.now()))
    return () => window.clearTimeout(timer)
  }, [unlockUntil])
  const canUnlock = !unavailable && state?.freshness === "CURRENT" && state.connectionStatus === "CONNECTED" &&
    state.doorState === "CLOSED" && state.lockState === "LOCKED" && state.unlockReady !== false
  const [enabled, setEnabled] = useState(false)
  const [action, setAction] = useState<"unlock" | "mute" | null>(null)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    void requestApi<{ enabled: boolean }>("/box-owner", { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setEnabled(result.enabled)
    }).catch(() => {})
    return () => controller.abort()
  }, [])

  async function send(control: "unlock" | "mute") {
    if (action || inFlight.current || (control === "unlock" && (unlockUntil || !canUnlock))) return
    inFlight.current = true
    const deadline = Date.now() + 5000
    setAction(control)
    setError("")
    setMessage("")
    try {
      await requestApi(`/box-owner/${control}`, { method: "POST" })
      if (control === "unlock") {
        setUnlockUntil(deadline)
        setMessage(deadline > Date.now() ? "Pull the front door open now, then close it when you’re done." : "")
      } else setMessage("Alarm muted until you close the door.")
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We couldn’t confirm what the box did. Check the box before trying again.")
    } finally { inFlight.current = false; setAction(null) }
  }

  if (!enabled) return null
  return (
    <div className="mt-4 grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={action !== null || !canUnlock || Boolean(unlockUntil)} onClick={() => void send("unlock")}>{action === "unlock" ? "Unlocking…" : "Unlock box for 5 seconds"}</Button>
        <Button variant="secondary" disabled={action !== null} onClick={() => void send("mute")}>{action === "mute" ? "Muting…" : "Mute alarm"}</Button>
        {onManage && <Button variant="secondary" onClick={onManage}>Manage box</Button>}
      </div>
      {message && <p role="status" className="text-sm">{message}</p>}
      {error && <p role="alert" className="text-sm">{error}</p>}
    </div>
  )
}

export default function DeviceStatus({
  state,
  lastKnownDeviceState,
  availability,
  unavailable,
  onManage,
  children,
}: DeviceStatusProps & { children?: ReactNode }) {
  const current = !unavailable && state?.freshness === "CURRENT"
  const doorLockCurrent = current || (!unavailable && state?.doorLockCurrent === true)
  const freshness =
    unavailable || !state || state.freshness === "UNKNOWN"
      ? doorLockCurrent ? "Contents unknown" : "Unavailable"
      : state.freshness === "STALE"
        ? "Stale"
        : "Current"
  const availabilityLabel = !current
    ? "Access blocked"
    : {
        AVAILABLE: "Empty · closed · locked",
        OCCUPIED: "Occupied",
        EMPTY: "Empty",
        UNAVAILABLE: "Deliveries paused",
        UNKNOWN: "Access blocked",
      }[availability?.state ?? "UNKNOWN"]
  const rows = [
    [
      "Connection",
      doorLockCurrent
        ? "Connected"
        : state?.connectionStatus === "DISCONNECTED"
          ? "Disconnected"
          : "Unknown",
    ],
    [
      "Parcel inside",
      current && state.parcelPresent !== null
        ? state.parcelPresent
          ? "Yes"
          : "No"
        : "Unknown",
    ],
    [
      "Door",
      doorLockCurrent
        ? state.doorState === "CLOSED"
          ? "Closed"
          : state.doorState === "OPEN"
            ? "Open"
            : "Unknown"
        : "Unknown",
    ],
    [
      "Lock",
      doorLockCurrent
        ? state.lockState === "LOCKED"
          ? "Locked"
          : state.lockState === "UNLOCKED"
            ? "Unlocked"
            : "Unknown"
        : "Unknown",
    ],
  ]

  return (
    <section className="panel">
      <div className="section-header">
        <h2 className="section-title">Guardian Box</h2>
        <span
          className={`badge ${
            current
              ? "badge-verified"
              : freshness === "Stale"
                ? "badge-warning"
                : ""
          }`}
        >
          {freshness}
          {state?.source === "MOCK" ? " · mock" : ""}
        </span>
      </div>
      <div className="panel-body">
        <p className="font-semibold text-sm">{availabilityLabel}</p>
        <p className="mt-1 text-xs text-muted">
          {doorLockCurrent && !current ? "The box can report its door and lock. It can’t tell whether anything is inside."
            : deviceReportProblem(state, unavailable) ?? (availability?.state === "AVAILABLE"
            ? "The box is ready. To deliver a parcel, use the tracking number the resident added."
            : availability?.reason)}
        </p>
        <dl className="device-details">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="device-note">
          {current ? (
            <>
              <p>
                {state.source === "MOCK"
                  ? "Practice box."
                  : "Latest update from the box."}
              </p>
              <p className="mt-1">
                Updated {formatDate(state.receivedAt, true)}
              </p>
            </>
          ) : (
            <p>
              {state?.source === "NOT_CONFIGURED"
                ? "The box hasn’t been set up."
                : freshness === "Stale"
                  ? "The box needs to send a new update before it can open."
                  : "Waiting for the box to send its status."}
            </p>
          )}
        </div>
        {!current && lastKnownDeviceState && (
          <div className="last-known">
            <p className="font-semibold">Last update from the box</p>
            <p className="mt-1">
              Parcel{" "}
              {lastKnownDeviceState.parcelPresent === null
                ? "unknown"
                : lastKnownDeviceState.parcelPresent
                  ? "present"
                  : "absent"}
              , door {lastKnownDeviceState.doorState.toLowerCase()}, lock{" "}
              {lastKnownDeviceState.lockState.toLowerCase()}.
            </p>
            <p className="mt-1">
              {formatDate(lastKnownDeviceState.receivedAt, true)}. Not used to
              grant access.
            </p>
          </div>
        )}
        <BoxOwnerControls onManage={onManage} state={state} unavailable={unavailable} />
        {children}
      </div>
    </section>
  )
}

export function MockDeviceTools({
  onInitialize,
  onRestoreOccupied,
  waitingParcels,
  busy,
}: {
  onInitialize: () => Promise<void>
  onRestoreOccupied: (parcelId: string) => Promise<void>
  waitingParcels: Array<{ id: string; trackingNumber: string }>
  busy: boolean
}) {
  const hasWaitingParcels = waitingParcels.length > 0
  const canRestoreOneParcel = waitingParcels.length === 1

  return (
    <details className="dev-tools">
      <summary>Development tools</summary>
      <div className="dev-tools-body">
        <p>
          Simulation controls for development only. They change the in-memory
          mock report and do not confirm physical box occupancy.
        </p>
        <p>
          Initialize empty mock box reports an empty, closed and locked
          compartment. It is blocked while any parcel is waiting for
          collection.
        </p>
        {hasWaitingParcels && (
          <p role="note">
            {canRestoreOneParcel
              ? `${waitingParcels[0].trackingNumber} is waiting for collection. Use the occupied scenario action below; empty initialization would conflict with this parcel.`
              : `${waitingParcels.length} parcels are waiting for collection. This single-box demo supports occupied recovery only when exactly one parcel is waiting.`}
          </p>
        )}
        <Button
          variant="secondary"
          disabled={busy || hasWaitingParcels}
          onClick={onInitialize}
        >
          {busy ? "Processing…" : "Initialize empty mock box"}
        </Button>
        {canRestoreOneParcel ? (
          <div className="grid gap-2 border-t border-border pt-3">
            <p>
              Restore occupied mock scenario for {waitingParcels[0].trackingNumber}.
              This explicit simulation requires one valid completed delivery;
              parcel and session statuses remain unchanged.
            </p>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => onRestoreOccupied(waitingParcels[0].id)}
            >
              {busy ? "Processing…" : "Restore occupied mock scenario"}
            </Button>
          </div>
        ) : waitingParcels.length > 1 ? (
          <p>
            Occupied mock recovery is unavailable while multiple parcels are
            waiting. Resolve the conflicting records before retrying.
          </p>
        ) : (
          <p>
            Occupied mock recovery appears here when exactly one parcel is
            waiting for collection.
          </p>
        )}
      </div>
    </details>
  )
}
