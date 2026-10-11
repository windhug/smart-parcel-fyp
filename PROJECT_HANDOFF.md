# Smart Parcel FYP — Project Handoff

> Continuity note for a new ChatGPT/Codex account. Updated 2026-10-11 from the repository and the completed Phase 2 result. Read this together with `PROJECT_PROGRESS.md`.

## 1. Project purpose and original FYP scope

**Project title:** IoT-Based Smart Delivery and Secure Storage System

**Project type:** Final Year Project academic prototype

The project investigates residential parcel monitoring, security, and receiving, then designs and develops a functional prototype combining a web-based parcel management platform with an IoT-enabled Parcel Guardian Box. Its original goals are to integrate parcel registration, delivery monitoring, notifications, parcel verification, and secure parcel receiving, then evaluate the prototype through testing and user assessment.

The original report's scope is a resident parcel-receiving workflow at a Guardian Box. It does not require direct integration with courier-company logistics, mass production, or industrial deployment. Preserve these objectives and scope; do not add unrelated product features.

## 2. Source precedence

When sources disagree, follow this order:

1. `prompt/PRD_Smart_Parcel_System_FINAL.md` — implementation requirements.
2. `prompt/architecture_Smart_Parcel_System.md` — current system architecture.
3. `prompt/design_Smart_Parcel_System.md` — current UI/UX specification.
4. `BTIS3103_2026B_B240115B.pdf` — original objectives, scope, background, and academic context.

Older diagrams in the report are design references, not immutable requirements. Existing prototype behavior is implementation context, not a requirements source. Do not roll finalized PRD logic back to match an older diagram.

## 3. Finalized MVP decisions

- Resident uses a responsive web application, authenticates, manages expected parcels, views status/history and notifications, and can initiate/confirm collection.
- Courier has no account or login in the MVP. A controlled QR/tracking identifier is matched to an eligible internal parcel record to create a temporary, delivery-specific access session. This does not prove the Courier's real-world identity.
- QR identifiers used for matching must be unique across parcel records, including historical/collected records.
- Use only these parcel statuses: `PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`.
- Parcel sensing detects presence only; it does not measure weight or identify parcel type.
- The Resident website and backend handle the application workflow. Telegram notifications are sent by the backend.
- Door closing is manual. After a confirmed closed-door state, electronic relocking is automatic. Motorized automatic door closing is outside the MVP.
- A single-compartment box blocks a new delivery when occupied or unavailable. `COLLECTED` is a parcel workflow status and does not itself prove that the physical box is empty. Unknown physical state fails safe.
- Unexpected Parcel is not required for the MVP.
- Courier-company logistics integration and a native mobile app are outside the MVP.

## 4. Hardware and device decisions that remain TBD

Do not choose or imply a confirmed value for unresolved hardware. Unless a project document records a later confirmation, keep these TBD:

- controller/board and component models, including parcel-presence and door sensors;
- QR scanner/camera hardware;
- GPIO assignments;
- voltages, current ratings, and power arrangement;
- lock mechanism and lock-driver choice;
- physical feedback components and enclosure details where not confirmed;
- ESP32 communication protocol and command transport.

The final PRD and original report may mention proposals or candidates. They are not implementation selections by themselves. The Phase 1 `DeviceAdapter` is a software boundary and its mock implementation does not settle hardware or protocol choices. Door operation remains manual.

## 5. Current React/Vite prototype

Source directory: `Smart Parcel Management System UI/`

Stack: React 19, TypeScript, Vite 8, Tailwind CSS 4, and Recharts.

The existing frontend was a visual/mock prototype before Phase 2. The active root app now renders `src/phase2/ResidentApp.tsx`, with its API client in `src/phase2/api.ts`; it connects Resident login/registration, dashboard, parcel list/register/detail/history, website notifications, profile, and the device-state readout to the backend. Styling remains based on the existing Tailwind/CSS design. The Vite dev server proxies `/api` to the backend on port 3000.

Legacy Courier dashboard/deposit/profile code remains in `src/App.tsx`, but the active app does not route to or render it. It was preserved instead of deleted. The old hard-coded UI and its Estimated Weight field are not in the active Phase 2 flow. The Vite production build passes. A separate UI TypeScript check reports six existing `TS2367` comparisons in that unreachable Courier deposit code around `src/App.tsx` lines 1696–1698; no Phase 2 frontend errors were reported. Device values in the active UI show unknown/unavailable or clearly identify mock/unverified data; freshness is not claimed without a configured threshold.

## 6. Approved software stack and secret handling

- **Frontend:** existing React + Vite + TypeScript project.
- **Backend:** Node.js + Express + TypeScript in `backend/`.
- **Database:** SQLite.
- **ORM/data access:** Prisma 7 with `@prisma/adapter-better-sqlite3`.
- **Resident authentication (Phase 2):** email/password with `bcryptjs` password hashes, 256-bit opaque random session tokens, server-side expiry records that store only SHA-256 token hashes, and an HttpOnly SameSite=Lax cookie. The cookie is Secure in production and expires after seven days. Tokens are never stored in localStorage. This token design does not need a signing secret.
- **Telegram (later phase):** backend integration; keep bot credentials and other secrets in ignored `.env` files. `backend/.env.example` contains placeholders for `NODE_ENV`, `PORT`, `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID`. Telegram sending is not implemented yet.
- **QR prototype:** controlled parcel/tracking identifier matched against an eligible internal record; it is not courier identity proof.
- **Device integration:** use the mockable `DeviceAdapter` boundary. Select no real ESP32 protocol until hardware is validated.

## 7. Git and repository state

Repository root: `C:\Users\victo\Project\fyp2`

Branch: `main`

Baseline commit: `6de3589` — `Initial FYP baseline before Codex implementation`

Phase 1 commit: `8d8683a` — `feat: implement Phase 1 foundation and handoff docs`

Phase 1 continuity commit: `6823777` — `docs: record Phase 1 commit and push status`

At Phase 2 entry, `main` and `origin/main` were both at `6823777` with a clean working tree. Phase 2 changes are currently local and uncommitted. The user handles all pushes through GitHub Desktop: do not attempt GitHub authentication or `git push`. Do not create local commits unless the user explicitly approves them. Do not reset, rebase, switch branches, or otherwise alter Git history.

## 8. Actual backend architecture and data model after Phase 2

`backend/` is a Node.js/Express 5 TypeScript API. Prisma 7 configuration is in `backend/prisma7.config.ts`; the schema is `backend/prisma/schema.prisma`; the client is generated under `backend/src/generated/prisma/`. The SQLite client uses `@prisma/adapter-better-sqlite3`. The initial migration `20261011083426_init` is followed by `20261011120000_resident_sessions_and_parcel_category`; both are applied to the local ignored `backend/dev.db`.

The app exposes `GET /health` and database-backed `GET /ready`. Resident routes include account registration/login/logout/session, basic profile read/update, parcel list/create/detail, website notification list/read, and authenticated device-state read. `createApp` accepts injected database, clock, cookie policy, and `DeviceAdapter` dependencies. Telegram delivery, later parcel status transitions, physical QR scanning, delivery/collection access workflows, and ESP32 communication are not implemented.

The Prisma schema contains:

- **Resident:** unique email, password hash field, name, timestamps, and relations.
- **ResidentSession:** separate browser-authentication session with unique SHA-256 `tokenHash`, Resident relation, creation time, and expiry. Raw cookie tokens are not stored in SQLite.
- **Parcel:** required Resident foreign key (`onDelete: Restrict`), globally unique `trackingNumber`, sender/courier fields, optional free-text category, expected delivery date/comments, status, timestamps, and Resident/status index. New rows default to `PENDING`.
- **ParcelStatusHistory:** parcel relation, one of the four parcel statuses, change time, and optional note.
- **AccessSession:** parcel relation, optional Resident relation, `DELIVERY`/`COLLECTION` type, lifecycle status, creation/expiry/completion times, failure reason, and indexes. The nullable Resident supports accountless delivery; collection ownership checks remain application logic for a later phase.
- **Notification:** required Resident relation, optional Parcel relation, `WEBSITE`/`TELEGRAM` channel, category/status, message fields, and created/sent/read times. Phase 2 creates a website notification for a registered parcel and supports Resident read-state updates. Telegram delivery is not implemented.
- **AuditLog:** event and actor types, optional Resident/Parcel/AccessSession relations, details, and time.
- **DeviceState:** connection status, nullable `parcelPresent`, door/lock/buzzer states, `MOCK`/`DEVICE` source, observed/received times.

`ParcelStatus` has exactly `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`. Phase 2 only creates `PENDING` and its initial history row; it does not implement status transitions. The database enforces globally unique tracking numbers and Resident ownership relations. API queries enforce authenticated Resident ownership, and there is no parcel hard-delete endpoint.

Authentication endpoints are `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, and protected `GET /api/auth/session`. Every other `/api` route passes through Resident-session middleware. Private parcel detail uses both parcel ID and authenticated Resident ID; another Resident receives `404`. API validation and constraint conflicts use JSON errors. Parcel registration transactionally creates the parcel, initial `PENDING` history, website notification, and audit record.

`DeviceAdapter` defines logical state snapshots and `UNLOCK`, `RELOCK`, `BUZZER_ON`, and `BUZZER_OFF` commands. `MockDeviceAdapter` begins with unknown/unavailable state and acknowledges commands only when connected; it rejects invalid, duplicate/replayed, and expired commands. This mock has no hardware transport.

## 9. Current phases

### Phase 1 — Software foundation and contract

**Complete, approved, and pushed.** Backend setup, Prisma/SQLite schema and migration, four parcel statuses, ownership relations, access-session structures, mock device boundary, environment example, health/readiness routes, and foundation tests are present in `8d8683a`. The continuity update is `6823777`; the user pushed it through GitHub Desktop.

### Phase 2 — Persistent Resident workflows

**Implemented and verified; working tree changes are uncommitted.** Phase 2 added Resident registration/login/logout/profile, hashed opaque sessions, protected persistent parcel APIs, initial status history, website notifications/read state, ownership checks, device-state reads through the mock adapter, Vite API proxying, and the active Resident UI connected to SQLite. Only parcel creation in `PENDING` is available; later status transitions and physical workflows remain disabled. See `PROJECT_PROGRESS.md` for checks and detailed files.

### Phase 3 — Mocked delivery, collection, and notifications

After separate approval, implement controlled QR matching, temporary delivery sessions and safe retries/expiry/replay protection, single-box availability, mocked device events, parcel-presence/door/relock gates, Resident collection and confirmation, failure recovery, notification history, and backend Telegram delivery.

### Phase 4 — Hardware integration and evaluation

After hardware validation and separate approval, select confirmed components and communication protocol, connect the ESP32/peripherals through the adapter boundary, record measured thresholds/timeouts, run PRD acceptance scenarios, conduct a modest user assessment, and update diagrams/report to describe the implemented system.

**Current next step: Phase 3 planning after the user requests/approves it. Do not start Phase 3 implementation without approval.**

## 10. Safe continuation instructions for a new account

1. Start at this repository root. Read `PROJECT_HANDOFF.md`, `PROJECT_PROGRESS.md`, the final PRD, architecture, design, and original FYP report before proposing changes.
2. Run `git status --short --branch` and `git log --oneline --decorate -n 10`. Phase 1 is committed in `8d8683a`; the user-pushed continuity commit is `6823777`. Inspect the current Phase 2 working diff before continuing.
3. Follow the source precedence in Section 2. The report's older diagrams and the prototype's mock behavior do not override the final PRD.
4. Preserve the original FYP scope and all unresolved hardware TBDs. Use mock events and the existing `DeviceAdapter` until hardware decisions are confirmed.
5. Phase 2 is implemented and verified. Phase 3 has not started; wait for the user's approval before implementing it.
6. Never attempt GitHub authentication or `git push`; the user handles pushes in GitHub Desktop. Create a local commit only with explicit user approval. Do not reset, rebase, switch branches, or alter history. Keep continuity records factual and update them after approved work.
