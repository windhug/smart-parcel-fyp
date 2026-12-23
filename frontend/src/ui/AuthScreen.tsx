import { useRef, useState, type FormEvent } from "react"
import type { AuthMode, AuthValues } from "../phase2/useResidentApp"
import type { ApiError } from "../phase2/apiRequest"
import { Alert, Brand, Button, Field, PortalSwitch } from "./common"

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
  const [rememberMe, setRememberMe] = useState(false)
  const [confirmation, setConfirmation] = useState("")
  const emailInput = useRef<HTMLInputElement>(null)
  const [emailFailure, setEmailFailure] = useState<"owner" | "duplicate" | null>(null)
  const [confirmationError, setConfirmationError] = useState("")
  const emailError = emailFailure === "owner"
    ? "The owner signs in on the PC plugged into the box. Use a resident email here."
    : emailFailure === "duplicate"
      ? "An account with this email already exists. Sign in or use another email address."
      : undefined

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setEmailFailure(null)
    setConfirmationError("")
    if (mode === "register" && password !== confirmation) {
      setConfirmationError("The passwords do not match.")
      const input = form.elements.namedItem("confirmation") as HTMLInputElement | null
      input?.focus()
      return
    }
    const failure = await onSubmit(mode, { fullName, email, password, rememberMe: mode === "login" && rememberMe })
    const input = emailInput.current
    if (!form.isConnected || !input || input.value.trim().toLowerCase() !== email.trim().toLowerCase()) return
    if (failure?.code === "LOCAL_OWNER_ONLY") {
      setEmailFailure("owner")
      setPassword("")
      setConfirmation("")
      input.focus()
    } else if (mode === "register" && failure?.status === 409 && failure.code === "EMAIL_ALREADY_REGISTERED") {
      setEmailFailure("duplicate")
      input.focus()
    }
  }

  function switchMode() {
    setMode(mode === "login" ? "register" : "login")
    setPassword("")
    setRememberMe(false)
    setConfirmation("")
    setEmailFailure(null)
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
                ref={emailInput}
                name="email"
                className="field-input"
                required
                type="email"
                maxLength={254}
                autoComplete={mode === "login" ? "username" : "email"}
                value={email}
                onChange={(event) => { setEmail(event.target.value); setEmailFailure(null) }}
              />
            </Field>
            {emailFailure === "owner" && (
              <button type="button" className="text-link justify-self-start" onClick={() => {
                setEmail("")
                setEmailFailure(null)
                emailInput.current?.focus()
              }}>
                Use another email
              </button>
            )}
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
            {mode === "login" && (
              <label className="auth-remember">
                <input type="checkbox" name="rememberMe" checked={rememberMe} disabled={busy}
                  aria-label="Remember me" aria-describedby="remember-me-hint"
                  onChange={(event) => setRememberMe(event.target.checked)} />
                <span>
                  Remember me
                  <span id="remember-me-hint" className="field-hint">Stay signed in for 7 days.</span>
                </span>
              </label>
            )}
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
            <p className="auth-switch"><PortalSwitch className="text-link" href="/?auth=forgot" label="Forgot password?" pending="Opening password reset…" /></p>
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
          <PortalSwitch className="text-link" href="/courier" label="Courier delivery" pending="Opening Courier…" />
        </p>
      </div>
    </main>
  )
}
