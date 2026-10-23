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

**Result: implemented, verified, approved, committed, and pushed as `4044603 Implement Phase 4 hardware-readiness and validation support`.** Phase 4 started from clean `main` at `95fb159`, synchronized with `origin/main`. After explicit user approval, Codex created the local commit; the user pushed through GitHub Desktop. At the 2026-10-13 frontend refinement entry, `HEAD`, `main`, and `origin/main` were at `4044603` with a clean working tree.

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

---

## 2026-10-13 — Frontend presentation and UI refinement

**Result: implemented locally and verified; awaiting the user's visual review.** This work started from clean `main` at approved Phase 4 commit `4044603`, synchronized with `origin/main`. This is presentation refinement rather than a new functional phase. Original FYP objectives and MVP scope are unchanged. No commit, push, branch change, reset, or rebase was performed.

### Presentation and source organization

- Replaced the promotional login/registration layout with ordinary application forms: simple system branding, required fields, submit action, and Sign in/Create account switch.
- Redesigned the active Resident Dashboard, parcel registration/list/detail/history, notifications, Profile, device status, and collection panels using neutral backgrounds, dark text, one restrained blue accent, compact badges, subtle borders, and small radii. Removed active emoji decoration, gradients, oversized cards, promotional copy, and external font imports.
- Added consistent shared components under `Smart Parcel Management System UI/src/ui/`. Extracted the existing Resident state/API operations into `src/phase2/useResidentApp.ts`; the main Resident component now composes screens. The controller adds frontend busy states, Refresh, periodic record/device reads, and focus refresh so cross-tab changes and backend freshness classification remain visible.
- Desktop navigation is a compact sidebar. Tablet/mobile navigation is an expandable menu; small screens show parcel cards rather than wide tables. Forms and detail/history/notification layouts adapt to available width without a phone frame.
- Redesigned `/courier` as a focused identifier/verification/access/delivery/completion interface. It has no account dashboard or profile. It displays only the current identifier and session expiry; capability tokens remain in component memory and Resident private information is not shown.
- Device presentation retains `CURRENT`, `STALE`, and `UNKNOWN` semantics and shows stale last-known values separately. Development setup controls are collapsed/labeled separately; simulation actions are shown only under the existing backend mock opt-in. No fake network metadata or hardware values are displayed.
- Preserved the obsolete visual prototype verbatim as `prototype/legacy/App.tsx.txt` with a reference-only README, outside the active TypeScript/Vite tree. Its old Courier accounts/pages, mock charts/data/telemetry, and phone-frame UI are not imported. Replaced `src/App.tsx` with the small active Resident/Courier selector.
- Updated frontend document metadata to Parcel Guardian and removed the description's obsolete administrator/real-time-monitoring claims. No dependency or new UI framework/icon package was added.

### Functional preservation and verification

- No backend implementation, Prisma schema/migration, environment-secret file, or API-client contract changed. All four parcel status rules, server ownership/authorization checks, temporary access sessions, Telegram service, fail-closed mock policy, and hardware TBDs remain as approved in Phase 4.
- Manual browser checks passed Resident registration, login, logout, cookie session restoration after reload, parcel registration/list/detail/history, status filtering, website notifications/read state, and actual Profile save.
- Manual Courier checks passed unknown-identifier rejection, successful verification, ordered mock door/presence/close actions, and `READY_FOR_COLLECTION`. Resident collection passed unlock, ordered mock door/removal/close/relock steps, confirmation, and `COLLECTED`. The full workflow was verified on desktop and repeated at 390px mobile width.
- The manual collection check caught a presentation eligibility mismatch introduced during redesign. Corrected the frontend to recognize the existing backend `COMPLETED` collection session with `awaitingConfirmation=true`, rather than require an `ACTIVE` session after the physical steps. The confirmation remains gated by current empty/closed/locked state, and the backend still validates the transition. Final desktop and mobile confirmation passed.
- Browser checks covered account forms, Dashboard, parcel form/list/detail/history, notifications, Profile, Courier identifier/access, and collection access/confirmation at 1440, 1024, 768, and 390px. Mobile menu navigation and table-to-card switching worked. Recorded responsive checks reported no horizontal page overflow; screenshots were saved outside the repository for visual review. These software checks do not prescribe FYP evaluation repetitions.
- Current unknown state and naturally stale mock reports were visibly shown as blocking access. Stale last-known values remained informational. No real hardware integration or physical validation was claimed.
- Final frontend `pnpm exec tsc --noEmit -p tsconfig.json`: passed. The installed older formatter removed separators from some inline TypeScript object types; the affected definitions were converted to valid multiline types and rechecked.
- Final frontend `pnpm --config.verify-deps-before-run=off run build`: passed.
- Backend `pnpm --config.verify-deps-before-run=off run typecheck`: passed. Complete backend test suite: 31 passed, 0 failed, including Phase 1–4 workflows/recovery/mock policy.
- `git diff --check`: passed. New files also passed the whitespace check; no unexpected files were found.

### Local review data and remaining boundaries

- Manual testing created one synthetic Resident (`ui-review-1791861782434@example.test`) and two synthetic parcels (`UI-REVIEW-1791861846202`, `UI-MOBILE-1791862608302`) in the ignored local SQLite database. Both reached `COLLECTED` through the normal UI. These are software test fixtures, not assessment participants or fabricated survey results. No test password, session token, or bot secret was written to documentation/source control.
- Development servers use process-only `NODE_ENV=development` / `ENABLE_MOCK_DEVICE_EVENTS=true` and existing run scripts. No `.env` or secret file was created. Website notifications were verified; live Telegram delivery was not configured, while existing sender success/failure tests passed.
- Real ESP32 transport/event ingress, QR scanner, sensor/lock hardware, power/electrical choices, physical feedback, and final timing values remain TBD. Physical validation and user assessment remain pending; the Phase 4 templates remain unfilled.

**Current next step: user visual review of the uncommitted frontend presentation refinement. Do not commit or push; the user handles pushes through GitHub Desktop.**

---

## 2026-10-13 — Independent frontend UI/UX review

**Result: targeted improvements and final verification complete; awaiting user review and approval.** Continued from the existing uncommitted frontend redesign on `main` at `4044603`. Read both continuity documents and the approved PRD, architecture, and design before inspection. Reported repository and browser findings before changing files. No earlier phase was restarted and no commit, push, reset, branch change, or history operation was performed.

### Findings and improvements

- Browser inspection confirmed that an unlayered global paragraph reset overrode Tailwind spacing: Profile's `mb-4` paragraph computed to `0px`. Moved generic base styles into Tailwind's base layer. The same paragraph now computes to `16px`; intended spacing also applies to Courier instructions, device notes, and history/notification text.
- Reproduced loss of search/status filters after opening a parcel and returning to the list. Moved those values into the Resident controller so navigation retains them; logout clears them. Browser verification preserved both a search query and the Collected filter.
- Added focus and scroll handling on Resident page changes. Escape now closes the mobile navigation and restores focus to the Menu button. Verified focus on the main content after navigation and on Menu after Escape.
- Tablet tables previously hid the expected delivery date entirely. They now display it below the identifier when the dedicated date column is hidden. Mobile cards use a separate date line and clear absent-date text. Phone inputs use 16px text and at least 44px height; buttons and action links have larger touch targets. Narrow headers/cards/details and notification actions wrap appropriately.
- Periodic and focus refresh now include the displayed parcel's detail/history/collection session through the existing detail endpoint. Detail reads carry selection and request-order guards. Observed an already-open Resident detail update from Pending to Verified after Courier verification without clicking Refresh.
- Added a presentation-only expiry hook driven by the backend-provided session deadline. Courier expiry removes the access-granted/deposit instructions and preserves manual safe-close recovery. Resident collection expiry also retains the existing safe-close simulation when closure is unresolved. No new hardware command, endpoint, or parcel transition was introduced. Collection event failures trigger a read because safe relocking may occur even though workflow completion is rejected.

### Final verification results

- Final frontend `pnpm exec tsc --noEmit -p tsconfig.json`: passed. Final `pnpm --config.verify-deps-before-run=off run build`: passed with Vite 8.0.3. No frontend source changed after these final checks.
- Checked rendered Resident dashboard, parcel list/detail/history, registration form, Profile, and account forms, plus Courier entry/access/rejection screens. Layout samples covered 320, 390, 768, 1024, and 1440px; inspected samples had no horizontal page overflow.
- Verified expected-date selection using the native calendar picker and persistence through registration. The browser automation's direct date `fill` did not propagate the React change; using the real picker worked without an application code change.
- Verified unknown Courier identifier rejection with readable inline feedback at 320px. Current, unknown, and stale device displays retained the existing access-blocking semantics.
- Screenshots are saved outside the repository in the current Codex visualization directory. No screenshot fixture or test secret was added to source control.
- Courier expiry/retry passed: after an open-door session expired, the interface removed parcel-deposit actions and retained safe close. The backend confirmed relocking while rejecting completion of the expired delivery; the parcel stayed `VERIFIED`. Returning to verification and completing a new ordered door/presence/close attempt produced `READY_FOR_COLLECTION`. The configured session duration was allowed to expire naturally; timing values were not changed.
- Resident collection passed unlock, manual-door-open simulation, parcel removal, manual close/relock, and final Resident confirmation. `UI-UX-20261013-01` reached `COLLECTED`, the success message appeared, and history showed all four parcel statuses. After the final runtime interruption, the existing completed physical session was retained; a current empty/closed/locked mock report was re-established through Development tools before final confirmation. Physical steps were not repeated or inferred from stale data.
- Final backend `pnpm --config.verify-deps-before-run=off test`: **31 passed, 0 failed** on an isolated SQLite database. The initial run against the default development database produced 21 passes and 10 failures because the browser fixture was still awaiting collection and correctly blocked other deliveries. The isolated run used a process-only `DATABASE_URL` and the four unchanged committed migration SQL files. Prisma CLI temporary-database creation returned an unspecified schema-engine error for both relative and absolute paths; Node's SQLite module applied the existing SQL to the empty temporary database instead. No source, test, migration, dependency, or `.env` change was needed.
- Reviewed the accumulated tracked diff and new controller/presentation files. Backend, API clients, schema/migrations, dependency manifests, approved PRD/architecture/design, and Phase 4 validation documents have no diff from `HEAD`. The same API operations and server-authorized status transitions remain in use; temporary Courier tokens remain in component memory. The preserved legacy prototype matches `HEAD` after line-ending normalization.
- Final `git diff --check` and new-source whitespace checks passed. No changes are staged. `main` and `origin/main` remain at `4044603`; the existing redesign, review fixes, and continuity updates are all uncommitted.

### Local review state

- Reused the existing synthetic Resident. Created `UI-UX-20261013-01` for workflow/refresh/expiry checks (now `COLLECTED`) and `UI-UX-20261013-02` for expected-date/layout checks (still `PENDING`, expected 14 October 2026) in the ignored local database. These are software fixtures, not user-assessment results.
- The local browser/runtime was interrupted during review. Restarted Vite on 8443 and the existing development mock backend on 3000 with process-only mock opt-in. No `.env` file or stored timing setting was changed. Existing fixtures and completed steps were preserved, and mock state was re-established through the existing development UI when required after restart.
- No frontend verification task remains pending. Hardware integration, physical validation, live Telegram setup, and user assessment remain outside this work. The database-initialization CLI limitation above did not prevent the final backend test suite from passing.

**No commit or push. The existing redesign and this review's fixes remain uncommitted for user review.**

---

## 2026-10-20 — Targeted usability and independent local setup

**Result: implemented and verified locally; remains uncommitted.** Continued from the existing dirty checkout and preserved all earlier uncommitted work. No commit, push, branch change, reset, or rebase was performed.

### Registration and service feedback

- Read-only requests to `127.0.0.1:3000/health`, `127.0.0.1:3000/ready`, and `127.0.0.1:8443/` were refused because neither local server was running. Source inspection confirmed the registration API already distinguishes duplicate email (`409 EMAIL_ALREADY_REGISTERED`), invalid account details (`400 INVALID_ACCOUNT_DETAILS`), and sanitized unexpected server failure (`500 INTERNAL_ERROR`). The frontend's previous non-JSON response fallback was the unhelpful generic message; the historical browser request could not be replayed with both servers stopped.
- Added a shared Resident/Courier API request helper that maps connection rejection and Vite's non-JSON proxy 500 to a backend-unavailable message, preserves structured API codes, and gives actionable registration feedback for duplicate email and account validation. Unexpected errors use a safe generic message. Initial session restoration now displays service/session errors while treating `AUTHENTICATION_REQUIRED` as the normal signed-out state.
- Courier availability failures are labeled as service-unavailable feedback rather than an access-denied result. API error classification checks passed for rejected fetch, proxy-style non-JSON 500, duplicate 409, and internal-detail sanitization.
- No API route or contract, Resident ownership rule, Courier accountless workflow, four parcel statuses, mock gating, or device safety behavior changed.

### Independent startup and README

- Added `Start-SmartParcel.cmd` at the repository root. It checks package folders, Node.js, pnpm, dependencies, and ports 3000/8443. It stops before launching if a required port is occupied and never terminates a process. It opens visible backend/frontend windows in their package directories, applies development-only mock settings to the backend process, and binds local services to `127.0.0.1`.
- Added optional backend `HOST` binding support for the local script and changed the Vite development proxy target to `127.0.0.1:3000`. When `HOST` is unset, the previous backend bind behavior remains.
- Added root `README.md` with Windows setup, exact folder/command locations, verified Node/pnpm configuration and current workstation version difference, official installation sources, safe `.env` guidance, Prisma generation/migrations, the ignored `backend/dev.db` path, Prisma Studio command/config, manual and scripted startup, URLs/health checks, workflow instructions, safe shutdown, troubleshooting, backups, mock/hardware boundary, and deployment readiness/options. No hosting provider was selected and nothing was deployed.
- Verified Prisma CLI 7.10.0 supports Studio and SQLite. With the explicit `prisma7.config.ts`, schema validation passed and migration status reported four migrations up to date.

### Final checks

- Frontend TypeScript: passed using the local TypeScript 5.9.3 binary; Vite 8.0.3 production build: passed.
- Backend TypeScript check and build: passed.
- Backend regression suite: **31 passed, 0 failed**, run with a disposable SQLite database populated from the four committed migration SQL files. The original ignored `backend/dev.db` was not used or changed. Sandbox restrictions first blocked ephemeral localhost test ports; the same test run passed once the required permission was granted.
- `git diff --check`: passed; only LF-to-CRLF notices were emitted.

No live browser audit was repeated. Real ESP32 integration, physical hardware testing, live Telegram validation, and user assessment remain pending. The entire current refinement, including this follow-up, remains uncommitted and unstaged; do not commit or push until the user approves.

---

## 2026-10-21 — Error feedback clarity (UI-05)

**Implemented at the user's request.** Continued from the existing dirty tree on main at 4044603; preserved prior changes.

- Added frontend `src/ui/deviceFeedback.ts` to explain report failures/staleness and individual collection blockers. Updated CollectionPanel to show specific reasons, including the confirmed ready-parcel/empty-simulator mismatch. Existing unlock and confirmation eligibility conditions remain unchanged.
- DeviceStatus now labels an empty/closed/locked report as those conditions, with a reminder that delivery also checks parcel and session eligibility. Development tools warn that empty initialization prevents starting collection for a parcel that should be present. No mock recovery endpoint or state transition was added.
- Shared `src/phase2/apiRequest.ts` adds actions for authentication, parcel lookup, occupied/unavailable state, session and command failures. It retains HTTP status/backend codes and distinct backend safe-close evidence. Internal-error details remain hidden. Network/proxy/malformed responses do not claim the backend is certainly offline or that a write had no effect; write outcomes are explicitly unconfirmed and users are told to check state before repeating. Invalid JSON success responses are rejected.
- Courier headings use "Request result not confirmed" for transport/internal/invalid-response errors. Resident detail refresh preserves API explanations, and explicit Refresh clears prior banners before reading again. No authentication lifecycle change or reproduction of UI-04 was performed.
- Added `Smart Parcel Management System UI/checks/feedback.test.ts`: eight isolated checks covering mock mismatch, distinct confirmation blockers, stale evidence, uncertain writes, proxy/invalid response handling, sanitized internal errors, auth/ownership guidance, and preservation of expired-close evidence.

Verification: frontend `pnpm exec tsc --noEmit -p tsconfig.json` passed; frontend `pnpm --config.verify-deps-before-run=off run build` passed. From `backend/`, run `pnpm exec tsx --test "../Smart Parcel Management System UI/checks/feedback.test.ts"` with the existing tsx dependency: **8 passed, 0 failed**. Checks mock fetch and do not access a database or running service. No live browser audit or backend suite was run. Backend/API safety, schema, dev.db and hardware were unchanged. Mock occupied-state recovery remains pending. No commit or push.

---

## 2026-10-24 — Development-only occupied mock recovery (UI-03)

The user requested investigation, implementation, and verification of recovery for a waiting parcel after the mock backend restarts. Source inspection confirmed that `MockDeviceAdapter` state is process-local and becomes unknown on restart, while `initialize-empty-box` previously reported absence unconditionally. The Resident collection gate correctly requires a fresh `parcelPresent=true` report, so the fail-safe was working as intended. Parcel `111` observed on 2026-10-21 remains historical evidence only; the existing development database was not queried or changed during this task.

- Added an authenticated recovery endpoint and Resident development control, available only when development/test mode explicitly enables mock events and the configured adapter is `MockDeviceAdapter`.
- Recovery requires exactly one global waiting parcel owned by the signed-in Resident, a unique completed delivery session with complete delivery sensor/door/lock evidence, and safe current session/device conditions. Ambiguous states, active or unresolved sessions, conflicting collection evidence, open/unlocked state, and missing delivery evidence are rejected with clear guidance.
- Recovery changes only the in-memory simulated report to connected/present/closed/locked, with a fresh observation time. It records `MOCK_OCCUPIED_SCENARIO_RESTORED`, marks source as mock and physical occupancy unconfirmed, and does not modify parcel/session status or fabricate evidence.
- Empty-box initialization now refuses to overwrite a waiting parcel scenario or an unsafe/unresolved state. The frontend clearly differentiates the two simulation actions, identifies the waiting parcel, and disables the conflicting empty initialization control where applicable. API feedback and README restart/recovery/collection guidance were updated.
- Added targeted backend regression coverage for restart → occupied recovery → normal collection, authorization/environment restrictions, ownership, active-session rejection, ambiguous and interrupted states, evidence requirements, and conflicting collection state.

**Verification actually performed:** Backend suite **37 passed, 0 failed** against a fresh temporary SQLite database built from the committed migrations. Frontend feedback checks **8 passed, 0 failed**. Backend and frontend TypeScript checks passed; backend build passed; frontend production build passed. A local browser walkthrough using synthetic data and the disposable DB completed restart → explicit occupied simulation recovery → unlock/open/remove/close/relock/confirm → `COLLECTED`, with status history visible. `git diff --check` passed apart from line-ending notices. No physical hardware, live Telegram, or physical occupancy was tested. `backend/dev.db` was not accessed.

No commit, push, reset, clean, or branch switch was performed. The pre-existing dirty worktree was preserved. Follow-up work remains for UI-04 authentication state cleanup, UI-02 Change Password evaluation, multi-parcel support (not approved), hardware integration, and real device validation.
