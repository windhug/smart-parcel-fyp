import { useEffect, useRef, useState } from "react"
import type { ObservedOpeningTime, Parcel, ParcelDetail, ParcelStatus } from "../phase2/api"
import type { CollectionEvent } from "../phase2/useResidentApp"
import DeviceStatus, { type DeviceStatusProps } from "./DeviceStatus"
import CollectionPanel from "./CollectionPanel"
import {
  Alert,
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
  onRequestDelete,
  compact = false,
}: {
  parcels: Parcel[]
  onOpen: (parcel: Parcel) => void
  onRequestDelete?: (parcel: Parcel) => void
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
          className={`parcel-table ${compact ? "parcel-table-compact" : ""} ${onRequestDelete ? "parcel-table-actions" : ""}`}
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
                <span className="sr-only">Parcel actions</span>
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
                    <p className="mt-1 text-small text-muted">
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
                  <ParcelRowActions parcel={parcel} onOpen={onOpen} onRequestDelete={onRequestDelete} />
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
            <ParcelRowActions parcel={parcel} onOpen={onOpen} onRequestDelete={onRequestDelete} card />
          </article>
        ))}
      </div>
    </>
  )
}

function ParcelRowActions({ parcel, onOpen, onRequestDelete, card = false }: {
  parcel: Parcel
  onOpen: (parcel: Parcel) => void
  onRequestDelete?: (parcel: Parcel) => void
  card?: boolean
}) {
  return (
    <div className={`parcel-row-actions${card ? " mt-2" : ""}`}>
      <button type="button" className="text-link" onClick={() => onOpen(parcel)}
        aria-label={`View parcel ${parcel.trackingNumber}`}>{card ? "View details" : "View"}</button>
      {onRequestDelete && <Button variant="secondary" className="parcel-delete-link"
        onClick={() => onRequestDelete(parcel)} aria-label={`Delete parcel ${parcel.trackingNumber}`}>Delete</Button>}
    </div>
  )
}

export function ParcelsPage({
  parcels,
  search,
  filter,
  onSearchChange,
  onFilterChange,
  onOpen,
  onDelete,
  onRegister,
}: {
  parcels: Parcel[]
  search: string
  filter: "ALL" | ParcelStatus
  onSearchChange: (search: string) => void
  onFilterChange: (filter: "ALL" | ParcelStatus) => void
  onOpen: (parcel: Parcel) => void
  onDelete: (id: string) => Promise<void>
  onRegister: () => void
}) {
  const [selected, setSelected] = useState<Parcel | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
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
              ref={searchInput}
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
          <ParcelTable parcels={visible} onOpen={onOpen} onRequestDelete={setSelected} />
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
      {selected && <ParcelDeleteDialog key={selected.id} parcel={selected} onDelete={onDelete}
        onClose={() => setSelected(null)} onDeleted={() => searchInput.current?.focus({ preventScroll: true })} />}
    </>
  )
}

export function ParcelDetailPage({
  parcel,
  deviceProps,
  mockControlsEnabled,
  busy,
  onBack,
  onDelete,
  openingTime,
  onStartCollection,
  onCollectionEvent,
  onConfirmCollection,
}: {
  parcel: ParcelDetail
  deviceProps: DeviceStatusProps
  mockControlsEnabled: boolean
  busy: boolean
  onBack: () => void
  onDelete: (id: string) => Promise<void>
  openingTime?: ObservedOpeningTime | null
  onStartCollection: (id: string) => Promise<void>
  onCollectionEvent: (id: string, event: CollectionEvent) => Promise<void>
  onConfirmCollection: (parcelId: string, sessionId: string, confirmRemoved?: boolean) => Promise<void>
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
                  <p className="text-small text-muted mb-1">Comments</p>
                  <p className="text-[13px] whitespace-pre-wrap break-words">
                    {parcel.comments}
                  </p>
                </div>
              )}
              <ParcelDeleteAction key={parcel.id} parcel={parcel} busy={busy} onDelete={onDelete} />
            </div>
          </section>
          {parcel.status === "READY_FOR_COLLECTION" && (
            <CollectionPanel
              parcel={parcel}
              state={deviceProps.state}
              unavailable={deviceProps.unavailable}
              mockControlsEnabled={mockControlsEnabled}
              busy={busy}
              openingTime={openingTime}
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
                        <time className="text-small text-muted">
                          {formatDate(item.changedAt, true)}
                        </time>
                      </div>
                      {item.note && (
                        <p className="mt-1 text-xs text-muted break-words">
                          {item.note === "Three consecutive post-closure occupied samples with relay output off."
                            ? "The box detected a parcel after the door closed and locked." : item.note}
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

function ParcelDeleteAction({ parcel, busy, onDelete }: {
  parcel: ParcelDetail
  busy: boolean
  onDelete: (id: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-4 border-t border-border pt-3">
      <Button variant="secondary" disabled={busy} onClick={() => setOpen(true)}>Delete parcel</Button>
      {open && <ParcelDeleteDialog parcel={parcel} onDelete={onDelete} onClose={() => setOpen(false)} />}
    </div>
  )
}

function ParcelDeleteDialog({ parcel, onDelete, onClose, onDeleted }: {
  parcel: Pick<Parcel, "id" | "trackingNumber" | "status">
  onDelete: (id: string) => Promise<void>
  onClose: () => void
  onDeleted?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState("")
  const needsEmptyBox = parcel.status === "VERIFIED" || parcel.status === "READY_FOR_COLLECTION"

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    cancel.current?.focus()
  }, [])

  async function remove() {
    if (deleting) return
    setDeleting(true)
    setError("")
    try {
      await onDelete(parcel.id)
      dialog.current?.close()
      onDeleted?.()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We couldn’t confirm the deletion. Check the parcel before trying again.")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <dialog ref={dialog} className="tracking-dialog parcel-delete-dialog" aria-labelledby="resident-delete-parcel"
      onClose={onClose} onCancel={event => { if (deleting) event.preventDefault() }}>
      <h2 id="resident-delete-parcel" className="section-title">Delete this parcel?</h2>
      <p className="mt-3">This will remove <strong>{parcel.trackingNumber}</strong> from your parcels and cancel any unused delivery QR for it.</p>
      {needsEmptyBox && <p className="mt-2">Since delivery has started, the box must be empty, closed and locked.</p>}
      {error && <div className="mt-3"><Alert kind="error">{error}</Alert></div>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button ref={cancel} variant="secondary" disabled={deleting} onClick={() => dialog.current?.close()}>Cancel</Button>
        <Button className="parcel-delete-button" disabled={deleting}
          onClick={() => void remove()}>{deleting ? "Deleting…" : "Delete parcel"}</Button>
      </div>
    </dialog>
  )
}
