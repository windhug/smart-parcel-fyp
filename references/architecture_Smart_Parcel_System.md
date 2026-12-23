# Parcel Guardian system architecture

This document describes the Windows prototype as implemented on 23 December 2026. The [requirements](PRD_Smart_Parcel_System_FINAL.md) define the expected behaviour. The [interface guide](design_Smart_Parcel_System.md) covers the screens.

## 1. System boundary

```mermaid
flowchart LR
    R[Resident browser] --> W[React website]
    C[Courier browser] --> W
    W -->|Local HTTP| API[Express API on the box PC]
    W -->|Shared HTTPS| F[Tailscale Funnel]
    F --> P[Invitation proxy]
    P --> API
    API -->|Prisma| DB[(SQLite)]
    API -->|Optional alerts| TG[Telegram Bot API]
    C -. Phone displays QR .-> CAM[ESP32-CAM]
    CAM -->|JPEG over USB| B[Camera bridge on PC]
    B -->|Local image request| API
    API <-->|Serial adapter and USB| D[ESP32 DevKit]
    D --> L[Relay and solenoid]
    D --> A[Active buzzer]
    S[Door contact and range sensor] --> D
```

The Windows launcher starts a Node.js/Express server on loopback port 3000. The server provides the built React website and the API. The PC runs image decoding, authorisation and database operations. Both boards connect by USB. They do not need their own network credentials.

- **Live Box** uses the PG1 controller, a mounted camera for deliveries and the configured live database. A responsive lock board can still support local owner controls if camera startup fails.
- **Rehearsal** uses a mock adapter, generated practice cards and a separate SQLite file for each run. The launcher disables Telegram and physical commands. Practice outcomes describe simulated events.
- **Sharing** uses a local [proxy](../backend/scripts/guardian-share-proxy.mjs) on port 3010. Tailscale Funnel publishes the invitation page over HTTPS. Opening the full invitation establishes an access cookie for the selected mode. Resident authentication remains separate. The proxy restricts routes and reserves the configured Live Box owner account for the local PC. The address can be reused across modes. Open the full invitation again after switching modes.

## 2. Persistence

The [Prisma schema](../backend/prisma/schema.prisma) defines nine SQLite models. The [migrations](../backend/prisma/migrations/) define the database constraints. The default live database is `backend/dev.db`. Rehearsal databases are under `.guardian-local/rehearsals/`.

| Model | Responsibility and relationship |
| --- | --- |
| Resident | Unique email, password hash, profile and optional linked Telegram destination. One Resident can own many parcels. |
| ResidentSession | A hashed session token and expiry for one Resident. |
| ResidentPasswordReset | An expiring reset token hash linked to one Resident. |
| Parcel | Unique tracking number, sender, courier, optional details, current status and archive timestamp. Each parcel has one Resident. |
| ParcelStatusHistory | Dated status entries for one parcel. |
| AccessSession | One delivery or collection attempt for a parcel, with an optional Resident relation, expiry, event timestamps and result. |
| Notification | One Resident's website or Telegram notification, optionally linked to a parcel. |
| AuditLog | Operational events with optional Resident, parcel and session references. |
| DeviceState | Recorded device state and observation time. A past snapshot alone cannot grant access. |

The backend retains archived records. Archiving hides a parcel from normal lists and preserves the unique tracking number. A QR ticket lives in the running API process. Restarting that process invalidates outstanding tickets.

## 3. Delivery and collection

1. A Resident registers a parcel as `PENDING`. The Courier enters the registered tracking number. Optional OCR fills the input field. The Courier checks the text before requesting a code.
2. The [ticket registry](../backend/src/routes/deliveryQr.ts) creates a single waiting ticket. Its payload is the prefix `PGD1_` followed by a random 32-character identifier. The server associates it with the tracking number for 120 seconds.
3. The ESP32-CAM captures the code displayed on the phone. The [camera bridge](../hardware/ESP32_CAM_Camera_Test_Draft/Start-Guardian-Camera.ps1) sends a JPEG to the local API. The [Courier routes](../backend/src/routes/courierRoutes.ts) decode it, claim a waiting ticket once and check eligibility. Plain tracking numbers and rehearsal cards cannot start a live delivery.
4. An accepted attempt creates a delivery session and advances a pending parcel to `VERIFIED`. The backend requests one release. A failed attempt can leave the parcel verified. Retry requires a fresh eligible attempt.
5. The [workflow monitor](../backend/src/phase3/GuardianWorkflowMonitor.ts) checks the opening count, closure, relay state and new readings for this attempt. Confirmed delivery updates the parcel, history and website notification in a transaction. Telegram dispatch follows.
6. Only the owning Resident can request collection of a `READY_FOR_COLLECTION` parcel. After removal and closure, the Resident reviews and confirms collection. The [collection route](../backend/src/routes/collectionRoutes.ts) checks the latest attempt, ownership and physical evidence before recording `COLLECTED`.
7. The independent box availability check still applies after collection. A manual confirmation cannot certify that the compartment is empty.

## 4. Hardware and power

The table separates the recorded assembly from values defined by the [DevKit sketch](../hardware/Parcel_Guardian_DevKit/Parcel_Guardian_DevKit.ino) and [camera sketch](../hardware/ESP32_CAM_Camera_Test_Draft/ESP32_CAM_Camera_Test_Draft.ino).

| Component | Connection and function |
| --- | --- |
| ESP32 DevKit V1 | DOIT board profile. USB serial to the PC. Reads sensors, controls the relay and runs the local alarm. |
| ESP32-CAM | OV2640 camera, Ai-Thinker profile and ESP32-CAM-MB base in the build record. Separate USB serial link. Captures 640 × 480 JPEG frames. |
| HC-SR04P | Downward-facing ultrasonic sensor. GPIO18 drives TRIG and GPIO19 reads ECHO. |
| MC-38 | Magnetic contact between GPIO27 and ground. Internal pull-up. LOW means closed and HIGH means open. Firmware uses a 40 ms debounce interval. |
| Active buzzer | Three-pin active-low module on GPIO26. The bench record lists 3.3 V and ground. A sustained opening triggers the alarm after 10 seconds. Mute clears at closure. |
| Relay | Single-channel active-high input on GPIO23. Normally open contacts switch the separate lock supply. LOW at rest, HIGH for a five-second release. |
| Lock and supply | Power-on-unlock solenoid listed at 12 V, 1 A. Adapter labelled 12 V, 2 A. Reported positive path through fuse, relay COM and NO to the lock. Return to adapter negative. A diode was reported across the lock. |

USB supplies the boards. The lock has its own supply. The ratings above are nominal. The records do not establish the final sensor and relay supply rails, measured ECHO voltage, current under load or exact relay markings. The software does not measure bolt position or drive a door motor. The current sketch has no fixed cooldown after a pulse. This does not establish the solenoid's safe duty cycle.

### Distance processing

The launcher saves 24 closed, empty readings during normal calibration. The [serial adapter](../backend/src/device/SerialGuardianAdapter.ts) can also use previously saved valid reference sets. It converts echo duration to centimetres using `echo_us × 0.0343 / 2`.

| Reading with an empty reference set | Interpretation |
| --- | --- |
| Outside 2–400 cm, no echo or door not confirmed closed | Unknown |
| At least 1.5 cm nearer than the shortest empty reference | Present |
| Within 1 cm of any empty reference | Empty |
| Other readings | Unknown |

Three consecutive matching samples establish normal occupancy. Gaps, contact changes or conflicting readings interrupt confirmation. For pickup evidence only, an otherwise unclassified echo may extend up to 2 cm beyond an empty reference when it is at least 1.5 cm farther than the earlier occupied echo. This does not change the general empty-box rule. Objects outside the beam can go undetected. The 1.5 cm difference is a decision threshold, not a minimum parcel thickness.

## 5. Serial protocol and trust boundary

Both links run at 115200 baud. The camera accepts a capture request and returns a JPEG header with width, height and byte length followed by the image bytes. The DevKit transmits `PG1` frames containing sequence number, opening count, contact state, release state, buzzer state and echo duration. The sampling interval is 500 ms. The adapter treats frames older than 1.5 seconds as stale.

The backend checks permissions and session state. The adapter checks command expiry, current device state and whether a command or cycle is already in progress. It waits up to 1.5 seconds for the pulse acknowledgement. An uncertain reply causes disconnection without an automatic repeat. The controller also checks the door, relay and echo conditions. Acknowledgement confirms a command response. When the pulse ends, the relay switches off independently of door position. The backend checks for a closed door and inactive output before accepting electronic relocking.

**Security limit.** The PC and USB links are trusted. PG1 has no per-command signature or persistent replay counter. Application ticket validation and duplicate checks do not authenticate a separate sender with direct serial access. Keep physical access to the PC and serial ports restricted.

**Firmware distinction.** The repository sketch supports a separate console inspection request when the controller advertises `inspection=1`. The last recorded installed controller check on 16 December reported mute support only. The inspection update did not reach the write stage. On that board, a missing echo still prevents release. A valid echo outside the calibrated bands can allow local inspection if the board reports ready. Ordinary delivery and collection keep their own checks.

## 6. Timeouts and recovery

| Event | Live Box behaviour |
| --- | --- |
| QR expires | Request a new code. An expired ticket cannot be claimed. |
| Five-second opening window missed | The monitor needs fresh proof of a closed contact, unchanged opening count and de-energised relay before closing the attempt early. |
| Door stays open | The DevKit activates the buzzer after 10 seconds. This timer is separate from backend development settings. |
| Reading remains unconfirmed after closure | The monitor allows 15 seconds for confirmation before failing an active attempt. The parcel status does not advance automatically. |
| Active access session expires | The default is 10 minutes from session creation. It is not a collection deadline starting at delivery. A completed pickup awaiting confirmation is a separate state. |
| Backend restarts | Interrupted active sessions are marked failed. Current device evidence is required before new access. |
| Telegram fails | The recorded parcel event remains available on the website. |
