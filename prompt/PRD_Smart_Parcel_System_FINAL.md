# PRD.md — IoT-Based Smart Delivery and Secure Storage System

## 1. Product Overview

This project is a functional academic prototype of an **IoT-Based Smart Delivery and Secure Storage System** for residential parcel receiving.

The system combines:

- a responsive web-based parcel management platform,
- an IoT-enabled Parcel Guardian Box,
- QR-based delivery verification,
- parcel-presence detection,
- door-status monitoring,
- electronic locking,
- local alarm feedback,
- and Telegram notifications.

The project preserves the original FYP objectives and scope. Earlier diagrams are **design references, not immutable implementation rules**; revised implementation logic may replace incomplete or impractical earlier flows. The priority is a stable academic prototype. The one-week target is only a development sprint goal.

## 2. Product Goals

The MVP should:

1. Allow a Resident to register, view, and manage expected parcels.
2. Allow a Courier to complete delivery without creating or logging into a courier account.
3. Verify delivery information using a QR code linked to an eligible parcel record.
4. Prevent access when the Guardian Box is already occupied or unavailable.
5. Unlock the Parcel Guardian Box only after successful verification.
6. Detect whether an object has been deposited inside the box.
7. Detect whether the access door is open or closed.
8. Trigger an alarm if the door remains open too long.
9. Automatically relock the box after the door is closed.
10. Notify the Resident of important delivery and collection events.
11. Allow the Resident to remotely unlock the box for collection.
12. Maintain parcel status history, notification history, and important activity logs.
13. Support prototype testing and a modest user assessment.

## 3. User Roles

### 3.1 Resident

The Resident uses the responsive web application and must authenticate before accessing private functions.

The Resident can:

- register an account,
- log in and log out,
- manage basic profile information,
- register an expected parcel,
- view parcel status and history,
- view notification history,
- receive Telegram notifications,
- remotely unlock the Parcel Guardian Box for collection,
- confirm parcel collection,
- view Guardian Box status where available.

A native mobile application is not required; the responsive website must remain usable on a phone browser.

### 3.2 Courier

The Courier does **not** require a system account or login in the MVP.

Courier access is temporary and delivery-specific.

The Courier can:

- present a parcel QR code to the QR Verification Unit,
- obtain temporary deposit access after successful verification,
- open the Parcel Guardian Box,
- deposit the parcel,
- close the door.

The Courier must not gain access to Resident information or general system-management functions.

## 4. Core Parcel Statuses

The implementation shall use the following four statuses consistently:

`PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`

### PENDING
The parcel is registered and waiting for a valid delivery attempt.

### VERIFIED
The parcel QR/delivery information has been accepted and a temporary delivery session has been created.

### READY_FOR_COLLECTION
The parcel has been detected during the authorized delivery session, the door has been closed, and the system has completed the relock action.

### COLLECTED
The Resident has completed the collection flow and confirmed collection.

The implementation must not use `APPROVED` or `CONFIRMED` as alternate names for the `VERIFIED` stage.

## 5. Functional Requirements

### FR-01 Resident Account and Authentication

The system shall support Resident account registration, login, logout, and basic profile management.

Resident accounts shall use unique email addresses.

Resident-only functions shall require authentication.

Session handling and validation shall prevent unauthorized access to another Resident’s parcels or controls.

### FR-02 Register Expected Parcel

The Resident shall be able to register an expected parcel.

A parcel record shall include, where applicable:

- tracking number or parcel identifier,
- sender name,
- courier service,
- expected delivery date,
- parcel category,
- optional comments,
- current status,
- Resident ownership.

Any identifier used directly as a QR verification credential shall remain unique across all parcel records, including historical and collected records.

New expected parcels begin as `PENDING`.

### FR-03 Parcel Monitoring

The Resident shall be able to view:

- current parcel status,
- recent parcel activity/history,
- delivery and collection time where available,
- current Guardian Box status where available.

If live device information is unavailable, the interface may display the last recorded value but must clearly indicate that the information is stale or unavailable.

### FR-04 QR Verification for Registered Delivery

The QR Verification Unit shall decode parcel-related delivery information.

For the prototype, first-time QR verification matches decoded delivery information to an eligible internal `PENDING` parcel record; it does **not** prove the Courier’s real-world identity. Controlled retry for the same `VERIFIED` parcel is allowed under FR-05.

The demonstration QR may use a controlled parcel/tracking identifier. Courier-company logistics integration is out of scope.

Before granting access, the system shall verify:

- the parcel record exists,
- the parcel belongs to the intended Resident/box context,
- the parcel status is eligible for delivery,
- the Guardian Box is available and unoccupied,
- no conflicting delivery or collection session is active.

If verification succeeds:

- create a temporary delivery session,
- set the parcel status to `VERIFIED` for a first-time delivery, or keep it `VERIFIED` for an authorized retry,
- authorize one deposit operation,
- unlock the electronic lock.

If verification fails:

- keep the box locked,
- provide local failure feedback where appropriate,
- log the failed attempt.

### FR-05 Temporary Delivery Session and Replay Protection

A successful QR verification shall create a temporary delivery session.

The session shall:

- authorize only the intended deposit operation,
- expire after a configurable timeout if the operation does not proceed,
- reject overlapping delivery sessions,
- reject reuse after successful completion,
- reject duplicated or expired access attempts,
- log unsuccessful or expired sessions.

A failed deposit attempt shall not silently advance the parcel to `READY_FOR_COLLECTION`.

A `VERIFIED` parcel may start a new delivery session only when its previous session is inactive/expired, the box is available, no conflicting session exists, and delivery is not completed. The parcel remains `VERIFIED`; no backward transition is required.

### FR-06 Guardian Box Availability

The single-compartment prototype shall accept a new delivery only when the compartment is available.

If an existing parcel is still waiting for collection, another Courier must not be allowed to open the box for a new delivery.

Box availability shall be evaluated separately from parcel status using the latest confirmed physical state. A `COLLECTED` status alone must not make the box available if parcel presence is still detected.

If occupancy, door state, or lock state is unknown or unconfirmed after a failure or communication loss, new physical access shall be denied until a valid state is re-established.

The system shall reject unavailable or uncertain access attempts and provide appropriate feedback.

### FR-07 Parcel Presence Detection

The system shall detect whether an object is present inside the Parcel Guardian Box.

The system does **not** need to:

- measure parcel weight,
- identify the object,
- classify parcel type,
- support all commercial parcel sizes.

The exact presence sensor remains **TBD**.

HC-SR04 may be evaluated as a candidate, but the final sensor shall depend on hardware testing and EE confirmation.

The software shall expose a logical signal such as:

`parcel_present = true / false`

Presence must be evaluated within the active authorized delivery or collection session. A pre-existing object, unstable reading, or sensor error must not automatically complete a delivery.

### FR-08 Door Status Detection

The system shall detect whether the access door is `OPEN` or `CLOSED`.

A magnetic/reed contact is currently proposed, but the exact component remains subject to hardware validation.

Door state and parcel presence shall be treated as separate signals.

### FR-09 Door-Open Alarm and Access Timeout

When an authorized session unlocks the box:

- if the door is never opened before the unlock/session timeout, the session shall expire and the box shall return to a locked state;
- if the door is opened and remains open beyond the configured door-open timeout, the buzzer shall activate;
- the door-open event shall be logged;
- the Resident should be notified when network connectivity is available;
- the buzzer shall stop when the door is properly closed or the condition is otherwise cleared.

The timeout values shall be configurable during testing.

### FR-10 Automatic Relocking

For the MVP, the Courier or Resident closes the physical door manually.

When the door is detected as closed, the system shall issue the relock action.

For this prototype, **secured** means the door is detected closed and the controller has completed/acknowledged the lock action. Mechanical lock engagement is not independently sensed unless additional feedback hardware is later approved.

Automatic motorized physical door closing is a future enhancement and is not required for the MVP.

### FR-11 Delivery Completion

A parcel may become `READY_FOR_COLLECTION` only when:

- the delivery session is valid,
- parcel presence is detected during that session,
- the door is closed,
- the relock action has completed.

The system shall then:

- update the parcel status,
- record the delivery event,
- add a website notification record,
- send the Resident a Telegram delivery notification.

Telegram delivery failure must not undo an otherwise valid parcel operation.

### FR-12 Resident Collection

The Resident may request remote unlocking only for an authorized parcel in `READY_FOR_COLLECTION`.

The collection flow shall:

1. verify Resident authorization,
2. create an eligible collection session,
3. send an authorized unlock command,
4. allow the Resident to open the box and remove the parcel,
5. check door state and parcel-presence consistency where available,
6. relock after the door closes,
7. allow one valid collection confirmation,
8. change the parcel status to `COLLECTED`,
9. keep the box unavailable for new delivery if parcel presence is still detected or physical occupancy cannot be confirmed,
10. record the event,
11. create a website notification,
12. send a Telegram collection notification.

Duplicate or invalid collection confirmations shall be rejected.

### FR-13 Notifications and Activity Logging

The system shall distinguish:

- **Telegram notifications** — important remote alerts,
- **website notification history** — Resident-facing notification records,
- **audit/activity logs** — internal operational and security events.

Important log events include:

- account/login events where appropriate,
- parcel registration,
- QR verification success/failure,
- unlock/relock actions,
- parcel detection events,
- door open/close,
- door-open timeout,
- session expiry,
- status changes,
- collection,
- failed device commands.

Sensitive credentials and secrets must not appear in notifications or logs.

### FR-14 Backend-to-ESP32 Command Security

Physical unlock/relock commands must not be accepted blindly.

`architecture.md` shall define a practical mechanism for the ESP32 to reject unauthorized, duplicated, or expired commands and record failures.

## 6. Hardware Requirements

### Proposed / Preferred

- ESP32 DevKit V1 as the main controller.
- Electronic solenoid lock (original FYP proposal: 12V; final electrical rating remains subject to hardware validation).
- Relay or suitable driver circuit.
- Parcel-presence sensor.
- Door-status sensor.
- Active buzzer.
- QR Verification Unit.
- Protected enclosure for controller and QR electronics.
- Approximate prototype envelope: **25 × 20 × 15 cm**, subject to final fabrication.

### Still TBD

- final parcel-presence sensor,
- exact QR scanner/camera module,
- relay versus MOSFET driver,
- final power-supply arrangement,
- GPIO assignments,
- voltage/current details,
- additional lock-position feedback,
- automatic door-closing motor/mechanism.

Codex must not invent these details before they are approved.

## 7. Non-Functional Requirements

### Reliability
The prototype shall prioritize repeatable demonstration behavior over unnecessary hardware complexity.

### Usability
Courier interaction should require as few steps as practical.

The Resident interface shall work on desktop and mobile browsers.

### Security
- Resident functions require authentication.
- Courier access is temporary and delivery-specific.
- Reused, invalid, or expired delivery credentials must not unlock the box.
- Unlock/relock commands must be authorization-checked.
- Secrets, API keys, and Telegram tokens must not be hard-coded into frontend code or committed to public source control.

### Maintainability
Hardware-specific code shall be separated from high-level parcel workflow logic so sensors can be replaced without redesigning the whole system.

### Prototype Scope
The system is an academic prototype, not a commercial parcel-locker product. The prototype dimensions do not represent support for all parcel sizes.

## 8. Testing and Acceptance Criteria

The prototype should demonstrate:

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
15. Website and Telegram delivery notifications are produced as designed.
16. Authorized Resident remote collection works.
17. Duplicate/invalid collection confirmation is rejected.
18. Successful collection changes status to `COLLECTED`.
19. Network/database/ESP32 interruption does not silently produce a successful physical or database state.
20. Unknown occupancy/door/lock state blocks new access until the state is re-established.
21. Notification delivery failure does not erase the underlying parcel event.
22. Important events appear in history/audit records.
23. Stale device status is visibly distinguished from live status.

Testing shall cover normal flows, failures, repeated attempts, disconnected sensors where practical, and temporary communication loss.

Final timeout values, repetitions, sensor thresholds, and pass/fail criteria shall be recorded in the test plan after hardware validation.

A modest **user assessment** shall also be conducted to evaluate whether users can complete the main Resident registration, delivery, monitoring, and collection tasks.

## 9. Out of Scope

- Direct courier-company logistics integration.
- Warehouse/fleet/route management.
- Commercial-scale weatherproofing or mass production.
- Parcel weight measurement or object classification.
- Support for all parcel sizes.
- Automatic motorized door closing.
- Native Android/iOS application for the MVP.
- OCR/EdgeGateway implementation unless later justified by the finalized QR design.
- Unexpected Parcel delivery in the required MVP until a trustworthy verification method is defined.

Unexpected Parcel remains a possible future enhancement because the current project has no trusted way to authorize an unregistered delivery without weakening access security.

## 10. Implementation Priority

1. Resident account/authentication and parcel records.
2. Core four-status parcel workflow.
3. Box availability logic.
4. QR verification with a mockable interface.
5. Temporary delivery-session logic.
6. ESP32 communication layer.
7. Door and parcel-presence interfaces.
8. Lock and buzzer control.
9. Website notification history and Telegram notifications.
10. End-to-end registered parcel delivery.
11. Resident collection.
12. Failure/recovery testing.
13. UI refinement and optional enhancements.

When hardware is not yet finalized, development shall use mock device/sensor events instead of inventing hardware assumptions.
