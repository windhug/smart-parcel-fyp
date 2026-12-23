# Parcel Guardian

**An IoT-Based Smart Delivery and Secure Storage System** · Final Year Project

Parcel Guardian manages one delivery compartment. Residents register parcels, receive notifications and confirm collection. Couriers enter a tracking number without creating an account. The backend checks delivery eligibility and records each change of status.

[Install the software](#1-install-and-launch), then open **Parcel Guardian.cmd** in the project root. This is the only launcher.

| What you want to do | Where to start |
| --- | --- |
| Try delivery and collection without hardware | [Start Rehearsal](#2-try-a-full-delivery-and-collection) with a fresh practice database. No Telegram account or USB devices are needed. |
| Operate the physical box | [Set up Live Box](#3-live-box-setup-optional) on the PC connected by USB. |
| Set up notifications | [Telegram setup](#telegram-setup) is optional and only available in Live Box. |

The two files in the **tools** folder are for the box owner. They are optional setup utilities. Residents and Couriers use the website.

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
Set-Location '..\frontend'
pnpm.cmd install --frozen-lockfile
pnpm.cmd run build
Set-Location ..
& '.\Parcel Guardian.cmd'
```

The launcher runs the TypeScript API locally and serves the built website. SQLite is included through the backend dependencies. Rehearsal applies its own migrations. No manual database or `.env` setup is needed for this mode. On later runs, double-click **Parcel Guardian.cmd**.

## 2. Try a full delivery and collection

1. Click **Start Rehearsal**. Keep the control panel open. Sign in to Resident using the sample credentials displayed there. Find parcel `PG-DEMO-001` under **Parcels**.
2. Click **Open practice QR cards**, then **Open Courier** in the control panel. Click **Choose practice QR card**. Try `01-unregistered.png` to see a rejection, then `02-registered.png` to begin the simulated delivery.
3. Follow the simulated steps to open the door, place the parcel inside and close the door. Return to Resident and refresh. The parcel should be **Ready for collection**.
4. As the same Resident, open the parcel and choose **Unlock box for collection**. Follow the practice steps to open the door, remove the parcel and close the door. Select **Confirm collection**, then **Yes, confirm collection**. Check **Collected**, the status history and notifications.
5. Click **Stop practice** in the control panel. Starting another rehearsal creates a new database under `.guardian-local/rehearsals/`. Previous practice accounts do not carry over.

The status sequence is `PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`. Rehearsal demonstrates software behaviour. Its simulated door and sensor events cannot establish physical performance.

## 3. Live Box setup (optional)

Live Box controls a physical lock. Use the configured prototype with its PG1 DevKit, ESP32-CAM and the Windows PC connected by USB. The repository contains firmware source. Running the website does not flash either board.

For a **fresh installation with the default database** only, close the launcher and run these commands from the project root. On Windows, create the empty SQLite file before applying migrations. The file creation step skips an existing file. If you use a custom `DATABASE_URL`, check its location and back up your data before migrating.

```powershell
Set-Location .\backend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path -LiteralPath .\dev.db)) { New-Item -ItemType File -Path .\dev.db | Out-Null }
pnpm.cmd exec prisma migrate deploy --config ./prisma7.config.ts
pnpm.cmd exec prisma migrate status --config ./prisma7.config.ts
Set-Location ..
```

Continue when Prisma reports **Database schema is up to date!** The default database is `backend/dev.db`. The launcher expects the live database to exist.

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

## 4. Optional setup

### Box owner

Register a Resident account in Live Box first. On the PC connected to the box, open the extracted project folder in File Explorer. Open **tools** and double-click [Set-Guardian-Owner.cmd](tools/Set-Guardian-Owner.cmd). Enter that Resident's email address. Close and reopen the launcher, then start Live Box. The owner controls are local to this PC.

### Telegram setup

**Box owner — configure the bot once on the PC running Live Box**

1. Create a dedicated bot with BotFather in Telegram. Keep its token private. The project reads updates directly, so the bot must be free of webhooks and other update readers.
2. Open the extracted project in File Explorer. Open the **tools** folder and double-click [Set-Guardian-Telegram.cmd](tools/Set-Guardian-Telegram.cmd). Alternatively, run `& '.\tools\Set-Guardian-Telegram.cmd'` in PowerShell from the project root. Keep the entire extracted folder together. The **Tools** tab in the launcher is a separate menu.
3. Paste the token into the masked field and choose **Check bot**. Verify the displayed bot name. Click **Save** followed by your bot's username on the same button. Choose **Close** after **Bot saved** appears.
4. Restart Live Box from this project folder under the same Windows account. The encrypted setting is saved locally in `.guardian-local/telegram.dpapi`. Saving the bot sends no test message. Rehearsal disables Telegram.

**Resident — link your own private chat**

1. Sign in to the Live Box website. In **Profile**, save any pending changes, then choose **Connect Telegram**. Residents never need the bot token or a numeric chat ID.
2. Choose **Open Telegram** or scan the pairing QR code on a phone. Tap **Start** in the bot's private chat. Return to the same browser session within five minutes.
3. Check that the displayed Telegram account is yours. Choose **Connect and send test**. Check your private chat for the test message. Each Resident links their own account separately.
4. If Telegram does not open, expand **Start button not working?** and choose **Copy command**. Send the complete line to the named bot in a private chat. Sending only `/start` cannot identify your session. Choose **Get a new link** if the link expires.

### Phone sharing and email

- **Phone sharing** — With Tailscale Funnel configured on the PC, choose **Share invitation**, wait for the address and select **Copy invitation link**. The same public address can serve practice or Live Box at different times. Share only with trusted testers and choose **Stop sharing** afterwards.
- **Email password reset** — Configure `PUBLIC_APP_URL`, `RESEND_API_KEY` and `PASSWORD_RESET_FROM` privately for a verified sender. Email delivery needs a configured service.

Keep credentials, local settings, photographs and database files outside Git. The practice login is fictional and is created only in Rehearsal.

## Repository guide

| Location | Contents |
| --- | --- |
| [backend](backend/README.md) | Express API, TypeScript, Prisma schema and migrations, QR validation, device adapters and Windows launcher scripts |
| [frontend](frontend/) | React website for Residents and Couriers, shared components in `src/ui`, tracking number recognition and browser checks |
| [hardware](hardware/) | ESP32-CAM and DevKit firmware, camera utilities and USB communication |
| [tools](tools/) | Optional box owner and Telegram configuration |
| [references](references/) | Original [requirements](references/PRD_Smart_Parcel_System_FINAL.md), [architecture](references/architecture_Smart_Parcel_System.md) and [interface design](references/design_Smart_Parcel_System.md). Use this README for current operating instructions. |

The optional browser check in `frontend/checks/uatRecovery.cjs` requires a separate Playwright installation with Chromium in the frontend environment. The website and launcher run without Playwright.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| PowerShell blocks pnpm | Use the `pnpm.cmd` commands above in a new terminal. |
| Missing Prisma client or SQLite adapter | Check the Node.js and pnpm versions. Repeat the backend install and Prisma generation. Check any native build errors reported by pnpm. |
| Website missing or outdated | Repeat the frontend build or use **Tools → Build website** after installing dependencies. |
| Address in use | Close the previous launcher or development server using port 3000. |
| Live Box cannot find the board | Close Arduino Serial Monitor, check USB data cables and repeat the USB check. For software assessment choose Rehearsal. |
| Prisma reports a schema engine error on a fresh Windows installation | Check that the empty `backend/dev.db` file exists, then repeat the migration and status commands. |
| Telegram is unavailable | Check that Live Box is running under the Windows account that saved the bot. Restart Live Box after saving. |

To check the Telegram setup utility offline, run `& '.\tools\Set-Guardian-Telegram.cmd' --self-test` in PowerShell from the project root. This checks both setup buttons and Windows encryption with a fictional bot in a temporary folder. It does not verify message delivery.
