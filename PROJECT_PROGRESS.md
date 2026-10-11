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

**Result: implemented and verified locally with user approval. No commit or push was made.** Phase 2 connects the Resident web application to the backend and SQLite while leaving delivery/collection transitions, Telegram sending, and physical device integration for later phases.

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
- Final Git review: `main` and `origin/main` remain at `6823777`; the Phase 2 changes are uncommitted in the working tree. No commit, push, or branch operation was performed.

### Phase 2 boundaries

- No Phase 3 delivery/collection flow or status transitions were implemented.
- No Telegram sending, QR scanner hardware, Courier identity proof, real ESP32 transport, or hardware-specific selection was implemented.
- Hardware sensor models, GPIO, voltage/current, QR reader, power arrangement, lock driver, and communication protocol remain TBD.

---

## Remaining work and phases

### Phase 3 — Mocked delivery, collection, and notifications

Wait for the user to request/approve Phase 3 before implementation. Scope includes controlled QR matching, temporary delivery-session lifecycle and safe retry/expiry/replay behavior, single-box availability, mocked device events, parcel-presence/door/relock gates, Resident collection and confirmation, failure recovery, notification history, and backend Telegram delivery.

### Phase 3 — Mocked delivery, collection, and notifications

After separate approval: controlled QR matching, temporary delivery session lifecycle and safe retry/expiry/replay behavior, single-box availability, mock device events, presence/door/relock gates, Resident collection and confirmation, failure recovery, notification history, and backend Telegram delivery.

### Phase 4 — Hardware integration and evaluation

After hardware validation and separate approval: confirm component choices and protocol, connect hardware through the adapter boundary, record measured thresholds/timeouts, run PRD acceptance scenarios, conduct a modest user assessment, and update the diagrams/report to reflect the actual implementation. Unconfirmed sensor models, GPIO, voltage/current, QR scanner, power arrangement, lock driver, and communication protocol remain TBD.

**Current next step: Phase 3 planning when requested. Do not start Phase 3 implementation without user approval.**
