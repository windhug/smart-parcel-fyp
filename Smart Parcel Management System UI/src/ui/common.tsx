import {
  cloneElement,
  useId,
  type ComponentPropsWithRef,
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
      <span className="brand-mark" aria-hidden="true">
        PG
      </span>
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
}: {
  label: string
  hint?: string
  optional?: boolean
  children: ReactElement<{
    id?: string
    "aria-describedby"?: string
  }>
}) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
        {optional && (
          <span className="text-muted text-small" aria-hidden="true">
            {" "}
            (optional)
          </span>
        )}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": hint ? `${id}-hint` : undefined,
      })}
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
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
  const variant = {
    PENDING: "",
    VERIFIED: "badge-verified",
    READY_FOR_COLLECTION: "badge-ready",
    COLLECTED: "badge-collected",
  }[status]
  return <span className={`badge ${variant}`}>{statusLabels[status]}</span>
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
