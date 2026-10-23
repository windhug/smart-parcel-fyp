import { useEffect, useState, type FormEvent } from "react"
import type { Resident, WebsiteNotification, api } from "../phase2/api"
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
  onMark: (id: string, read: boolean) => Promise<void>
  onMarkAll: () => Promise<void>
}) {
  const [filter, setFilter] = useState<"ALL" | "UNREAD">("ALL")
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
            onClick={onMarkAll}
            disabled={unread === 0}
          >
            Mark all as read
          </Button>
        }
      />
      <div className="tabs" aria-label="Notification filters">
        {(["ALL", "UNREAD"] as const).map((value) => (
          <button
            key={value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {value === "ALL"
              ? `All (${notifications.length})`
              : `Unread (${unread})`}
          </button>
        ))}
      </div>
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
                  onClick={() => onMark(item.id, !item.readAt)}
                >
                  {item.readAt ? "Mark unread" : "Mark as read"}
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
  useEffect(() => {
    setFullName(resident.fullName)
    setEmail(resident.email)
    setTelegramChatId(resident.telegramChatId ?? "")
  }, [resident.fullName, resident.email, resident.telegramChatId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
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
          <Field label="Email">
            <input
              className="field-input"
              required
              type="email"
              maxLength={254}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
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
              hint="Use the destination provided during prototype setup."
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
