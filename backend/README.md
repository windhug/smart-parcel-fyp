# Smart Parcel API

This folder contains the Node.js, Express, TypeScript, Prisma, and SQLite backend for the Smart Parcel Management System. Phase 2 implements Resident authentication and persistent Resident parcel records. Delivery, collection, Telegram sending, and physical hardware workflows remain later phases.

## Setup

From this folder:

1. Install packages with `pnpm install`.
2. Copy `.env.example` to `.env`. Telegram placeholders are only needed when Telegram integration is implemented later.
3. Generate Prisma Client with `pnpm db:generate`.
4. Apply committed database migrations with `pnpm db:deploy`.
5. Start the API with `pnpm dev` (default port `3000`).

The existing Vite frontend proxies `/api` to `http://localhost:3000`. Start it from `Smart Parcel Management System UI/` in a second terminal with `pnpm dev`.

`GET /health` checks that the API process responds. `GET /ready` checks that the configured SQLite database is reachable.

## Phase 2 API

Unauthenticated account endpoints:

- `POST /api/auth/register` — creates a Resident account and starts a session.
- `POST /api/auth/login` — authenticates a Resident and starts a session.
- `POST /api/auth/logout` — invalidates the current session and clears the cookie.
- `GET /api/auth/session` — returns the authenticated Resident profile.

Resident-private endpoints require the session cookie:

- `GET`, `PATCH /api/profile` — read/update name and email.
- `GET /api/parcels` — list only the authenticated Resident's parcels; accepts optional `status` and `q` query parameters.
- `POST /api/parcels` — register an expected parcel, which always starts as `PENDING`.
- `GET /api/parcels/:parcelId` — return an owned parcel and its status history; other Residents receive `404`.
- `GET /api/notifications` — list website notification history for the authenticated Resident.
- `PATCH /api/notifications/:notificationId/read` and `POST /api/notifications/read-all` — update website notification read state.
- `GET /api/device-state` — read the mockable device boundary; an unknown mock state is not presented as a physical reading.

Sessions use 256-bit random opaque tokens. The browser receives the token in an HttpOnly, SameSite=Lax cookie, marked Secure when `NODE_ENV=production`; SQLite stores only a SHA-256 token hash. Sessions expire after seven days. Authentication tokens are never stored in browser local storage.

Parcel registration validates all submitted fields, assigns `PENDING`, records initial status history and a website notification, and writes an internal audit event in one transaction. `trackingNumber` is unique across all parcel rows. There is no parcel deletion or status-transition endpoint in Phase 2, so identifiers remain reserved. The tracking identifier is a controlled QR prototype value, not proof of Courier identity.

## Data and device contracts

- Every parcel belongs to one Resident (`onDelete: Restrict`). Private parcel queries constrain both the parcel ID and authenticated Resident ID.
- `ResidentSession` is separate from `AccessSession`: it represents web authentication and stores only a token hash and expiry. Temporary delivery/collection sessions remain for a later phase.
- `ParcelStatus` contains exactly `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`. Phase 2 creates only the initial `PENDING` status and history record.
- Parcel category is optional free text because the PRD allows it where applicable and does not define a fixed category list.
- `AccessSession` retains the later delivery/collection structure. A delivery session can have no resident actor because Couriers have no MVP account; collection authorization must be validated against its Resident in the later flow.
- Website notification rows can be read in Phase 2. Telegram delivery is not implemented; future bot credentials stay in ignored `.env` files.
- `DeviceAdapter` is a logical boundary. `MockDeviceAdapter` starts with unknown/unavailable values and supports logical lock and buzzer commands. It defines no ESP32 transport, scanner hardware, sensor model, pin, voltage, power arrangement, or lock-driver choice. The door remains manually operated.
- Do not add values for unresolved hardware choices. Parcel sensing detects presence only; it does not identify parcel type or weight.

## Commands

- `pnpm db:validate` validates the Prisma schema.
- `pnpm db:generate` generates Prisma Client.
- `pnpm exec prisma migrate dev --name <migration-name>` creates a local development migration.
- `pnpm db:deploy` applies committed migrations.
- `pnpm typecheck` checks backend TypeScript.
- `pnpm test` runs health/readiness, device-boundary, authentication/session, parcel ownership, duplicate tracking, and notification tests.
- `pnpm build` generates Prisma Client and compiles the backend.
