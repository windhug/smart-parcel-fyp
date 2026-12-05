import { useState, type FormEvent } from "react"
import type { AuthMode, AuthValues } from "../phase2/useResidentApp"
import type { ApiError } from "../phase2/apiRequest"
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
  ) => Promise<ApiError | undefined>
  busy: boolean
  error: string
  onModeChange: () => void
}) {
  const [mode, setMode] = useState<AuthMode>("login")
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [emailError, setEmailError] = useState("")
  const [confirmationError, setConfirmationError] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setEmailError("")
    setConfirmationError("")
    if (mode === "register" && password !== confirmation) {
      setConfirmationError("The passwords do not match.")
      const input = form.elements.namedItem("confirmation") as HTMLInputElement | null
      input?.focus()
      return
    }
    const failure = await onSubmit(mode, { fullName, email, password })
    const input = form.elements.namedItem("email") as HTMLInputElement | null
    if (form.isConnected && input?.value.trim().toLowerCase() === email.trim().toLowerCase() &&
      mode === "register" && failure?.status === 409 && failure.code === "EMAIL_ALREADY_REGISTERED") {
      setEmailError("An account with this email already exists. Sign in or use another email address.")
      input.focus()
    }
  }

  function switchMode() {
    setMode(mode === "login" ? "register" : "login")
    setPassword("")
    setConfirmation("")
    setEmailError("")
    setConfirmationError("")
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
            <Field label="Email" error={emailError}>
              <input
                name="email"
                className="field-input"
                required
                type="email"
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(event) => { setEmail(event.target.value); setEmailError("") }}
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
                onChange={(event) => { setPassword(event.target.value); setConfirmationError("") }}
              />
            </Field>
            {mode === "register" && (
              <Field label="Confirm password" error={confirmationError}>
                <input
                  name="confirmation"
                  className="field-input"
                  required
                  type="password"
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={(event) => { setConfirmation(event.target.value); setConfirmationError("") }}
                />
              </Field>
            )}
            {error && (
              <Alert kind="error">{error}</Alert>
            )}
            <Button type="submit" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Sign in"
                  : "Create account"}
            </Button>
          </form>
          {mode === "login" && (
            <p className="auth-switch"><a className="text-link" href="/?auth=forgot">Forgot password?</a></p>
          )}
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
