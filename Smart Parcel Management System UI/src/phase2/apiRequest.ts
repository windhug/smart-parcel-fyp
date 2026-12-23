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
  return "The website didn’t respond. Check your connection. " +
    (write
      ? "Check the page again before retrying. Your last action may have gone through."
      : "The information on this page may be out of date. Try refreshing in a moment.")
}

function explainApiError(error: ApiErrorPayload, path: string, write: boolean): string {
  if (error.code === "INTERNAL_ERROR")
    return write
      ? "We couldn’t confirm what happened. Check the page before trying again."
      : "We couldn’t load this page. Try again in a moment."
  if (error.code === "AUTHENTICATION_REQUIRED" || error.code === "SESSION_EXPIRED")
    return "Sign in again to continue."
  if (error.code === "INVALID_CREDENTIALS")
    return "The email and password do not match an account. Check both fields and try signing in again."
  if (error.code === "TRACKING_NUMBER_ALREADY_USED")
    return "This tracking number was already used. Check your parcel list or enter a different number."
  if (error.code === "PARCEL_NOT_FOUND")
    return path.startsWith("/courier/")
      ? "We couldn’t find a parcel with this number. Check it and ask the resident if they’ve added the parcel."
      : "This parcel isn’t available in your account. Go back to Parcels and refresh the list."
  const boxMessages: Record<string, string> = {
    BOX_DISCONNECTED: "The box lost its connection to the PC. Ask the box owner to check the USB cable and restart Live Box.",
    BOX_LID_OPEN: "The door is still open. Close it fully and try again.",
    BOX_CONTENTS_UNKNOWN: "The door is closed, but the box can’t tell whether it’s empty yet. Wait a moment and try again.",
    BOX_AWAITING_COLLECTION: "The last pickup hasn’t been confirmed. Ask the resident to finish pickup in Parcels, then try again.",
    BOX_OCCUPIED: "There’s already a parcel in the box. Ask the resident to check it.",
    BOX_STATE_UNKNOWN: "We can’t check the box right now. Ask the resident to check it before trying again.",
    DEVICE_STATE_UNKNOWN: "The box isn’t sending its current status. Check the USB connection and try again.",
    PARCEL_NOT_PRESENT: "The box hasn’t detected the parcel. Check inside the box before trying again.",
    BOX_UNAVAILABLE: "The box isn’t ready. Close the door if it’s open and wait for the box to show it’s locked.",
    BOX_NOT_READY: "Wait for the box to show it’s ready, then try again.",
    ACCESS_SESSION_ACTIVE: "Someone is already using the box. Wait until they’re finished.",
    RELOCK_FAILED: "We couldn’t confirm the box locked. Check the door and lock before leaving.",
    UNLOCK_FAILED: "We couldn’t confirm the box unlocked. Check the lock before trying again.",
    BOX_NOT_CONFIRMED_EMPTY: "We can’t confirm the box is empty, closed and locked. Check the box before trying again.",
    COLLECTION_ALREADY_CONFIRMED: "Pickup is already confirmed. Refresh the parcel page to see the update.",
  }
  if (boxMessages[error.code]) return boxMessages[error.code]
  const guidance: Record<string, string> = {
    ACCESS_SESSION_EXPIRED: "Close the door if it’s open. Check that the box is locked before trying again.",
    ACCESS_SESSION_INACTIVE: "Close the door if it’s open and check the parcel status before trying again.",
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

// Ignore late session errors from requests sent before a new sign-in.
let sessionGeneration = 0
// Keep the run attached to this page, independent of cookies shared across tabs.
export const practiceRun = typeof document === "undefined" ? undefined
  : document.querySelector<HTMLMetaElement>('meta[name="guardian-practice"]')?.content

export async function requestApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const generation = sessionGeneration
  const headers = new Headers(init.headers)
  if (practiceRun) headers.set("X-Guardian-Rehearsal", practiceRun)
  const write = !["GET", "HEAD"].includes((init.method ?? "GET").toUpperCase())
  if (init.body && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json")

  // Bound both the wait for headers and the response body. Never retry a write here.
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (init.signal?.aborted) cancel()
  else init.signal?.addEventListener("abort", cancel, { once: true })
  const polling = !write && path.startsWith("/courier/delivery-qr/")
  const timeout = setTimeout(cancel, polling ? 3000 : write ? 20000 : 8000)
  let response: Response
  let payload: unknown
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
      headers,
      credentials: "include",
    })
    if (response.ok && ["/auth/login", "/auth/register", "/auth/logout"].includes(path)) ++sessionGeneration
    if (response.status === 204) return undefined as T
    payload = await response.json().catch(() => null)
    if (controller.signal.aborted) throw new Error("Request interrupted")
  } catch {
    throw new ApiError(responseUnavailable(write), 0, "BACKEND_UNAVAILABLE")
  } finally {
    clearTimeout(timeout)
    init.signal?.removeEventListener("abort", cancel)
  }

  if (!response.ok) {
    const apiError = readApiError(payload)
    if (generation === sessionGeneration && response.status === 401 && !path.startsWith("/courier/") && !path.startsWith("/auth/") &&
      typeof window !== "undefined" &&
      (apiError?.code === "AUTHENTICATION_REQUIRED" || apiError?.code === "SESSION_EXPIRED")) {
      ++sessionGeneration
      window.dispatchEvent(new Event("guardian:session-ended"))
    }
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
