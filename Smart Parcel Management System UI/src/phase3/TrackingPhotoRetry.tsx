import { useState } from "react"
import { Button } from "../ui/common"
import type { ImageArea } from "./trackingOcr"

export default function TrackingPhotoRetry({ url, busy, failedCrop, onRead, onReadOnBox }: {
  url: string
  busy: boolean
  failedCrop?: string
  onRead: (area: ImageArea) => void
  onReadOnBox: (area: ImageArea) => void
}) {
  const [target, setTarget] = useState({ x: .5, y: .5 })
  const [aspect, setAspect] = useState(1)
  const width = .66
  const height = Math.min(.36, .18 * aspect)
  const area = {
    x: Math.max(0, Math.min(1 - width, target.x - width / 2)),
    y: Math.max(0, Math.min(1 - height, target.y - height / 2)),
    width,
    height,
  }

  return (
    <div className="tracking-photo-retry">
      <p>Tap the tracking number to put the frame around it.</p>
      <button type="button" className="tracking-photo-surface" aria-label="Position the box over the tracking number"
        disabled={busy}
        onClick={event => {
          const photo = event.currentTarget.getBoundingClientRect()
          if (event.detail) setTarget({ x: (event.clientX - photo.left) / photo.width, y: (event.clientY - photo.top) / photo.height })
        }}
        onKeyDown={event => {
          const offsets: Record<string, [number, number]> = {
            ArrowLeft: [-.04, 0], ArrowRight: [.04, 0], ArrowUp: [0, -.04], ArrowDown: [0, .04],
          }
          const direction = offsets[event.key]
          if (!direction) return
          event.preventDefault()
          setTarget(current => ({
            x: Math.max(0, Math.min(1, current.x + direction[0])),
            y: Math.max(0, Math.min(1, current.y + direction[1])),
          }))
        }}>
        <img src={url} alt="Selected tracking photo" onLoad={event => {
          const image = event.currentTarget
          setAspect(image.naturalWidth / image.naturalHeight)
        }} />
        <span aria-hidden="true" style={{
          left: area.x * 100 + "%", top: area.y * 100 + "%",
          width: area.width * 100 + "%", height: area.height * 100 + "%",
        }} />
      </button>
      <Button disabled={busy} onClick={() => onRead(area)}>Read this area</Button>
      <details className="tracking-more">
        <summary>More options</summary>
        <Button variant="secondary" disabled={busy} onClick={() => onReadOnBox(area)}>Try on the connected PC</Button>
        <p className="text-small text-muted">Sends just the area in the frame to the PC plugged into the box.</p>
        {failedCrop && (
          <a className="btn btn-secondary" href={"data:image/jpeg;base64," + failedCrop} download="tracking-crop.jpg">
            Save this image
          </a>
        )}
      </details>
    </div>
  )
}
