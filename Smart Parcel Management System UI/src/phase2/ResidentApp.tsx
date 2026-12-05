import useResidentApp from "./useResidentApp"
import AuthScreen from "../ui/AuthScreen"
import ResidentShell from "../ui/ResidentShell"
import Dashboard from "../ui/Dashboard"
import { ParcelDetailPage, ParcelsPage } from "../ui/ParcelViews"
import ParcelForm from "../ui/ParcelForm"
import { NotificationsPage, ProfilePage } from "../ui/AccountViews"
import { Alert, Button, EmptyState } from "../ui/common"

export default function ResidentApp() {
  const app = useResidentApp()
  if (app.checkingSession)
    return (
      <main className="auth-page text-muted" role="status">
        Loading session…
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
  }

  return (
    <ResidentShell
      resident={app.resident}
      page={app.page}
      unreadCount={app.unreadCount}
      loading={app.loadingData}
      onNavigate={app.navigate}
      onLogout={app.handleLogout}
      onRefresh={app.refreshVisible}
    >
      {app.error && <Alert kind="error">{app.error}</Alert>}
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
          onStartCollection={app.startCollection}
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
      {app.page === "profile" && (
        <ProfilePage resident={app.resident} onSave={app.updateProfile} />
      )}
    </ResidentShell>
  )
}
