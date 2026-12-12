import { useEffect, useRef, type ReactNode } from "react"
import type { Resident } from "../phase2/api"
import type { Page } from "../phase2/useResidentApp"
import { Brand, Button, PortalSwitch } from "./common"

const pageLabels: Record<Page, string> = {
  dashboard: "Dashboard", parcels: "Parcels", detail: "Parcel details",
  register: "Register parcel", notifications: "Notifications", profile: "Profile", "box-management": "Box management",
}

export default function ResidentShell({
  resident,
  page,
  unreadCount,
  loading,
  navigationActivity,
  onNavigate,
  onLogout,
  onRefresh,
  children,
}: {
  resident: Resident
  page: Page
  unreadCount: number
  loading: boolean
  navigationActivity?: string
  onNavigate: (page: Page) => void
  onLogout: () => Promise<void>
  onRefresh: () => Promise<void>
  children: ReactNode
}) {
  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [page])

  const navigation: Array<{
    id: Page
    label: string
    mobileLabel?: string
  }> = [
    { id: "dashboard", label: "Dashboard", mobileLabel: "Home" },
    { id: "parcels", label: "Parcels" },
    { id: "register", label: "Register parcel", mobileLabel: "Register" },
    { id: "notifications", label: "Notifications", mobileLabel: "Alerts" },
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
      onClick={() => onNavigate(item.id)}
    >
      <span className={item.mobileLabel ? "nav-label-desktop" : undefined}>{item.label}</span>
      {item.mobileLabel && <span className="nav-label-mobile">{item.mobileLabel}</span>}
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
          <a href="/" className="resident-home" aria-label="Parcel Guardian home" onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            onNavigate("dashboard")
            window.scrollTo({ top: 0, behavior: "instant" })
          }}>
            <Brand caption="Resident portal" />
          </a>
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
            <PortalSwitch className="role-switch" href="/courier" label="Courier" pending="Opening Courier…" ariaLabel="Switch to Courier" />
            <Button className="desktop-sign-out" variant="ghost" disabled={navigationActivity === "Signing out…"} onClick={onLogout}>
              {navigationActivity === "Signing out…" ? navigationActivity : "Sign out"}
            </Button>
          </div>
        </div>
        <nav aria-label="Resident navigation" className="resident-nav">
          {navItems}
        </nav>
      </header>
      <main id="main-content" className="workspace" ref={mainRef} tabIndex={-1}>
        <p className={navigationActivity ? "page-feedback inline-progress" : "sr-only"} role="status">
          {navigationActivity || `${pageLabels[page]} opened`}
        </p>
        <div className="page-arrival" key={page}>{children}</div>
      </main>
    </div>
  )
}
