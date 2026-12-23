import {
  cloneElement,
  useEffect,
  useId,
  useState,
  type ChangeEventHandler,
  type ComponentPropsWithRef,
  type FormEventHandler,
  type ReactElement,
  type ReactNode,
} from "react"
import type { ParcelStatus } from "../phase2/api"

export const statusLabels: Record<ParcelStatus, string> = {
  PENDING: "Pending",
  VERIFIED: "Verified",
  READY_FOR_COLLECTION: "Ready for collection",
  COLLECTED: "Collected",
}

export function formatDate(value: string | null, includeTime = false) {
  if (!value || Number.isNaN(new Date(value).getTime())) return "Not set"
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" as const } : {}),
  }).format(new Date(value))
}

export function Brand({
  caption = "Parcel management system",
}: {
  caption?: string
}) {
  return (
    <div className="brand">
      <img
        className="brand-mark"
        src={`${import.meta.env.BASE_URL}parcel-guardian-mark.svg`}
        width={34}
        height={34}
        alt=""
      />
      <div>
        <div className="brand-name">Parcel Guardian</div>
        <div className="brand-caption">{caption}</div>
      </div>
    </div>
  )
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("") || "R"}
    </span>
  )
}

export function PortalSwitch({ href, label, pending, className, ariaLabel }: {
  href: string
  label: string
  pending: string
  className: string
  ariaLabel?: string
}) {
  const [opening, setOpening] = useState(false)
  useEffect(() => {
    const reset = () => setOpening(false)
    window.addEventListener("pageshow", reset)
    return () => window.removeEventListener("pageshow", reset)
  }, [])
  return (
    <>
      <a href={href} className={className} aria-label={opening ? pending : ariaLabel} aria-busy={opening}
        onClick={(event) => {
          if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            setOpening(true)
          }
        }}>{opening ? pending : label}</a>
      <span className="sr-only" role="status">{opening ? pending : ""}</span>
    </>
  )
}

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: ComponentPropsWithRef<"button"> & {
  variant?: "primary" | "secondary" | "ghost"
}) {
  return (
    <button
      type={type}
      className={`btn ${
        variant === "primary" ? "" : `btn-${variant}`
      } ${className}`}
      {...props}
    />
  )
}

export function Field({
  label,
  hint,
  children,
  optional,
  error,
}: {
  label: string
  hint?: string
  optional?: boolean
  error?: string
  children: ReactElement<{
    id?: string
    value?: string | number | readonly string[]
    "aria-describedby"?: string
    "aria-invalid"?: "true" | "false" | boolean
    onInvalid?: FormEventHandler<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
    onChange?: ChangeEventHandler<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  }>
}) {
  const generatedId = useId()
  const id = children.props.id ?? generatedId
  const [nativeError, setNativeError] = useState<{ value: string; message: string } | null>(null)
  const value = children.props.value
  const message = error || (nativeError && (value === undefined || String(value) === nativeError.value) ? nativeError.message : "")
  const description = [
    children.props["aria-describedby"],
    hint && `${id}-hint`,
    message && `${id}-error`,
  ].filter(Boolean).join(" ") || undefined
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
        {optional && (
          <span className="text-muted text-small">
            {" "}
            (optional)
          </span>
        )}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": description,
        "aria-invalid": message ? true : children.props["aria-invalid"],
        onInvalid: (event) => {
          setNativeError({ value: event.currentTarget.value, message: event.currentTarget.validationMessage })
          children.props.onInvalid?.(event)
        },
        onChange: (event) => {
          setNativeError(null)
          children.props.onChange?.(event)
        },
      })}
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {message && <p id={`${id}-error`} className="field-error" role="alert">{message}</p>}
    </div>
  )
}

export function Alert({
  children,
  kind = "info",
  title,
}: {
  children: ReactNode
  kind?: "info" | "error" | "success"
  title?: string
}) {
  return (
    <div
      className={`alert ${kind === "info" ? "" : `alert-${kind}`}`}
      role={kind === "error" ? "alert" : "status"}
    >
      {title && <strong>{title}</strong>}
      {children}
    </div>
  )
}

export function StatusBadge({ status }: { status: ParcelStatus }) {
  const tone = {
    PENDING: "amber",
    VERIFIED: "blue",
    READY_FOR_COLLECTION: "green",
    COLLECTED: "plum",
  }[status]
  return (
    <span className={`badge status-badge tone-${tone}`} data-status={status}>
      <span className="status-indicator" aria-hidden="true" />
      {statusLabels[status]}
    </span>
  )
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{message}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function PageHeading({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  )
}
