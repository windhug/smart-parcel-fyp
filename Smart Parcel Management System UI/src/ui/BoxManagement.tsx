import { useEffect, useRef, useState } from "react"
import type { ParcelStatus } from "../phase2/api"
import { requestApi } from "../phase2/apiRequest"
import { Alert, Button, EmptyState, StatusBadge, formatDate } from "./common"

type ManagedParcel = {
  id: string
  trackingNumber: string
  courierService: string
  status: ParcelStatus
  createdAt: string
  resident: { fullName: string; email: string }
}

type Management = {
  parcels: ManagedParcel[]
  boxProblem: string | null
  accessInProgress: boolean
  qrWaiting: boolean
}

export default function BoxManagement({ onBack, onChange }: {
  onBack: () => void
  onChange: () => Promise<void>
}) {
  const [management, setManagement] = useState<Management | null>(null)
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState<ManagedParcel | null>(null)
  const [busy, setBusy] = useState<"load" | "reset" | "delete" | null>("load")
  const [feedback, setFeedback] = useState<{ message: string; kind: "success" | "error" } | null>(null)
  const [deleteError, setDeleteError] = useState("")
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLHeadingElement>(null)

  async function load(signal?: AbortSignal) {
    const data = await requestApi<Management>("/box-owner/management", { signal })
    if (!signal?.aborted) setManagement(data)
    return data
  }

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal).catch((failure: Error) => {
      if (!controller.signal.aborted) setFeedback({ message: failure.message, kind: "error" })
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(null)
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (selected && !dialog.current?.open) {
      dialog.current?.showModal()
      cancel.current?.focus()
    }
  }, [selected])

  async function run(action: "load" | "reset" | "delete") {
    const parcel = selected
    if (busy || (action === "delete" && !parcel)) return
    setBusy(action)
    setFeedback(null)
    setDeleteError("")
    try {
      if (action === "reset") await requestApi("/box-owner/management/reset", { method: "POST" })
      if (action === "delete" && parcel) {
        await requestApi(`/box-owner/management/parcels/${encodeURIComponent(parcel.id)}`, { method: "DELETE" })
        setManagement(current => current && { ...current, parcels: current.parcels.filter(item => item.id !== parcel.id) })
        dialog.current?.close()
        results.current?.focus()
      }
      if (action !== "load") void onChange()
      const current = await load().catch((failure: Error) => {
        if (action === "load") throw failure
        return null
      })
      if (action === "reset") setFeedback({ kind: "success", message: "Box reset. Any unused delivery QR was cancelled." })
      if (action === "delete" && parcel) setFeedback({ kind: "success", message: `Parcel ${parcel.trackingNumber} was deleted.` })
      if (action !== "load" && !current) {
        setManagement(null)
        setFeedback(previous => previous && { ...previous, message: `${previous.message} Use Check box to update this page.` })
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Something went wrong. Check the page before retrying."
      if (action === "delete") setDeleteError(message)
      else setFeedback({ message, kind: "error" })
    } finally {
      setBusy(null)
    }
  }

  const query = search.trim().toLowerCase()
  const waiting = management?.parcels.filter(parcel => parcel.status === "READY_FOR_COLLECTION") ?? []
  const visible = management?.parcels
    .filter(parcel => [parcel.trackingNumber, parcel.resident.fullName, parcel.resident.email, parcel.courierService]
      .some(value => value.toLowerCase().includes(query)))
    .sort((a, b) => Number(b.status === "READY_FOR_COLLECTION") - Number(a.status === "READY_FOR_COLLECTION")) ?? []
  const ready = management && !management.accessInProgress && !management.boxProblem && !waiting.length && !management.qrWaiting

  return (
    <div className="grid gap-5">
      <header className="page-heading">
        <div><h1>Box management</h1><p>Check the box and manage parcel records from all accounts.</p></div>
        <Button variant="secondary" onClick={onBack}>Back to dashboard</Button>
      </header>
      <div aria-live="polite">{feedback && <Alert kind={feedback.kind}>{feedback.message}</Alert>}</div>
      <section className="panel">
        <div className="section-header">
          <h2 className="section-title">Reset box</h2>
          {ready && <span className="badge badge-verified">Ready for delivery</span>}
        </div>
        <div className="panel-body grid gap-3">
          <p>Reset cancels any unused delivery QR. The box must report that it’s empty, closed and locked.</p>
          {management?.boxProblem && <Alert kind="error">{management.boxProblem}</Alert>}
          {management?.accessInProgress && <p>Someone is using the box. Wait for their delivery or pickup to finish.</p>}
          {!!waiting.length && <p><strong>{waiting.length === 1 ? "One parcel record is" : `${waiting.length} parcel records are`} waiting for pickup.</strong> If the box is already empty, delete the stuck record below to allow another delivery.</p>}
          {management?.qrWaiting && <p>A courier has a delivery QR waiting at this box.</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!!busy || !management || !!management.boxProblem || management.accessInProgress || !!waiting.length}
              onClick={() => void run("reset")}>{busy === "reset" ? "Resetting…" : "Reset box"}</Button>
            <Button variant="secondary" disabled={!!busy} onClick={() => void run("load")}>
              {busy === "load" ? "Checking…" : "Check box"}
            </Button>
          </div>
        </div>
      </section>
      <section className="panel">
        <div className="section-header">
          <h2 className="section-title" tabIndex={-1} ref={results}>All parcel records</h2>
          {management && <span className="text-muted text-sm">{visible.length} of {management.parcels.length}</span>}
        </div>
        <div className="panel-body grid gap-3">
          {management && <>
            <label className="grid max-w-md gap-1">
              <span className="font-semibold">Find a parcel</span>
              <input className="field-input" type="search" placeholder="Tracking number, resident or courier"
                value={search} onChange={event => setSearch(event.target.value)} />
            </label>
            {visible.length ? <ul className="box-management-orders">
              {visible.map(parcel => (
                <li key={parcel.id}>
                  <div className="min-w-0">
                    <p className="font-semibold">{parcel.trackingNumber}</p>
                    <p className="text-muted text-sm">{parcel.courierService} · {formatDate(parcel.createdAt)}</p>
                  </div>
                  <div className="min-w-0">
                    <p>{parcel.resident.fullName}</p>
                    <p className="text-muted text-sm">{parcel.resident.email}</p>
                  </div>
                  <div><StatusBadge status={parcel.status} /></div>
                  <Button variant="secondary" disabled={!!busy || management.accessInProgress ||
                    (parcel.status === "READY_FOR_COLLECTION" && !!management.boxProblem)}
                    aria-label={`Delete parcel ${parcel.trackingNumber}`} onClick={() => {
                      setDeleteError("")
                      setSelected(parcel)
                    }}>Delete record</Button>
                </li>
              ))}
            </ul> : <EmptyState title={search ? "No matching parcels" : "No parcel records"}
              message={search ? "Try another tracking number, name or email." : "New parcels will appear here when residents add them."} />}
          </>}
          {!management && busy === "load" && <p role="status">Loading all parcel records…</p>}
        </div>
      </section>
      <dialog className="tracking-dialog parcel-delete-dialog" ref={dialog} aria-labelledby="delete-parcel-title"
        onClose={() => setSelected(null)} onCancel={event => { if (busy === "delete") event.preventDefault() }}>
        <h2 id="delete-parcel-title" className="section-title">Delete this parcel record?</h2>
        {selected && <p className="mt-3">
          <strong>{selected.trackingNumber}</strong> will be removed from the parcel list for {selected.resident.fullName}.
          Any unused delivery QR for it will stop working.
        </p>}
        {deleteError && <div className="mt-3"><Alert kind="error">{deleteError}</Alert></div>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" ref={cancel} disabled={busy === "delete"} onClick={() => dialog.current?.close()}>Cancel</Button>
          <Button className="parcel-delete-button" disabled={busy === "delete"}
            onClick={() => void run("delete")}>{busy === "delete" ? "Deleting…" : "Delete record"}</Button>
        </div>
      </dialog>
    </div>
  )
}
