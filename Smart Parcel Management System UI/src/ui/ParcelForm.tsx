import { useState, type FormEvent } from "react"
import type { ParcelInput } from "../phase2/useResidentApp"
import type { ApiError } from "../phase2/apiRequest"
import { Button, Field, PageHeading } from "./common"

export default function ParcelForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (input: ParcelInput) => Promise<ApiError | undefined>
  onCancel: () => void
}) {
  const [trackingNumber, setTrackingNumber] = useState("")
  const [senderName, setSenderName] = useState("")
  const [courierService, setCourierService] = useState("")
  const [category, setCategory] = useState("")
  const [expectedDeliveryAt, setExpectedDeliveryAt] = useState("")
  const [comments, setComments] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [trackingError, setTrackingError] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setTrackingError("")
    setSubmitting(true)
    try {
      const failure = await onSubmit({
        trackingNumber,
        senderName,
        courierService,
        category: category.trim() || null,
        expectedDeliveryAt: expectedDeliveryAt || null,
        comments: comments.trim() || null,
      })
      const input = form.elements.namedItem("trackingNumber") as HTMLInputElement | null
      if (form.isConnected && input?.value.trim() === trackingNumber.trim() &&
        failure?.status === 409 && failure.code === "TRACKING_NUMBER_ALREADY_USED") {
        setTrackingError(failure.message)
        input.focus()
      }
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
            error={trackingError}
          >
            <input
              className="field-input mono"
              name="trackingNumber"
              required
              maxLength={128}
              value={trackingNumber}
              onChange={(event) => { setTrackingNumber(event.target.value); setTrackingError("") }}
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
