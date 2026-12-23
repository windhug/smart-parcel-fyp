import { useEffect, useState } from "react"
import useResidentApp from "./useResidentApp"
import AuthScreen from "../ui/AuthScreen"
import ResidentShell from "../ui/ResidentShell"
import Dashboard from "../ui/Dashboard"
import { ParcelDetailPage, ParcelsPage } from "../ui/ParcelViews"
import ParcelForm from "../ui/ParcelForm"
import { ProfilePage } from "../ui/AccountViews"
import NotificationsPage from "../ui/NotificationsPage"
import BoxManagement from "../ui/BoxManagement"
import { Alert, Button, EmptyState } from "../ui/common"

export default function ResidentApp() {
  // Remount the whole signed-in tree so delayed requests from the previous
  // account cannot write private details into a new sign-in.
  const [generation, setGeneration] = useState(0)
  useEffect(() => {
    const expire = () => setGeneration(value => value + 1)
    window.addEventListener("guardian:session-ended", expire)
    return () => window.removeEventListener("guardian:session-ended", expire)
  }, [])
  return <ResidentSession key={generation} expired={generation > 0} />
}

function ResidentSession({ expired }: { expired: boolean }) {
  const app = useResidentApp(expired)
  if (app.checkingSession)
    return (
      <main className="auth-page text-muted" role="status">
        Checking your sign-in…
      </main>
    )
  if (!app.resident)
    return (
      <AuthScreen
        onSubmit={app.handleAuth}
        busy={app.authBusy}
        error={app.error}
        onModeChange={app.clearMessages}
      />
    )

  const deviceProps = {
    state: app.deviceState,
    lastKnownDeviceState: app.lastKnownDeviceState,
    availability: app.boxAvailability,
    unavailable: app.deviceUnavailable,
    onManage: () => app.navigate("box-management"),
  }

  return (
    <ResidentShell
      resident={app.resident}
      page={app.page}
      unreadCount={app.unreadCount}
      loading={app.loadingData}
      navigationActivity={app.navigationActivity}
      onNavigate={app.navigate}
      onLogout={app.handleLogout}
      onRefresh={app.refreshVisible}
    >
      {app.error && <Alert kind="error">{app.error}</Alert>}
      {app.refreshError && <Alert kind="error">{app.refreshError}</Alert>}
      {app.success && <Alert kind="success">{app.success}</Alert>}
      {app.page === "dashboard" && (
        <Dashboard
          parcels={app.parcels}
          notifications={app.notifications}
          deviceProps={deviceProps}
          mockControlsEnabled={app.mockControlsEnabled}
          busy={app.accessBusy}
          onInitializeMock={app.initializeMockBox}
          onRestoreOccupiedMock={app.restoreOccupiedMockScenario}
          onRegister={() => app.navigate("register")}
          onOpen={app.openParcel}
          onSeeParcels={() => app.navigate("parcels")}
          onSeeReadyParcels={() => {
            app.setParcelSearch("")
            app.setParcelFilter("READY_FOR_COLLECTION")
            app.navigate("parcels")
          }}
          onSeeNotifications={() => app.navigate("notifications")}
        />
      )}
      {app.page === "parcels" && (
        <ParcelsPage
          parcels={app.parcels}
          search={app.parcelSearch}
          filter={app.parcelFilter}
          onSearchChange={app.setParcelSearch}
          onFilterChange={app.setParcelFilter}
          onOpen={app.openParcel}
          onDelete={app.deleteParcel}
          onRegister={() => app.navigate("register")}
        />
      )}
      {app.page === "register" && (
        <ParcelForm
          onSubmit={app.createParcel}
          onCancel={() => app.navigate("parcels")}
        />
      )}
      {app.page === "detail" && app.selectedParcel && (
        <ParcelDetailPage
          parcel={app.selectedParcel}
          deviceProps={deviceProps}
          mockControlsEnabled={app.mockControlsEnabled}
          busy={app.accessBusy}
          onBack={() => app.navigate("parcels")}
          onDelete={app.deleteParcel}
          onStartCollection={app.startCollection}
          openingTime={app.collectionOpening}
          onCollectionEvent={app.collectionEvent}
          onConfirmCollection={app.confirmCollection}
        />
      )}
      {app.page === "detail" && !app.selectedParcel && (
        <section className="panel">
          <EmptyState
            title="Parcel unavailable"
            message="Select a parcel from your list."
            action={
              <Button
                variant="secondary"
                onClick={() => app.navigate("parcels")}
              >
                Back to parcels
              </Button>
            }
          />
        </section>
      )}
      {app.page === "notifications" && (
        <NotificationsPage
          notifications={app.notifications}
          onMark={app.markNotification}
          onMarkAll={app.markAllNotifications}
        />
      )}
      {app.page === "box-management" && (
        <BoxManagement onBack={() => app.navigate("dashboard")} onChange={app.refreshVisible} />
      )}
      {app.page === "profile" && (
        <ProfilePage resident={app.resident} onSave={app.updateProfile} onLogout={app.handleLogout}
          onHome={() => app.navigate("dashboard")} />
      )}
    </ResidentShell>
  )
}
