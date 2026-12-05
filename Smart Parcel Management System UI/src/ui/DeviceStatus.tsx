import { useEffect, useState, type ReactNode } from "react"
import type { BoxAvailability, DeviceState } from "../phase2/api"
import { requestApi } from "../phase2/apiRequest"
import { Button, formatDate } from "./common"
import { deviceReportProblem } from "./deviceFeedback"

export type DeviceStatusProps = {
  state: DeviceState | null
  lastKnownDeviceState: DeviceState | null
  availability: BoxAvailability | null
  unavailable: boolean
}

function BoxOwnerControls() {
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
    if (action) return
    setAction(control)
    setError("")
    setMessage("")
    try {
      await requestApi(`/box-owner/${control}`, { method: "POST" })
      setMessage(control === "unlock" ? "Unlock command acknowledged. Close the box by hand afterward."
        : "Buzzer silenced for this opening. The door alarm resets once the door closes.")
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The box did not confirm the command.")
    } finally { setAction(null) }
  }

  if (!enabled) return null
  return (
    <div className="mt-4 grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={action !== null} onClick={() => void send("unlock")}>Unlock box for 5 seconds</Button>
        <Button variant="secondary" disabled={action !== null} onClick={() => void send("mute")}>Silence buzzer</Button>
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
  children,
}: DeviceStatusProps & { children?: ReactNode }) {
  const current = !unavailable && state?.freshness === "CURRENT"
  const freshness =
    unavailable || !state || state.freshness === "UNKNOWN"
      ? "Unavailable"
      : state.freshness === "STALE"
        ? "Stale"
        : "Current"
  const availabilityLabel = !current
    ? "Access blocked"
    : {
        AVAILABLE: "Empty · closed · locked",
        OCCUPIED: "Occupied",
        EMPTY: "Empty",
        UNAVAILABLE: "Access unavailable",
        UNKNOWN: "Access blocked",
      }[availability?.state ?? "UNKNOWN"]
  const rows = [
    [
      "Connection",
      current
        ? "Connected"
        : state?.connectionStatus === "DISCONNECTED"
          ? "Disconnected"
          : "Unknown",
    ],
    [
      "Parcel presence",
      current && state.parcelPresent !== null
        ? state.parcelPresent
          ? "Present"
          : "Absent"
        : "Unknown",
    ],
    [
      "Door",
      current
        ? state.doorState === "CLOSED"
          ? "Closed"
          : state.doorState === "OPEN"
            ? "Open"
            : "Unknown"
        : "Unknown",
    ],
    [
      "Electronic lock",
      current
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
          {deviceReportProblem(state, unavailable) ?? (availability?.state === "AVAILABLE"
            ? "Reported box conditions only. Delivery also requires an eligible parcel, no parcel awaiting collection and no conflicting access session."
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
                  ? "Simulated device report. Physical hardware is not connected."
                  : "Current device report."}
              </p>
              <p className="mt-1">
                Reported {formatDate(state.receivedAt, true)}
              </p>
            </>
          ) : (
            <p>
              {state?.source === "NOT_CONFIGURED"
                ? "Device integration is not configured."
                : freshness === "Stale"
                  ? "This report is stale and cannot authorize access."
                  : "No current confirmed report is available."}
            </p>
          )}
        </div>
        {!current && lastKnownDeviceState && (
          <div className="last-known">
            <p className="font-semibold">Last known state · stale</p>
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
        <BoxOwnerControls />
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
