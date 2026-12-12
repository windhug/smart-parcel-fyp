import { useEffect, useRef, useState, type FormEvent } from "react"
import TelegramSettings from "./TelegramSettings"
import type { Resident, api } from "../phase2/api"
import { ApiError } from "../phase2/apiRequest"
import {
  Alert,
  Avatar,
  Button,
  Field,
  PageHeading,
  formatDate,
} from "./common"

type ProfileChanges = Parameters<typeof api.updateProfile>[0]

export function ProfilePage({
  resident,
  onSave,
  onLogout,
  onHome,
}: {
  resident: Resident
  onSave: (input: ProfileChanges) => Promise<boolean | undefined>
  onLogout: () => Promise<void>
  onHome: () => void
}) {
  const [fullName, setFullName] = useState(resident.fullName)
  const [email, setEmail] = useState(resident.email)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [emailError, setEmailError] = useState("")
  const [pending, setPending] = useState<ProfileChanges | null>(null)
  const [saveError, setSaveError] = useState("")
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const emailInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setFullName(resident.fullName)
    setEmail(resident.email)
  }, [resident.fullName, resident.email])

  useEffect(() => {
    if (!pending || dialog.current?.open) return
    dialog.current?.showModal()
    cancel.current?.focus()
  }, [pending])

  const changes: ProfileChanges = {}
  if (fullName.trim() !== resident.fullName) changes.fullName = fullName.trim()
  if (email.trim().toLowerCase() !== resident.email) changes.email = email.trim().toLowerCase()
  const hasChanges = Object.keys(changes).length > 0
  const review = [
    { label: "Full name", previous: resident.fullName, next: pending?.fullName },
    { label: "Email", previous: resident.email, next: pending?.email },
  ].filter(field => field.next !== undefined)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!hasChanges || pending || saving) return
    setEmailError("")
    setSaveError("")
    setSaved(false)
    setPending(changes)
  }

  async function confirmChanges() {
    if (!pending || saving) return
    setSaving(true)
    setSaveError("")
    try {
      await onSave(pending)
      dialog.current?.close()
      setSaved(true)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409 && failure.code === "EMAIL_ALREADY_REGISTERED") {
        setEmailError(failure.message)
        dialog.current?.close()
        emailInput.current?.focus()
      } else {
        setSaveError(failure instanceof Error ? failure.message : "Could not update profile.")
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-[800px]">
      <PageHeading title="Profile" description="Resident account details." action={
        <Button className="profile-mobile-sign-out" variant="secondary" onClick={onLogout}>Sign out</Button>
      } />
      <form onSubmit={submit} className="panel panel-body">
        <div className="flex items-center gap-3 mb-6 pb-5 border-b border-border">
          <button type="button" className="profile-home" aria-label="Go to Home" title="Go to Home" onClick={onHome}>
            <Avatar name={resident.fullName} />
          </button>
          <div>
            <p className="font-semibold break-words">{resident.fullName}</p>
            <p className="text-xs text-muted">
              Resident since {formatDate(resident.createdAt)}
            </p>
          </div>
        </div>
        <div className="form-grid">
          <Field label="Full name">
            <input
              className="field-input"
              required
              minLength={2}
              maxLength={100}
              value={fullName}
              onChange={(event) => {
                setFullName(event.target.value)
                setSaved(false)
              }}
            />
          </Field>
          <Field label="Email" error={emailError}>
            <input
              ref={emailInput}
              name="email"
              className="field-input"
              required
              type="email"
              maxLength={254}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setEmailError("")
                setSaved(false)
              }}
            />
          </Field>
        </div>
        {saved && (
          <div className="mt-5">
            <Alert kind="success">Profile saved.</Alert>
          </div>
        )}
        <div className="form-actions">
          <Button type="submit" disabled={!hasChanges || saving}>Save changes</Button>
        </div>
      </form>
      <TelegramSettings chat={resident.telegramChatId} disabled={saving || hasChanges} onSave={onSave} />
      <dialog ref={dialog} className="tracking-dialog profile-confirm-dialog" aria-labelledby="profile-confirm-title"
        onClose={() => setPending(null)} onCancel={event => { if (saving) event.preventDefault() }}>
        <h2 id="profile-confirm-title" className="section-title">Save these changes?</h2>
        <dl className="mt-3 grid gap-3">
          {review.map(({ label, previous, next }) => (
            <div key={label} className="border-b border-border pb-2 break-words">
              <dt className="font-semibold">{label}</dt>
              <dd className="text-sm text-muted"><span className="font-medium mr-2">Current</span>{previous || "Not set"}</dd>
              <dd className="text-sm"><span className="font-medium mr-2">New</span>{next || "Not set"}</dd>
            </div>
          ))}
        </dl>
        {saveError && <div className="mt-3"><Alert kind="error">{saveError}</Alert></div>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button ref={cancel} variant="secondary" disabled={saving} onClick={() => dialog.current?.close()}>Cancel</Button>
          <Button disabled={saving} onClick={() => void confirmChanges()}>{saving ? "Saving…" : "Confirm changes"}</Button>
        </div>
      </dialog>
    </div>
  )
}
