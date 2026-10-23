# Smart Parcel FYP — Project Handoff

> Continuity note for a new ChatGPT/Codex account. Updated 2026-10-24 after UI-03 development mock recovery. Read with `mackdown AI prompt.md` (permanent working context) and `PROJECT_PROGRESS.md`.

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

## 5. Current React/Vite frontend

Source directory: `Smart Parcel Management System UI/`
Stack: React 19, TypeScript, Vite 8, Tailwind CSS 4, and Recharts.

The small root `src/App.tsx` renders the Resident application at `/` and `src/phase3/CourierDeliveryApp.tsx` at `/courier`. Resident state and existing API calls are in `src/phase2/useResidentApp.ts`; `src/phase2/ResidentApp.tsx` composes the screens. Shared presentation components under `src/ui/` cover account forms, navigation, Dashboard, parcel forms/list/detail/history, notifications, Profile, device status, and collection. The API clients in `src/phase2/api.ts` and `src/phase3/api.ts` are unchanged by the redesign.

The presentation uses light neutral surfaces, dark text, a restrained blue accent, 8–10px component radii, compact status badges, system fonts, and concise application copy. Active screens contain no decorative emoji, promotional login hero, charts with invented data, or fake device telemetry. Desktop uses a compact sidebar; smaller screens use an expandable menu and parcel cards instead of wide tables. No new framework, icon package, or dependency was added.

The active device UI preserves current, stale last-known, and unknown/unavailable distinctions. Last-known values never grant access. Development tools are visually separate and displayed only when the backend's existing mock policy permits them. The frontend refreshes records/device classification and the open parcel detail periodically and on browser focus, with a manual Refresh action. Collection follows the existing API lifecycle: a physically completed `COMPLETED` session with `awaitingConfirmation=true` can be confirmed only with a current empty/closed/locked report; the backend still validates the operation.

The original monolithic visual prototype is preserved as reference-only text at `prototype/legacy/App.tsx.txt`, outside the source/build tree. Its obsolete Courier accounts/dashboard/profile, fake telemetry/data, charts, and phone-frame demonstration are not imported or exposed. See `prototype/legacy/README.md`.

Vite development uses port `8443` and proxies `/api` to backend port `3000`. The independent local startup script binds both services to `127.0.0.1`; the Vite proxy target is also `127.0.0.1:3000`. Local URLs are `http://127.0.0.1:8443/` and `http://127.0.0.1:8443/courier`. The Courier interface accepts a controlled identifier, returns only current delivery/session information, and uses explicitly labeled mock actions when allowed. It does not scan using physical QR hardware or establish real-world Courier identity.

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
Phase 4: `4044603 Implement Phase 4 hardware-readiness and validation support`

Phase 4 is approved, committed, and pushed at `4044603`. At the 2026-10-13 frontend refinement entry, `main` and `origin/main` were synchronized at `4044603` and the working tree was clean. The current frontend/documentation refinement is local and uncommitted; `HEAD` remains `4044603`. The user handles pushes through GitHub Desktop: never attempt GitHub authentication or `git push`. Do not create local commits unless the user explicitly approves them. Do not reset, rebase, switch branches, or otherwise alter Git history.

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

**Complete, approved, committed, and pushed as `4044603`.** The logical device boundary has a not-configured default, freshness enforcement, stale last-known persistence, restart recovery, validation scenarios, and a blank user-assessment template. No real hardware has been connected or tested. Physical adapter, event ingress, component selections, and measured thresholds remain future work after hardware decisions are confirmed. See `PROJECT_PROGRESS.md` for verification and outstanding items.

### Frontend presentation refinement — 2026-10-13

**Implemented locally and verified; awaiting visual review.** This is a UI/presentation refinement, not a new functional phase or a change to FYP objectives/MVP scope. All Phase 1–4 backend logic, schemas, API contracts, parcel transitions, authorization, mock gating, and hardware TBDs are preserved. Requested TypeScript/build checks and all 31 backend tests passed. Browser verification completed registration/login/logout/restoration, parcel records/history, notifications/Profile, Courier delivery, and Resident collection on desktop and mobile. Responsive checks covered the requested 1440/1024/768/390px widths. The local test Resident and parcels are synthetic workflow fixtures, not participants or user-assessment results.

### Independent frontend UI/UX review — 2026-10-13

The user requested an independent browser review and targeted improvements to the existing uncommitted redesign. Repository/specification findings were reported before edits. This continues the presentation work; it does not repeat a completed implementation phase.

- Corrected CSS cascade layering so Tailwind paragraph/heading spacing renders as intended, including Profile and Courier instructions.
- Preserved parcel search and status filters during Resident navigation. Page changes move focus to the main content and scroll to the top; Escape closes the mobile menu and restores its trigger's focus.
- Retained expected delivery dates in tablet table rows, clarified absent-date copy, enlarged phone form controls/touch targets, and adjusted narrow layouts and wrapping.
- Included the open parcel detail/history/collection session in periodic/focus refresh. Responses for an obsolete selection or superseded detail read cannot replace the current detail.
- Added frontend expiry feedback for temporary Courier and Resident collection sessions. Expired access does not continue to offer deposit/open actions; the existing mock safe-close action remains available when needed. After collection event errors, the frontend rereads state because an expired close may have relocked without completing collection.
- Backend code, both API client modules, schemas, status transitions, environment files, dependencies, and hardware decisions remain unchanged. Existing uncommitted changes are preserved.

**Final verification complete; awaiting user review and approval.** Courier expiry removed deposit access, allowed safe manual close/relock without completing delivery, and allowed a fresh verification/retry through `READY_FOR_COLLECTION`. Resident collection passed unlock, door opening, removal, close/relock, and final confirmation through `COLLECTED`, with all four status-history entries visible. Runtime interruptions were recovered using the existing development UI; completed steps were preserved rather than repeated.

Final frontend TypeScript and production build checks passed. All 31 backend tests passed against a separate temporary SQLite database using the four unchanged migration SQL files. The first test run used the shared development database and encountered the unfinished collection fixture; this was test-data interference, not a backend change. Prisma CLI creation of the temporary database returned an unspecified schema-engine error, so the same committed SQL was applied using Node's SQLite module. No backend source, test, migration, or environment file was changed. See the progress log for details.

The accumulated tracked and new-file review confirmed the existing backend/API/requirements boundaries and preservation of the legacy prototype. `git diff --check` and the new-source whitespace check passed. Review fixture `UI-UX-20261013-01` is `COLLECTED`; date/layout fixture `UI-UX-20261013-02` remains `PENDING` in the ignored local database. No frontend verification task remains open. Real hardware integration, physical validation, live Telegram setup, and user assessment remain pending under the existing project boundaries.

All presentation changes remain local and uncommitted on `main` at `4044603`, with no staged changes. Do not commit or push without explicit approval; the user handles pushes through GitHub Desktop.

## 10. Safe continuation instructions for a new account

1. Start at this repository root. Read `PROJECT_HANDOFF.md`, `PROJECT_PROGRESS.md`, the final PRD, architecture, design, and original report.
2. Run `git status --short --branch` and `git log --oneline --decorate -n 10`. Approved implementation base is Phase 4 commit `4044603`, synchronized with `origin/main` at refinement entry. The frontend refinement remains local and uncommitted pending visual approval.
3. Follow the source precedence in Section 2. The report's older diagrams and prototype mock behavior do not override finalized PRD logic.
4. Preserve original FYP scope and all hardware TBDs. Use mock events only after explicit development/test opt-in. The default adapter is `NotConfiguredDeviceAdapter`; never treat persisted telemetry as current.
5. The frontend presentation refinement and the 2026-10-20 usability/local-setup work remain uncommitted for user review. Do not commit before explicit authorization. Phase 4 is already approved/committed/pushed. Do not claim physical validation, real hardware integration, or completed user assessment.
6. Never attempt GitHub authentication or `git push`; the user handles pushes through GitHub Desktop. Create local commits only with explicit approval. Do not reset, rebase, switch branches, or alter history.
7. Keep continuity records factual and update them after approved work. Distinguish mock software behavior from physical hardware capability.

## 2026-10-20 — Targeted usability and independent local setup

**Result: implemented and verified locally; remains uncommitted.** Work continued from the existing dirty checkout. No previous uncommitted UI, documentation, prototype, or hardware work was reset or overwritten. No commit, push, branch change, or history operation was performed.

### Registration and service feedback

- Read-only checks to `127.0.0.1:3000/health`, `127.0.0.1:3000/ready`, and `127.0.0.1:8443/` were refused because neither local service was running. This verifies backend unavailability in the current checkout. Source inspection confirmed the API separately returns duplicate-email `409`, invalid-account `400`, and sanitized `INTERNAL_ERROR` responses. The former clients replaced any non-JSON proxy response with the same generic message. The historical registration attempt could not be replayed because both servers were stopped.
- Added a shared frontend API request handler that distinguishes an unreachable backend and Vite's non-JSON 500 proxy error from structured API responses. It preserves API error codes, gives registration-specific duplicate/validation guidance, sanitizes unexpected server responses, and shows service/session errors during initial session restoration.
- Courier errors now label backend connection failures as service availability problems rather than parcel access denial. Error classification checks passed for fetch rejection, proxy-style non-JSON 500, duplicate-email 409, and sanitization of internal-error details.
- No Resident/Courier API route, request contract, accountless Courier policy, status transition, or hardware behavior changed.

### Local startup and setup documentation

- Added root `Start-SmartParcel.cmd`. It verifies both application folders, Node.js, pnpm, installed dependencies, and ports 3000/8443; it refuses occupied ports without stopping processes. It opens visible server windows with the correct working directories, applies process-only development mock configuration for the backend, and binds the local services to `127.0.0.1`.
- Added optional `HOST` support to backend startup and set the Vite proxy target to `127.0.0.1:3000` so the independent local script uses loopback consistently. Default backend binding remains unchanged when `HOST` is unset.
- Added root `README.md` with the verified repository tree, Node/pnpm pin and current workstation version difference, official setup links, per-folder install commands, `.env` and migration setup, actual ignored `backend/dev.db` location, Prisma Studio invocation using `prisma7.config.ts`, manual/script startup, health URLs, workflows, backup, troubleshooting, and deployment prerequisites/options. Deployment remains pending; no provider or production setup was selected.
- `backend/.gitignore` ignores `*.db`. The backend regression run used a disposable database built from the four committed migrations; the existing development database was not changed.

### Verification

- Frontend TypeScript check passed using the local TypeScript 5.9.3 binary. Frontend Vite 8.0.3 production build passed.
- Backend typecheck and build passed. Backend regression suite passed **31/31** on a temporary migrated SQLite database. The sandbox initially denied ephemeral test-port connections; the same isolated run passed after the required permission was granted.
- Prisma Studio support was confirmed with the installed Prisma CLI 7.10.0. Schema validation and migration status passed with `--config prisma7.config.ts`; the local schema has four migrations and is up to date.
- `git diff --check` passed. Git reported only the existing LF-to-CRLF normalization notices.

Real ESP32 integration, physical validation, live Telegram validation, and user assessment remain pending. The current checkout is still based at `4044603`; the pre-existing refinement and this follow-up are uncommitted and unstaged. The user handles pushes through GitHub Desktop; do not commit or push without explicit approval.

## 2026-10-21 — Specific error and blocked-action feedback

The user requested immediate improvements to ambiguous error messages. The frontend now explains missing/stale/disconnected device reports and individual parcel, door and lock blockers. A ready parcel with a current empty mock report explicitly identifies the simulator mismatch and the unavailable occupied-state recovery UI. Empty initialization has an additional warning; its API and behavior remain unchanged. The Guardian Box label describes empty/closed/locked conditions instead of claiming delivery eligibility, which also depends on database and access-session checks.

Shared API feedback preserves backend error codes and specific messages while adding relevant next actions. Missing or unusable write responses are described as an unknown result, with instructions to check state before repeating; internal errors remain sanitized. Courier headings distinguish unconfirmed responses from access rejection. Manual Refresh clears prior feedback before reloading, and parcel-detail refresh failures retain the API explanation. Authentication guidance was improved; the historical UI-04 session/sidebar issue was not reproduced or resolved in this task.

Eight isolated frontend feedback checks, frontend TypeScript and the production build passed. No live browser audit or backend suite was run. No backend, schema, database, authorization or physical eligibility rule changed. The development mock recovery issue remains open: Parcel `111` was confirmed by an earlier read-only query as READY_FOR_COLLECTION with a completed delivery; the stored last-known MOCK snapshot reports absence. Do not treat that stored snapshot as live or infer real presence from parcel status. See the permanent context and progress log for evidence and the test command.

## 2026-10-24 — UI-03 development mock recovery

**Result: implemented and verified on isolated test data.** The confirmed root cause was process-local `MockDeviceAdapter` state returning to unknown after a backend restart, combined with an empty-box initializer that always reported `parcelPresent=false` without checking for waiting parcels. Resident collection correctly continued to require a fresh present report; courier delivery correctly remained blocked while a parcel awaited collection. The 2026-10-21 observation of parcel `111` is historical and was not treated as today's database state.

- Added an authenticated, explicitly enabled development/test-only occupied mock scenario recovery action. It accepts only the signed-in Resident's sole `READY_FOR_COLLECTION` parcel, with one completed delivery session and required delivery evidence. It rejects ambiguous waiting parcels, active sessions, unresolved interrupted sessions, unsafe current mock door/lock state, missing evidence, or completed collection evidence.
- Recovery resets only in-memory simulated device state and records `MOCK_OCCUPIED_SCENARIO_RESTORED` with `physicalOccupancyConfirmed=false` and `source=MOCK`. It does not modify parcel/session status, create door-close or collection evidence, revive expired/failed sessions, or contact physical hardware.
- Empty mock initialization now refuses any global waiting parcel and unsafe session/device states, with actionable Resident guidance. The frontend distinguishes empty initialization from occupied recovery and labels the action as simulation. README documents restart, explicit recovery, and the normal collection steps.
- Backend regression suite passed **37/37** on a fresh temporary SQLite database; frontend feedback checks passed **8/8**. Backend/frontend TypeScript checks, backend build, and frontend production build passed. A local browser walkthrough on isolated synthetic data completed backend restart → explicit occupied recovery → ordinary Resident collection → `COLLECTED` with history.
- `backend/dev.db` was not read or modified. No physical hardware, live Telegram, or real occupancy validation was performed. UI-02 Change Password, UI-04 authentication lifecycle, multiple-parcel support, and hardware integration remain outside this task.

These changes remain part of the existing uncommitted checkout; all pre-existing changes were preserved. No commit, push, reset, clean, or branch switch was performed.
