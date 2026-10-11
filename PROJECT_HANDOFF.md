# Smart Parcel FYP — Project Handoff

> Continuity note for a new ChatGPT/Codex account. Updated 2026-10-11 from the repository and the approved Phase 1 result. Read this together with `PROJECT_PROGRESS.md`.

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

The existing frontend is a visual/mock prototype, not a connected application. It contains Resident dashboard, parcel, notification, collection, and profile/settings UI with hard-coded demo state; it has no real authentication or persisted workflows. Phase 1 changed the active mock login to Resident-only and removed the Resident/Courier login choice. Legacy Courier dashboard/deposit/profile code remains in the source and is not exposed through that active login flow; do not delete useful code without an approved scope.

The Vite production build passes. A separate UI TypeScript check currently reports six `TS2367` comparisons in the legacy Courier deposit path around `src/App.tsx` lines 1695–1697. These are known prototype errors, not backend failures. Existing mock/live-looking device values and obsolete fields must not be treated as confirmed hardware or MVP requirements when those areas are later connected to real data.

## 6. Approved software stack and secret handling

- **Frontend:** existing React + Vite + TypeScript project.
- **Backend:** Node.js + Express + TypeScript in `backend/`.
- **Database:** SQLite.
- **ORM/data access:** Prisma 7 with `@prisma/adapter-better-sqlite3`.
- **Resident authentication (future phase):** email/password, password hashing, and an authenticated server-side session or secure HttpOnly cookie. Never store authentication tokens in localStorage.
- **Telegram (future phase):** backend integration; keep bot credentials and other secrets in ignored `.env` files. `backend/.env.example` contains placeholders for `NODE_ENV`, `PORT`, `DATABASE_URL`, `SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID`.
- **QR prototype:** controlled parcel/tracking identifier matched against an eligible internal record; it is not courier identity proof.
- **Device integration:** use the mockable `DeviceAdapter` boundary. Select no real ESP32 protocol until hardware is validated.

## 7. Git and repository state

Repository root: `C:\Users\victo\Project\fyp2`

Branch: `main`

Baseline commit: `6de3589` — `Initial FYP baseline before Codex implementation`

Phase 1 commit: `8d8683a` — `feat: implement Phase 1 foundation and handoff docs`

The Phase 1 commit is on `origin/main` (the local remote-tracking reflog records its push). A follow-up continuity correction is local and not yet pushed. The latest status showed `main` ahead of `origin/main` by one documentation commit, with a clean working tree. Git Credential Manager had no GitHub account available when the follow-up push was attempted. Verify `git status --short --branch` before continuing.

Do not commit, push, reset, rebase, switch branches, or otherwise alter Git history unless the user explicitly asks.

## 8. Actual Phase 1 backend architecture and data model

`backend/` is a Node.js/Express 5 TypeScript API. Prisma 7 configuration is in `backend/prisma7.config.ts`; the schema is `backend/prisma/schema.prisma`; the client is generated under `backend/src/generated/prisma/`. The SQLite client uses `@prisma/adapter-better-sqlite3`. The initial migration file is `backend/prisma/migrations/20261011083426_init/migration.sql`; it was applied to the local ignored `backend/dev.db` and is included in Phase 1 commit `8d8683a`.

The app currently exposes `GET /health` for process health and `GET /ready` for database readiness. `createApp` accepts injected database-check and `DeviceAdapter` dependencies for tests. No Resident auth, parcel CRUD, business workflow, Telegram delivery, physical QR scanner, or ESP32 communication was implemented in Phase 1.

The Prisma schema contains:

- **Resident:** unique email, password hash field, name, timestamps, and relations.
- **Parcel:** required Resident foreign key (`onDelete: Restrict`), unique `trackingNumber`, sender/courier fields, optional expected delivery date/comments, status, timestamps, and indexes by Resident/status. New rows default to `PENDING`.
- **ParcelStatusHistory:** parcel relation, one of the four parcel statuses, change time, and optional note.
- **AccessSession:** parcel relation, optional Resident relation, `DELIVERY`/`COLLECTION` type, lifecycle status, creation/expiry/completion times, failure reason, and indexes. The nullable Resident supports accountless delivery; collection ownership checks remain application logic for a later phase.
- **Notification:** required Resident relation, optional Parcel relation, `WEBSITE`/`TELEGRAM` channel, category/status, message fields, and created/sent/read times. This is storage structure only; sending is not implemented.
- **AuditLog:** event and actor types, optional Resident/Parcel/AccessSession relations, details, and time.
- **DeviceState:** connection status, nullable `parcelPresent`, door/lock/buzzer states, `MOCK`/`DEVICE` source, observed/received times.

`ParcelStatus` has exactly `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`. The database enforces unique tracking numbers and Resident ownership relations; business transitions, auth, session authorization/expiry, and ownership validation still need application services in later phases.

`DeviceAdapter` defines logical state snapshots and `UNLOCK`, `RELOCK`, `BUZZER_ON`, and `BUZZER_OFF` commands. `MockDeviceAdapter` begins with unknown/unavailable state and acknowledges commands only when connected; it rejects invalid, duplicate/replayed, and expired commands. This mock has no hardware transport.

## 9. Current phases

### Phase 1 — Software foundation and contract

**Complete, approved, and pushed.** Backend setup, Prisma/SQLite schema and migration, four parcel statuses, Resident ownership relations, access-session structures, mock device boundary, environment example, health/readiness routes, and basic tests are present in commit `8d8683a`. A follow-up continuity correction remains local pending authentication. See the verified results in `PROJECT_PROGRESS.md`.

### Phase 2 — Persistent Resident workflows

**Next: planning only.** Plan Resident registration/login/logout and profile basics with secure cookie/server-side session handling; parcel registration/list/detail/history backed by SQLite; ownership enforcement; unique QR identifier validation; connect the existing Resident frontend to backend data; align status/history and device-state unavailable/stale presentation; preserve the existing visual design where practical. Review any remaining PRD data-field needs, including parcel category, against the final requirements before implementing. Keep legacy Courier prototype code out of the active Resident flow.

### Phase 3 — Mocked delivery, collection, and notifications

After separate approval, implement controlled QR matching, temporary delivery sessions and safe retries/expiry/replay protection, single-box availability, mocked device events, parcel-presence/door/relock gates, Resident collection and confirmation, failure recovery, notification history, and backend Telegram delivery.

### Phase 4 — Hardware integration and evaluation

After hardware validation and separate approval, select confirmed components and communication protocol, connect the ESP32/peripherals through the adapter boundary, record measured thresholds/timeouts, run PRD acceptance scenarios, conduct a modest user assessment, and update diagrams/report to describe the implemented system.

**Current next step: Phase 2 planning. Do not begin Phase 2 implementation until the user approves it.**

## 10. Safe continuation instructions for a new account

1. Start at this repository root. Read `PROJECT_HANDOFF.md`, `PROJECT_PROGRESS.md`, the final PRD, architecture, design, and original FYP report before proposing changes.
2. Run `git status --short --branch` and `git log --oneline --decorate -n 10`. Phase 1 is committed locally as `8d8683a`; verify whether it has been pushed before continuing.
3. Follow the source precedence in Section 2. The report's older diagrams and the prototype's mock behavior do not override the final PRD.
4. Preserve the original FYP scope and all unresolved hardware TBDs. Use mock events and the existing `DeviceAdapter` until hardware decisions are confirmed.
5. The user approved Phase 1 and the next step is Phase 2 planning, not Phase 2 coding. Prepare the plan for review and wait for explicit implementation approval.
6. Do not make a commit, push, reset, rebase, or branch change unless explicitly requested. Keep continuity records factual and update them after approved work.
