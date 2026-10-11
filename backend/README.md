# Smart Parcel API

This folder contains the Node.js, Express, TypeScript, Prisma, and SQLite backend for the Smart Parcel Management System. The MVP supports Resident account and parcel workflows, mock delivery and collection, website notifications, and backend-only Telegram delivery. Real QR hardware and ESP32 communication are not implemented.

## Setup

From this folder:

1. Install packages with `pnpm install`.
2. Copy `.env.example` to `.env`. Keep real bot credentials only in the ignored `.env` file.
3. Generate Prisma Client with `pnpm db:generate`.
4. Apply committed database migrations with `pnpm db:deploy`.
5. Start the API with `pnpm dev` (default port `3000`).

The existing Vite frontend proxies `/api` to `http://localhost:3000`. Start it from `Smart Parcel Management System UI/` in a second terminal with `pnpm dev`. The temporary Courier prototype is available at `/courier` and does not require an account. Mock delivery and collection simulation requires the explicit development opt-in described below.

`GET /health` checks that the API process responds. `GET /ready` checks that the configured SQLite database is reachable.

## Resident API

Unauthenticated account endpoints:

- `POST /api/auth/register` — creates a Resident account and starts a session.
- `POST /api/auth/login` — authenticates a Resident and starts a session.
- `POST /api/auth/logout` — invalidates the current session and clears the cookie.
- `GET /api/auth/session` — returns the authenticated Resident profile.

Resident-private endpoints require the HttpOnly session cookie:

- `GET`, `PATCH /api/profile` — read/update name, email, and an optional Telegram destination identifier.
- `GET /api/parcels` — list only the authenticated Resident's parcels; accepts optional `status` and `q` query parameters.
- `POST /api/parcels` — register an expected parcel, which always starts as `PENDING`.
- `GET /api/parcels/:parcelId` — return an owned parcel, status history, and collection-session summary; other Residents receive `404`.
- `GET /api/notifications` — list website notification history for the authenticated Resident.
- `PATCH /api/notifications/:notificationId/read` and `POST /api/notifications/read-all` — update website notification read state.
- `GET /api/device-state` — return the mockable device snapshot and server-computed delivery availability.
- `POST /api/parcels/:parcelId/collection` — create a temporary owner-authorized collection session and request unlock.
- `POST /api/collection-sessions/:sessionId/events` — development/test simulation of door open, parcel removal, and manual door closure.
- `POST /api/parcels/:parcelId/collection/confirm` — record `COLLECTED` after removal, closed door, successful relock, and Resident confirmation.
- `POST /api/mock-device/initialize-empty-box` — development/test simulation to establish a mock connected/empty/closed/locked state. It does not change parcel status.

The only parcel statuses are `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`. The server validates every transition and keeps parcel status separate from reported physical occupancy.

`GET /api/device-state` returns current-state freshness (`CURRENT`, `STALE`, or `UNKNOWN`) and a separate persisted last-known snapshot. A stale last-known snapshot is informational only and never grants access. The adapter must re-establish a fresh report after backend startup; the backend does not restore persisted telemetry as live state. `DEVICE_STATE_FRESHNESS_MS` is a configurable development value, not a finalized FYP threshold.

## Temporary Courier delivery

- `POST /api/courier/verify` accepts the controlled `trackingNumber` identifier without Courier authentication.
- A valid request creates a temporary `DELIVERY` `AccessSession`, returns its opaque one-time session token, transitions a first-time parcel from `PENDING` to `VERIFIED`, and requests unlock.
- Only the SHA-256 hash of the opaque Courier session token is stored. The token is sent in the `X-Access-Session-Token` header to `POST /api/courier/session/events`.
- The local Courier page simulates manual door opening, parcel-presence detection, and manual door closing. The server automatically requests relocking and only moves a parcel to `READY_FOR_COLLECTION` after the logical checks pass.
- The controlled identifier matches an internal parcel record; it does not prove the Courier's real-world identity. A real QR scanner remains TBD.
- Mock-device manipulation endpoints are development/test tooling only and are disabled by default. They are enabled only when `NODE_ENV` is exactly `development` or `test`, `ENABLE_MOCK_DEVICE_EVENTS=true`, and the adapter is `MockDeviceAdapter`. The `.env.example` keeps the flag `false`. Production, staging, an unset environment, or any unknown environment always disables these routes.

Mock-device manipulation endpoints and Courier/Resident simulation event endpoints are development/test tooling only and are disabled by default. They are enabled only when `NODE_ENV` is exactly `development` or `test`, `ENABLE_MOCK_DEVICE_EVENTS=true`, and the active adapter is `MockDeviceAdapter`. The server selects a `NOT_CONFIGURED` adapter by default when the opt-in is absent. Production, staging, an unset environment, or any unknown environment disables mock controls. To use a local simulated flow, explicitly set `NODE_ENV=development` and `ENABLE_MOCK_DEVICE_EVENTS=true` in the ignored `.env` file. Automated workflow tests opt in explicitly. Never enable mock controls in a deployed environment.

The SQLite migration installs a partial unique index that enforces one active box-access session across delivery and collection. Expired/failed sessions can be retried for a `VERIFIED` parcel when the box has been re-established as empty, closed, and locked. A parcel already waiting for Resident collection blocks new delivery.

## Notifications and Telegram

Website notification rows are created independently from internal audit records. Important delivery, collection, access-failure, and door-open warning events may also be sent by the backend to Telegram. Telegram Bot API calls are made only on the backend. `TELEGRAM_BOT_TOKEN` is read from `.env`; a Resident may save an optional destination identifier on the profile page. Automated bot linking/verification is not implemented, so residents must configure a destination that the bot can message. Missing configuration or sender failure records a failed Telegram notification where a destination is configured and does not undo a completed parcel workflow.

The variables `ACCESS_SESSION_TTL_MS`, `DOOR_OPEN_TIMEOUT_MS`, `DEVICE_MONITOR_INTERVAL_MS`, and `DEVICE_STATE_FRESHNESS_MS` are configurable. Values in `.env.example` are local development defaults only; final session, door-warning, and device-freshness thresholds remain subject to prototype/hardware validation.

## Data and device boundary

- `Resident` owns each `Parcel` through a required foreign key. `trackingNumber` is globally unique, including historical/collected rows.
- `ResidentSession` is separate from `AccessSession`. Browser auth uses a 256-bit random opaque token in an HttpOnly, SameSite=Lax cookie; SQLite stores only the SHA-256 hash. No auth token is kept in local storage.
- `AccessSession` is purpose-specific (`DELIVERY` / `COLLECTION`), expires, and is auditable. Delivery capability tokens are hashed. Collection access is protected by the owning Resident session.
- `Notification` stores Resident-facing website and Telegram records; `AuditLog` remains internal.
- `DeviceAdapter` defines the logical state, commands, and safe errors used by delivery and collection workflows. `MockDeviceAdapter` is the development/test simulation. `NotConfiguredDeviceAdapter` is the fail-safe default until a real adapter is intentionally selected; it reports unavailable state and never pretends to communicate with hardware.
- `DeviceStateBoundary` validates report freshness, turns read/command exceptions into safe unavailable results, and persists the latest confirmed logical snapshot in the existing `DeviceState` table. `CURRENT` requires a report received in the current backend process and within `DEVICE_STATE_FRESHNESS_MS`. Persisted snapshots are exposed only as `STALE` last-known information after restart; access checks use current adapter reports only. The freshness default is for development and remains subject to prototype validation.
- Backend startup marks interrupted `ACTIVE` access sessions `FAILED` with reason `BACKEND_RESTART`, records an audit entry and best-effort website notification, and does not change parcel status or issue a physical command. New access remains blocked until state is current. In mock mode only, the session-authorized simulated door-close event can refresh a stale prior connected/open report before the safe-close/relock checks; this does not complete an incomplete parcel workflow. An unresolved physical condition requires inspection/intervention; the software does not infer that the box is empty.
- Hardware sensor and scanner models, GPIO, voltages/current, power design, lock driver, physical lock feedback, and the ESP32 communication protocol remain TBD. Door closing is manual; the door motor is out of scope.

## Commands

- `pnpm db:validate` validates the Prisma schema.
- `pnpm db:generate` generates Prisma Client.
- `pnpm db:deploy` applies committed migrations.
- `pnpm typecheck` checks backend TypeScript.
- `pnpm test` runs health/readiness, mock-device, Resident, delivery, collection, security, notification, and Telegram mock tests serially against the shared SQLite test database.
- `pnpm build` generates Prisma Client and compiles the backend.

## Prototype validation and assessment

Use [`../docs/PHASE4_VALIDATION_PLAN.md`](../docs/PHASE4_VALIDATION_PLAN.md) for repeatable software and later physical-prototype scenarios. Record actual results only after running them; no repetition count is prescribed. Use [`../docs/PHASE4_USER_ASSESSMENT_TEMPLATE.md`](../docs/PHASE4_USER_ASSESSMENT_TEMPLATE.md) for a later user assessment. Hardware connectivity and physical validation remain pending.
