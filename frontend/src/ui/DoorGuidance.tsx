import { useEffect, useState } from "react"
import type { DoorGuide } from "../phase2/api"

function useSeconds(remainingMs: number | null | undefined, checkedAt: string | undefined, startedAt?: number) {
  const initial = remainingMs == null ? null : Math.ceil(remainingMs / 1_000)
  const [reading, setReading] = useState<{ checkedAt?: string; initial: number; seconds: number }>()

  useEffect(() => {
    if (remainingMs == null || remainingMs <= 0) return
    const started = startedAt ?? performance.now()
    const label = Math.ceil(remainingMs / 1_000)
    const update = () => {
      const seconds = Math.max(0, Math.ceil((remainingMs - (performance.now() - started)) / 1_000))
      setReading(current => current?.checkedAt === checkedAt && current?.initial === label && current.seconds === seconds
        ? current : { checkedAt, initial: label, seconds })
      if (seconds === 0) window.clearInterval(timer)
    }
    const timer = window.setInterval(update, 200)
    update()
    return () => window.clearInterval(timer)
  }, [remainingMs, checkedAt, startedAt])

  return reading?.checkedAt === checkedAt && reading?.initial === initial ? reading?.seconds ?? initial : initial
}

export function OpeningCountdown({ remainingMs, checkedAt, startedAt }: {
  remainingMs?: number
  checkedAt?: string
  startedAt?: number
}) {
  const seconds = useSeconds(remainingMs, checkedAt, startedAt)
  if (seconds === null) return null

  return (
    <p className="door-opening-time">
      {seconds > 0
        ? <><strong role="timer" aria-label={`${seconds} seconds to open the door`}>{seconds} s</strong> to open the front door</>
        : "The time to open the door has passed."}
    </p>
  )
}

export function CloseLidGuide({ guide, action }: { guide: DoorGuide; action: "deliver" | "collect" }) {
  const seconds = useSeconds(guide.remainingMs, guide.checkedAt)
  if (guide.door !== "OPEN") return null

  const timeUp = guide.alarm === "ON" || seconds === 0
  const urgent = timeUp || (seconds !== null && seconds <= 3)

  return (
    <section className={`door-guide${urgent ? " door-guide-urgent" : ""}`} aria-label="Door reminder">
      <div role="status">
        <p className="door-guide-title">{timeUp ? "Close the door now" : action === "deliver" ? "Put the parcel in, then close the door" : "Take your parcel, then close the door"}</p>
        {guide.alarm === "ON" && <p>The alarm is sounding.</p>}
        {guide.alarm === "MUTED" && <p>The alarm is muted. Close the door to finish.</p>}
        {guide.alarm === "OFF" && seconds === 0 && <p>The time to close the door has passed.</p>}
        {guide.alarm !== "ON" && guide.alarm !== "MUTED" && seconds === null && <p>Close the door as soon as you’re done.</p>}
      </div>
      {seconds !== null && seconds > 0 && (
        <p className="door-guide-time">
          <strong role="timer" aria-label={`About ${seconds} seconds until the alarm`}>{seconds} s</strong>
          {" "}until the alarm
        </p>
      )}
    </section>
  )
}
