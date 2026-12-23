import { useEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { api } from "../phase2/api"
import { ApiError } from "../phase2/apiRequest"
import { Alert, Button } from "./common"

type Link = { key: string; bot: string }
type Props = {
  chat: string | null
  disabled: boolean
  onSave: (input: { telegramLink: string } | { telegramChatId: null }) => Promise<boolean | undefined>
}

function TelegramInstructions({ link }: { link: Link }) {
  const url = "https://t.me/" + link.bot + "?start=" + link.key
  const command = "/start " + link.key
  const input = useRef<HTMLInputElement>(null)
  const [copyStatus, setCopyStatus] = useState("")

  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopyStatus("Copied. Paste it into the private chat and press Send.")
    } catch {
      input.current?.focus()
      input.current?.select()
      setCopyStatus("Select and copy the full line, then paste it into the private chat.")
    }
  }

  return (
    <div className="tg-pair">
      <div className="tg-scan">
        <QRCodeSVG value={url} size={196} level="M" marginSize={4}
          title="Scan with your phone camera to connect Telegram" />
        <strong>Scan with your phone camera</strong>
      </div>
      <div className="tg-steps">
        <p role="status" className="font-semibold">Waiting for Telegram</p>
        <p className="hidden sm:block">Scan the QR code with your phone or open Telegram on this device.</p>
        <a className="btn" target="_blank" rel="noopener noreferrer" href={url}>Open Telegram</a>
        <p>Tap <strong>Start</strong> in the chat with <strong>@{link.bot}</strong>, then return here to confirm your account.</p>
        <p className="text-sm text-muted">Keep this link private. It expires in 5 minutes.</p>
      </div>
      <details className="tg-fallback">
        <summary>Start button not working?</summary>
        <p>Open Telegram yourself. Search for <strong>@{link.bot}</strong> and send this entire line in a private chat. Then come back here.</p>
        <div className="tg-command">
          <input className="field-input" aria-label="Private Telegram command" readOnly
            ref={input} value={command} onFocus={event => event.currentTarget.select()} />
          <Button variant="secondary" onClick={() => void copy()}>Copy command</Button>
        </div>
        {copyStatus && <p className="text-sm" role="status">{copyStatus}</p>}
      </details>
    </div>
  )
}

export default function TelegramSettings({ chat, disabled, onSave }: Props) {
  const [link, setLink] = useState<Link | null>(null)
  const [label, setLabel] = useState("")
  const [disconnect, setDisconnect] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const connected = Boolean(chat && /^[1-9][0-9]{0,15}$/.test(chat))
  const busy = working || disabled

  function reset() {
    setLink(null)
    setLabel("")
    setDisconnect(false)
    setError("")
    setMessage("")
  }

  useEffect(() => {
    if (!link || label) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number
    const key = link.key
    let checking = false
    async function check() {
      if (document.hidden || signal.aborted || checking) return
      checking = true
      try {
        const result = await api.checkTelegram(key, signal)
        if (signal.aborted) return
        setError("")
        if (result.label) { setLabel(result.label); return }
      } catch (failure) {
        if (signal.aborted) return
        if (failure instanceof ApiError && failure.code === "LINK_ENDED") {
          setLink(null)
          setError(failure.message)
          return
        }
        setError("We can’t check Telegram right now. We’ll try again in a moment.")
      } finally { checking = false }
      timer = window.setTimeout(check, 2400)
    }
    function resume() {
      if (!document.hidden) { window.clearTimeout(timer); void check() }
    }
    void check()
    document.addEventListener("visibilitychange", resume)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", resume)
    }
  }, [link, label])

  async function start() {
    if (busy) return
    reset()
    setWorking(true)
    try {
      const result = await api.startTelegram()
      if (!/^[a-zA-Z0-9_]{4,32}$/.test(result.bot) || !/^[\w-]{32}$/.test(result.key))
        throw new Error("Could not create the link. Try again.")
      setLink(result)
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 404
        ? "Ask the box owner to restart Live Box to enable Telegram."
        : failure instanceof Error ? failure.message : "Could not connect. Try again.")
    } finally { setWorking(false) }
  }

  async function confirm() {
    if (busy || (!disconnect && !(link && label))) return
    setWorking(true)
    try {
      const accepted = await onSave(disconnect ? { telegramChatId: null } : { telegramLink: link!.key })
      reset()
      if (disconnect) setMessage("Telegram alerts are off. Website notifications will continue.")
      else if (accepted) setMessage("Connected. Check Telegram for a test message from Parcel Guardian.")
      else setError("Your account is connected, but we couldn’t confirm the test message. Check your bot chat.")
    } catch (failure) {
      reset()
      setError(failure instanceof Error ? failure.message : "Refresh your profile to check the connection.")
    } finally { setWorking(false) }
  }

  return (
    <section className="panel panel-body mt-5" aria-labelledby="telegram-title">
      <h2 className="section-title" id="telegram-title">Telegram notifications</h2>
      <p className="text-sm text-muted mt-2">
        {connected ? "Connected. Get updates when your parcel is delivered or collected, or the door stays open too long."
          : "Get a message when your parcel arrives, when it’s picked up or if the door stays open too long."}
      </p>
      {disabled && <p className="text-sm mt-3">Save your profile changes first.</p>}
      <div className="mt-4 flex flex-wrap gap-3 items-center">
        {disconnect || label ? (
          <>
            <p className="w-full break-words" role="status">
              {disconnect ? "Turn off Telegram alerts for this account?" :
                <>Connect to <strong>{label}</strong>? Only continue if this is your Telegram account.</>}
            </p>
            <Button type="button" disabled={busy} onClick={() => void confirm()}>
              {working ? "Saving…" : disconnect ? "Turn off alerts" : "Connect and send test"}
            </Button>
            <Button type="button" variant="secondary" disabled={working} onClick={reset}>Cancel</Button>
          </>
        ) : link ? (
          <>
            <TelegramInstructions key={link.key} link={link} />
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void start()}>Get a new link</Button>
            <Button type="button" variant="secondary" onClick={reset}>Cancel</Button>
          </>
        ) : connected ? (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => { reset(); setDisconnect(true) }}>Disconnect Telegram</Button>
        ) : (
          <Button type="button" disabled={busy} onClick={() => void start()}>{working ? "Connecting…" : "Connect Telegram"}</Button>
        )}
      </div>
      {error && <div className="mt-3"><Alert kind="error">{error}</Alert></div>}
      {message && <div className="mt-3"><Alert kind="success">{message}</Alert></div>}
    </section>
  )
}
