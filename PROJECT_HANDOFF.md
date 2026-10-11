# Smart Parcel FYP — Project Handoff

> Continuity note for a new ChatGPT/Codex account. Updated 2026-10-11 from the repository after Phase 4 implementation and verification. Read with `PROJECT_PROGRESS.md`.

## 1. Project purpose and original FYP scope

**Project title:** IoT-Based Smart Delivery and Secure Storage System
**Project type:** Final Year Project academic prototype

The project investigates residential parcel monitoring, security, and receiving, then designs and develops a functional prototype combining a web-based parcel management platform with an IoT-enabled Parcel Guardian Box. Its original goals are to integrate parcel registration, delivery monitoring, notifications, parcel verification, and secure parcel receiving, then evaluate the prototype through testing and user assessment.

The original report's scope is a Resident parcel-receiving workflow at a Guardian Box. It does not require direct integration with courier-company logistics, mass production, or industrial deployment. Preserve these objectives and scope; do not add unrelated product features.

## 2. Source precedence

When sources disagree, follow this order:

1. `prompt/PRD_Smart_Parcel_System_FINAL.md` — implementation requirements.
2. `prompt/architecture_Smart_Parcel_System.md` — current system architecture.
3. `prompt/design_Smart_Parcel_System.md` — current UI/UX specification.
4. `BTIS3103_2026B_B240115B.pdf` — original objectives, scope, background, and academic context.

Older diagrams in the report are design references, not immutable requirements. Existing prototype behavior is implementation context, not a requirements source. Do not roll finalized PRD logic back to match an older diagram.

## 3. Finalized MVP decisions

- Resident uses a responsive website, authenticates, manages expected parcels, views status/history and notifications, and can initiate/confirm collection.
- Courier has no account or login. A controlled QR/tracking identifier is matched to an eligible internal parcel record to create a temporary delivery-specific access session. This does not prove the Courier's real-world identity.
- QR identifiers used for matching must be globally unique across parcel records, including historical/collected records.
- Use only these parcel statuses: `PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`.
- Parcel sensing detects presence only; it does not measure weight or identify parcel type.
- The backend handles application workflows. Telegram notifications are sent by the backend.
- Door closing is manual. After confirmed closure, electronic relocking is automatic. Motorized automatic door closing is outside the MVP.
- A single-compartment box blocks new deliveries when a parcel is still waiting for Resident collection, when occupancy is detected, or when relevant state is unavailable/unknown. `COLLECTED` alone does not prove the physical box is empty.
- Unexpected Parcel is not required for the MVP. Courier logistics integration and a native mobile app are outside scope.

## 4. Hardware and device decisions that remain TBD

Do not select or imply a confirmed value for unresolved hardware. Unless a project document records a later confirmation, keep these TBD:

- controller/board and component models, including parcel-presence and door sensors;
- QR scanner/camera hardware;
- GPIO assignments;
- voltages, current ratings, and power arrangement;
- lock mechanism, lock driver, and physical lock feedback hardware;
- physical feedback components and enclosure details where not confirmed;
- ESP32 communication protocol and command transport.
- final device-freshness, session-expiry, door-warning, and other sensor/command threshold values;
- any motorized automatic door-closing mechanism (not part of the MVP).

The PRD and report may mention proposals or candidates; they are not implementation selections by themselves. `DeviceAdapter` and `MockDeviceAdapter` do not settle hardware or protocol choices. Door operation remains manual.

## 5. Current React/Vite prototype

Source directory: `Smart Parcel Management System UI/`
Stack: React 19, TypeScript, Vite 8, Tailwind CSS 4, and Recharts.

The active root app renders `src/phase2/ResidentApp.tsx`, with its API client in `src/phase2/api.ts`. It supports Resident registration/login, dashboard, parcel list/register/detail/history, website notifications, profile, logout, device state, and the owner-authorized collection flow. `src/phase3/CourierDeliveryApp.tsx` is mounted at `/courier` as a minimal unauthenticated temporary delivery interface. It accepts the controlled identifier and shows only the current parcel/session and mock workflow steps. It does not claim to scan with physical QR hardware.

The Vite development server proxies `/api` to the backend on port 3000. Existing typography, colors, cards, and responsive layout conventions are retained. Legacy Courier dashboard/deposit/profile source remains in `src/App.tsx`, but is not routed to or rendered; it was preserved rather than broadly deleted. The Estimated Weight field and hard-coded mock values remain outside the active Resident flow.

The active device UI distinguishes current confirmed state, stale last-known state, and unknown/unavailable state; only current state can enable collection. The stale legacy Courier deposit summary comparisons were corrected so the frontend TypeScript check passes. Legacy Courier dashboard/deposit/profile source remains in `src/App.tsx`, but the active app routes only to the Resident app or the temporary Courier delivery page; there is no Courier account/dashboard/profile flow.

## 6. Approved software stack and secret handling

- **Frontend:** existing React + Vite + TypeScript project.
- **Backend:** Node.js + Express 5 + TypeScript in `backend/`.
- **Database/ORM:** SQLite + Prisma 7 using `@prisma/adapter-better-sqlite3`.
- **Resident authentication:** `bcryptjs` password hashes, 256-bit opaque random session tokens, server-side expiry records storing only SHA-256 token hashes, and an HttpOnly SameSite=Lax cookie. Secure cookies are the default except in explicit `development`/`test` environments. Tokens are never stored in localStorage. No signing secret is used for this opaque-token design.
- **Telegram:** backend Bot API sender behind an injectable `TelegramSender`; bot token is read from ignored `.env`. Residents may save an optional `telegramChatId`. Automated account linking or destination verification is not implemented; the destination setup method remains unresolved. Telegram failure is recorded separately and does not undo a parcel workflow.
- **Configurable development timing:** `ACCESS_SESSION_TTL_MS`, `DOOR_OPEN_TIMEOUT_MS`, `DEVICE_MONITOR_INTERVAL_MS`, and `DEVICE_STATE_FRESHNESS_MS`. `.env.example` contains local defaults, not finalized project requirements. Final session, door-warning, freshness, and sensor thresholds remain subject to prototype/hardware validation.
- **Mock-device manipulation routes:** development/test tooling only and disabled by default. They require `NODE_ENV=development` or `NODE_ENV=test` plus `ENABLE_MOCK_DEVICE_EVENTS=true`, and a `MockDeviceAdapter`. Production, staging, unset, and unknown environments remain disabled. `.env.example` leaves the flag `false`.
- **QR prototype:** controlled parcel/tracking identifier matched to an eligible internal record; it is not courier identity proof.
- **Device integration:** use the mockable `DeviceAdapter`. No real ESP32 protocol has been selected.

## 7. Git and repository state

Repository root: `C:\Users\victo\Project\fyp2`
Branch: `main`
Baseline: `6de3589 Initial FYP baseline before Codex implementation`
Phase 1 implementation: `8d8683a`; continuity commit: `6823777`
Phase 2: `f174aad Implement Phase 2 resident authentication and parcel workflows`
Phase 3: `95fb159 Implement Phase 3 delivery and collection workflows`

At Phase 4 entry, `main` and `origin/main` were synchronized at `95fb159` and the working tree was clean. Phase 4 changes are currently local and uncommitted; `HEAD` remains `95fb159` and `origin/main` has not been changed. The user handles pushes through GitHub Desktop: never attempt GitHub authentication or `git push`. Do not create local commits unless the user explicitly approves them. Do not reset, rebase, switch branches, or otherwise alter Git history.

## 8. Actual backend architecture and data model after Phase 4

`backend/` is a Node.js/Express 5 TypeScript API. Prisma configuration is in `backend/prisma7.config.ts`; schema is `backend/prisma/schema.prisma`; generated client is under `backend/src/generated/prisma/`. SQLite uses `@prisma/adapter-better-sqlite3`. Migrations are:

- `20261011083426_init`
- `20261011120000_resident_sessions_and_parcel_category`
- `20261011160000_phase3_mock_workflows`
- `20261011170000_access_session_door_close_tracking`

All four are applied to the local ignored `backend/dev.db`.

The app exposes `GET /health` and database-backed `GET /ready`. Resident APIs provide auth/session, profile (including optional Telegram destination), parcel list/create/detail/history, website notification list/read, device-state and box availability, collection start, development-only collection mock events, and final Resident collection confirmation. Public Courier APIs provide controlled-ID verification and temporary-session mock delivery events. `createApp` accepts injected database, clock, cookie policy, device adapter, Telegram sender, and configurable session, door-warning, and device-freshness values. Mock controls are derived from explicit environment policy, not an app-call override.

The Prisma schema contains:

- **Resident:** unique email, password hash, full name, optional `telegramChatId`, timestamps, and relations.
- **ResidentSession:** browser authentication session with unique SHA-256 `tokenHash`, Resident relation, creation time, and expiry. Raw browser cookie tokens are not stored.
- **Parcel:** required Resident foreign key (`onDelete: Restrict`), globally unique `trackingNumber`, sender/courier fields, optional category/date/comments, one of the four statuses, timestamps, and Resident/status index.
- **ParcelStatusHistory:** Parcel relation, one of the four statuses, timestamp, and optional note.
- **AccessSession:** Parcel relation, optional Resident relation, `DELIVERY`/`COLLECTION`, lifecycle status, creation/expiry/completion/failure fields, unique nullable SHA-256 `tokenHash` for Courier capability sessions, door/presence/relock/warning timestamps, and `awaitingConfirmation`. A SQLite partial unique index enforces at most one `ACTIVE` access session for the single box. Collection authorization is tied to the authenticated Resident owner.
- **Notification:** Resident relation, optional Parcel relation, `WEBSITE`/`TELEGRAM`, category/status/message/timestamps. Website notification records and internal audit logs are separate. Telegram transport failures do not roll back parcel transitions.
- **AuditLog:** event and actor types, optional Resident/Parcel/AccessSession relations, details, and time. Raw session tokens and secrets are not logged.
- **DeviceState:** the existing table now stores the latest confirmed logical snapshot under the prototype row ID `guardian-box`; it is last-known telemetry, not a live state source. `DeviceStateBoundary` wraps the adapter, classifies reports as `CURRENT`, `STALE`, or `UNKNOWN`, persists only fresh confirmed reports, and maps read/command exceptions to safe unavailable results. A new backend process never restores the persisted row as current. The local `DEVICE_STATE_FRESHNESS_MS` default is configurable and provisional.

`ParcelStatus` remains exactly `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`. Server-validated transitions are only `PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`; the frontend cannot set status. `trackingNumber` remains globally unique. No parcel deletion API exists.

### Current API and workflow details

- `POST /api/courier/verify` accepts a controlled tracking identifier without Courier login. It rejects unknown/ineligible records, occupied/unavailable/unknown box state, active sessions, and parcels awaiting collection. A first attempt transitions `PENDING → VERIFIED`; retries keep `VERIFIED`. It returns an opaque, one-time temporary capability token; only its SHA-256 hash is stored.
- `POST /api/courier/session/events` is mock-only and requires the temporary session token. Simulated door-open, parcel-presence, and manual door-close events are ordered and validated. The backend requests electronic relocking, then transitions `VERIFIED → READY_FOR_COLLECTION` only when presence, closed door, relock acknowledgement/readback, and valid session are confirmed. Session expiry automatically requests relocking when the door is confirmed closed; if it is open, the buzzer monitor remains active and a safe close/relock event is still accepted. Failed/expired attempts do not advance status; a known empty/closed/locked box allows retry.
- `POST /api/parcels/:parcelId/collection` requires the authenticated owner, `READY_FOR_COLLECTION`, detected presence, closed door, locked state, and no other active session. Mock collection events simulate opening, parcel removal, and manual closure; the backend relocks. The Resident then confirms via `POST /api/parcels/:parcelId/collection/confirm`; the endpoint rechecks owner, session evidence, and confirmed empty/closed/locked state before `READY_FOR_COLLECTION → COLLECTED`.
- `GET /api/device-state` reports device snapshot and server-computed availability. A `COLLECTED` row does not make the box available if parcel presence remains detected. Unknown or unavailable physical state denies new access.
- The device-state response separates the current report from `lastKnownDeviceState`; stale last-known values are displayed for context only. Unlock/relock completion requires a current report received after the command acknowledgement.
- Mock-device initialization and delivery/collection simulation routes are development/test-only tooling, disabled by default, and require both an explicit `development`/`test` environment and `ENABLE_MOCK_DEVICE_EVENTS=true`. Production, staging, unset, and unknown environments disable them. The setup endpoint does not alter parcel status.
- Without that explicit mock opt-in, the server selects `NotConfiguredDeviceAdapter`, which returns `NOT_CONFIGURED`/unknown state and unavailable commands. It does not emulate a real device.
- Server startup marks any interrupted `ACTIVE` access session `FAILED` with `BACKEND_RESTART`, writes an audit record and best-effort website notification, and does not advance parcel status or issue a physical command. After restart, only a fresh device report can unblock new access. In mock mode only, the authorized simulated door-close event can refresh a stale prior connected/open report before safe-close/relock checks; it cannot complete an incomplete parcel workflow. Unresolved physical state may require inspection/manual intervention.
- A background `DoorOpenMonitor` uses configurable timing to issue `BUZZER_ON` and create a website security notification plus optional Telegram alert. No final timeout value has been chosen.
- Telegram Bot API requests are backend-only through `TelegramBotApiSender`; mock senders are injected in tests. Optional per-Resident destination storage is implemented; bot linking/verification is not.
- `DeviceAdapter` is transport-neutral and defines logical snapshots plus unlock, relock, and buzzer commands. The mock-only event routes are intentionally not available to a real adapter; protocol-specific event ingress remains unresolved until the device protocol is confirmed. No ESP32 transport, real scanner, or hardware selection has been implemented.

## 9. Current phases

### Phase 1 — Software foundation and contract

**Complete, approved, and pushed.** Backend setup, Prisma/SQLite schema, four parcel statuses, ownership relations, access-session structures, mock device boundary, environment example, health/readiness routes, and foundation tests are in `8d8683a`. The continuity commit is `6823777`.

### Phase 2 — Persistent Resident workflows

**Complete, approved, and committed in `f174aad`.** Phase 2 added Resident authentication/profile, protected parcel APIs, initial status history, website notifications/read state, ownership checks, device-state reads, Vite proxy, and the active Resident UI.

### Phase 3 — Mocked delivery, collection, and notifications

**Complete, approved, committed as `95fb159`, and synchronized to `origin/main` at Phase 4 entry.** Controlled-ID delivery, temporary access sessions, retry/expiry/replay protection, physical availability checks, mock event flows, Resident collection/confirmation, door-open buzzer and notification handling, Telegram sender boundary, optional Resident destination, and minimum Courier/Resident UI are implemented. See `PROJECT_PROGRESS.md` for exact verification results and file changes.

### Phase 4 — Hardware integration and evaluation

**Implemented locally for software readiness and evaluation support; awaiting user review.** The logical device boundary now has a not-configured default, freshness enforcement, stale last-known persistence, restart recovery, validation scenarios, and a blank user-assessment template. No real hardware has been connected or tested. Physical adapter, event ingress, component selections, and measured thresholds remain future work after hardware decisions are confirmed. See `PROJECT_PROGRESS.md` for verification and outstanding items.

**Current next step: user review and approval of the uncommitted Phase 4 changes. Do not commit or push; the user handles pushes through GitHub Desktop.**

## 10. Safe continuation instructions for a new account

1. Start at this repository root. Read `PROJECT_HANDOFF.md`, `PROJECT_PROGRESS.md`, the final PRD, architecture, design, and original report.
2. Run `git status --short --branch` and `git log --oneline --decorate -n 10`. Approved base is Phase 3 commit `95fb159`; Phase 4 changes are local and uncommitted until user approval.
3. Follow the source precedence in Section 2. The report's older diagrams and prototype mock behavior do not override finalized PRD logic.
4. Preserve original FYP scope and all hardware TBDs. Use mock events only after explicit development/test opt-in. The default adapter is `NotConfiguredDeviceAdapter`; never treat persisted telemetry as current.
5. Phase 4 is awaiting the user's review/approval. Do not commit before explicit authorization. Do not claim physical validation or hardware integration.
6. Never attempt GitHub authentication or `git push`; the user handles pushes through GitHub Desktop. Create local commits only with explicit approval. Do not reset, rebase, switch branches, or alter history.
7. Keep continuity records factual and update them after approved work. Distinguish mock software behavior from physical hardware capability.
