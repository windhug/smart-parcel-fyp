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
- Future Resident authentication: email/password with password hashing and an authenticated server-side session or secure HttpOnly cookie; never put authentication tokens in localStorage.
- Future Telegram notifications: backend integration with secrets in `.env`.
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
- Added `.env.example` placeholders for `NODE_ENV`, `PORT`, `DATABASE_URL`, `SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID`. No real secrets are stored in that example.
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
- The local `origin/main` tracking ref is at `8d8683a`; its reflog records the Phase 1 push. The Phase 1 commit is therefore present on the remote branch.
- A follow-up continuity correction was committed locally after the Phase 1 push. At the latest status check, `main` was ahead of `origin/main` by that one documentation commit and the working tree was clean.
- Push of the continuity correction is pending. Git Credential Manager reported no available GitHub account; the HTTPS credential dialog was canceled during the follow-up push attempt.

### Phase 1 review

The user approved Phase 1 and requested its commit and GitHub push. Commit `8d8683a` was created and pushed. A follow-up continuity correction is committed locally but still needs GitHub authentication to push. No Phase 2 work has started.

---

## Remaining work and phases

### Phase 2 — Planning is the current next step

Prepare a focused plan for persistent Resident workflows, then wait for user approval before implementation. Expected work to plan:

- Resident registration/login/logout and profile basics with hashed passwords and secure session/cookie handling;
- persistent parcel registration, list/detail/history, unique tracking-number validation, and Resident ownership checks;
- connect the existing Resident UI to the backend while preserving its visual design where practical;
- align UI parcel states to the four approved statuses and represent unknown/stale device state clearly;
- review any remaining final-PRD parcel fields, such as category, against the actual requirements before deciding whether to include them;
- keep Courier login choices out of the active flow and avoid unnecessary deletion of the legacy prototype code.

### Phase 3 — Mocked delivery, collection, and notifications

After separate approval: controlled QR matching, temporary delivery session lifecycle and safe retry/expiry/replay behavior, single-box availability, mock device events, presence/door/relock gates, Resident collection and confirmation, failure recovery, notification history, and backend Telegram delivery.

### Phase 4 — Hardware integration and evaluation

After hardware validation and separate approval: confirm component choices and protocol, connect hardware through the adapter boundary, record measured thresholds/timeouts, run PRD acceptance scenarios, conduct a modest user assessment, and update the diagrams/report to reflect the actual implementation. Unconfirmed sensor models, GPIO, voltage/current, QR scanner, power arrangement, lock driver, and communication protocol remain TBD.

**Current next step: Phase 2 planning. No Phase 2 implementation is authorized by this log.**
