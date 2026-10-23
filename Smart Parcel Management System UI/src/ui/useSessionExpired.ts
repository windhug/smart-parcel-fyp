import { useEffect, useState } from "react"

/** Presentation only: the backend still authorizes every access operation. */
export default function useSessionExpired(expiresAt?: string) {
  const [, render] = useState(0)
  const deadline = expiresAt ? Date.parse(expiresAt) : null
  const expired = deadline !== null && (!Number.isFinite(deadline) || Date.now() >= deadline)

  useEffect(() => {
    if (deadline === null || expired) return
    const update = () => render((value) => value + 1)
    const interval = window.setInterval(update, 1000)
    window.addEventListener("focus", update)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener("focus", update)
    }
  }, [deadline, expired])

  return expired
}
