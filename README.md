# Parcel Guardian

**An IoT-Based Smart Delivery and Secure Storage System** · Final Year Project

Residents register and collect parcels. Couriers enter a tracking number without an account. In Live Box, the website generates a temporary QR code for the box camera. The system manages one compartment.

**For a software demonstration, choose Start Rehearsal.** No hardware, Telegram account or public link is required.

## Install on Windows

Extract the whole ZIP or clone the repository. Install Node.js 24 with npm. The project uses Node.js 24.22.0 and pnpm 12.14.0. In PowerShell, open the folder containing `Parcel Guardian.cmd` and run the following commands in order. Stop if any command fails.

```powershell
npm.cmd install --global pnpm@12.14.0
Set-Location .\backend
pnpm.cmd install --frozen-lockfile
pnpm.cmd exec prisma generate --config ./prisma7.config.ts
Set-Location ..\frontend
pnpm.cmd install --frozen-lockfile
pnpm.cmd run build
Set-Location ..
& '.\Parcel Guardian.cmd'
```

On later runs, double-click **Parcel Guardian.cmd**. Keep the launcher open and port 3000 free.

## Try a delivery and collection

1. Select **Start Rehearsal**. Sign in as the sample Resident shown in the launcher. Find `PG-DEMO-001` under **Parcels**.
2. Choose **Open practice QR cards**, then **Open Courier**. Use **Choose practice QR card** to try `01-unregistered.png` (rejected), then `02-registered.png` (accepted).
3. Follow the practice steps to open the door, deposit the parcel and close the door. Refresh Resident and check **Ready for collection**.
4. Open the parcel, choose **Unlock box for collection** and simulate removal and closure. Select **Confirm collection** and **Yes, confirm collection**. Check **Collected** and the notifications.

Each rehearsal creates a separate SQLite database. **Stop practice** ends the session.

## Live Box only

### Prepare the database

For a fresh installation using the default `backend/dev.db`, close the launcher and run from the project root. Windows may require the empty file before migration. For an existing installation, check `DATABASE_URL` and back up the database first.

```powershell
Set-Location .\backend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path .\dev.db)) { New-Item -ItemType File -Path .\dev.db | Out-Null }
pnpm.cmd exec prisma migrate deploy --config ./prisma7.config.ts
pnpm.cmd exec prisma migrate status --config ./prisma7.config.ts
Set-Location ..
```

### Connect and calibrate the box

1. On the assembled prototype, disconnect the lock's 12 V supply for calibration. Close Arduino Serial Monitor, connect both boards by USB, empty the box and close its door.
2. Open **Parcel Guardian.cmd → Tools → Check USB and distance**. Check that the controller and camera are recognised. On first use or after moving the sensor, choose **Save empty box reading**.
3. Keep clear of the latch, restore lock power and select **Start Live Box**. Keep the PC awake and connected.
4. Register a parcel in Resident. In Courier, enter the same tracking number and select **Show delivery QR**. Show the code to the box camera within two minutes. Open the door within five seconds of release, put the parcel beneath the sensor and close the door.
5. Once the parcel is ready, collect it using the same Resident account. Confirm only after taking the parcel and closing the door.

## Optional settings

- **Owner and Telegram** — For Live Box, see the [owner setup guide](references/design_Smart_Parcel_System.md#owner-setup). Residents link their own Telegram chats in **Profile**.
- **Phone access** — With Tailscale Funnel configured, choose **Share invitation → Copy invitation link**. Reopen the full link after switching modes. Share only with trusted testers and stop sharing after use.

## Documentation

[System requirements](references/PRD_Smart_Parcel_System_FINAL.md) · [Architecture and hardware](references/architecture_Smart_Parcel_System.md) · [Interface guide](references/design_Smart_Parcel_System.md) · [Backend and checks](backend/README.md)
