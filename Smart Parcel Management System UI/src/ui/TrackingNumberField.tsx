import { useRef } from "react"
import TrackingCamera from "../phase3/TrackingCamera"
import { Field } from "./common"

export default function TrackingNumberField({ value, onChange, error, hint, disabled }: {
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: string
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <div className="tracking-entry">
      <Field label="Tracking number" hint={hint} error={error}>
        <input ref={inputRef} className="field-input mono" name="trackingNumber" required maxLength={128}
          autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={disabled} value={value}
          onChange={event => onChange(event.target.value)} />
      </Field>
      <TrackingCamera disabled={disabled} onManual={() => inputRef.current?.focus({ preventScroll: true })} onNumber={number => {
        onChange(number)
        inputRef.current?.focus({ preventScroll: true })
      }} />
    </div>
  )
}
