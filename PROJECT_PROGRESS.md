# Smart Parcel FYP — Chronological Progress Log

> Append factual project decisions and completed work here. Use with `PROJECT_HANDOFF.md` when continuing in another ChatGPT/Codex account.

---

## 2026-10 — Requirements consolidation

### Finalized requirements

- Preserve the original FYP objectives and academic prototype scope: investigate residential parcel monitoring/security/receiving, develop a web parcel platform plus IoT Guardian Box, integrate registration, delivery monitoring, notifications, verification, and secure receiving, then evaluate by prototype testing and user assessment.
- Resident uses a responsive website and authenticates. Courier has no MVP account/login; QR verification matches a controlled parcel/tracking identifier to an eligible internal record and creates a temporary delivery session. It does not establish real-world Courier identity.
- Use only `PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED` as parcel statuses. QR identifiers are unique across all parcel records.
- Detect parcel presence only. Door closing is manual and electronic relocking is automatic after door closure. No motorized door closing, courier logistics integration, or native mobile application in the MVP.
- Telegram notifications remain in scope. Unexpected Parcel is not required for MVP. Unknown physical state fails safe; `COLLECTED` does not prove the box is physically empty.
- Hardware details that are not confirmed remain TBD. Older FYP diagrams are references and do not override finalized implementation logic.

### Specification files

- `prompt/PRD_Smart_Parcel_System_FINAL.md`
- `prompt/architecture_Smart_Parcel_System.md`
- `prompt/design_Smart_Parcel_System.md`

The authority order is final PRD, architecture, design, then the original report for objectives/scope/background. Prototype behavior is not an additional requirements source.

---

## 2026-10 — Development environment recovery

After Windows instability and a clean Windows 11 installation, VS Code, Git, and the project were restored from the saved frontend ZIP and specification files.

---

## 2026-10-11 — Git baseline created

- Repository: `C:\Users\victo\Project\fyp2`
- Branch: `main`
- Baseline: `6de3589 Initial FYP baseline before Codex implementation`
- The baseline contains the original FYP PDF, React/Vite prototype, final PRD, architecture, design, and `.gitignore`.

---

## 2026-10-11 — Codex read-only inspection

The initial repository review made no changes. It found a React/Vite/TypeScript visual prototype but no backend, database, real Resident authentication, persistence, device integration, or tests. The prototype was considered suitable as a visual foundation. Its account-based Courier flow and hard-coded device/demo values conflict with the final MVP where activated as real behavior.

The review proposed four phases: software foundation/contract; persistent Resident workflows; mocked delivery/collection and notifications; then hardware integration/evaluation.

---

## 2026-10-11 — Software stack approved

- Frontend: existing React + Vite + TypeScript project.
- Backend: Node.js + Express + TypeScript.
- Database and data access: SQLite + Prisma.
- Resident authentication: email/password with password hashing and an authenticated server-side session or secure HttpOnly cookie; never put authentication tokens in localStorage.
- Telegram notifications: backend integration with secrets in `.env`.
- Prototype QR: controlled parcel/tracking identifier, unique across parcel rows; it does not prove Courier identity.
- Device integration: define a mockable `DeviceAdapter`; do not select the real ESP32 protocol yet.
- Hardware-specific components and values remain TBD unless confirmed in project documents.

---

## 2026-10-11 — Phase 1: software foundation and contract

**Result: complete and approved by the user.** Phase 1 did not implement full UI workflows, Resident authentication, Telegram sending, physical QR hardware, or ESP32 communication.

### Backend foundation and contracts created

- Added `backend/`, a Node.js + Express 5 + TypeScript API using Prisma 7 and SQLite through `@prisma/adapter-better-sqlite3`.
- Added `backend/prisma/schema.prisma`, `backend/prisma7.config.ts`, Prisma client generation, and initial migration `backend/prisma/migrations/20261011083426_init/migration.sql`.
- Applied the migration to the local ignored `backend/dev.db`. Prisma migration status reported one migration and an up-to-date schema.
- Added `GET /health` and database-backed `GET /ready` routes.
- Added `.env.example` placeholders for `NODE_ENV`, `PORT`, `DATABASE_URL`, `SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID`. No real secrets are stored in that example. `SESSION_SECRET` was later removed after Phase 2 selected random opaque session tokens whose SHA-256 hashes are stored server-side; signing secret is not used.
- Added dependency-injected `DeviceAdapter` boundary and `MockDeviceAdapter`. The mock starts unknown/unavailable; it models logical unlock/relock and buzzer commands, acknowledging connected valid commands and rejecting invalid, duplicate/replayed, or expired commands. No real transport or hardware choice was made.

### Actual initial schema

- `Resident`: unique email, password hash field, full name, timestamps, and related parcels/sessions/notifications/audit logs.
- `Parcel`: required Resident relation (`onDelete: Restrict`), unique `trackingNumber`, sender/courier fields, optional expected delivery date/comments, four-value status defaulting to `PENDING`, timestamps, and Resident/status index.
- `ParcelStatusHistory`: Parcel relation, one of the four parcel statuses, change time, optional note.
- `AccessSession`: Parcel relation, optional Resident relation, `DELIVERY`/`COLLECTION`, lifecycle status, expiry/completion/failure fields, and indexes. The optional Resident accommodates accountless delivery; collection authorization and ownership enforcement remain later application logic.
- `Notification`: Resident relation, optional Parcel relation, channel/category/status, message and created/sent/read fields. This is storage only; notification delivery is not implemented.
- `AuditLog`: event/actor fields, optional Resident/Parcel/AccessSession relations, details, timestamp.
- `DeviceState`: connection status, nullable parcel presence, door/lock/buzzer states, source, and observed/received timestamps.
- `ParcelStatus` contains exactly `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`.

### Prototype adjustment

The active mock login no longer presents Resident/Courier login choices; it now enters the Resident demo flow. Legacy Courier dashboard/deposit/profile code remains in the prototype source and is not exposed through that login flow. It was preserved rather than broadly deleted. This does not add real Resident authentication.

### Verification performed

- Backend `pnpm run build`: passed.
- Backend `pnpm run typecheck`: passed.
- Backend `pnpm exec prisma validate`: passed.
- Backend `pnpm exec prisma migrate status`: one migration found; schema up to date.
- Backend `pnpm test`: all 6 tests passed (health response, readiness failure response without leaking database details, SQLite readiness, mock unknown/disconnected state, command acknowledgement/replay rejection, expired command rejection).
- Existing UI `pnpm run build`: Vite production build passed. Vite reported a chunk-size advisory; it did not fail the build.
- `git diff --check`: passed, with a line-ending notice for the existing UI file.
- A separate UI TypeScript check (`pnpm exec tsc --noEmit -p tsconfig.json`) reports six non-blocking `TS2367` comparisons in the unchanged legacy Courier deposit code in `Smart Parcel Management System UI/src/App.tsx` around lines 1695–1697. The Vite production build passes; these errors remain for later cleanup if that code is revisited.

### Git state after Phase 1

- Baseline: `6de3589 Initial FYP baseline before Codex implementation`.
- Phase 1 commit created on `main`: `8d8683a feat: implement Phase 1 foundation and handoff docs` (23 files changed; 3,415 insertions and 26 deletions).
- The commit includes the backend foundation, UI active-login adjustment, `.gitignore`, backend setup documentation, and these continuity files. Generated Prisma output, dependencies, build output, and local SQLite database are ignored and were not committed.
- The user later pushed the continuity commit `6823777 docs: record Phase 1 commit and push status` through GitHub Desktop. At the start of Phase 2, `main` and `origin/main` were both at `6823777` and the working tree was clean.
- The current Phase 2 implementation is local and uncommitted. The user handles all pushes via GitHub Desktop; do not attempt GitHub authentication or `git push`. Do not create a local commit without explicit user approval.

### Phase 1 review

The user approved Phase 1 and requested its commit and GitHub push. Commit `8d8683a` was created and pushed. The user then manually pushed continuity commit `6823777` using GitHub Desktop. The repository was clean and synchronized at Phase 2 entry.

---

## 2026-10-11 — Phase 2: Persistent Resident workflows

**Result: implemented, verified, approved, and committed as `f174aad`.** Phase 2 connects the Resident web application to the backend and SQLite while leaving delivery/collection transitions, Telegram sending, and physical device integration for Phase 3.

### Backend, authentication, and database

- Added `bcryptjs` 3.0.3 for password hashing.
- Added Prisma model `ResidentSession` with a unique token hash, Resident ownership relation, creation time, and expiry. Auth generates a 256-bit opaque random token, places it only in the `resident_session` cookie, and stores only its SHA-256 hash in SQLite. Cookies are HttpOnly, SameSite=Lax, path `/`, expire after seven days, and receive `Secure` when `NODE_ENV=production`. Logout removes the server-side session; expired sessions are rejected and cleared.
- Added migration `backend/prisma/migrations/20261011120000_resident_sessions_and_parcel_category/migration.sql`. It adds nullable free-text `Parcel.category` and `ResidentSession`. `prisma migrate deploy` applied it to ignored `backend/dev.db`; migration status reports two migrations and an up-to-date schema.
- Removed the unused `SESSION_SECRET` placeholder from `backend/.env.example`; this opaque-token design does not sign tokens. Telegram bot placeholders remain in `.env.example`, and `.env` stays ignored. Telegram sending was not implemented.
- Added registration, login, logout, and current-session endpoints at `/api/auth/*`; basic profile read/update at `/api/profile`; parcel list/create/detail at `/api/parcels`; website notification list/read at `/api/notifications`; and authenticated `GET /api/device-state`.
- Every non-auth `/api` route passes through Resident session middleware. Parcel lists filter by the authenticated Resident, and detail queries match both parcel ID and Resident ID. A different Resident receives `404`; unauthenticated requests receive `401`.
- Parcel creation validates the request and transactionally creates a Resident-owned parcel in `PENDING`, its initial `ParcelStatusHistory`, a website notification, and an internal `PARCEL_REGISTERED` audit row. `trackingNumber` remains database-unique globally; duplicate registration returns `409`. No parcel deletion or status update endpoint was added, preserving identifier uniqueness and keeping later transitions out of Phase 2.
- Website notification read state can be updated and is scoped by Resident. No Telegram messages are sent. Audit logs are not exposed as Resident notifications.
- Device-state reads use the existing `DeviceAdapter`; the mock reports source `MOCK` and starts with unknown connection, door, lock, buzzer, and parcel-presence values. The UI does not claim freshness without a configured stale threshold or physical state from hardware.
- Assumption: category is optional free text. The PRD says parcel category applies “where applicable” but provides no required controlled vocabulary, so Phase 2 does not invent a category list.

### Frontend integration

- Added `Smart Parcel Management System UI/src/phase2/ResidentApp.tsx` and `api.ts`. The active root app now renders this Resident-only flow: registration/login, dashboard, parcel list/search/status filters, parcel registration, parcel detail/history, website notifications/read state, profile, logout, and device-state view.
- The active app uses `fetch` with `credentials: "include"`; it does not store authentication tokens in localStorage. It removes Estimated Weight and hard-coded demo parcel/device/notification values from the active screens.
- Legacy Courier dashboard/deposit/profile source remains in `src/App.tsx`, but the active root app does not render or navigate to it. No Courier account flow is exposed.
- Added the Vite development proxy from `/api` to `http://localhost:3000`. Existing typography, colors, cards, and responsive layout conventions are retained.

### Verification performed

- Backend `pnpm run build`: passed.
- Backend `pnpm run typecheck`: passed.
- Backend `pnpm exec prisma validate`: passed.
- Backend `pnpm exec prisma migrate status`: two migrations found; database schema up to date.
- Backend `pnpm test`: all 12 tests passed. This includes the six Phase 1 checks and Phase 2 tests for registration/session/logout and hashed token storage, duplicate email, successful/invalid login, expired session cleanup, profile update, parcel creation with only `PENDING` history, duplicate tracking across Residents, website notifications/read state, ownership isolation, unauthenticated access rejection, and unknown mock device state.
- Frontend `pnpm run build`: Vite production build passed.
- Frontend `pnpm exec tsc --noEmit -p tsconfig.json`: reports only the six already-known `TS2367` comparisons in unchanged legacy Courier deposit code in `Smart Parcel Management System UI/src/App.tsx` around lines 1696–1698. No errors were reported in the new Phase 2 frontend files. The legacy errors remain non-blocking for the Vite build.
- `git diff --check`: passed; Git printed only the repository's LF-to-CRLF normalization warnings for edited tracked files.
- Phase 2 was committed as `f174aad Implement Phase 2 resident authentication and parcel workflows`. At Phase 3 entry, `main` and `origin/main` were synchronized at `f174aad` with a clean working tree.

### Phase 2 boundaries

- Phase 2 did not include delivery/collection transitions or Telegram sending. These are now implemented in Phase 3 behind mock/software boundaries where applicable.
- QR scanner hardware, Courier identity proof, real ESP32 transport, and hardware-specific selections remain unimplemented.
- Hardware sensor models, GPIO, voltage/current, QR reader, power arrangement, lock driver, and communication protocol remain TBD.

---

## 2026-10-11 — Phase 3: Mocked delivery, collection, and notifications

**Result: implemented, verified, approved, and committed as `95fb159 Implement Phase 3 delivery and collection workflows`.** The commit was later pushed manually by the user through GitHub Desktop. At Phase 4 entry, `main` and `origin/main` were synchronized at `95fb159` and the working tree was clean.

### Schema and migration

- Added migration `20261011160000_phase3_mock_workflows`: optional `Resident.telegramChatId`; unique nullable `AccessSession.tokenHash`; delivery/collection door-open, parcel-present/removed, relock, warning, and confirmation fields; plus a SQLite partial unique index that permits at most one `ACTIVE` access session for the single Guardian Box.
- Added migration `20261011170000_access_session_door_close_tracking` to record door-closed time so the door monitor can stop warning on completed/closed sessions while continuing to monitor an expired/failed session whose door remains open.
- Both new migrations applied successfully to the ignored local `backend/dev.db`. Tracking number remains globally unique. `ParcelStatus` remains exactly `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`.
- Resident destination association is a single optional profile field; no bot registration or identity-linking flow was invented. Access-session and door-warning timing values are configurable, and example values are documented as development defaults rather than finalized FYP requirements.

### Delivery and device workflows

- Added public `POST /api/courier/verify` for controlled parcel/tracking identifier verification without a Courier account. It rejects unknown/ineligible records, occupied/unavailable/unknown state, overlapping sessions, and delivery while another parcel is awaiting collection. A first valid verification transitions only `PENDING → VERIFIED`; retry preserves `VERIFIED`.
- Delivery sessions are purpose-specific, expiring, parcel-bound, and capability-protected with a one-time opaque token whose SHA-256 hash is stored. Expired/failed sessions cannot be replayed; a failed or expired `VERIFIED` parcel can retry when the box is confirmed empty, closed, and locked. Session expiry automatically requests relocking when the door is confirmed closed; an open door remains eligible for warning and a safe close/relock event. Completed delivery sessions cannot be reused.
- Added development-only mock events for door opening, parcel presence, and manual door closing. The backend checks event order and state, requests electronic relocking after door closure, and changes `VERIFIED → READY_FOR_COLLECTION` only after parcel presence, closed door, active session, and relock acknowledgement/readback. Empty deposit, unknown state, expired session, and failed relock do not complete delivery. A known closed door is safely relocked even if the session has expired; the expired session does not complete.
- Availability is checked separately from parcel status. A collected database row does not override detected physical occupancy. Unknown/unavailable state blocks access. The mock adapter starts unknown after process restart; a development-only Resident control can establish a simulated empty/closed/locked state without changing parcel records.
- Added a background `DoorOpenMonitor` using configurable timing, issuing mockable `BUZZER_ON`, writing a Resident website warning and internal audit event, and attempting optional backend Telegram alert. Door closing remains manual; there is no motorized closing or real hardware protocol.

### Collection, APIs, notifications, and UI

- Added owner-authenticated `POST /api/parcels/:parcelId/collection`, mock event route, and `POST /api/parcels/:parcelId/collection/confirm`. Another Resident receives `404`. The server requires `READY_FOR_COLLECTION`, confirmed presence, closed/locked state, and no active access session before unlock. Collection must physically remove the parcel, close the door, and relock; the status remains `READY_FOR_COLLECTION` until the authenticated owner confirms. Confirmation rechecks session evidence and an empty/closed/locked device state before `READY_FOR_COLLECTION → COLLECTED`.
- Added website notifications for delivery verification/completion, collection completion, access failures, and door-open warnings. These are separate from AuditLog. Added injectable `TelegramSender` and backend Bot API sender; optional Telegram sends are recorded sent/failed when a Resident destination is configured. Telegram failure does not undo a completed parcel transition. Profile API/UI can set or clear the optional destination; automated destination verification remains unresolved.
- Added `/courier` temporary delivery page with controlled identifier input and only current-session parcel information. Door/presence actions are clearly marked simulation. The existing old Courier login/dashboard/profile code remains in source but is not active or routed.
- Extended the active Resident UI with the four parcel statuses, safe device/box availability, collection start/mock flow/final confirmation, relevant notifications, and optional Telegram destination profile field. The active UI identifies mock values; it does not claim physical hardware telemetry.
- Added endpoints through separate public Courier and authenticated Resident routers. Resident parcel/collection queries enforce ownership; frontend has no arbitrary parcel status update endpoint. AuditLog records verification, access sessions, state transitions, failures, and door/relock activity.

### Verification performed

- `pnpm exec prisma validate`: passed.
- `pnpm exec prisma migrate deploy`: both Phase 3 migrations applied; four total migrations applied successfully.
- `pnpm exec tsc --noEmit -p tsconfig.json` in `backend/`: passed.
- `pnpm test` in `backend/`: all 21 tests passed serially. Coverage includes health/readiness; Phase 1–2 behavior; delivery unknown/ineligible/occupied rejection; unknown state at start and mid-flow; active-session rejection; hashed session creation; expiry/replay/retry; successful deposit; missing presence; open-door/no-completion; relock failure; Resident collection ownership; no completion while parcel remains present; Resident confirmation and `COLLECTED`; occupied box despite a `COLLECTED` parcel; website notifications; Telegram sender success/failure mocks; optional Telegram profile destination; and door-open buzzer/warning behavior.
- `pnpm run build` in `Smart Parcel Management System UI/`: Vite production build passed.
- Frontend `pnpm exec tsc --noEmit -p tsconfig.json`: only the six pre-existing `TS2367` comparisons in unchanged/unreachable legacy Courier code in `src/App.tsx` around lines 1696–1698 remain; no Phase 3 frontend errors were reported.
- Backend `pnpm run build`: passed after the final schema change.
- `git diff --check`: passed after removing trailing whitespace from the handoff documentation; Git emitted only its LF-to-CRLF normalization notices for edited tracked files.

### Final safety review follow-up — fail-closed mock-device route policy

- Replaced the previous `NODE_ENV !== "production"` enablement with an explicit policy: mock manipulation routes require `NODE_ENV=development` or `NODE_ENV=test` **and** `ENABLE_MOCK_DEVICE_EVENTS=true`. The selected adapter must still be `MockDeviceAdapter`.
- Removed the unrestricted `allowMockDeviceEvents` app dependency override. The server now derives the policy from environment configuration; unset, production, staging, unknown environments, and development/test without the flag all disable mock controls.
- `.env.example` sets `ENABLE_MOCK_DEVICE_EVENTS=false`. Backend README and this handoff document explain the explicit local opt-in and that mock controls are development/test tooling only.
- Added policy tests for unset, production, staging, unknown, development/test without opt-in, and explicitly enabled development/test cases. Updated the Phase 3 test harness to set and restore explicit test configuration when constructing its app.
- Prisma validation passed; migration status reports four migrations found and the local database up to date. No schema change was needed for this route-configuration fix.
- Backend typecheck and build passed; all 23 backend tests passed, including the new environment-policy and route-level fail-closed checks.
- Vite production build passed. `git diff --check` passed after the documentation update; Git emitted only LF-to-CRLF normalization notices for edited tracked files.

### Known limitations and remaining issues

- At the end of Phase 3, mock device state was in memory and reset to unknown on backend restart. Phase 4 below adds a separate persisted last-known snapshot, which is never treated as live after restart.
- Real QR scanner, ESP32 transport, all sensor/lock hardware, and physical feedback remain TBD. Controlled tracking identifier matching is not real-world courier identity verification.
- Telegram destination setup is an optional Resident field only; the bot account-linking/verification process is unresolved. A missing token or rejected send is recorded as a failed Telegram notification and does not fail parcel state.
- Session TTL and door-open warning defaults in `.env.example` are development defaults only; final thresholds require prototype/hardware validation.
- An expired session can use the mock door-close/relock safety path but cannot advance parcel status. If a collection physically removes a parcel but its session expires before completing the relock/confirmation process, Resident recovery may require re-establishing mock/device state; no automatic recovery workflow is claimed.
- The Phase 3 commit is `95fb159`; the user synchronized it to `origin/main` through GitHub Desktop. User handles all future pushes in GitHub Desktop.

---

## Remaining work and phases

## 2026-10-11 — Phase 4: Hardware readiness, recovery, and evaluation support

**Result: implemented locally and verified; awaiting user review. No commit or push was made.** Phase 4 started from clean `main` at `95fb159`, synchronized with `origin/main`. `HEAD` remains `95fb159`; Phase 4 files are uncommitted. No branch/history operations were performed.

### Device boundary and state safety

- Kept `DeviceAdapter` transport-neutral. Its logical contract covers source, connection status, parcel presence, door, lock, buzzer, timestamps, unlock/relock/buzzer commands, and command outcomes. No ESP32 protocol or hardware detail was selected.
- Added `NotConfiguredDeviceAdapter` as the safe default unless mock controls are explicitly enabled in `development`/`test`. It reports `NOT_CONFIGURED`/unknown state and unavailable commands; it does not simulate physical communication. Mock manipulation remains disabled by default and continues to require exact environment plus explicit `ENABLE_MOCK_DEVICE_EVENTS=true` and a mock adapter.
- Added `DeviceStateBoundary`. It classifies reports as `CURRENT`, `STALE`, or `UNKNOWN`; rejects out-of-order reports; and maps read/command exceptions to safe unknown/unavailable results. The configured `DEVICE_STATE_FRESHNESS_MS` default is `120000` milliseconds for development only, not a finalized FYP requirement.
- The existing `DeviceState` table now stores the latest confirmed logical snapshot under the prototype key `guardian-box`. Only fresh confirmed reports are persisted. The API exposes the current report separately from a `STALE` last-known row; persisted state is never restored as live after restart. Box availability and workflow checks require current state. Unlock/relock success additionally requires a fresh readback at or after the command acknowledgement.
- Backend startup calls `failInterruptedAccessSessions`: remaining `ACTIVE` sessions become `FAILED` with `failureReason=BACKEND_RESTART`; an audit record and best-effort website security notification are recorded. Restart recovery does not modify parcel status, issue a device command, or infer occupancy. New access remains blocked until state is re-established. In mock mode only, a session-authorized door-close event may refresh a stale prior connected/open report before the safe-close/relock checks; it still cannot complete an incomplete parcel workflow. Unresolved physical conditions may need inspection/manual intervention.
- No Prisma schema migration was required; the existing `DeviceState` fields are sufficient. Prisma reports four migrations and the local database is up to date.

### Active UI, security, and evaluation documents

- Updated the Resident device status display to distinguish current report, stale last-known snapshot, and unknown/unavailable state. Collection UI enablement requires `freshness=CURRENT` in addition to the existing physical conditions.
- Corrected the six obsolete `TS2367` comparisons in the unreachable legacy Courier deposit summary. The legacy Courier dashboard/deposit/profile source remains in the repository but is not part of the active user flow.
- Changed the cookie default to Secure unless `NODE_ENV` is explicitly `development` or `test`. Existing bcrypt password hashing, opaque server-side sessions with hashed tokens, HttpOnly cookies, ownership checks, Courier capability-token hashing, replay/status protections, strict mock-route gating, and backend-only Telegram secrets remain in place.
- Reviewed API ownership and payload boundaries: public Courier verification returns the controlled parcel/session details only; Resident parcel/collection routes remain owner-scoped; status changes remain server-controlled; `.env` is ignored and secrets are not in source control.
- Added `docs/PHASE4_VALIDATION_PLAN.md` with blank repeatable records for all requested registration, delivery, collection, state-failure, restart/disconnection, website-notification, and Telegram scenarios. No repetition count or actual results are filled in.
- Added `docs/PHASE4_USER_ASSESSMENT_TEMPLATE.md` for the original objective's later user assessment. It has blank task/rating/comment fields and contains no participant or result data.
- Updated backend README and this handoff to distinguish implemented software, mock-only behavior, unresolved hardware, and physical validation still pending. Telegram remains optional; prototype testing requires manually configuring a destination the bot can message. No account-linking workflow was added.

### Verification performed

- `pnpm exec prisma validate`: passed.
- `pnpm exec prisma migrate status`: four migrations found; database schema up to date. No migration was required for Phase 4.
- Backend `pnpm run typecheck`: passed.
- Backend `pnpm run build`: passed; Prisma Client generation completed.
- Backend `pnpm test`: all 31 tests passed, including restart recovery, post-restart stale-state behavior, freshness classification, out-of-order report rejection, disconnect during an active delivery, stale-door safe-close recovery, safe adapter read/command failures, cookie defaults, and existing Phase 1–3 workflows/mock-route tests.
- Frontend `pnpm exec tsc --noEmit -p tsconfig.json`: passed, including cleanup of the six legacy Courier comparison errors.
- Frontend `pnpm run build`: Vite production build passed.
- `git diff --check`: passed after the continuity-file updates; Git emitted only the existing LF-to-CRLF normalization notices.

### Remaining hardware work and unresolved blockers

- No real device adapter, ESP32 transport, QR scanner, or sensor was connected or tested. The protocol-specific event ingress that would feed physical reports into delivery/collection progression remains unresolved with the communication protocol; the current event routes are intentionally mock-only.
- Parcel-presence sensor model, QR scanner/camera model, board/component models, GPIO, voltage/current, power arrangement, lock driver (including relay vs MOSFET), physical lock-position feedback, and final timeout/freshness/threshold values remain TBD unless separately confirmed in project documents.
- Motorized automatic door closing remains outside the MVP. Door closing is manual; electronic relocking is requested after confirmed closure.
- Physical validation scenarios and user assessment have not been run. A lock/relock failure, stale/unknown physical state, or incomplete physical session may require on-site inspection; the software does not claim the box is empty or automatically complete a parcel workflow after restart.
- Telegram destination/bot-linking remains manual and optional. For prototype testing, keep `TELEGRAM_BOT_TOKEN` in ignored `.env` and configure a Resident destination that the bot can message. Do not copy secrets into validation notes.

**Current next step: Phase 4 review and approval by the user. Do not commit or push; the user handles pushes through GitHub Desktop.**
