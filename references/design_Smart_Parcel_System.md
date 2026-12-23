# Parcel Guardian interface design

This guide describes the English website and Windows control panel in the 23 December 2026 project. See the [installation guide](../README.md) and [system architecture](architecture_Smart_Parcel_System.md) for setup and technical details.

## 1. Entry points

| Interface | User and purpose |
| --- | --- |
| Resident website | Register or sign in to manage personal parcels, collection, alerts and profile settings. |
| Courier website | Use **Courier** to open the delivery flow without a Courier account. Use **Resident** to return. |
| Windows control panel | Start Rehearsal or Live Box, inspect device status and manage sharing. Local owner controls operate the installed door and buzzer. |

The desktop navigation shows **Dashboard**, **Parcels**, **Register parcel**, **Notifications** and **Profile**. The mobile bottom navigation uses **Home**, **Parcels**, **Register**, **Alerts** and **Profile**. Both layouts use the same account and parcel rules.

## 2. Resident screens

### Account and profile

Registration asks for a full name, email, password and confirmation. A successful registration starts a session. Sign-in offers **Remember me**. The default browser session cookie has an eight-hour server limit. Selecting **Remember me** allows a persistent session for up to seven days.

**Forgot password** uses a one-time email link valid for 30 minutes when email delivery is configured. The installation needs private values for `PUBLIC_APP_URL`, `RESEND_API_KEY` and `PASSWORD_RESET_FROM`. Profile changes require a confirmation dialogue.

### Dashboard and device state

The dashboard presents status totals, recent parcels, notifications and the Guardian Box panel. The panel distinguishes connection, occupancy, door and lock state. A previous reading may appear as historical information. Only current evidence can enable ordinary access.

**Locked** represents the controller's electrical state. Users must close the door by hand. There is no separate bolt-position sensor.

### Register and find a parcel

1. Enter a tracking number, sender and delivery company. The list also supports a company name entered by hand. Category, expected delivery date and comments are optional.
2. Both roles can type a tracking number or use the phone camera or an existing photo. The user checks the recognised text before submission. When recognition fails, reposition the frame around one line or type the number. The optional retry on the PC sends the selected image area for processing.
3. **Register parcel** creates a pending record. The list supports search and status filters. The detail page shows parcel information, status history, box state and eligible actions.
4. **Delete parcel** asks for confirmation. The server checks whether the record may be archived. Removing a record does not physically empty the box.

| Display label | Stored status | Meaning for the Resident |
| --- | --- | --- |
| Pending | `PENDING` | Waiting for delivery. |
| Verified | `VERIFIED` | Delivery has started or needs a fresh attempt. |
| Ready for collection | `READY_FOR_COLLECTION` | Pickup may be requested when the box is ready. |
| Collected | `COLLECTED` | The Resident confirmed pickup. |

### Collection and recovery

- Choose **Unlock box for collection** for an eligible parcel. Open within five seconds, remove the parcel and close the door. The ten-minute access deadline starts with the request. It does not limit how long a delivered parcel may wait.
- If the opening window is missed, **Unlock again** becomes available when the previous attempt has ended and the box is ready. The parcel stays ready for collection.
- When removal and relocking are confirmed, choose **Confirm collection**. If the sensor cannot establish removal, **I’ve taken my parcel** may be available for an eligible Live Box pickup with recorded opening, closure and current lock evidence.
- Both paths ask **Have you taken your parcel?** Choose **Yes, confirm collection** only after taking it. If the parcel is still inside, cancel and follow the pickup instructions. A manual confirmation does not clear the occupancy sensor.

## 3. Notifications and Telegram

**Notifications** offers **New** and **All**, individual seen or new actions, **Mark all as seen**, **Previous page** and **Next page**. The website keeps parcel updates separately from internal audit events.

Telegram is optional in Live Box. The owner configures the bot on the PC. Each Resident chooses **Profile → Connect Telegram**, opens the bot or scans the pairing QR, taps **Start** and returns within five minutes. The website shows the Telegram account for review. **Connect and send test** completes pairing and requests a test message.

If **Start** does not work, use **Start button not working? → Copy command** and send the entire line in the private bot chat. **Disconnect Telegram** turns off that Resident's Telegram alerts. Website notifications continue.

## 4. Courier delivery

The Courier uses a browser on a phone. The phone camera can read text. The mounted ESP32-CAM reads the delivery QR shown on the phone. These are separate steps.

| Stage | User action | Feedback |
| --- | --- | --- |
| Tracking number | Enter the number registered by the Resident and choose **Show delivery QR**. | Invalid numbers or unavailable box conditions produce a message. |
| Show QR | Present the entire temporary code to the mounted camera within two minutes. | The page waits for verification. A decoded image alone does not mean access has been granted. |
| Deposit | At **Open the box now**, pull the door open within five seconds. Place the parcel beneath the sensor and close the door. | The website shows progress. The physical buzzer sounds if the door remains open for ten seconds. |
| Completion | Wait for **Delivery complete**. | The Resident sees **Ready for collection** after the backend confirms deposit and closure. |
| Retry | If the opening window expires, follow the prompt to request a new QR once eligible. | The old ticket cannot authorise another opening. A failed deposit does not count as completed. |

The phone and local PC provide visual instructions. The prototype does not require a separate box touchscreen or keypad. The buzzer is an open-door reminder. No success light or volume reduction is assumed.

## 5. Local owner and control panel

### Owner setup

Open the extracted project's [tools folder](../tools/) in File Explorer on the PC connected to the box. These utilities are optional for Live Box. Skip both for Rehearsal.

1. **Owner account.** Register a Live Box Resident first. Run [Set-Guardian-Owner.cmd](../tools/Set-Guardian-Owner.cmd), enter the Resident's email and restart the launcher.
2. **Telegram bot.** Use a dedicated bot with no webhook or other update reader. Run [Set-Guardian-Telegram.cmd](../tools/Set-Guardian-Telegram.cmd). Enter the BotFather token only in the masked field. Choose **Check bot**, verify the username and save. Restart Live Box in the same folder under the same Windows account. The encrypted setting stays on that PC. Each Resident must complete the [private chat setup](#3-notifications-and-telegram).

### Controls

- **Start Live Box** checks the equipment. The panel shows distance in centimetres, contact and buzzer state. **Tools → Show distance (cm)** is a read-only inspection option while the website is stopped. **No echo** indicates that no usable distance was returned.
- **Scan delivery QR** starts the installed camera. A Courier ticket also starts scanning automatically. If camera startup fails, the local owner can still use eligible controls with a responsive lock board.
- **Unlock for 5 seconds** asks for confirmation. The console normally requests owner sign-in. Where local access has been configured, the unlocked Windows session can operate those controls. The inspection exception and board compatibility limits are documented in [Serial protocol and trust boundary](architecture_Smart_Parcel_System.md#5-serial-protocol-and-trust-boundary).
- **Mute buzzer** silences the current opening. Closing the door restores the next reminder.
- The designated owner can use **Dashboard → Guardian Box** locally for manual controls and manage parcel records across accounts. **Reset box** requires an empty, closed and locked box. A waiting record may need separate review. Manual unlock does not change a parcel's status.

## 6. Practice and sharing

**Start Rehearsal** creates fictional data. The Courier can enter a tracking number or choose a practice PNG card. The website supplies controls for simulating door, deposit and removal events. The two generated cards demonstrate rejection and acceptance.

In Live Box, **Test registered card** is a separate supervised owner action. After confirmation, the registered sample can cause one real five-second release during the 30-second test window. Cancel the test when finished. It does not create a delivery.

**Share invitation** and **Copy invitation link** provide phone access. Use the complete invitation after a mode change. The address may be the same for practice and live use, but accounts and parcels belong to separate databases. The owner account stays local in Live Box. If a phone cannot reach the website, check that sharing is active, reopen the full link and compare Wi-Fi with mobile data. A local PC check alone cannot prove that a phone can reach the public address.
