# Parcel Guardian

**An IoT-Based Smart Delivery and Secure Storage System** · Final Year Project

Parcel Guardian manages one delivery compartment. Residents register parcels, receive notifications and confirm collection. Couriers enter a tracking number without creating an account. The backend checks delivery eligibility and records each change of status.

**To try the system without hardware, choose Start Rehearsal.** This mode uses a fresh SQLite database and a simulated box. Delivery and collection work without USB devices, a Telegram bot or a public link.

## 1. Install and launch

Download the repository ZIP and **extract it first**, or clone the repository. Open Windows PowerShell in the folder containing `Parcel Guardian.cmd`. Use a writable local folder and leave TCP port 3000 free.

The Windows setup used for this project has Node.js **24.22.0** with npm and pnpm **12.14.0**. Install Node.js 24 for Windows, then install pnpm if needed. Internet access is required to download dependencies.

```powershell
node.exe --version
npm.cmd install --global pnpm@12.14.0
pnpm.cmd --version
```

Run the following commands in order. Stop at the first error. Each application has its own package manifest and lockfile.

```powershell
Set-Location .\backend
pnpm.cmd install --frozen-lockfile
pnpm.cmd exec prisma generate --config ./prisma7.config.ts
Set-Location '..\Smart Parcel Management System UI'
pnpm.cmd install --frozen-lockfile
pnpm.cmd run build
Set-Location ..
& '.\Parcel Guardian.cmd'
```

The launcher runs the TypeScript API locally and serves the built website. SQLite is included through the backend dependencies. Rehearsal applies its own migrations. No manual database or `.env` setup is needed for this mode. On later runs, double-click **Parcel Guardian.cmd**.

## 2. Try a full delivery and collection

1. Click **Start Rehearsal**. Keep the control panel open. Sign in to Resident using the sample credentials displayed there. Find parcel `PG-DEMO-001` under **Parcels**.
2. Click **Open practice QR cards**, then **Open Courier** in the control panel. Choose the practice QR upload option. Try `01-unregistered.png` to see a rejection, then `02-registered.png` to begin the simulated delivery.
3. Follow the simulated steps to open the door, place the parcel inside and close the door. Return to Resident and refresh. The parcel should be **Ready for collection**.
4. Request collection as the same Resident. Simulate opening the door, removing the parcel and closing the door. Confirm collection in the dialogue. Check **Collected**, the status history and notifications.
5. Stop practice in the control panel. Starting another rehearsal creates a new database under `.guardian-local/rehearsals/`. Previous practice accounts do not carry over.

The status sequence is `PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`. Rehearsal demonstrates software behaviour. Its simulated door and sensor events cannot establish physical performance.

## 3. Live Box setup (optional)

Live Box controls a physical lock. Use the configured prototype with its PG1 DevKit, ESP32-CAM and the Windows PC connected by USB. The repository contains firmware source. Running the website does not flash either board.

For a **fresh installation** only, close the launcher and prepare the separate Live Box database from the project root. Check the database path before applying migrations to an existing installation.

```powershell
Set-Location .\backend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
pnpm.cmd exec prisma migrate deploy --config ./prisma7.config.ts
Set-Location ..
```

The default database is `backend/dev.db`. The launcher expects the live database to exist.

### Connect and calibrate the box

1. On the assembled prototype, disconnect the lock's 12 V supply for the USB and distance checks. Close Arduino Serial Monitor and connect both USB data cables to the PC.
2. Empty the compartment and close the door firmly. Open **Parcel Guardian.cmd → Tools → Check USB and distance**. Verify that the PG1 controller and camera are recognised.
3. On first use or after moving the box or sensor, choose **Save empty box reading**. The launcher stores 24 closed-door samples on this PC. Never save a reading while a parcel is inside.
4. When the installed lock is ready for operation, keep hands clear of the latch and restore its normal power supply. Choose **Start Live Box**. Keep the PC awake and both USB cables connected.

### Deliver and collect

1. In Resident, register the expected parcel with a unique tracking number.
2. In Courier, enter the same number or read it from a photo and check the result. Choose **Show delivery QR**. Present the single-use code to the box camera within two minutes.
3. When prompted, open the door within five seconds. Place the parcel directly beneath the sensor and close the door. The buzzer sounds if the door stays open for ten seconds. Wait for **Ready for collection**.
4. The Resident who registered the parcel requests collection, opens the door, removes the parcel and closes the door. Confirm collection only after taking the parcel. Check the final status and notifications.
5. Choose **Stop Live Box** after use. Close the launcher before disconnecting the boards.

### Live Box controls on the Start tab

The Live Box card shows the latest sensor distance in centimetres, door contact and buzzer state. To view readings without the website, close Arduino Serial Monitor and choose **Tools → Show distance (cm)**. Click **Stop distance check** before starting Live Box. The standalone reader only listens to the lock board. It sends no commands and does not change calibration. **No echo** means the sensor returned no distance. **Waiting...** means there is no recent sample. A reading with the door open is useful for inspection only.

Choosing Live Box replaces the practice card with the real controls. By default, choose **Owner sign-in** on the PC or sign in when prompted by a manual control. The console keeps its own session until sign-out, expiry or shutdown.

On a PC configured for local access, the panel hides **Owner sign-in** and displays a reminder to lock the PC. Anyone using that unlocked Windows session can operate the controls. Unlocking and testing a card still require confirmation. The Windows-protected preference in `.guardian-local/console-local.dpapi` is specific to the PC, Windows user and configured owner. It contains no password. To restore the prompt, close the console, rename that file to `console-local.dpapi.disabled` and restart. Local controls create no website session and grant no access to management or parcel records. The website and shared links keep their usual permission checks.

- **Mute buzzer** silences the current opening. Closing the door restores the next reminder.
- **Unlock for 5 seconds** lets the owner inspect the real box from this PC even when the parcel reading is outside the saved range. Finish any delivery QR or active pickup first. Close the door, wait for the lock board to be ready, then confirm and open by hand. Parcel records stay unchanged. This exception applies only to this control panel. The website and QR actions keep their normal checks.

  Existing PG1 boards can handle an unfamiliar distance while reporting READY. If the sensor returns no echo at all, only boards that report `PG_CAPS_V1 inspection=1` accept the separate owner inspection command. A software update on the PC alone cannot change the earlier board's NO_ECHO refusal.
- **Test registered card** is a supervised owner test with the existing **02-registered.png** sample. Empty the box, close the door and keep all codes out of view. Sign in if prompted and confirm one real release. Stay at the box. Anyone with a copy of the sample can trigger that release during the 30-second window. When the camera is ready, show the sample once. Use **Cancel card test** to end the wait early. Matching requests a single five-second manual release, subject to owner and box checks. It records the action without creating a delivery or changing parcel status.
- **Scan delivery QR** starts the mounted camera for up to two minutes. On a phone, open Courier, enter an eligible tracking number registered by a Resident and select **Show delivery QR**. The camera also starts automatically when a ticket is requested. A valid scan starts a real delivery, including the five-second release and normal event notifications. The scanner stops after acceptance. Plain tracking numbers, practice cards, expired codes and replays cannot authorise delivery.

If the camera fails its startup check, manual controls remain available with a responsive lock board. The owner can also sign in on the local Resident website and use **Home → Guardian Box → Unlock box for 5 seconds**. For deliveries and phone sharing, reconnect the camera, then stop and start Live Box.

## Optional services

- **Box owner** — Run [tools/Set-Guardian-Owner.cmd](tools/Set-Guardian-Owner.cmd) for an existing Live Box Resident on the connected PC, then restart the launcher. Owner controls are local.
- **Telegram** — Run [tools/Set-Guardian-Telegram.cmd](tools/Set-Guardian-Telegram.cmd) on the connected PC. Verify and save the bot, then restart Live Box. Each Resident links their own chat through **Profile → Connect Telegram**. Rehearsal disables Telegram.
- **Email password reset** — Configure `PUBLIC_APP_URL`, `RESEND_API_KEY` and `PASSWORD_RESET_FROM` privately for a verified sender. Email delivery needs a configured service.
- **Phone sharing** — With Tailscale Funnel configured on the PC, choose **Share invitation** after the selected mode is ready. The same public address can serve practice or Live Box at different times. Share only with trusted testers and stop sharing afterwards.

Keep credentials, local settings, photographs and database files outside Git. The practice login is fictional and is created only in Rehearsal.

## Repository guide

| Location | Contents |
| --- | --- |
| [backend](backend/README.md) | Express API, TypeScript, Prisma schema and migrations, QR validation, device adapters and Windows launcher scripts |
| [Smart Parcel Management System UI](Smart%20Parcel%20Management%20System%20UI/) | React, Vite, Tailwind CSS, OCR and browser checks |
| [hardware](hardware/) | ESP32-CAM and DevKit firmware, camera utilities and USB communication |
| [tools](tools/) | Optional box owner and Telegram configuration |
| [references](references/) | Original [requirements](references/PRD_Smart_Parcel_System_FINAL.md), [architecture](references/architecture_Smart_Parcel_System.md) and [interface design](references/design_Smart_Parcel_System.md). Use this README for current operating instructions. |

The optional browser check in `checks/uatRecovery.cjs` requires a separate Playwright installation with Chromium in the frontend environment. The website and launcher run without Playwright.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| PowerShell blocks pnpm | Use the `pnpm.cmd` commands above in a new terminal. |
| Missing Prisma client or SQLite adapter | Check the Node.js and pnpm versions. Repeat the backend install and Prisma generation. Check any native build errors reported by pnpm. |
| Website missing or outdated | Repeat the frontend build or use **Tools → Build website** after installing dependencies. |
| Address in use | Close the previous launcher or development server using port 3000. |
| Live Box cannot find the board | Close Arduino Serial Monitor, check USB data cables and repeat the USB check. For software assessment choose Rehearsal. |
