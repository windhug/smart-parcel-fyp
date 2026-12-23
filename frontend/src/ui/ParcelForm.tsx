import { useState, type FormEvent } from "react"
import type { ParcelInput } from "../phase2/useResidentApp"
import type { ApiError } from "../phase2/apiRequest"
import { Button, Field, PageHeading } from "./common"
import TrackingNumberField from "./TrackingNumberField"

const courierServices = [
  "SPX Express", "J&T Express", "Pos Laju", "Ninja Van", "GDEX",
  "DHL eCommerce", "City-Link Express", "Skynet", "KEX Express",
  "Line Clear Express", "Teleport", "Aramex", "DHL Express", "FedEx", "UPS",
]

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
  const [otherCourierService, setOtherCourierService] = useState("")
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
        courierService: courierService === "other" ? otherCourierService.trim() : courierService,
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
        description="Add a parcel you’re expecting."
      />
      <form onSubmit={submit} className="panel panel-body">
        <div className="form-grid">
          <TrackingNumberField
            hint="Use the number on the shipping label or in your order details."
            error={trackingError}
            disabled={submitting}
            value={trackingNumber}
            onChange={value => { setTrackingNumber(value); setTrackingError("") }}
          />
          <Field label="Sender name">
            <input
              className="field-input"
              required
              maxLength={120}
              value={senderName}
              onChange={(event) => setSenderName(event.target.value)}
            />
          </Field>
          <Field label="Delivery company">
            <select
              className="field-input"
              name="courierService"
              required
              value={courierService}
              onChange={(event) => setCourierService(event.target.value)}
            >
              <option value="" disabled>Choose a delivery company</option>
              {courierServices.map((courier) => <option key={courier}>{courier}</option>)}
              <option value="other">Other</option>
            </select>
          </Field>
          {courierService === "other" && (
            <Field label="Delivery company name">
              <input
                className="field-input"
                name="otherCourierService"
                required
                pattern={".*\\S.*"}
                maxLength={120}
                value={otherCourierService}
                onChange={(event) => setOtherCourierService(event.target.value)}
              />
            </Field>
          )}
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
