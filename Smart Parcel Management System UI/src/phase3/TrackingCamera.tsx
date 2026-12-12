import { useEffect, useId, useRef, useState, type ChangeEvent } from "react"
import { Button } from "../ui/common"
import TrackingPhotoRetry from "./TrackingPhotoRetry"
import type { ImageArea } from "./trackingOcr"

async function cameraImage(video: HTMLVideoElement) {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) {
    throw new Error("The camera is still starting. Wait for the preview and try again.")
  }
  const canvas = document.createElement("canvas")
  const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight)
  const width = video.clientWidth * .84 / scale
  const height = video.clientHeight * .36 / scale
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const drawing = canvas.getContext("2d")
  if (!drawing) throw new Error("The camera image could not be read.")
  drawing.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2,
    width, height, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The photo could not be captured.")), "image/png"))
}

async function captureFrames(video: HTMLVideoElement, signal: AbortSignal) {
  const images: Blob[] = []
  for (let frame = 0; frame < 3; frame++) {
    if (frame > 0) await new Promise(resolve => window.setTimeout(resolve, 220))
    signal.throwIfAborted()
    images.push(await cameraImage(video))
  }
  return images
}

export default function TrackingCamera({ onNumber, onManual, disabled }: {
  onNumber: (trackingNumber: string) => void
  onManual: () => void
  disabled?: boolean
}) {
  const titleId = useId()
  const errorTitleId = useId()
  const errorMessageId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const errorDialogRef = useRef<HTMLDialogElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const photoRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const operation = useRef<AbortController | null>(null)
  const [view, setView] = useState<"source" | "camera" | "photo">("source")
  const [preview, setPreview] = useState(false)
  const [ready, setReady] = useState(false)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [failedCrop, setFailedCrop] = useState("")
  const [scanImage, setScanImage] = useState<{ kind: "camera" | "photo"; file: Blob } | null>(null)
  const [scanImageUrl, setScanImageUrl] = useState("")
  const [feedback, setFeedback] = useState("")

  function stopCamera() {
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
  }

  useEffect(() => () => { operation.current?.abort(); stopCamera() }, [])

  useEffect(() => {
    if (dialogRef.current?.open) headingRef.current?.focus({ preventScroll: true })
  }, [view])

  useEffect(() => {
    const popup = errorDialogRef.current
    if (error && dialogRef.current?.open && popup && !popup.open) popup.showModal()
  }, [error])

  useEffect(() => {
    if (!scanImage) {
      setScanImageUrl("")
      return
    }
    const url = URL.createObjectURL(scanImage.file)
    setScanImageUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [scanImage])

  useEffect(() => {
    if (!preview || !videoRef.current || !streamRef.current) return
    videoRef.current.srcObject = streamRef.current
  }, [preview])

  async function openCamera() {
    if (operation.current) return
    const task = new AbortController()
    operation.current = task
    setError("")
    setSuggestions([])
    setFailedCrop("")
    setScanImage(null)
    setView("camera")
    setMessage("Opening your camera…")
    setWorking(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
      })
      if (task.signal.aborted) { stream.getTracks().forEach(track => track.stop()); return }
      streamRef.current = stream
      setReady(false)
      setPreview(true)
      setMessage("Fit the whole number inside the guide. Wait for the digits to look sharp.")
    } catch {
      if (!task.signal.aborted) {
        setView("source")
        setMessage("")
        setError("Couldn’t open the camera. Choose a photo or type the number.")
      }
    } finally {
      if (operation.current === task) { operation.current = null; setWorking(false) }
    }
  }

  async function read(kind: "camera" | "photo", capture: (signal: AbortSignal) => Promise<Blob[]>,
    area?: ImageArea, useBox = false) {
    if (operation.current) return
    const task = new AbortController()
    operation.current = task
    setError("")
    setSuggestions([])
    setFailedCrop("")
    if (!area) setScanImage(null)
    setWorking(true)
    setMessage(useBox ? "Reading on the PC plugged into the box…" : kind === "camera" ? "Hold still for a moment…" : "Opening photo…")
    let images: Blob[] = []
    let sentCrop = ""
    try {
      images = await capture(task.signal)
      task.signal.throwIfAborted()
      const { readTrackingNumber, readTrackingNumberOnBox } = await import("./trackingOcr")
      const result = useBox && area ? await readTrackingNumberOnBox(images[0], area, task.signal, crop => { sentCrop = crop })
        : await readTrackingNumber(images, kind, task.signal, setMessage, area)
      if (!task.signal.aborted) {
        if ("number" in result) {
          finish(result.number)
        } else {
          setSuggestions(result.suggestions)
          setMessage(result.suggestions.length > 1 ? "Which one is your tracking number?" : "Does this match your tracking number?")
          const file = images[1] ?? images[0]
          if (!area && file) setScanImage({ kind, file })
        }
      }
    } catch (failure) {
      if (!task.signal.aborted) {
        setMessage("")
        const detail = failure instanceof Error ? failure.message : ""
        setError(detail.startsWith("No clear tracking number")
          ? kind === "photo" ? "Couldn’t read the number. Tap it in the photo and try again." : "Couldn’t read the number. Keep it inside the frame and try again."
          : detail || "Couldn’t read the number. Try again or type it in.")
        if (sentCrop) setFailedCrop(sentCrop)
        const file = images[1] ?? images[0]
        if (!area && file) setScanImage({ kind, file })
      }
    } finally {
      if (operation.current === task) { operation.current = null; setWorking(false) }
    }
  }

  function reset() {
    errorDialogRef.current?.close()
    operation.current?.abort()
    operation.current = null
    stopCamera()
    setPreview(false)
    setView("source")
    setWorking(false)
    setMessage("")
    setError("")
    setSuggestions([])
    setFailedCrop("")
    setScanImage(null)
  }

  function dismiss() {
    reset()
    dialogRef.current?.close()
    openerRef.current?.focus({ preventScroll: true })
  }

  function finish(number: string) {
    reset()
    dialogRef.current?.close()
    setFeedback("Number filled in. Check that it matches your parcel.")
    onNumber(number)
  }

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const image = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!image || operation.current) return
    stopCamera()
    setPreview(false)
    setView("photo")
    void read("photo", async () => [image])
  }

  return (
    <div className="tracking-entry-tools">
      <Button ref={openerRef} variant="secondary" disabled={disabled} aria-haspopup="dialog" onClick={() => {
        reset()
        setFeedback("")
        dialogRef.current?.showModal()
      }}>Scan or choose photo</Button>
      <p className="tracking-entry-feedback" role="status" hidden={!feedback}>{feedback}</p>
      <dialog className="tracking-dialog" ref={dialogRef} aria-labelledby={titleId} onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}>
        <div className="tracking-dialog-header">
          <h2 id={titleId} ref={headingRef} tabIndex={-1}>{view === "camera" ? "Scan the number" : view === "photo" ? "Read from a photo" : "Read a tracking number"}</h2>
          <Button variant="secondary" onClick={dismiss}>Close</Button>
        </div>
        <div className="tracking-dialog-body">
          <input ref={photoRef} type="file" accept="image/*" capture="environment" hidden onChange={selectPhoto} />
          <input ref={galleryRef} type="file" accept="image/*" hidden onChange={selectPhoto} />
          {message && <p className="inline-progress" role="status">{message}</p>}
          {view === "source" && (
            <>
              <div className="tracking-source-actions">
                <Button onClick={() => void openCamera()}>Use camera</Button>
                <Button variant="secondary" onClick={() => galleryRef.current?.click()}>Choose photo</Button>
              </div>
              {error && <Button variant="secondary" onClick={() => photoRef.current?.click()}>Take a photo instead</Button>}
            </>
          )}
          {preview && (
            <>
              <div className="tracking-camera-preview">
                <video ref={videoRef} autoPlay playsInline muted onLoadedData={() => setReady(true)} />
                <span aria-hidden="true" />
              </div>
              <Button disabled={!ready || working} aria-busy={working} onClick={() => {
                const video = videoRef.current
                if (video) void read("camera", signal => captureFrames(video, signal))
              }}>{working ? "Reading…" : "Read number"}</Button>
            </>
          )}
          {suggestions.length > 0 && (
            <div className="tracking-camera-actions" role="group" aria-label="Possible tracking numbers">
              {suggestions.map(number => (
                <Button key={number} variant="secondary" onClick={() => finish(number)}>Use {number}</Button>
              ))}
            </div>
          )}
          {scanImageUrl && scanImage?.kind === "photo" && (
            <TrackingPhotoRetry url={scanImageUrl} busy={working} failedCrop={failedCrop}
              onRead={area => { void read("photo", async () => [scanImage.file], area) }}
              onReadOnBox={area => { void read("photo", async () => [scanImage.file], area, true) }} />
          )}
          {scanImageUrl && scanImage?.kind === "camera" && (
            <details className="tracking-more">
              <summary>More options</summary>
              <img className="tracking-scan-image" src={scanImageUrl} alt="The part of the photo inside the scan frame" />
              <Button variant="secondary" disabled={working} onClick={() => {
                void read("camera", async () => [scanImage.file], { x: 0, y: 0, width: 1, height: 1 }, true)
              }}>Try on the connected PC</Button>
              <p className="text-small text-muted">Sends just this part of the photo to the PC plugged into the box.</p>
              <a className="btn btn-secondary" href={failedCrop ? "data:image/jpeg;base64," + failedCrop : scanImageUrl}
                download={failedCrop ? "tracking-crop.jpg" : "tracking-scan.png"}>Save this image</a>
            </details>
          )}
          {view !== "source" && <Button variant="secondary" disabled={working} onClick={reset}>Back</Button>}
        </div>
      </dialog>
      <dialog ref={errorDialogRef} className="tracking-dialog tracking-error-dialog" role="alertdialog"
        aria-labelledby={errorTitleId} aria-describedby={errorMessageId}
        onCancel={event => { event.preventDefault(); errorDialogRef.current?.close() }}>
        <div className="tracking-dialog-body">
          <h2 id={errorTitleId}>Check the scan</h2>
          <p id={errorMessageId}>{error}</p>
          <div className="tracking-camera-actions">
            <Button onClick={() => errorDialogRef.current?.close()}>OK</Button>
            <Button variant="secondary" onClick={() => { dismiss(); onManual() }}>Type the number</Button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
