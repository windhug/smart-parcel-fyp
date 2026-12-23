# Parcel Guardian requirements

**An IoT-Based Smart Delivery and Secure Storage System**

Implementation review · 23 December 2026

## 1. Product overview

Parcel Guardian is a single-compartment academic prototype. A Resident registers an expected parcel. An accountless Courier obtains a temporary delivery QR code from the website, presents it to the installed camera and deposits the parcel. The Resident requests pickup and confirms removal.

## 2. Product goals

- Restrict delivery to registered parcels and collection to the owning Resident.
- Check current door, lock and occupancy evidence before granting ordinary access.
- Record each parcel transition, provide website notifications and support optional Telegram alerts.
- Support local operation, invited phone access and isolated software practice.

## 3. Roles

| Role | Access |
| --- | --- |
| Resident | Authenticated access to personal parcels, profile, notifications and collection. |
| Courier | Temporary delivery flow without a Resident account. No parcel administration or general door control. |
| Box owner | A designated Resident on the local PC can manage records across accounts, inspect the box and mute the buzzer. The shared website excludes owner controls. |

## 4. Parcel statuses

| Status | Meaning |
| --- | --- |
| `PENDING` | Registered and awaiting delivery. |
| `VERIFIED` | Delivery was authorised at least once. The current attempt may still be in progress or may require a retry. |
| `READY_FOR_COLLECTION` | The system recorded deposit, closure and electronic relocking. |
| `COLLECTED` | The owning Resident confirmed pickup through an eligible collection attempt. |

The sequence is forward only. A retry creates a new access session. Archiving a record does not create another parcel status.

## 5. Functional requirements

### FR-01 Resident account and authentication

Registration requires a unique email, name and password. The server validates credentials and creates a Resident session. The website supports sign-in, sign-out, profile changes, optional seven-day **Remember me** and email password reset when configured.

### FR-02 Register expected parcel

A Resident enters a unique tracking number, sender and courier service. Expected date, category and comments are optional. Typing, camera capture and photo selection support tracking number entry. The Resident checks the text before submission. The server associates the new `PENDING` record with that Resident. Archived and collected records retain their tracking numbers.

### FR-03 Parcel monitoring

Residents can search and filter their own parcels, inspect status history and view notifications. The website distinguishes current device information from stale observations. Deleting a parcel archives it subject to the checks for its status. The local box owner can review active records across accounts and request recovery subject to box and session checks.

### FR-04 QR verification for registered delivery

A Courier enters the registered number. Live Box issues a temporary QR when the parcel and box are eligible. The ESP32-CAM sends a frame to the PC for decoding. The backend validates the ticket, parcel and box state before requesting a release. Scanning a tracking label alone does not authorise access. The system does not verify the Courier's identity with a carrier.

### FR-05 Temporary delivery session and replay protection

A waiting QR expires after two minutes and can be claimed once. The default active access session lasts up to ten minutes. A failed or expired deposit leaves the parcel uncollected. A `VERIFIED` parcel can be retried through a fresh attempt once the previous attempt is inactive, the box is available and no conflicting session exists.

### FR-06 Guardian Box availability

Only one delivery or collection may use the compartment at a time. New delivery requires no uncollected parcel occupying the workflow, confirmed empty space, a closed door, a ready lock and a current device report. Unknown occupancy blocks normal delivery and pickup. The local owner inspection exception is described under FR-14.

### FR-07 Parcel presence detection

The HC-SR04P measures distance. The PC compares closed-door readings against saved empty-box samples and reports present, absent or unknown. New readings during the authorised opening and closure cycle are required for automatic deposit confirmation. One sensor cannot identify a parcel, weigh it or guarantee detection outside its beam.

### FR-08 Door status detection

The MC-38 magnetic contact reports open or closed independently of the distance sensor. The controller filters contact changes for 40 ms and can report an uncertain contact while it settles.

### FR-09 Door-open alarm and access timeout

In Live Box, the user has five seconds to open the door after release. A missed opening ends the attempt early only when the controller confirms no opening and the relay has returned to idle. The DevKit sounds the buzzer after ten seconds of continuous opening. The owner may silence the current alarm. Closing the door resets it for the next opening.

### FR-10 Automatic relocking

The door is opened and closed by hand. The DevKit de-energises the relay after the five-second pulse, even when the door is still open. The application checks the closed contact and inactive relay. There is no independent sensor for mechanical bolt engagement.

### FR-11 Delivery completion

The backend advances the parcel to `READY_FOR_COLLECTION` only after a valid delivery attempt, observed opening and closure, confirmed presence and electronic relocking. It records status history and a website notification. Failure to confirm the deposit leaves the parcel at `VERIFIED`. Optional Telegram delivery cannot reverse the recorded event.

### FR-12 Resident collection

Only the owning Resident can request pickup of an eligible `READY_FOR_COLLECTION` parcel. A collection request starts the access timer. Receiving the delivery notification does not start it.

- **Normal confirmation.** The system records opening, removal, closure and electronic relocking. The Resident confirms after the box reports empty and locked.
- **Manual confirmation in Live Box.** If removal is uncertain, the Resident can explicitly confirm having taken the parcel when the latest eligible attempt records opening followed by closure and the device still reports a current closed, locked state. The backend checks for conflicting activity and records the manual decision.
- **Completion.** Both paths require a second confirmation in the interface. Duplicate or invalid confirmation is rejected. A manual decision updates the parcel record but does not override occupancy for the next delivery.

### FR-13 Notifications and activity logging

Website notifications, optional Telegram alerts and internal audit events are separate. Residents link their own private chats after the owner configures the bot. Delivery, collection and door warnings are distinct events. A messaging failure must not erase a parcel update. Sensitive credentials must remain outside logs and public source control.

### FR-14 Backend-to-ESP32 command security

The security objective is to reject unauthorised, duplicate and expired commands. The server and adapter check access, command expiry and overlapping operations. The controller enforces local release conditions. The serial protocol assumes a trusted PC and physical USB connection. Independent sender authentication and replay protection at the board are **not implemented**.

The local console can request a manual inspection without a classified parcel reading. This requires an eligible owner control, a current closed door, a ready controller and no conflicting session. With no echo at all, a compatible board must advertise inspection support. A manual release does not advance parcel status.

## 6. Hardware requirements

The prototype uses an ESP32 DevKit V1, an ESP32-CAM with OV2640, one HC-SR04P, an MC-38 contact, an active buzzer, a relay and a separately powered 12 V solenoid. Both boards connect by USB to a Windows PC. The [hardware table](architecture_Smart_Parcel_System.md#4-hardware-and-power) records DevKit pins, signal behaviour, nominal ratings and remaining measurement limits. The original enclosure dimensions were a proposal. No final dimensional measurement is claimed here.

## 7. Non-functional requirements

- **Reliability.** A stale reading or uncertain acknowledgement must not silently complete a delivery or trigger an automatic repeat pulse.
- **Usability.** Resident and Courier tasks must work in desktop and mobile browsers with clear prompts for the next action.
- **Privacy.** The backend checks Resident ownership. The box owner's elevated controls are restricted to the local PC.
- **Maintainability.** Hardware input and mock input use separate device adapters. Rehearsal data must remain isolated from the live database.

## 8. Testing and acceptance criteria

These criteria specify what to check. They are not a record of completed tests. Separate mock results, physical observations and human assessments.

1. Resident registration, login, logout, and basic profile handling.
2. Expected parcel registration with ownership and duplicate validation.
3. `PENDING` as the initial parcel status.
4. Valid QR verification against an eligible parcel.
5. Rejection of malformed, invalid, duplicated, expired, or previously used access attempts.
6. Rejection when the Guardian Box is occupied or unavailable.
7. Parcel-presence detection across representative object positions.
8. Door open/closed detection across repeated cycles.
9. Door-open timeout and buzzer behavior.
10. Session expiry when unlocked but not used.
11. Controlled retry of the same `VERIFIED` parcel after an expired/failed delivery session.
12. Delivery does not complete while the door remains open.
13. Delivery does not complete on sensor error or stale pre-existing presence.
14. Successful delivery changes status to `READY_FOR_COLLECTION`.
15. Website delivery notifications are recorded and a linked Telegram account receives the configured alert.
16. Authorized Resident remote collection works.
17. Duplicate/invalid collection confirmation is rejected.
18. Successful collection changes status to `COLLECTED`.
19. Network/database/ESP32 interruption does not silently produce a successful physical or database state.
20. Unknown occupancy, door or lock state blocks ordinary delivery and pickup until valid evidence returns.
21. Notification delivery failure does not erase the underlying parcel event.
22. Important events appear in history/audit records.
23. Stale device status is visibly distinguished from live status.

## 9. Out of scope

Direct integration with courier companies, automatic door closing, a native phone app, unregistered deliveries, multiple compartments, weighing, object classification and commercial weatherproofing are outside this prototype. OCR assists with typing only.

## 10. Implementation references

See [system architecture](architecture_Smart_Parcel_System.md) for device and data flows and [interface design](design_Smart_Parcel_System.md) for the screens and user actions.
