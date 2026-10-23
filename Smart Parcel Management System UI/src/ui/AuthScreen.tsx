import { useState, type FormEvent } from "react"
import type { AuthMode, AuthValues } from "../phase2/useResidentApp"
import { Alert, Brand, Button, Field } from "./common"

export default function AuthScreen({
  onSubmit,
  busy,
  error,
  onModeChange,
}: {
  onSubmit: (
    mode: AuthMode,
    values: AuthValues,
  ) => Promise<void>
  busy: boolean
  error: string
  onModeChange: () => void
}) {
  const [mode, setMode] = useState<AuthMode>("login")
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [formError, setFormError] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError("")
    if (mode === "register" && password !== confirmation) {
      setFormError("The passwords do not match.")
      return
    }
    await onSubmit(mode, { fullName, email, password })
  }

  function switchMode() {
    setMode(mode === "login" ? "register" : "login")
    setPassword("")
    setConfirmation("")
    setFormError("")
    onModeChange()
  }

  return (
    <main className="auth-page">
      <div className="auth-wrap">
        <Brand />
        <section className="panel auth-card" aria-labelledby="auth-title">
          <h1 id="auth-title">
            {mode === "login" ? "Sign in" : "Create account"}
          </h1>
          <form onSubmit={submit} className="auth-form">
            {mode === "register" && (
              <Field label="Full name">
                <input
                  className="field-input"
                  required
                  minLength={2}
                  maxLength={100}
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                />
              </Field>
            )}
            <Field label="Email">
              <input
                className="field-input"
                required
                type="email"
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
            <Field
              label="Password"
              hint={mode === "register" ? "Use 8–128 characters." : undefined}
            >
              <input
                className="field-input"
                required
                type="password"
                minLength={mode === "register" ? 8 : undefined}
                maxLength={128}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            {mode === "register" && (
              <Field label="Confirm password">
                <input
                  className="field-input"
                  required
                  type="password"
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </Field>
            )}
            {(formError || error) && (
              <Alert kind="error">{formError || error}</Alert>
            )}
            <Button type="submit" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Sign in"
                  : "Create account"}
            </Button>
          </form>
          <p className="auth-switch">
            {mode === "login" ? "New Resident?" : "Already registered?"}{" "}
            <button
              type="button"
              className="text-link"
              disabled={busy}
              onClick={switchMode}
            >
              {mode === "login" ? "Create account" : "Sign in"}
            </button>
          </p>
        </section>
        <p className="auth-footer">
          <a className="text-link" href="/courier">
            Courier delivery
          </a>
        </p>
      </div>
    </main>
  )
}
