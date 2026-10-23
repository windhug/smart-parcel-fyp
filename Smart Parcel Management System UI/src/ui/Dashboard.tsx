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
  onSeeNotifications: () => void
}) {
  const statuses: ParcelStatus[] = [
    "PENDING",
    "VERIFIED",
    "READY_FOR_COLLECTION",
    "COLLECTED",
  ]
  return (
    <>
      <PageHeading
        title="Dashboard"
        description="Parcel records and Guardian Box status."
        action={<Button onClick={onRegister}>Register parcel</Button>}
      />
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
        <div className="grid gap-5 content-start">
          <section className="panel overflow-hidden">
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
          <section className="panel">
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
                    <time className="text-[11px] text-muted">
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
        <DeviceStatus {...deviceProps}>
          {mockControlsEnabled && (
            <MockDeviceTools
              onInitialize={onInitializeMock}
              onRestoreOccupied={onRestoreOccupiedMock}
              waitingParcels={parcels
                .filter((parcel) => parcel.status === "READY_FOR_COLLECTION")
                .map(({ id, trackingNumber }) => ({ id, trackingNumber }))}
              busy={busy}
            />
          )}
        </DeviceStatus>
      </div>
    </>
  )
}
