import { useState, type FormEvent } from "react"
import type { ParcelInput } from "../phase2/useResidentApp"
import { Button, Field, PageHeading } from "./common"

export default function ParcelForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (input: ParcelInput) => Promise<void>
  onCancel: () => void
}) {
  const [trackingNumber, setTrackingNumber] = useState("")
  const [senderName, setSenderName] = useState("")
  const [courierService, setCourierService] = useState("")
  const [category, setCategory] = useState("")
  const [expectedDeliveryAt, setExpectedDeliveryAt] = useState("")
  const [comments, setComments] = useState("")
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    try {
      await onSubmit({
        trackingNumber,
        senderName,
        courierService,
        category: category.trim() || null,
        expectedDeliveryAt: expectedDeliveryAt || null,
        comments: comments.trim() || null,
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="max-w-[800px]">
      <PageHeading
        title="Register parcel"
        description="Add an expected parcel to your records."
      />
      <form onSubmit={submit} className="panel panel-body">
        <div className="form-grid">
          <Field
            label="Tracking number"
            hint="Must be unique, including parcels already collected."
          >
            <input
              className="field-input mono"
              required
              maxLength={128}
              value={trackingNumber}
              onChange={(event) => setTrackingNumber(event.target.value)}
            />
          </Field>
          <Field label="Sender name">
            <input
              className="field-input"
              required
              maxLength={120}
              value={senderName}
              onChange={(event) => setSenderName(event.target.value)}
            />
          </Field>
          <Field label="Courier service">
            <input
              className="field-input"
              required
              maxLength={120}
              value={courierService}
              onChange={(event) => setCourierService(event.target.value)}
            />
          </Field>
          <Field label="Category" optional>
            <input
              className="field-input"
              maxLength={80}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="e.g. Documents"
            />
          </Field>
          <Field label="Expected delivery date" optional>
            <input
              className="field-input"
              type="date"
              value={expectedDeliveryAt}
              onChange={(event) => setExpectedDeliveryAt(event.target.value)}
            />
          </Field>
        </div>
        <div className="mt-5">
          <Field label="Comments" optional>
            <textarea
              className="field-input"
              rows={3}
              maxLength={1000}
              value={comments}
              onChange={(event) => setComments(event.target.value)}
            />
          </Field>
        </div>
        <div className="form-actions">
          <Button variant="secondary" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving…" : "Register parcel"}
          </Button>
        </div>
      </form>
    </div>
  )
}
