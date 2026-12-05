import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  api,
  type BoxAvailability,
  type DeviceState,
  type Parcel,
  type ParcelDetail,
  type ParcelStatus,
  type Resident,
  type WebsiteNotification,
} from "./api"
import { ApiError } from "./apiRequest"

export type Page = "dashboard" | "parcels" | "register" | "detail" | "notifications" | "profile"
export type AuthMode = "login" | "register"
export type AuthValues = {
  fullName?: string
  email: string
  password: string
}
export type ParcelInput = Parameters<typeof api.createParcel>[0]
export type CollectionEvent = "DOOR_OPEN" | "PARCEL_REMOVED" | "DOOR_CLOSED"

/** Frontend state and existing API calls; workflow authority stays on the server. */
export default function useResidentApp() {
  const [resident, setResident] = useState<Resident | null>(null)
  const residentId = useRef<string | null>(null)
  residentId.current = resident?.id ?? null
  const [checkingSession, setCheckingSession] = useState(true)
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
  const visibleParcelId = page === "detail" ? selectedParcel?.id ?? null : null
  const liveCollection = !mockControlsEnabled && selectedParcel?.collectionSession?.status === "ACTIVE"
  const visibleParcelIdRef = useRef(visibleParcelId)
  visibleParcelIdRef.current = visibleParcelId
  const parcelReadVersion = useRef(0)
  const [loadingData, setLoadingData] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  const refreshData = useCallback(
    async (quiet = false) => {
      if (!resident) return
      if (!quiet) setLoadingData(true)
      const detailVersion = visibleParcelId ? ++parcelReadVersion.current : null
      const [parcelResult, notificationResult, deviceResult, detailResult] =
        await Promise.allSettled([
          api.parcels(),
          api.notifications(),
          api.deviceState(),
          visibleParcelId ? api.parcel(visibleParcelId) : Promise.resolve(null),
        ])
      if (residentId.current !== resident.id) return
      if (parcelResult.status === "fulfilled")
        setParcels(parcelResult.value.parcels)
      else
        setError(
          parcelResult.reason instanceof Error
            ? parcelResult.reason.message
            : "Could not load parcels.",
        )
      if (notificationResult.status === "fulfilled")
        setNotifications(notificationResult.value.notifications)
      else
        setError(
          notificationResult.reason instanceof Error
            ? notificationResult.reason.message
            : "Could not load notifications.",
        )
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
        if (detailResult.status === "fulfilled" && detailResult.value)
          setSelectedParcel(detailResult.value.parcel)
        else if (detailResult.status === "rejected")
          setError(detailResult.reason instanceof Error
            ? `Parcel details could not be refreshed. ${detailResult.reason.message}`
            : "Parcel details could not be refreshed. Displayed details may be out of date. Use Refresh to try again.")
      }
      if (!quiet) setLoadingData(false)
    },
    [resident?.id, visibleParcelId],
  )

  useEffect(() => {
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
  }, [])

  useEffect(() => {
    if (resident) void refreshData()
  }, [resident?.id, refreshData, liveCollection])

  useEffect(() => {
    if (!resident) return
    // Keep cross-tab parcel updates and server-reported freshness visible.
    const refresh = () => {
      void refreshData(true)
    }
    const interval = window.setInterval(refresh, liveCollection ? 1_500 : 15_000)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener("focus", refresh)
    }
  }, [resident?.id, refreshData, liveCollection])

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.readAt).length,
    [notifications],
  )

  function clearMessages() {
    setError("")
    setSuccess("")
  }
  function navigate(next: Page) {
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
          : await api.login({ email: values.email, password: values.password })
      setResident(result.resident)
      setPage("dashboard")
    } catch (requestError) {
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
    clearMessages()
    try {
      const result = await api.parcel(parcel.id)
      setSelectedParcel(result.parcel)
      setPage("detail")
      await refreshData(true)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not open parcel details.",
      )
    }
  }

  async function handleLogout() {
    clearMessages()
    try {
      await api.logout()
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
    }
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
    if (accessBusy) return
    setAccessBusy(true)
    clearMessages()
    try {
      await api.startCollection(parcelId)
      setSuccess(mockControlsEnabled ? "Collection access granted." : "Open the door now. The lock pulse lasts 5 seconds.")
      await reloadParcel(parcelId)
      await refreshData(true)

    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not start collection.",
      )
    } finally {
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

  async function confirmCollection(parcelId: string, sessionId: string) {
    if (accessBusy) return
    setAccessBusy(true)
    clearMessages()
    try {
      await api.confirmCollection(parcelId, sessionId)
      await reloadParcel(parcelId)
      await refreshData(true)
      setSuccess("Collection confirmed.")
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not confirm collection.",
      )
    } finally {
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
    setResident(result.resident)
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
    error,
    success,
    unreadCount,
    clearMessages,
    navigate,
    handleAuth,
    openParcel,
    handleLogout,
    createParcel,
    markNotification,
    markAllNotifications,
    refreshVisible,
    startCollection,
    collectionEvent,
    confirmCollection,
    initializeMockBox,
    restoreOccupiedMockScenario,
    updateProfile,
  }
}
