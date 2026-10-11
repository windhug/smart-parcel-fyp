# Smart Parcel API foundation

This folder contains the Phase 1 Node.js, Express, TypeScript, Prisma, and SQLite foundation for the Smart Parcel Management System.

## Setup

From this folder:

1. Install packages with `pnpm install`.
2. Copy `.env.example` to `.env` and replace placeholder secrets before enabling any authentication or notification work.
3. Generate the Prisma Client with `pnpm db:generate`.
4. Apply the database migration with `pnpm db:deploy`.
5. Start the API with `pnpm dev`.

`GET /health` checks that the API process responds. `GET /ready` checks that the configured SQLite database is reachable.

## Data and contracts

- `Parcel.trackingNumber` is unique across parcel rows, including rows in terminal states. Keep parcel rows as history; do not hard-delete them. The future QR verification service must match a controlled identifier to an eligible internal parcel record and must not treat that match as proof of Courier identity.
- Every parcel belongs to one Resident. Collection authorization must check that the authenticated Resident owns the parcel. A delivery `AccessSession` can have no resident actor because Couriers do not have MVP accounts; a collection session must be associated with its Resident by application validation.
- The only parcel statuses are `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`. SQLite stores enum values as text; Prisma Client validates enum values, so future status-writing code must use the generated Prisma types and enforce allowed transitions.
- `AccessSession` records a delivery or collection session with an expiry and lifecycle state. Session creation, authorization, expiration, ownership checks, and transition rules are for later implementation phases.
- `DeviceAdapter` is a logical boundary. `MockDeviceAdapter` begins in an unknown, unavailable state and supports logical lock and buzzer commands. It defines no ESP32 transport, scanner hardware, sensor model, pin, voltage, power arrangement, or lock-driver choice. The box door remains manually operated.
- Resident authentication, password hashing, cookie/session issuance, Telegram delivery, and user-facing flows are not implemented in Phase 1. Never put authentication tokens or secrets in browser local storage; use environment variables for backend secrets.
- `.env.example` documents `SESSION_SECRET` and Telegram settings for later phases. The example values are placeholders; never commit a populated `.env` file.

## Commands

- `pnpm db:validate` validates the Prisma schema.
- `pnpm db:generate` generates the Prisma Client.
- `pnpm exec prisma migrate dev --name <migration-name>` creates a local development migration.
- `pnpm db:deploy` applies committed migrations.
- `pnpm typecheck` checks TypeScript.
- `pnpm test` runs the API health/readiness and mock adapter tests.
- `pnpm build` generates Prisma Client and compiles the backend.
