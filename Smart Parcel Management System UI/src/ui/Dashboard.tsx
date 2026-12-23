import type { Parcel, ParcelStatus, WebsiteNotification } from "../phase2/api"
import DeviceStatus, {
  MockDeviceTools,
  type DeviceStatusProps,
} from "./DeviceStatus"
import { ParcelTable } from "./ParcelViews"
import {
  Button,
  EmptyState,
  PageHeading,
  StatusBadge,
  formatDate,
  statusLabels,
} from "./common"

export default function Dashboard({
  parcels,
  notifications,
  deviceProps,
  mockControlsEnabled,
  busy,
  onInitializeMock,
  onRestoreOccupiedMock,
  onRegister,
  onOpen,
  onSeeParcels,
  onSeeReadyParcels,
  onSeeNotifications,
}: {
  parcels: Parcel[]
  notifications: WebsiteNotification[]
  deviceProps: DeviceStatusProps
  mockControlsEnabled: boolean
  busy: boolean
  onInitializeMock: () => Promise<void>
  onRestoreOccupiedMock: (parcelId: string) => Promise<void>
  onRegister: () => void
  onOpen: (parcel: Parcel) => Promise<void>
  onSeeParcels: () => void
  onSeeReadyParcels: () => void
  onSeeNotifications: () => void
}) {
  const statuses: ParcelStatus[] = [
    "PENDING",
    "VERIFIED",
    "READY_FOR_COLLECTION",
    "COLLECTED",
  ]
  const readyParcels = parcels.filter((parcel) => parcel.status === "READY_FOR_COLLECTION")
  const readyParcel = readyParcels.length === 1 ? readyParcels[0] : undefined
  const { state, unavailable } = deviceProps
  const checkPickup = readyParcel && state?.source === "DEVICE" && state?.freshness === "CURRENT" &&
    !unavailable && !state.parcelPresent && state.doorState === "CLOSED" && state.lockState === "LOCKED"
  let boxSummary = "No current box report"
  if (
    !unavailable && state?.freshness === "CURRENT" &&
    state.connectionStatus === "CONNECTED" && state.source !== "NOT_CONFIGURED" &&
    !state.errorCode
  ) {
    const occupancy = state.parcelPresent === null
      ? "Occupancy unknown"
      : state.parcelPresent ? "Occupied" : "Empty"
    const door = {
      CLOSED: "Door closed",
      OPEN: "Door open",
      UNKNOWN: "Door state unknown",
    }[state.doorState]
    boxSummary = `${occupancy} · ${door}${state.source === "MOCK" ? " · Mock" : ""}`
  }

  return (
    <>
      <PageHeading
        title="Dashboard"
        description="Parcel records and Guardian Box status."
        action={readyParcels.length === 0 && <Button onClick={onRegister}>Register parcel</Button>}
      />
      {readyParcels.length > 0 && (
        <section className="panel collection-task" aria-labelledby="collection-task-title">
          <div className="collection-task-main">
            <StatusBadge status="READY_FOR_COLLECTION" />
            <h2 id="collection-task-title">
              {checkPickup ? "Have you taken your parcel?" : readyParcel ? "Parcel awaiting collection" : `${readyParcels.length} parcels awaiting collection`}
            </h2>
            {readyParcel && <p className="mono">{readyParcel.trackingNumber}</p>}
            {checkPickup && <p>The box looks empty. Check your pickup before the next delivery.</p>}
          </div>
          <div className="collection-task-footer">
            <div>
              <strong>Guardian Box</strong>
              <p>{boxSummary}</p>
            </div>
            {readyParcel ? (
              <Button onClick={() => onOpen(readyParcel)}>{checkPickup ? "Review pickup" : "View collection details"}</Button>
            ) : (
              <Button onClick={onSeeReadyParcels}>View parcels ready for collection</Button>
            )}
          </div>
        </section>
      )}
      <div className="summary-grid">
        {statuses.map((status) => (
          <section key={status} className="panel summary-card">
            <p className="summary-label">{statusLabels[status]}</p>
            <p className="summary-value">
              {parcels.filter((parcel) => parcel.status === status).length}
            </p>
            <p className="summary-foot">
              {status === "PENDING"
                ? "Awaiting delivery"
                : status === "VERIFIED"
                  ? "Delivery in progress or retry"
                  : status === "READY_FOR_COLLECTION"
                    ? "Awaiting collection"
                    : "Collection completed"}
            </p>
          </section>
        ))}
      </div>
      <div className="dashboard-grid">
        <section className="panel overflow-hidden dashboard-parcels">
          <div className="section-header">
            <h2 className="section-title">Recent parcels</h2>
            <button className="text-link" onClick={onSeeParcels}>
              View all parcels
            </button>
          </div>
          <ParcelTable
            parcels={parcels.slice(0, 5)}
            onOpen={onOpen}
            compact
          />
        </section>
        <div className="dashboard-device">
          <DeviceStatus {...deviceProps}>
            {mockControlsEnabled && ["127.0.0.1", "localhost"].includes(window.location.hostname) && (
              <MockDeviceTools
                onInitialize={onInitializeMock}
                onRestoreOccupied={onRestoreOccupiedMock}
                waitingParcels={readyParcels
                  .map(({ id, trackingNumber }) => ({ id, trackingNumber }))}
                busy={busy}
              />
            )}
          </DeviceStatus>
        </div>
        <section className="panel dashboard-notifications">
          <div className="section-header">
            <h2 className="section-title">Recent notifications</h2>
            <button className="text-link" onClick={onSeeNotifications}>
              View all notifications
            </button>
          </div>
          {notifications.length ? notifications.slice(0, 3).map((item) => (
              <article key={item.id} className="notification-preview">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold">{item.title}</h3>
                  <time className="text-small text-muted">
                    {formatDate(item.createdAt, true)}
                  </time>
                </div>
                <p className="mt-1 text-xs text-muted break-words">
                  {item.message}
                </p>
              </article>
            )) : <EmptyState
              title="No notifications"
              message="Parcel updates will appear here."
            />}
        </section>
      </div>
    </>
  )
}
