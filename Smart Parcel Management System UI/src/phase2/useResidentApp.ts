import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  api,
  type BoxAvailability,
  type DeviceState,
  type ObservedOpeningTime,
  type Parcel,
  type ParcelDetail,
  type ParcelStatus,
  type Resident,
  type WebsiteNotification,
} from "./api"
import { ApiError } from "./apiRequest"

export type Page = "dashboard" | "parcels" | "register" | "detail" | "notifications" | "profile" | "box-management"
export type AuthMode = "login" | "register"
export type AuthValues = {
  fullName?: string
  email: string
  password: string
  rememberMe?: boolean
}
export type ParcelInput = Parameters<typeof api.createParcel>[0]
export type CollectionEvent = "DOOR_OPEN" | "PARCEL_REMOVED" | "DOOR_CLOSED"

/** Frontend state and existing API calls; workflow authority stays on the server. */
export default function useResidentApp(expired = false) {
  const [resident, setResident] = useState<Resident | null>(null)
  const residentId = useRef<string | null>(null)
  residentId.current = resident?.id ?? null
  const [checkingSession, setCheckingSession] = useState(!expired)
  const [authBusy, setAuthBusy] = useState(false)
  const [accessBusy, setAccessBusy] = useState(false)
  const [page, setPage] = useState<Page>("dashboard")
  const [parcels, setParcels] = useState<Parcel[]>([])
  const [parcelSearch, setParcelSearch] = useState("")
  const [parcelFilter, setParcelFilter] = useState<"ALL" | ParcelStatus>("ALL")
  const [notifications, setNotifications] = useState<WebsiteNotification[]>([])
  const [deviceState, setDeviceState] = useState<DeviceState | null>(null)
  const [lastKnownDeviceState, setLastKnownDeviceState] =
    useState<DeviceState | null>(null)
  const [boxAvailability, setBoxAvailability] =
    useState<BoxAvailability | null>(null)
  const [mockControlsEnabled, setMockControlsEnabled] = useState(false)
  const [deviceUnavailable, setDeviceUnavailable] = useState(false)
  const [selectedParcel, setSelectedParcel] = useState<ParcelDetail | null>(
    null,
  )
  const [collectionOpening, setCollectionOpening] = useState<(ObservedOpeningTime & { sessionId: string }) | null>(null)
  const visibleParcelId = page === "detail" ? selectedParcel?.id ?? null : null
  const liveCollection = !mockControlsEnabled && Boolean(visibleParcelId &&
    selectedParcel?.status === "READY_FOR_COLLECTION")
  const liveTracking = deviceState?.source === "DEVICE" &&
    (page === "dashboard" || page === "detail" || page === "parcels" || page === "notifications")
  const visibleParcelIdRef = useRef(visibleParcelId)
  visibleParcelIdRef.current = visibleParcelId
  const parcelReadVersion = useRef(0)
  const parcelRemovalVersion = useRef(0)
  const [loadingData, setLoadingData] = useState(false)
  const [navigationActivity, setNavigationActivity] = useState("")
  const navigationVersion = useRef(0)
  const [error, setError] = useState(expired ? "Your sign-in expired. Sign in again to continue." : "")
  const [refreshError, setRefreshError] = useState("")
  const refreshVersion = useRef(0)
  const pickupInFlight = useRef(false)
  const [success, setSuccess] = useState("")
  const uncertainPickup = useRef<{ id: string; message: string } | null>(null)

  const refreshData = useCallback(
    async (quiet = false) => {
      if (!resident) return
      const version = ++refreshVersion.current
      if (!quiet) setLoadingData(true)
      const removalVersion = parcelRemovalVersion.current
      const detailVersion = visibleParcelId ? ++parcelReadVersion.current : null
      const [parcelResult, notificationResult, deviceResult, detailResult] =
        await Promise.allSettled([
          api.parcels(),
          api.notifications(),
          api.deviceState(),
          visibleParcelId ? api.parcel(visibleParcelId) : Promise.resolve(null),
        ])
      if (residentId.current !== resident.id || version !== refreshVersion.current) return
      setLoadingData(false)
      const failed = [parcelResult, notificationResult, deviceResult, detailResult]
        .some(result => result.status === "rejected")
      setRefreshError(failed
        ? "Some information may be out of date. Check your connection and tap Refresh."
        : "")
      if (removalVersion === parcelRemovalVersion.current) {
        if (parcelResult.status === "fulfilled") setParcels(parcelResult.value.parcels)
        if (notificationResult.status === "fulfilled") setNotifications(notificationResult.value.notifications)
      }
      if (deviceResult.status === "fulfilled") {
        setDeviceState(deviceResult.value.deviceState)
        setLastKnownDeviceState(deviceResult.value.lastKnownDeviceState)
        setBoxAvailability(deviceResult.value.boxAvailability)
        setMockControlsEnabled(deviceResult.value.mockControlsEnabled)
        setDeviceUnavailable(false)
      } else {
        setDeviceState(null)
        setLastKnownDeviceState(null)
        setBoxAvailability(null)
        setMockControlsEnabled(false)
        setDeviceUnavailable(true)
      }
      if (
        visibleParcelId &&
        visibleParcelIdRef.current === visibleParcelId &&
        detailVersion === parcelReadVersion.current
      ) {
        if (detailResult.status === "fulfilled" && detailResult.value) {
          const detail = detailResult.value.parcel
          setSelectedParcel(detail)
          const pending = uncertainPickup.current
          if (pending && pending.id === detail.id && detail.status === "COLLECTED") {
            uncertainPickup.current = null
            setError(previous => previous === pending.message ? "" : previous)
            setSuccess("Pickup confirmed. The parcel is marked as collected.")
          }
        } else if (detailResult.status === "rejected") {
          // Never offer a pickup action based on stale session details.
          setDeviceUnavailable(true)
          if (detailResult.reason instanceof ApiError && detailResult.reason.code === "PARCEL_NOT_FOUND") {
            setSelectedParcel(null)
            setPage("parcels")
            setError(detailResult.reason.message)
          }
        }
      }
    },
    [resident?.id, visibleParcelId],
  )

  useEffect(() => {
    if (expired) return
    let active = true
    api
      .session()
      .then(({ resident: currentResident }) => {
        if (active) setResident(currentResident)
      })
      .catch((requestError: unknown) => {
        if (active) {
          setResident(null)
          if (
            requestError instanceof ApiError &&
            requestError.code !== "AUTHENTICATION_REQUIRED"
          )
            setError(requestError.message)
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false)
      })
    return () => {
      active = false
    }
  }, [expired])

  useEffect(() => {
    if (resident) void refreshData()
  }, [resident?.id, refreshData, liveCollection])

  useEffect(() => {
    if (!resident) return
    // Keep cross-tab parcel updates and server-reported freshness visible.
    let polling = false
    const refresh = () => {
      if (polling || document.hidden) return
      polling = true
      void refreshData(true).finally(() => { polling = false })
    }
    const interval = window.setInterval(refresh, liveCollection ? 1_000 : liveTracking ? 3_000 : 15_000)
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [resident?.id, refreshData, liveCollection, liveTracking])

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.readAt).length,
    [notifications],
  )

  function clearMessages() {
    uncertainPickup.current = null
    setError("")
    setSuccess("")
  }
  function navigate(next: Page) {
    ++navigationVersion.current
    setNavigationActivity("")
    clearMessages()
    setPage(next)
  }

  async function handleAuth(
    mode: AuthMode,
    values: AuthValues,
  ) {
    setAuthBusy(true)
    clearMessages()
    try {
      const result =
        mode === "register"
          ? await api.register({
              fullName: values.fullName ?? "",
              email: values.email,
              password: values.password,
            })
          : await api.login({ email: values.email, password: values.password, rememberMe: values.rememberMe })
      setResident(result.resident)
      setPage("dashboard")
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.code === "LOCAL_OWNER_ONLY")
        return requestError
      if (
        mode === "register" &&
        requestError instanceof ApiError &&
        requestError.code === "EMAIL_ALREADY_REGISTERED"
      ) {
        setError(
          "An account with this email already exists. Choose Sign in below or use another email address.",
        )
      } else if (
        mode === "register" &&
        requestError instanceof ApiError &&
        requestError.code === "INVALID_ACCOUNT_DETAILS"
      ) {
        setError(
          "Check your name and email address. Your password must be between 8 and 128 characters.",
        )
      } else {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Could not complete the sign-in request. Please try again.",
        )
      }
      return requestError instanceof ApiError ? requestError : undefined
    } finally {
      setAuthBusy(false)
    }
  }

  async function openParcel(parcel: Parcel) {
    const request = ++navigationVersion.current
    setNavigationActivity("Opening parcel details…")
    clearMessages()
    try {
      const result = await api.parcel(parcel.id)
      if (request !== navigationVersion.current) return
      setSelectedParcel(result.parcel)
      setPage("detail")
      void refreshData(true)
    } catch (requestError) {
      if (request !== navigationVersion.current) return
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not open parcel details.",
      )
    } finally { if (request === navigationVersion.current) setNavigationActivity("") }
  }

  async function deleteParcel(parcelId: string) {
    const owner = residentId.current
    await api.deleteParcel(parcelId)
    if (!owner || owner !== residentId.current) return

    ++parcelRemovalVersion.current
    setParcels(current => current.filter(parcel => parcel.id !== parcelId))
    setNotifications(current => current.filter(item => item.parcelId !== parcelId))
    if (visibleParcelIdRef.current === parcelId) {
      ++parcelReadVersion.current
      visibleParcelIdRef.current = null
      setSelectedParcel(null)
      navigate("parcels")
    }
    setSuccess("Parcel record deleted.")
  }

  async function handleLogout() {
    ++navigationVersion.current
    setNavigationActivity("Signing out…")
    clearMessages()
    try {
      await api.logout()
      ++refreshVersion.current
      setRefreshError("")
      setResident(null)
      setParcels([])
      setParcelSearch("")
      setParcelFilter("ALL")
      setNotifications([])
      setSelectedParcel(null)
      setDeviceState(null)
      setLastKnownDeviceState(null)
      setBoxAvailability(null)
      setMockControlsEnabled(false)
      setLoadingData(false)
      setPage("dashboard")
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not sign out.",
      )
    } finally { setNavigationActivity("") }
  }

  async function createParcel(input: ParcelInput) {
    clearMessages()
    try {
      const result = await api.createParcel(input)
      setSelectedParcel({
        ...result.parcel,
        statusHistory: [],
        collectionSession: null,
      })
      setPage("detail")
      setSuccess("Parcel registered.")
      try {
        const detail = await api.parcel(result.parcel.id)
        setSelectedParcel(detail.parcel)
      } catch {
        /* Keep the created record visible if the follow-up read is interrupted. */
      }
      await refreshData(true)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not register parcel.",
      )
      return requestError instanceof ApiError ? requestError : undefined
    }
  }

  async function markNotification(id: string, read: boolean) {
    try {
      await api.markNotificationRead(id, read)
      setNotifications((current) =>
        current.map((item) =>
          item.id === id
            ? { ...item, readAt: read ? new Date().toISOString() : null }
            : item,
        ),
      )
      return true
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not update notification.",
      )
      return false
    }
  }

  async function markAllNotifications() {
    try {
      await api.markAllNotificationsRead()
      setNotifications((current) =>
        current.map((item) => ({
          ...item,
          readAt: item.readAt ?? new Date().toISOString(),
        })),
      )
      return true
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not update notifications.",
      )
      return false
    }
  }

  async function reloadParcel(parcelId: string) {
    const version = ++parcelReadVersion.current
    const owner = residentId.current
    const result = await api.parcel(parcelId)
    if (
      owner !== residentId.current ||
      visibleParcelIdRef.current !== parcelId ||
      version !== parcelReadVersion.current
    ) return
    setSelectedParcel(result.parcel)
    setParcels((current) =>
      current.map((parcel) =>
        parcel.id === result.parcel.id
          ? { ...parcel, ...result.parcel }
          : parcel,
      ),
    )
  }

  async function refreshVisible() {
    clearMessages()
    await refreshData()
  }

  async function startCollection(parcelId: string) {
    if (accessBusy || pickupInFlight.current) return
    pickupInFlight.current = true
    setAccessBusy(true)
    clearMessages()
    const started = performance.now()
    try {
      const result = await api.startCollection(parcelId)
      if (residentId.current !== resident?.id) return
      ++parcelReadVersion.current
      // Render the acknowledged opening immediately, even on a slow detail refresh.
      setCollectionOpening(result.openingTime
        ? { ...result.openingTime, sessionId: result.session.id, localStartedAt: started } : null)
      setSelectedParcel(value => value?.id === parcelId ? {
        ...value, collectionSession: { ...result.session, doorOpenedAt: null, doorClosedAt: null,
          parcelRemovedAt: null, lockSucceededAt: null },
      } : value)
      if (mockControlsEnabled) setSuccess("Practice pickup is ready.")
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not start collection.")
    } finally {
      await refreshData(true)
      pickupInFlight.current = false
      setAccessBusy(false)
    }
  }

  async function collectionEvent(sessionId: string, event: CollectionEvent) {
    if (!selectedParcel || accessBusy) return
    setAccessBusy(true)
    clearMessages()
    try {
      await api.collectionEvent(sessionId, event)
      await reloadParcel(selectedParcel.id)
      await refreshData(true)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not complete the simulation step.",
      )
      // An expired session can still relock; read the resulting state even
      // when the backend correctly rejects workflow completion.
      await refreshData(true)
    } finally {
      setAccessBusy(false)
    }
  }

  async function confirmCollection(parcelId: string, sessionId: string, confirmRemoved = false) {
    if (accessBusy || pickupInFlight.current) return
    pickupInFlight.current = true
    setAccessBusy(true)
    clearMessages()
    try {
      const receipt = await api.confirmCollection(parcelId, sessionId, confirmRemoved)
      if (residentId.current !== resident?.id) return
      if (receipt.parcelStatus !== "COLLECTED") throw new Error("Check the parcel status before trying again.")
      ++parcelReadVersion.current
      ++parcelRemovalVersion.current
      setSelectedParcel(value => value?.id === parcelId
        ? { ...value, status: "COLLECTED", updatedAt: receipt.completedAt, collectionSession: null } : value)
      setParcels(current => current.map(item => item.id === parcelId
        ? { ...item, status: "COLLECTED", updatedAt: receipt.completedAt } : item))
      setSuccess("Parcel marked as picked up.")
    } catch (requestError) {
      if (residentId.current !== resident?.id || visibleParcelIdRef.current !== parcelId) return
      const message = requestError instanceof Error ? requestError.message : "Could not confirm collection."
      if (requestError instanceof ApiError && (requestError.status === 0 ||
        requestError.status >= 500 || requestError.code === "INVALID_RESPONSE" ||
        requestError.code === "COLLECTION_ALREADY_CONFIRMED")) {
        uncertainPickup.current = { id: parcelId, message }
      }
      setError(message)
    } finally {
      // Reconcile a lost response with a read. Never repeat a confirmation.
      await refreshData(true)
      pickupInFlight.current = false
      setAccessBusy(false)
    }
  }

  async function initializeMockBox() {
    if (accessBusy) return
    setAccessBusy(true)
    clearMessages()
    try {
      const result = await api.initializeMockBox()
      setDeviceState(result.deviceState)
      setBoxAvailability(result.boxAvailability)
      setMockControlsEnabled(result.simulated)
      setDeviceUnavailable(false)
      await refreshData(true)
      setSuccess("Mock box initialized: empty, closed and locked.")
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not initialize mock box.",
      )
    } finally {
      setAccessBusy(false)
    }
  }

  async function restoreOccupiedMockScenario(parcelId: string) {
    if (accessBusy) return
    setAccessBusy(true)
    clearMessages()
    try {
      const result = await api.restoreOccupiedMockScenario(parcelId)
      setDeviceState(result.deviceState)
      setBoxAvailability(result.boxAvailability)
      setMockControlsEnabled(result.simulated)
      setDeviceUnavailable(false)
      await refreshData(true)
      setSuccess(
        `Occupied mock scenario restored for ${result.parcel.trackingNumber}. This is a simulation; parcel and session records are unchanged.`,
      )
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not restore the occupied mock scenario.",
      )
    } finally {
      setAccessBusy(false)
    }
  }

  async function updateProfile(input: Parameters<typeof api.updateProfile>[0]) {
    const result = await api.updateProfile(input)
    if (residentId.current === result.resident.id) setResident(result.resident)
    return result.testAccepted
  }

  return {
    resident,
    checkingSession,
    authBusy,
    accessBusy,
    page,
    parcels,
    parcelSearch,
    parcelFilter,
    setParcelSearch,
    setParcelFilter,
    notifications,
    deviceState,
    lastKnownDeviceState,
    boxAvailability,
    mockControlsEnabled,
    deviceUnavailable,
    selectedParcel,
    loadingData,
    navigationActivity,
    error,
    refreshError,
    success,
    unreadCount,
    clearMessages,
    navigate,
    handleAuth,
    openParcel,
    deleteParcel,
    handleLogout,
    createParcel,
    markNotification,
    markAllNotifications,
    refreshVisible,
    startCollection,
    collectionEvent,
    collectionOpening: collectionOpening?.sessionId === selectedParcel?.collectionSession?.id ? collectionOpening : null,
    confirmCollection,
    initializeMockBox,
    restoreOccupiedMockScenario,
    updateProfile,
  }
}
