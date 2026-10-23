import type { DeviceState } from "../phase2/api"

export function deviceReportProblem(state: DeviceState | null, unavailable: boolean): string | null {
  if (unavailable || !state)
    return "Box status could not be loaded. Use Refresh to request it again. Access stays blocked until a current report is available."
  if (state.source === "NOT_CONFIGURED")
    return "No device integration is configured. A configured device must provide a current report before access is available."
  if (state.errorCode === "READ_FAILED")
    return "The device report could not be read. Check the device connection, then use Refresh."
  if (state.connectionStatus === "DISCONNECTED")
    return "The device is disconnected. Restore its connection, then use Refresh to check for a new report."
  if (state.freshness === "STALE")
    return "The last device report is too old to authorize access. A new device report is needed; refreshing the page alone does not make an old report current."
  if (state.freshness !== "CURRENT" || state.connectionStatus !== "CONNECTED")
    return state.source === "MOCK"
      ? "The simulator has no complete current report. Initialize empty mock box only for an empty scenario. If one parcel is waiting for collection, use Development tools → Restore occupied mock scenario."
      : "A complete current device report is missing. Check the device connection and sensors, then use Refresh."
  return null
}

export function collectionBlockers(state: DeviceState | null, unavailable: boolean, confirming: boolean): string[] {
  const reportProblem = deviceReportProblem(state, unavailable)
  if (reportProblem || !state) return [reportProblem!]
  const reasons: string[] = []
  if (state.parcelPresent === null) reasons.push("Parcel presence is unknown. Check the presence sensor or simulator and obtain a new report.")
  else if (confirming && state.parcelPresent)
    reasons.push("A parcel is still reported inside. Collection cannot be confirmed until removal is reported.")
  else if (!confirming && !state.parcelPresent)
    reasons.push(state.source === "MOCK"
      ? "This parcel is waiting for collection, but the simulator reports an empty box. The parcel record does not prove physical occupancy. For a development demo, use Development tools → Restore occupied mock scenario for the single waiting parcel."
      : "This parcel is waiting for collection, but the device reports no parcel inside. Check the box and presence sensor, then obtain a new report before requesting access.")
  if (state.doorState === "OPEN") reasons.push("The door is reported open. Close it manually and wait for closure and relocking to be confirmed.")
  else if (state.doorState === "UNKNOWN") reasons.push("Door position is unknown. Check the door sensor and obtain a new report.")
  if (state.lockState === "UNLOCKED") reasons.push("The electronic lock is reported unlocked. Access remains blocked until a new report confirms relocking.")
  else if (state.lockState === "UNKNOWN") reasons.push("Electronic lock state is unknown. Check the device and wait for a confirmed lock report.")
  return reasons
}
