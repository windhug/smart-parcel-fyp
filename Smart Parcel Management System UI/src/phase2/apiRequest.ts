export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message)
    this.name = "ApiError"
  }
}

type ApiErrorPayload = {
  code: string
  message: string
}

function readApiError(payload: unknown): ApiErrorPayload | null {
  if (typeof payload !== "object" || payload === null || !("error" in payload))
    return null

  const error = payload.error
  if (
    typeof error !== "object" ||
    error === null ||
    !("code" in error) ||
    !("message" in error) ||
    typeof error.code !== "string" ||
    typeof error.message !== "string"
  )
    return null

  return { code: error.code, message: error.message }
}

function responseUnavailable(write: boolean): string {
  return "No usable response was received from the service. Check your connection and whether the application service is available. " +
    (write
      ? "The operation's result is unknown. Check the latest parcel or account state before repeating the action."
      : "Displayed data may be out of date. Try loading it again when the connection is restored.")
}

function explainApiError(error: ApiErrorPayload, path: string, write: boolean): string {
  if (error.code === "INTERNAL_ERROR")
    return "The server encountered an unexpected problem. " + (write
      ? "The operation's result could not be confirmed. Check the latest state before repeating the action."
      : "The requested data could not be loaded. Try again later.")
  if (error.code === "AUTHENTICATION_REQUIRED" || error.code === "SESSION_EXPIRED")
    return "Your sign-in is missing or has expired. Sign in again to continue. If the dashboard is still visible, use Sign out first; displayed data may be out of date."
  if (error.code === "INVALID_CREDENTIALS")
    return "The email and password do not match an account. Check both fields and try signing in again."
  if (error.code === "TRACKING_NUMBER_ALREADY_USED")
    return "This tracking identifier has already been registered, including possibly in collected history. Check your parcel list or use the correct unused identifier."
  if (error.code === "PARCEL_NOT_FOUND")
    return path.startsWith("/courier/")
      ? "This identifier could not be matched to a registered parcel. Check the identifier and ask the Resident to confirm registration before trying again."
      : "This parcel is unavailable to your signed-in account. Return to Parcels and refresh the list."
  const guidance: Record<string, string> = {
    BOX_AWAITING_COLLECTION: "The Resident must complete the existing collection before another delivery can be accepted.",
    BOX_OCCUPIED: "Ask the Resident to check the occupied box. Another delivery cannot start until the box is confirmed empty and secured.",
    BOX_STATE_UNKNOWN: "A new complete device report is needed. The Resident can check Guardian Box status for the missing or stale information.",
    DEVICE_STATE_UNKNOWN: "Check the box and device connection. A new report is required before another access request; the lock state must not be assumed.",
    PARCEL_NOT_PRESENT: "The parcel record alone cannot confirm presence. Check the box and its presence report before requesting access again.",
    BOX_UNAVAILABLE: "Check the door and lock status. Close an open door manually and wait for a report confirming it is closed and locked.",
    ACCESS_SESSION_ACTIVE: "Wait for the existing access session to finish or expire, then check the latest state before trying again.",
    ACCESS_SESSION_EXPIRED: "If the door is open, close it manually. Check that the box is secured before starting another authorized attempt.",
    ACCESS_SESSION_INACTIVE: "If the door is open, close it manually. Check the latest parcel and box state before starting another authorized attempt.",
    RELOCK_FAILED: "Do not assume the box is secured. Check the door and lock on site and obtain a confirmed report before continuing.",
    UNLOCK_FAILED: "Do not assume the lock stayed closed or opened. Check the box and its latest status before requesting access again.",
    BOX_NOT_CONFIRMED_EMPTY: "Check Guardian Box status for parcel presence, door position and lock state before confirming again.",
    COLLECTION_ALREADY_CONFIRMED: "Refresh the parcel details to view the recorded result; do not repeat confirmation.",
    MOCK_EVENTS_DISABLED: "These simulation controls are unavailable in the current server configuration. Ask the project operator to check the development setup.",
    MOCK_EMPTY_INIT_CONFLICT: "Empty initialization was blocked because a parcel is waiting for collection. Use Restore occupied mock scenario only when exactly one parcel has a completed delivery record.",
    MOCK_RECOVERY_AMBIGUOUS: "The single-box mock recovery supports exactly one parcel waiting for collection. Resolve conflicting parcel records before retrying.",
    MOCK_RECOVERY_DELIVERY_NOT_CONFIRMED: "Recovery does not create or repair delivery evidence. Check the delivery history and use the normal workflow if the record is incomplete.",
    MOCK_RECOVERY_COLLECTION_CONFLICT: "A completed collection session already exists. Refresh the parcel details and resolve that collection before restoring a mock state.",
    MOCK_INTERRUPTED_SESSION: "An earlier access session has no recorded door closure. Recovery will not close or revive that session; complete its authorized safe-close flow or inspect the scenario first.",
    MOCK_BOX_NOT_SECURED: "The mock reports an open door or unlocked lock. Complete an authorized close/relock action before initializing a mock scenario.",
  }
  return guidance[error.code] ? `${error.message} ${guidance[error.code]}` : error.message
}

export async function requestApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  const write = !["GET", "HEAD"].includes((init.method ?? "GET").toUpperCase())
  if (init.body && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json")

  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers,
      credentials: "include",
    })
  } catch {
    throw new ApiError(responseUnavailable(write), 0, "BACKEND_UNAVAILABLE")
  }

  if (response.status === 204) return undefined as T

  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const apiError = readApiError(payload)
    if (apiError) {
      throw new ApiError(explainApiError(apiError, path, write), response.status, apiError.code)
    }

    // Vite returns a non-JSON 500 page when its backend proxy cannot connect.
    if (response.status >= 500) {
      throw new ApiError(responseUnavailable(write), response.status, "BACKEND_UNAVAILABLE")
    }

    throw new ApiError(
      response.status === 401
        ? "The service requires a valid sign-in. Sign in again to continue."
        : `The server rejected the request (HTTP ${response.status}) without an explanation. Reload the latest state before trying again. If this continues, report this HTTP status to the project operator.`,
      response.status,
      "REQUEST_FAILED",
    )
  }

  if (payload === null || typeof payload !== "object")
    throw new ApiError(responseUnavailable(write), response.status, "INVALID_RESPONSE")
  return payload as T
}
