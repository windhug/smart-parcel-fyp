import type { DeviceState } from "../phase2/api"

export function deviceReportProblem(state: DeviceState | null, unavailable: boolean): string | null {
  if (unavailable || !state)
    return "We couldn’t check the box. Tap Refresh to try again."
  if (state.source === "NOT_CONFIGURED")
    return "The box hasn’t been set up. Ask the box owner to connect it."
  if (state.errorCode === "READ_FAILED")
    return "We couldn’t check the box. Check its connection and tap Refresh."
  if (state.connectionStatus === "DISCONNECTED")
    return "The box is disconnected. Check the USB cable, then tap Refresh."
  if (state.freshness === "STALE")
    return "The box hasn’t sent an update recently. Check its connection before trying to open it."
  if (state.source === "DEVICE" && state.doorLockCurrent && state.connectionStatus === "CONNECTED" && state.parcelPresent === null) {
    if (state.doorState === "OPEN") return "The door is open. Close it when you’re done."
    if (state.lockState === "UNLOCKED") return "The door is closed. Wait for the lock to reset."
    return "The door is closed. The box is still checking whether there’s a parcel inside."
  }
  if (state.freshness !== "CURRENT" || state.connectionStatus !== "CONNECTED")
    return state.source === "MOCK"
      ? "The simulator has no complete current report. Initialize empty mock box only for an empty scenario. If one parcel is waiting for collection, use Development tools → Restore occupied mock scenario."
      : "We can’t confirm the box is ready. Check its connection and tap Refresh."
  return null
}

export function collectionBlockers(state: DeviceState | null, unavailable: boolean, confirming: boolean): string[] {
  const reportProblem = deviceReportProblem(state, unavailable)
  if (reportProblem || !state) return [reportProblem!]
  const reasons: string[] = []
  if (state.parcelPresent === null) reasons.push("We can’t tell whether there’s a parcel inside. Check the box and try again.")
  else if (confirming && state.parcelPresent)
    reasons.push("The box still detects a parcel. Take it out before confirming pickup.")
  else if (!confirming && !state.parcelPresent)
    reasons.push(state.source === "MOCK"
      ? "This parcel is waiting for collection, but the simulator reports an empty box. The parcel record does not prove physical occupancy. For a development demo, use Development tools → Restore occupied mock scenario for the single waiting parcel."
      : "This parcel is ready for pickup, but the box doesn’t detect it. Check inside before trying again.")
  if (state.doorState === "OPEN") reasons.push("The door is open. Close it and wait for the box to lock.")
  else if (state.doorState === "UNKNOWN") reasons.push("We can’t tell if the door is closed. Check it before trying again.")
  if (state.lockState === "UNLOCKED") reasons.push("The box is unlocked. Wait until it shows as locked.")
  else if (state.lockState === "UNKNOWN") reasons.push("We can’t tell if the box is locked. Check the lock before trying again.")
  if (!reasons.length && !confirming && state.unlockReady === false)
    reasons.push("Wait for the lock to be ready, then tap Unlock again.")
  return reasons
}
