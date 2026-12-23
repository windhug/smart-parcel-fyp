import { useState, type FormEvent } from "react"
import { requestApi } from "../phase2/apiRequest"
import { Alert, Brand, Button, Field } from "./common"

export default function PasswordResetScreen({ mode }: { mode: "forgot" | "reset" }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [repeat, setRepeat] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "")
  const forgot = mode === "forgot"
  const usable = forgot || /^[A-Za-z0-9_-]{43}$/.test(token)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !usable) return
    if (!forgot && password !== repeat) { setError("The passwords do not match."); return }
    setError("")
    setBusy(true)
    try {
      await requestApi(forgot ? "/auth/forgot-password" : "/auth/reset-password", {
        method: "POST", body: JSON.stringify(forgot ? { email } : { token, password }),
      })
      if (!forgot) window.history.replaceState(null, "", "/?auth=reset")
      setDone(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Password reset is unavailable right now.")
    } finally { setBusy(false) }
  }

  return (
    <main className="auth-page">
      <div className="auth-wrap">
        <Brand />
        <section className="panel auth-card" aria-labelledby="reset-title">
          <h1 id="reset-title">{forgot ? "Forgot password" : "Set a new password"}</h1>
          {done ? (
            <p role="status">{forgot ? "If this address is registered, a reset link will be sent to it." : "Your password was updated. You can sign in again."}</p>
          ) : usable ? (
            <form className="auth-form" onSubmit={submit}>
              {forgot ? (
                <Field label="Resident email">
                  <input className="field-input" type="email" autoComplete="email" required maxLength={254}
                    value={email} onChange={event => setEmail(event.target.value)} />
                </Field>
              ) : (
                <>
                  <Field label="New password" hint="Use at least 8 characters.">
                    <input className="field-input" type="password" autoComplete="new-password" required minLength={8} maxLength={72}
                      value={password} onChange={event => setPassword(event.target.value)} />
                  </Field>
                  <Field label="Confirm password">
                    <input className="field-input" type="password" autoComplete="new-password" required minLength={8} maxLength={72}
                      value={repeat} onChange={event => setRepeat(event.target.value)} />
                  </Field>
                </>
              )}
              {error && <Alert kind="error">{error}</Alert>}
              <Button type="submit" disabled={busy}>{busy ? "Please wait…" : forgot ? "Send reset link" : "Update password"}</Button>
            </form>
          ) : <Alert kind="error">This reset link is invalid. Request a new link.</Alert>}
          {!forgot && !done && <p className="auth-switch"><a className="text-link" href="/?auth=forgot">Request a new reset link</a></p>}
          <p className="auth-switch"><a className="text-link" href="/">Back to sign in</a></p>
        </section>
      </div>
    </main>
  )
}
