# Parcel Guardian API

Use the [Windows setup guide](../README.md) for dependency installation, Rehearsal and Live Box. The Windows launcher starts the Express API on loopback port 3000 and serves the built React application. `GET /health` checks the process. `GET /ready` checks database connectivity.

## Data and device boundaries

- Prisma uses SQLite. The [schema](prisma/schema.prisma) and [migrations](prisma/migrations/) are included. The live database defaults to `backend/dev.db`. Each rehearsal has a separate database under `.guardian-local/rehearsals/`.
- For a fresh live installation, run `pnpm.cmd exec prisma migrate deploy --config ./prisma7.config.ts` from this directory after checking `DATABASE_URL`. Back up existing data before applying migrations. Never use a live database for automated tests.
- [SerialGuardianAdapter](src/device/SerialGuardianAdapter.ts) handles the PG1 controller. The [camera script](../hardware/ESP32_CAM_Camera_Test_Draft/Start-Guardian-Camera.ps1) supplies images from the ESP32-CAM. Software practice uses [MockDeviceAdapter](src/device/MockDeviceAdapter.ts).
- Physical lock output is distinct from mechanical latch engagement. The website reports the state available from the controller. A person opens and closes the door.

## Main API routes

| Route | Purpose |
| --- | --- |
| `/api/auth` | Registration, sign-in, session management and password reset |
| `/api/profile` and `/api/profile/telegram` | Resident details and private Telegram linking |
| `/api/parcels` | Register, list and inspect the signed-in Resident's parcels |
| `POST /api/courier/delivery-qr` | Request a temporary delivery QR for an eligible tracking number |
| `POST /api/courier/verify-qr` | Decode and validate the image against the current delivery rules |
| `POST /api/parcels/:parcelId/collection` | Request access to collect an eligible parcel |
| `POST /api/parcels/:parcelId/collection/confirm` | Confirm pickup after the collection checks |
| `/api/notifications` | Resident notifications and read status |
| `/api/box-owner` | Restricted management actions on the local PC |

The [Courier routes](src/routes/courierRoutes.ts) distinguish practice inputs from live camera requests. Only the backend authorises delivery. A successful QR check begins the delivery process. The [workflow monitor](src/phase3/GuardianWorkflowMonitor.ts) processes the subsequent device state. A Resident must confirm collection before the parcel reaches `COLLECTED`.

## Development and checks

Start the system with `Parcel Guardian.cmd` in the repository root. Select **Start Rehearsal** for a separate practice database. Keep the example environment file free of credentials. Mock events require the mock adapter, an explicit opt-in and a development or test environment.

After installing dependencies and generating Prisma Client, the following command runs the software suite from this directory with a temporary database and physical mode disabled.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\test-guardian-software.ps1
```

The [camera fixture check](scripts/test-guardian-camera-scan.ps1) exercises the scanner with simulated inputs. See the [Live Box setup guide](../README.md#connect-and-calibrate-the-box) for physical checks.
