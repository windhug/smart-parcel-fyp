import type { Parcel, ParcelDetail, ParcelStatus } from "../phase2/api"
import type { CollectionEvent } from "../phase2/useResidentApp"
import DeviceStatus, { type DeviceStatusProps } from "./DeviceStatus"
import CollectionPanel from "./CollectionPanel"
import {
  Button,
  EmptyState,
  Field,
  PageHeading,
  StatusBadge,
  formatDate,
  statusLabels,
} from "./common"

export function ParcelTable({
  parcels,
  onOpen,
  compact = false,
}: {
  parcels: Parcel[]
  onOpen: (parcel: Parcel) => void
  compact?: boolean
}) {
  if (!parcels.length)
    return (
      <EmptyState
        title="No parcels registered"
        message="Register an expected parcel to create your first record."
      />
    )
  return (
    <>
      <div className="parcel-table-wrap">
        <table
          className={`parcel-table ${compact ? "parcel-table-compact" : ""}`}
        >
          <caption className="sr-only">Parcel records</caption>
          <thead>
            <tr>
              <th scope="col" className="tracking-col">
                Tracking number
              </th>
              {!compact && <th scope="col">Sender</th>}
              <th scope="col">Courier</th>
              {!compact && (
                <th scope="col" className="expected-col">
                  Expected delivery
                </th>
              )}
              <th scope="col" className="status-col">
                Status
              </th>
              <th scope="col" className="action-col">
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {parcels.map((parcel) => (
              <tr key={parcel.id}>
                <td>
                  <button
                    className="text-link mono text-left"
                    onClick={() => onOpen(parcel)}
                  >
                    {parcel.trackingNumber}
                  </button>
                  {compact && (
                    <p className="mt-1 text-[11px] text-muted">
                      {parcel.senderName}
                    </p>
                  )}
                  {!compact && (
                    <p className="parcel-expected-inline">
                      {parcel.expectedDeliveryAt
                        ? `Expected ${formatDate(parcel.expectedDeliveryAt)}`
                        : "Delivery date not set"}
                    </p>
                  )}
                </td>
                {!compact && <td>{parcel.senderName}</td>}
                <td className="text-muted">{parcel.courierService}</td>
                {!compact && (
                  <td className="expected-col text-muted">
                    {formatDate(parcel.expectedDeliveryAt)}
                  </td>
                )}
                <td>
                  <StatusBadge status={parcel.status} />
                </td>
                <td className="action-col">
                  <button
                    className="text-link"
                    onClick={() => onOpen(parcel)}
                    aria-label={`View parcel ${parcel.trackingNumber}`}
                  >
                    View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="parcel-card-list">
        {parcels.map((parcel) => (
          <article key={parcel.id} className="parcel-card">
            <div className="parcel-card-head">
              <button
                className="text-link mono text-left min-w-0"
                onClick={() => onOpen(parcel)}
              >
                {parcel.trackingNumber}
              </button>
              <StatusBadge status={parcel.status} />
            </div>
            <p className="text-[13px] font-medium break-words">
              {parcel.senderName}
            </p>
            <p className="mt-1 text-xs text-muted break-words">
              {parcel.courierService}
            </p>
            {!compact && (
              <p className="mt-1 text-xs text-muted">
                {parcel.expectedDeliveryAt
                  ? `Expected ${formatDate(parcel.expectedDeliveryAt)}`
                  : "Delivery date not set"}
              </p>
            )}
            <button
              className="text-link mt-2"
              onClick={() => onOpen(parcel)}
              aria-label={`View parcel ${parcel.trackingNumber}`}
            >
              View details
            </button>
          </article>
        ))}
      </div>
    </>
  )
}

export function ParcelsPage({
  parcels,
  search,
  filter,
  onSearchChange,
  onFilterChange,
  onOpen,
  onRegister,
}: {
  parcels: Parcel[]
  search: string
  filter: "ALL" | ParcelStatus
  onSearchChange: (search: string) => void
  onFilterChange: (filter: "ALL" | ParcelStatus) => void
  onOpen: (parcel: Parcel) => void
  onRegister: () => void
}) {
  const visible = parcels.filter((parcel) => {
    const query = search.trim().toLowerCase()
    return (
      (!query ||
        [parcel.trackingNumber, parcel.senderName, parcel.courierService].some(
          (value) => value.toLowerCase().includes(query),
        )) &&
      (filter === "ALL" || parcel.status === filter)
    )
  })
  return (
    <>
      <PageHeading
        title="Parcels"
        description="Registered parcels and their current status."
        action={<Button onClick={onRegister}>Register parcel</Button>}
      />
      <section className="panel overflow-hidden">
        <div className="list-controls">
          <Field label="Search parcels">
            <input
              type="search"
              className="field-input"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Tracking number, sender or courier"
            />
          </Field>
          <Field label="Parcel status">
            <select
              className="field-input"
              value={filter}
              onChange={(event) =>
                onFilterChange(event.target.value as "ALL" | ParcelStatus)
              }
            >
              <option value="ALL">All statuses</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {visible.length ? (
          <ParcelTable parcels={visible} onOpen={onOpen} />
        ) : (
          <EmptyState
            title={
              parcels.length ? "No matching parcels" : "No parcels registered"
            }
            message={
              parcels.length
                ? "Change the search or status filter."
                : "Register an expected parcel to create your first record."
            }
          />
        )}
        <div className="list-count">
          {visible.length} {visible.length === 1 ? "parcel" : "parcels"}
          {visible.length !== parcels.length ? ` of ${parcels.length}` : ""}
        </div>
      </section>
    </>
  )
}

export function ParcelDetailPage({
  parcel,
  deviceProps,
  mockControlsEnabled,
  busy,
  onBack,
  onStartCollection,
  onCollectionEvent,
  onConfirmCollection,
}: {
  parcel: ParcelDetail
  deviceProps: DeviceStatusProps
  mockControlsEnabled: boolean
  busy: boolean
  onBack: () => void
  onStartCollection: (id: string) => Promise<void>
  onCollectionEvent: (id: string, event: CollectionEvent) => Promise<void>
  onConfirmCollection: (parcelId: string, sessionId: string) => Promise<void>
}) {
  return (
    <>
      <PageHeading
        title="Parcel details"
        description={`Registered ${formatDate(parcel.createdAt, true)}`}
        action={
          <Button variant="secondary" onClick={onBack}>
            Back to parcels
          </Button>
        }
      />
      <div className="detail-grid">
        <div className="grid gap-5 content-start">
          <section className="panel">
            <div className="section-header">
              <h2 className="mono text-[16px] min-w-0">
                {parcel.trackingNumber}
              </h2>
              <StatusBadge status={parcel.status} />
            </div>
            <div className="panel-body">
              <dl className="info-grid">
                {[
                  ["Sender", parcel.senderName],
                  ["Courier service", parcel.courierService],
                  ["Category", parcel.category || "Not set"],
                  ["Expected delivery", formatDate(parcel.expectedDeliveryAt)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {parcel.comments && (
                <div className="mt-6 border-t border-border pt-5">
                  <p className="text-[11px] text-muted mb-1">Comments</p>
                  <p className="text-[13px] whitespace-pre-wrap break-words">
                    {parcel.comments}
                  </p>
                </div>
              )}
            </div>
          </section>
          {parcel.status === "READY_FOR_COLLECTION" && (
            <CollectionPanel
              parcel={parcel}
              state={deviceProps.state}
              unavailable={deviceProps.unavailable}
              mockControlsEnabled={mockControlsEnabled}
              busy={busy}
              onStart={onStartCollection}
              onEvent={onCollectionEvent}
              onConfirm={onConfirmCollection}
            />
          )}
          <section className="panel">
            <div className="section-header">
              <h2 className="section-title">Status history</h2>
              <span className="text-small text-muted">
                {parcel.statusHistory.length} recorded{" "}
                {parcel.statusHistory.length === 1 ? "event" : "events"}
              </span>
            </div>
            <div className="panel-body">
              {parcel.statusHistory.length ? (
                <ol className="history-list">
                  {parcel.statusHistory.map((item) => (
                    <li className="history-item" key={item.id}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-[13px] font-semibold">
                          {statusLabels[item.status]}
                        </p>
                        <time className="text-[11px] text-muted">
                          {formatDate(item.changedAt, true)}
                        </time>
                      </div>
                      {item.note && (
                        <p className="mt-1 text-xs text-muted break-words">
                          {item.note}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-small text-muted">
                  No history could be loaded. Refresh to try again.
                </p>
              )}
            </div>
          </section>
        </div>
        <div>
          <DeviceStatus {...deviceProps} />
        </div>
      </div>
    </>
  )
}
