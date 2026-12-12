import { useEffect, useRef, useState } from "react"
import type { WebsiteNotification } from "../phase2/api"
import { Button, EmptyState, PageHeading, formatDate } from "./common"

const pageSize = 6
const categories = {
  DELIVERY: { label: "Delivery", tone: "blue" },
  COLLECTION: { label: "Collection", tone: "green" },
  SECURITY: { label: "Security", tone: "red" },
  SYSTEM: { label: "System", tone: "slate" },
} as const

export default function NotificationsPage({
  notifications,
  onMark,
  onMarkAll,
}: {
  notifications: WebsiteNotification[]
  onMark: (id: string, read: boolean) => Promise<boolean>
  onMarkAll: () => Promise<boolean>
}) {
  const [filter, setFilter] = useState<"NEW" | "ALL">("NEW")
  const [page, setPage] = useState(1)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [feedback, setFeedback] = useState("")
  const pendingRef = useRef(new Set<string>())
  const selectedFilterRef = useRef<HTMLButtonElement>(null)
  const inboxRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLElement>(null)
  const unreadItems = notifications.filter((item) => !item.readAt)
  const visible = filter === "NEW" ? unreadItems : notifications
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize))
  const activePage = Math.min(page, pageCount)
  const first = (activePage - 1) * pageSize
  const pageItems = visible.slice(first, first + pageSize)
  const markingAll = pending.has("all")

  useEffect(() => {
    if (page > pageCount) setPage(pageCount)
  }, [page, pageCount])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [filter, activePage])

  function show(next: "NEW" | "ALL") {
    setFilter(next)
    setPage(1)
  }

  function changePage(next: number) {
    setPage(next)
    listRef.current?.focus({ preventScroll: true })
    if (window.matchMedia("(max-width: 639px)").matches) {
      inboxRef.current?.scrollIntoView({ block: "start" })
    }
  }

  async function update(id: string, action: () => Promise<boolean>, button: HTMLButtonElement, removesFocus: boolean) {
    const requests = pendingRef.current
    if (requests.has("all") || requests.has(id) || (id === "all" && requests.size > 0)) return
    requests.add(id)
    setPending(new Set(requests))
    setFeedback("Updating notifications…")
    const restoreFocus = removesFocus && document.activeElement === button
    try {
      const updated = await action()
      setFeedback(updated ? "Notifications updated." : "Notifications could not be updated.")
      if (updated && restoreFocus && (document.activeElement === button || document.activeElement === document.body))
        selectedFilterRef.current?.focus()
    } finally {
      requests.delete(id)
      setPending(new Set(requests))
    }
  }

  return (
    <div className="notification-inbox" ref={inboxRef} tabIndex={-1} role="region" aria-label="Notification inbox">
      <PageHeading title="Notifications" action={unreadItems.length > 0 && (
        <Button
          variant="ghost"
          disabled={pending.size > 0}
          aria-busy={markingAll}
          onClick={(event) => void update("all", onMarkAll, event.currentTarget, true)}
        >
          {markingAll ? "Updating…" : "Mark all as seen"}
        </Button>
      )} />
      <div className="inbox-toolbar">
        <div className="inbox-filters" role="group" aria-label="Notification filters">
          {(["NEW", "ALL"] as const).map((value) => (
            <button
              key={value}
              type="button"
              ref={value === filter ? selectedFilterRef : undefined}
              aria-pressed={value === filter}
              onClick={() => show(value)}
            >
              {value === "NEW" ? "New" : "All"}
              <span className="inbox-count">{value === "NEW" ? unreadItems.length : notifications.length}</span>
            </button>
          ))}
        </div>
        {visible.length > 0 && <p className="inbox-range">
          {first + 1}–{first + pageItems.length} of {visible.length}
        </p>}
      </div>
      <p className="sr-only" role="status">{feedback}</p>
      <div className="panel notification-frame">
        <section className="notification-list" ref={listRef} tabIndex={0}
          aria-label={filter === "NEW" ? "New notifications" : "All notifications"}>
          {pageItems.length ? (
            <div className="inbox-page" key={`${filter}:${activePage}`}>
              {pageItems.map((item) => {
                const isNew = !item.readAt
                const category = categories[item.category]
                const label = isNew ? "Mark as seen" : "Mark as new"
                return (
                  <article key={item.id} className={`notification-item${isNew ? " notification-unread" : ""}`}>
                    <details className="notification-details">
                      <summary className="notification-summary">
                        <span className="notification-summary-text">
                          <span className="notification-title">{item.title}</span>
                          <span className="notification-meta">
                            <span className={`notice-kind tone-${category.tone}`}>{category.label}</span>
                            <time dateTime={item.createdAt}>{formatDate(item.createdAt, true)}</time>
                          </span>
                        </span>
                        <span className="notification-chevron" aria-hidden="true" />
                      </summary>
                      <p className="notification-message">{item.message}</p>
                    </details>
                    <button
                      type="button"
                      className="notification-state"
                      aria-label={`${label}: ${item.title}`}
                      title={label}
                      disabled={markingAll || pending.has(item.id)}
                      aria-busy={pending.has(item.id)}
                      onClick={(event) => void update(item.id, () => onMark(item.id, isNew), event.currentTarget, filter === "NEW")}
                    >
                      <span className={`notification-dot${isNew ? " is-new" : ""}`} aria-hidden="true" />
                    </button>
                  </article>
                )
              })}
            </div>
          ) : (
            <EmptyState
              title={notifications.length ? "You're caught up" : "No notifications yet"}
              message={notifications.length ? "You have no new notifications." : "Delivery and collection updates will appear here."}
              action={notifications.length > 0 &&
                <Button variant="secondary" onClick={() => show("ALL")}>View all notifications</Button>}
            />
          )}
        </section>
        <nav className="inbox-pagination" aria-label="Notification pages" data-single-page={pageCount === 1}>
          <Button variant="secondary" disabled={activePage === 1} onClick={() => changePage(activePage - 1)}>Previous page</Button>
          <p aria-live="polite">{visible.length ? `Page ${activePage} of ${pageCount}` : "0 notifications"}</p>
          <Button variant="secondary" disabled={activePage === pageCount} onClick={() => changePage(activePage + 1)}>Next page</Button>
        </nav>
      </div>
    </div>
  )
}
