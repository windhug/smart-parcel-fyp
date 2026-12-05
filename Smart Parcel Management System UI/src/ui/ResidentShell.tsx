import { useEffect, useRef, useState, type ReactNode } from "react"
import type { Resident } from "../phase2/api"
import type { Page } from "../phase2/useResidentApp"
import { Brand, Button } from "./common"

export default function ResidentShell({
  resident,
  page,
  unreadCount,
  loading,
  onNavigate,
  onLogout,
  onRefresh,
  children,
}: {
  resident: Resident
  page: Page
  unreadCount: number
  loading: boolean
  onNavigate: (page: Page) => void
  onLogout: () => Promise<void>
  onRefresh: () => Promise<void>
  children: ReactNode
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [page])

  useEffect(() => {
    if (!menuOpen) return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    window.addEventListener("keydown", dismiss)
    return () => window.removeEventListener("keydown", dismiss)
  }, [menuOpen])
  const navigation: Array<{
    id: Page
    label: string
  }> = [
    { id: "dashboard", label: "Dashboard" },
    { id: "parcels", label: "Parcels" },
    { id: "register", label: "Register parcel" },
    { id: "notifications", label: "Notifications" },
    { id: "profile", label: "Profile" },
  ]
  const navItems = navigation.map((item) => (
    <button
      key={item.id}
      type="button"
      className="nav-item"
      aria-current={
        page === item.id || (page === "detail" && item.id === "parcels")
          ? "page"
          : undefined
      }
      onClick={() => {
        onNavigate(item.id)
        setMenuOpen(false)
      }}
    >
      <span>{item.label}</span>
      {item.id === "notifications" && unreadCount > 0 && (
        <span className="nav-count" aria-label={`${unreadCount} unread`}>
          {unreadCount}
        </span>
      )}
    </button>
  ))

  return (
    <div className="app-shell">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-4"
      >
        Skip to content
      </a>
      <header className="app-header">
        <div className="header-inner">
          <Brand caption="Resident portal" />
          <div className="header-tools">
            <span className="header-account" title={resident.email}>
              {resident.fullName}
            </span>
            <Button
              variant="ghost"
              disabled={loading}
              onClick={onRefresh}
              aria-label="Refresh records"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </Button>
            <Button className="desktop-sign-out" variant="ghost" onClick={onLogout}>
              Sign out
            </Button>
            <Button
              className="menu-toggle"
              ref={menuButtonRef}
              variant="secondary"
              aria-controls="resident-navigation"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? "Close" : "Menu"}
            </Button>
          </div>
        </div>
        <nav
          id="resident-navigation"
          aria-label="Resident navigation"
          className={`resident-nav ${menuOpen ? "is-open" : ""}`}
        >
          {navItems}
          <button type="button" className="nav-item mobile-sign-out" onClick={onLogout}>
            Sign out
          </button>
        </nav>
      </header>
      <main id="main-content" className="workspace" ref={mainRef} tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
