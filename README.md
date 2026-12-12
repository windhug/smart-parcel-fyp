# Parcel Guardian

Parcel Guardian is a single-compartment smart parcel box with a Resident website, an accountless Courier flow and a Windows control panel.

## First run on Windows

For a software-only demonstration, use an extracted copy or a fresh clone. The following PowerShell commands were checked with Node.js 24.22.0 and pnpm 12.14.0. Run them in the project root and stop if any command fails.

```powershell
Set-Location backend
pnpm.cmd install --frozen-lockfile
pnpm.cmd run db:generate
Set-Location "..\Smart Parcel Management System UI"
pnpm.cmd install --frozen-lockfile
pnpm.cmd run build
Set-Location ..
& '.\Parcel Guardian.cmd'
```

Choose **Start Rehearsal**. The panel supplies a practice login, sample parcel and QR cards. Rehearsal uses an isolated database and does not require USB devices, a Telegram bot or a public website. Keep port 3000 free. For a physical trial, initialize the database and follow the [presentation guide](docs/PARCEL_GUARDIAN_PRESENTATION.txt) on the PC plugged into the box.

**Windows presentation:** Double-click [Parcel Guardian.cmd](Parcel%20Guardian.cmd). Plug in both USB cables and click **Start Live Box** to run the real box. The launcher checks the connections and opens the Resident website when it is ready. **Start Rehearsal** runs the same roles using a practice box and sample parcels. Use **Tools** for first-time box setup and [Presentation Quick Start](docs/PARCEL_GUARDIAN_PRESENTATION.txt) for setup and testing.

If the camera is unplugged or fails its startup check, **Start Live Box** can still open Resident on the PC connected to the lock board. Sign in with the box-owner account and use **Home → Guardian Box → Unlock box for 5 seconds**. For deliveries and phone sharing, reconnect the camera, then stop and start Live Box.

This repository contains the software prototype for the FYP **IoT-Based Smart Delivery and Secure Storage System**. A Resident can create an account, register and track expected parcels, receive website notifications, and complete a collection workflow. A Courier can verify a controlled parcel identifier and follow a temporary delivery flow without an account. The web workflows support development mock mode and an opt-in local USB hardware mode. See [Parcel Guardian integration and demo checklist](docs/PARCEL_GUARDIAN_INTEGRATION.md) for calibration, launch, and software versus physical verification.

The MVP has four parcel statuses: `PENDING`, `VERIFIED`, `READY_FOR_COLLECTION`, and `COLLECTED`. The Courier remains accountless. The application does not prove a Courier's identity, connect to courier-company logistics, or use a native mobile app.

## Project folders

```text
backend/                             Express API, Prisma schema/migrations, SQLite database
Smart Parcel Management System UI/   React + Vite Resident and Courier applications
docs/                                Presentation guide, validation plan and assessment template
hardware/                            ESP32 bench sketches and local USB demo scripts
prompt/                              Approved PRD, architecture, and design specification
PROJECT_HANDOFF.md                   Current implementation and safety decisions
PROJECT_PROGRESS.md                  Dated implementation and verification history
Parcel Guardian.cmd                  Starts the control panel for Rehearsal and Live Box
Set-Guardian-Owner.cmd               Sets the local box owner
Set-Guardian-Telegram.cmd            Configures the optional Telegram bot
Start-SmartParcel.cmd                Opens local development server windows
Start-QR-Unlock-Demo.cmd             Legacy bench demo, outside the verified Courier flow
```

There is no `package.json` at the repository root. Install dependencies and run commands from `backend/` or `Smart Parcel Management System UI/` as shown below.

## Required software

The frontend toolchain file [`Smart Parcel Management System UI/.mise.toml`](Smart%20Parcel%20Management%20System%20UI/.mise.toml) records Node.js 22 and pnpm 10.34.3. Use Node.js 22.12 or later in the 22.x line with pnpm 10.34.3 to match the checked-in project pin and the installed Vite/Prisma engine requirements. This Windows environment was provided with Node.js 24.22.0 and pnpm 12.14.0; those newer versions are also compatible with the installed Vite 8 and Prisma 7 packages and pnpm's Node 24 compatibility table. The project does not pin an npm version; npm is installed with Node.js.

Install these tools from their official sources:

- **Git for Windows** to clone the project: [git-scm.com/download/win](https://git-scm.com/download/win).
- **Node.js 22 LTS**: choose the Windows installer from [nodejs.org/en/download](https://nodejs.org/en/download). It includes npm.
- **pnpm 10.34.3**: after installing Node.js, open PowerShell and run `npm.cmd install --global pnpm@10.34.3`. Windows instructions and version compatibility are in the [pnpm installation guide](https://pnpm.io/installation).

No separate database server or SQLite installation is required for normal use. SQLite and Prisma's native adapter are project dependencies. Prisma Studio is included with the backend's Prisma CLI.

## Verify the tools

Open a new PowerShell window after installing Node.js and pnpm, then run:

```powershell
node --version
npm.cmd --version
pnpm.cmd --version
git --version
```

For the repository-pinned setup, the first command should report Node.js 22.x and `pnpm.cmd --version` should report `10.34.3`. The exact npm version depends on the Node.js installer release. Use the `.cmd` command shims in PowerShell; this avoids relying on PowerShell script files such as `pnpm.ps1` and does not require changing the machine's execution policy.

## Get the project

If the project is not already on the computer, clone the repository:

```powershell
git clone https://github.com/windhug/smart-parcel-fyp.git
Set-Location .\smart-parcel-fyp
```

If you already have the project, open PowerShell at the repository folder. Confirm it contains `backend\package.json` and `Smart Parcel Management System UI\package.json`:

```powershell
Get-ChildItem .\backend\package.json, '.\Smart Parcel Management System UI\package.json'
```

## Install dependencies

Install each application separately. Do not run `pnpm install` from the repository root. Keep both lockfiles and both `pnpm-workspace.yaml` files. A clean Windows extraction was checked with Node.js 24.22.0, pnpm 12.14.0 and `pnpm.cmd install --frozen-lockfile` in each folder.

```powershell
Set-Location .\backend
pnpm.cmd install

Set-Location '..\Smart Parcel Management System UI'
pnpm.cmd install

Set-Location ..
```

If dependencies are missing later, repeat `pnpm.cmd install` in the affected application's folder.

## Environment configuration

Create the backend's local environment file from the safe example:

```powershell
Copy-Item .\backend\.env.example .\backend\.env
```

The example configures `NODE_ENV=development`, `PORT=3000`, and `DATABASE_URL=file:./dev.db`. The development timing values in that file are provisional; they are not finalized hardware requirements. `TELEGRAM_BOT_TOKEN` is optional. For the Windows launcher, use the encrypted setup below. Keep all tokens out of source control and Resident profiles.

The example deliberately sets `ENABLE_MOCK_DEVICE_EVENTS=false`. The startup script enables it only in the development server process. For a manually started backend, set the two development values in that PowerShell window before starting the API; they are not written to `.env` or the Windows environment:

```powershell
$env:NODE_ENV = 'development'
$env:ENABLE_MOCK_DEVICE_EVENTS = 'true'
```

Mock controls remain disabled unless the environment is exactly `development` or `test` and the explicit opt-in is `true`. In a manual PowerShell window, these variables stay set in that window until it closes or you remove them; they are not saved to `.env` or machine-wide settings. Do not enable them for a deployed environment.

## Initialize the database

In PowerShell, run these commands from `backend/`:

```powershell
Set-Location .\backend
pnpm.cmd run db:validate
pnpm.cmd run db:generate
pnpm.cmd run db:deploy
```

These validate the Prisma schema, generate the Prisma client, and apply the migrations in this checkout. With the example database URL, the local development database is **`backend\dev.db`**. The file is ignored by Git. The migrations are kept in `backend\prisma\migrations\`.

`DATABASE_URL=file:./dev.db` is relative to the backend working folder used by the project commands. Keep the same URL when running the API and Prisma tools so they use the same database.

### Browse database records

Prisma Studio is available in the installed backend CLI. From `backend/`, run:

```powershell
pnpm.cmd exec prisma studio --config .\prisma7.config.ts
```

Studio prints its local URL and normally opens a browser. The Prisma 7 CLI supports SQLite and uses the database connection from `prisma7.config.ts` and `DATABASE_URL`; the default Studio port is 5555. Select the `Resident`, `Parcel`, `Notification`, `ParcelStatusHistory`, `AccessSession`, `DeviceState`, and related tables from the sidebar. Studio can edit data, so use it for inspection and avoid changing workflow records unless you intend to do so. See the [Prisma Studio guide](https://docs.prisma.io/docs/cli/studio).

Close Studio when finished, especially before copying or restoring the database file.

## Start the applications manually

Open two PowerShell windows and leave both running.

**Window 1 — backend API:**

```powershell
Set-Location 'C:\path\to\smart-parcel-fyp\backend'
$env:NODE_ENV = 'development'
$env:ENABLE_MOCK_DEVICE_EVENTS = 'true'
$env:PORT = '3000'
$env:HOST = '127.0.0.1'
pnpm.cmd run dev
```

**Window 2 — frontend:**

```powershell
Set-Location 'C:\path\to\smart-parcel-fyp\Smart Parcel Management System UI'
$env:PORT = '8443'
pnpm.cmd exec vite --host 127.0.0.1
```

Replace `C:\path\to\smart-parcel-fyp` with the folder where you cloned or copied this repository. The commands bind both servers to local loopback. Vite proxies `/api` requests to `127.0.0.1:3000`.

## Start with the Windows script

From the repository root, run:

```powershell
& .\Start-SmartParcel.cmd
```

The script checks the project folders, Node.js, pnpm, installed dependencies, and ports 3000/8443. It opens one visible command window for each server and applies the development mock opt-in only to the backend process. If a port is already in use, it reports the port and exits without stopping any process. Server startup errors remain visible in their windows.

## Local URLs and health checks

- Resident application: [http://127.0.0.1:8443/](http://127.0.0.1:8443/)
- Courier delivery page: [http://127.0.0.1:8443/courier](http://127.0.0.1:8443/courier)
- API process health: [http://127.0.0.1:3000/health](http://127.0.0.1:3000/health) — should return `{"status":"ok"}`.
- API and database readiness: [http://127.0.0.1:3000/ready](http://127.0.0.1:3000/ready) — should return `{"status":"ready"}`.

`/health` checks that the backend responds. `/ready` also checks the SQLite connection. If the frontend shows a backend connection message, check that the backend window is still running and `/ready` succeeds.

## Try Resident and Courier workflows

1. Open the Resident URL and create a test Resident with a valid email and a password from 8 to 128 characters. Duplicate email, invalid account details, and unavailable backend errors have separate feedback.
2. In Resident navigation, choose **Register parcel**. Enter a unique test tracking identifier, sender, and courier service. The parcel starts at `PENDING`.
3. Open the Courier URL, enter that same identifier, and request temporary delivery access. The Courier does not create an account.
4. When the development mock is enabled, follow the clearly labeled simulated steps: open the door, record parcel presence, and close the door manually. The backend requests relocking. A successful delivery reaches `READY_FOR_COLLECTION`.
5. Return to the Resident application, open the parcel, and follow the collection steps. Simulate door opening, parcel removal, and manual closure; confirm collection as the Resident. A successful workflow reaches `COLLECTED`.
6. Inspect the status history and website notifications in Resident views or Prisma Studio.

The Resident sign-in page provides **Forgot password?**. Configure `PUBLIC_APP_URL`, `RESEND_API_KEY`, and `PASSWORD_RESET_FROM` in the server environment and apply the migrations to send one-time email links. The sender needs a domain verified with the email provider. Each link expires after 30 minutes and a successful reset ends existing Resident sessions.

### Telegram notifications

1. The box owner creates a dedicated bot with [BotFather](https://t.me/BotFather). Use a bot that has no webhook or other service reading its updates. Keep its token private. Replace a disclosed token using BotFather before continuing.
2. On the Windows PC plugged into the box, run `Set-Guardian-Telegram.cmd`. Paste the token into the masked field, choose **Check bot** and verify the name. Choose **Save** to store the token protected by the current Windows account in the ignored local settings folder. Close the old control panel while the box is idle, reopen `Parcel Guardian.cmd` and start Live Box. Rehearsal leaves Telegram off. Direct server launches use the private environment variable `TELEGRAM_BOT_TOKEN`.
3. Each Resident signs in and chooses **Profile** → **Connect Telegram**. On a PC, scan the QR with the phone camera. On a phone, choose **Open Telegram**. Tap **Start** in the bot's private chat and return to the same browser tab within five minutes. If the app does not open, expand **Start button not working?** and send the entire copied command in a private chat with the named bot. Choose **Get a new link** if the previous one was shared. Confirm the displayed Telegram name with **Connect and send test** only if it is yours. Verify the test in Telegram. No chat ID, phone number or token is needed on the website.
4. To stop alerts, choose **Disconnect Telegram** and confirm **Turn off alerts**. Website notifications continue. A successful Bot API reply alone does not confirm that a person received a notification on their phone.

If the connection link expires, create another. The server keeps pending connections in memory and a restart invalidates them. Never share a connection link. A bot needs a dedicated update queue because the app uses [Telegram getUpdates](https://core.telegram.org/bots/api#getupdates) while participants connect.

To enable local owner controls, run `Set-Guardian-Owner.cmd` on the computer attached to the box and select an existing Resident by email. After restarting Live Box, that account can request a five-second manual unlock or silence an open-door buzzer until the door closes. The server checks the configured account and current box state, and manual actions do not advance parcel statuses.

The mock device state is held in memory and starts as unknown after a backend restart. Choose the Resident **Development tools** action that matches the demo:

- **No parcel is waiting for collection:** choose **Initialize empty mock box** to simulate an empty, closed and locked compartment. Parcel and access-session records are unchanged.
- **Exactly one parcel is `READY_FOR_COLLECTION`:** do not initialize it as empty. Choose **Restore occupied mock scenario** for that parcel. The backend requires the signed-in Resident to own it, exactly one waiting parcel across the single-box system, and one completed delivery session with recorded presence, door closure and relock. This is an explicit software simulation; it does not prove real hardware occupancy and does not change parcel/session status.
- **Multiple waiting parcels, a completed collection awaiting confirmation, an active session, or an interrupted open-door session:** recovery is rejected. Refresh the Resident view and resolve the existing workflow/state through its normal authorized path; the recovery action does not repair records or close/revive sessions.

## Development mock and physical ESP32

The development mock simulates device reports and events in software so the Resident and Courier workflows can be exercised without hardware. It is enabled only by the local development startup command or explicit development/test opt-in. It is not a live sensor reading and does not move a physical lock.

For the physical workflow, use **Start Live Box** with the USB camera and PG1 controller. A full local delivery and collection passed on the prototype. See the [integration record](docs/PARCEL_GUARDIAN_INTEGRATION.md) for the coverage and remaining hardware limitations.

### Local ESP32-CAM QR unlock demo

The Windows demo reads camera frames over USB and uses the backend image decoder locally. Any QR it can decode qualifies for this demo. Run it with an empty box. The Courier workflow still requires an eligible registered parcel. The demo needs the backend's local Node dependencies and runs without the web servers or a database.

1. With USB and 12 V unplugged, make sure the previously loose red/black lock and diode connections are secure. Keep 12 V unplugged if a lead still moves or pulls out. Use the existing, reviewed wiring.
2. With the lock's 12 V adapter unplugged, connect the DevKit by USB and manually upload [the updated integration sketch](hardware/ESP32_Integration_Test_Draft/ESP32_Integration_Test_Draft.ino) using the **DOIT ESP32 DEVKIT V1** profile and the current CP210x port. Verify the relay stays idle during USB-only startup. The existing camera sketch can be reused. Close Arduino Serial Monitor and any continuous QR scanner before starting the demo.
3. Connect both boards by USB and run this from the project root. Substitute the current CH340 camera port and CP210x DevKit port if they have moved.

   ```powershell
   .\Start-QR-Unlock-Demo.cmd -CameraPort COM7 -DevKitPort COM5
   ```

4. Keep QR codes out of view until `Waiting for QR code` appears. The script checks the standalone 5-second firmware, a closed lid, a recent ultrasonic echo and a complete camera image. After the USB-only idle check and with the repaired terminals secure, connect the lock's 12 V adapter. Present a QR on your phone with hands clear of the latch.

The console shows whether the QR is readable, how much of the view it spans when located, and a framing hint. If the detected QR is small, move closer. If it fills the view, move back until the whole QR fits. The console can also ask you to center the QR or hold steady and tilt the phone to reduce glare. A QR that reads on the first frame still shows its framing result. Install the backend dependencies before running the demo on another checkout.

The terminal prints `QR code scanned` when the image decodes and `Unlock command sent (COM5, u)` after the serial write. `Relay output HIGH for 5000 ms.` and `Relay output LOW. Test pulse complete.` report the DevKit output. Observe the lid and latch for the physical result.

Successful reads save the original camera JPEG to `hardware/ESP32_CAM_Camera_Test_Draft/scan-success/` and show its path as `Saved QR photo`. This also works in framing practice. One photo per QR is saved while the codes remain in view. The folder is local and ignored by Git because images can contain readable QR codes.

The standalone firmware allows one pulse per DevKit boot. It has no startup countdown. After the pulse, `USED` blocks further unlocks until a board restart. Follow the installed lock's specified interval between powered trials before restarting for a new test. Press **Ctrl+C** to stop before scanning.

### QR framing practice

Use the ESP32-CAM to try different distances while the console keeps showing feedback after a successful read. This mode opens only the camera port and can run with the 12 V lock supply disconnected. Close any other camera scanner before starting. Press **Ctrl+C** to stop.

```powershell
.\Start-QR-Unlock-Demo.cmd -CameraPort COM7 -FramingPreview
```

## Stop and restart safely

For each server window, focus the window and press **Ctrl+C**. Wait for the command to stop, then close the window. If Prisma Studio is open, stop it with Ctrl+C as well. The startup script does not kill processes; it only refuses to start when a required port already has a listener.

To restart, run `Start-SmartParcel.cmd` again after both server windows have stopped. After a backend restart, the mock device state returns to unknown and any interrupted active access session is marked failed for safety. Sign in to the Resident application, refresh the Dashboard, then use the matching action under **Guardian Box → Development tools**:

1. If a parcel is waiting for collection, select **Restore occupied mock scenario** for that parcel. The empty initializer is blocked while any parcel is waiting.
2. Open that parcel's details and continue with **Unlock box for collection**. Complete the ordinary simulated door-open, parcel-removal, door-close/relock, and Resident confirmation steps.
3. Confirm the parcel reaches `COLLECTED` only after the normal collection checks succeed.

These controls are available only when the backend runs with `NODE_ENV=development` or `test` and `ENABLE_MOCK_DEVICE_EVENTS=true`. They simulate software state only. If recovery reports ambiguity, an active/interrupted session, or missing delivery evidence, do not alter database rows; inspect and resolve the existing workflow before retrying.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| `package.json` not found or pnpm fails at repository root | The root has no `package.json`. Run commands inside `backend/` or `Smart Parcel Management System UI/`. |
| `pnpm`/`npm` PowerShell script is blocked | Use `pnpm.cmd` and `npm.cmd`. The startup script is a `.cmd` file. Do not change the machine-wide PowerShell execution policy for this project. |
| Vite or `tsx` command is missing | Run `pnpm.cmd install` in the corresponding application folder, then repeat the startup command. |
| Startup reports port 3000 or 8443 is occupied | The script leaves the existing listener untouched. Inspect it first: `Get-NetTCPConnection -LocalPort 3000 -State Listen` or use 8443. Stop it only if you recognize it as a server you started for this project. |
| Frontend says the backend cannot be reached | Check the backend window for startup errors. Open `/health` and `/ready` on port 3000. Confirm the backend was started from `backend/` and the frontend is using port 8443. |
| `/health` works but `/ready` says `not_ready` | Check `backend\.env`, `DATABASE_URL`, and that `db:deploy` completed successfully from `backend/`. |
| Mock actions are missing or return unavailable | Restart the backend using the script or set `NODE_ENV=development` and `ENABLE_MOCK_DEVICE_EVENTS=true` in its process environment. The `.env.example` intentionally keeps the flag `false`. |
| Registration says an account already exists | Sign in with that email or use another email address. The email is unique across Resident accounts. |
| Native database adapter fails to install | Confirm the installed Node version matches the project pin and retry `pnpm.cmd install` in `backend/`. Follow any specific build-tool error shown by pnpm; no separate SQLite server is required. |

## Back up development data

Stop the backend and Prisma Studio first. From the repository root, copy the ignored SQLite file to a private folder outside the repository:

```powershell
$backupFolder = Join-Path $env:USERPROFILE 'Documents\SmartParcelBackups'
New-Item -ItemType Directory -Path $backupFolder -Force | Out-Null
$backupName = 'dev-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.db'
Copy-Item -LiteralPath '.\backend\dev.db' -Destination (Join-Path $backupFolder $backupName)
```

The database may contain Resident email addresses and parcel records. Store backups privately and do not add them to Git or share them publicly. Verify that the copy exists before deleting or replacing local data.

## Development and future production deployment

Local development uses Vite's development server, the Express API, SQLite, and optional mock events. The mock flag is disabled by default in `.env.example`. Production behavior must keep `NODE_ENV=production` and leave mock-event controls disabled; Resident cookies are Secure outside development/test, so production requires HTTPS.

**Invitation sharing** runs from the PC plugged into the box. The control panel can share the Resident and Courier website over HTTPS while that PC is online. See the [presentation guide](docs/PARCEL_GUARDIAN_PRESENTATION.txt) for the invitation flow. A standalone hosted production service would still need the following work.

- a production build/release process and a production API URL or reverse-proxy rule for `/api` (the current Vite proxy is development-only);
- HTTPS, secure secret storage, domain/cookie configuration, logging, backups, and a reviewed recovery process;
- persistent database storage. The current SQLite database is a single local file; a host with an ephemeral filesystem would lose it on restart/redeploy. A single backend instance needs one durable writable volume and tested backups. Multiple instances need a replicated/shared database design or a planned migration to a managed database; changing `DATABASE_URL` alone does not replace the SQLite adapter;
- a decision about hosting and data retention, with account and parcel data handled as private data;
- a validated connection from the hosted service to the local ESP32 hardware. The current prototype uses local USB connections.

Potential approaches to evaluate later are a Node application host with durable disk storage (for example, [Render persistent disks](https://render.com/docs/disks) or [Fly.io Volumes](https://docs.fly.io/volumes/overview/)) plus a static frontend host/reverse proxy, a virtual private server with managed backups, or a managed database after the backend is migrated and tested for it. Host volumes have platform-specific placement and replication limits; they are not a backup plan by themselves. No provider has been selected, and nothing has been deployed or purchased.

The MVP scope and four parcel statuses remain unchanged. No production infrastructure or hosting account is configured by this README.
