import { useEffect, useRef, useState, type FormEvent } from "react"
import type { Resident, WebsiteNotification, api } from "../phase2/api"
import { ApiError } from "../phase2/apiRequest"
import {
  Alert,
  Avatar,
  Button,
  EmptyState,
  Field,
  PageHeading,
  formatDate,
} from "./common"

export function NotificationsPage({
  notifications,
  onMark,
  onMarkAll,
}: {
  notifications: WebsiteNotification[]
  onMark: (id: string, read: boolean) => Promise<boolean>
  onMarkAll: () => Promise<boolean>
}) {
  const [filter, setFilter] = useState<"ALL" | "UNREAD">("ALL")
  const pendingRef = useRef(new Set<string>())
  const markAllRef = useRef(false)
  const selectedFilterRef = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [markingAll, setMarkingAll] = useState(false)
  const [feedback, setFeedback] = useState("")

  async function mark(id: string, read: boolean, button: HTMLButtonElement) {
    if (markAllRef.current || pendingRef.current.has(id)) return
    const restoreFocus = read && filter === "UNREAD" && document.activeElement === button
    pendingRef.current.add(id)
    setPending(new Set(pendingRef.current))
    setFeedback("Updating notification…")
    try {
      const updated = await onMark(id, read)
      setFeedback(updated ? `Notification marked as ${read ? "read" : "unread"}.` : "Notification could not be updated. See the error message.")
      if (updated && restoreFocus) selectedFilterRef.current?.focus()
    } finally {
      pendingRef.current.delete(id)
      setPending(new Set(pendingRef.current))
    }
  }

  async function markAll(button: HTMLButtonElement) {
    if (markAllRef.current || pendingRef.current.size) return
    const restoreFocus = document.activeElement === button
    markAllRef.current = true
    setMarkingAll(true)
    setFeedback("Marking all notifications as read…")
    try {
      const updated = await onMarkAll()
      setFeedback(updated ? "All notifications marked as read." : "Notifications could not be updated. See the error message.")
      if (updated && restoreFocus) selectedFilterRef.current?.focus()
    } finally {
      markAllRef.current = false
      setMarkingAll(false)
    }
  }
  const visible =
    filter === "UNREAD"
      ? notifications.filter((item) => !item.readAt)
      : notifications
  const unread = notifications.filter((item) => !item.readAt).length
  return (
    <div className="max-w-[1000px]">
      <PageHeading
        title="Notifications"
        description="Delivery, collection and account updates."
        action={
          <Button
            variant="secondary"
            onClick={(event) => markAll(event.currentTarget)}
            disabled={unread === 0 || markingAll || pending.size > 0}
            aria-busy={markingAll}
          >
            {markingAll ? "Marking all as read…" : "Mark all as read"}
          </Button>
        }
      />
      <div className="tabs" aria-label="Notification filters">
        {(["ALL", "UNREAD"] as const).map((value) => (
          <button
            key={value}
            ref={value === filter ? selectedFilterRef : undefined}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {value === "ALL"
              ? `All (${notifications.length})`
              : `Unread (${unread})`}
          </button>
        ))}
      </div>
      <p className="sr-only" role="status">{feedback}</p>
      <section className="panel notification-list">
        {visible.length ? (
          visible.map((item) => (
            <article
              key={item.id}
              className={`notification-item ${
                item.readAt ? "" : "notification-unread"
              }`}
            >
              <div className="notification-heading">
                <h2>{item.title}</h2>
                <time>{formatDate(item.createdAt, true)}</time>
              </div>
              <p className="notification-message">{item.message}</p>
              <div className="notification-actions">
                <span className="badge">{item.category.toLowerCase()}</span>
                <span className="text-small text-muted">
                  {item.readAt ? "Read" : "Unread"}
                </span>
                <button
                  className="text-link"
                  onClick={(event) => mark(item.id, !item.readAt, event.currentTarget)}
                  disabled={markingAll || pending.has(item.id)}
                  aria-busy={pending.has(item.id)}
                >
                  {pending.has(item.id) ? "Updating…" : item.readAt ? "Mark unread" : "Mark as read"}
                </button>
              </div>
            </article>
          ))
        ) : (
          <EmptyState
            title={
              filter === "UNREAD"
                ? "No unread notifications"
                : "No notifications"
            }
            message="Updates will appear when parcel events are recorded."
          />
        )}
      </section>
    </div>
  )
}

export function ProfilePage({
  resident,
  onSave,
}: {
  resident: Resident
  onSave: (input: Parameters<typeof api.updateProfile>[0]) => Promise<void>
}) {
  const [fullName, setFullName] = useState(resident.fullName)
  const [email, setEmail] = useState(resident.email)
  const [telegramChatId, setTelegramChatId] = useState(
    resident.telegramChatId ?? "",
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const [emailError, setEmailError] = useState("")
  useEffect(() => {
    setFullName(resident.fullName)
    setEmail(resident.email)
    setTelegramChatId(resident.telegramChatId ?? "")
  }, [resident.fullName, resident.email, resident.telegramChatId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setError("")
    setEmailError("")
    setSaved(false)
    setSaving(true)
    const changes: Parameters<typeof api.updateProfile>[0] = {}
    if (fullName.trim() !== resident.fullName)
      changes.fullName = fullName.trim()
    if (email.trim().toLowerCase() !== resident.email)
      changes.email = email.trim()
    if (telegramChatId.trim() !== (resident.telegramChatId ?? ""))
      changes.telegramChatId = telegramChatId.trim() || null
    try {
      if (Object.keys(changes).length) await onSave(changes)
      setSaved(true)
    } catch (saveError) {
      const input = form.elements.namedItem("email") as HTMLInputElement | null
      if (form.isConnected && input?.value.trim().toLowerCase() === email.trim().toLowerCase() &&
        saveError instanceof ApiError && saveError.status === 409 && saveError.code === "EMAIL_ALREADY_REGISTERED") {
        setEmailError(saveError.message)
        input.focus()
      }
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not update profile.",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-[800px]">
      <PageHeading title="Profile" description="Resident account details." />
      <form onSubmit={submit} className="panel panel-body">
        <div className="flex items-center gap-3 mb-6 pb-5 border-b border-border">
          <Avatar name={resident.fullName} />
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
        <div className="mt-7 pt-6 border-t border-border">
          <h2 className="section-title mb-1">Telegram notifications</h2>
          <p className="text-xs text-muted mb-4">
            Optional. Bot setup and destination verification are handled
            separately for the prototype.
          </p>
          <div className="max-w-[360px]">
            <Field
              label="Telegram chat ID"
              optional
              hint="Start the project bot first, then use the numeric chat ID for your private chat."
            >
              <input
                className="field-input"
                maxLength={128}
                value={telegramChatId}
                onChange={(event) => {
                  setTelegramChatId(event.target.value)
                  setSaved(false)
                }}
              />
            </Field>
          </div>
        </div>
        {error && (
          <div className="mt-5">
            <Alert kind="error">{error}</Alert>
          </div>
        )}
        {saved && (
          <div className="mt-5">
            <Alert kind="success">Profile saved.</Alert>
          </div>
        )}
        <div className="form-actions">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  )
}
