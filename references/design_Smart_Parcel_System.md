# design.md — IoT-Based Smart Delivery and Secure Storage System

## 1. Design Goal

The interface should be simple enough for an academic prototype while clearly supporting the final PRD and architecture.

The primary user interface is a **responsive web application for the Resident**. It should work on both desktop and mobile browsers.

The Courier does not require an account or a normal web dashboard. Courier interaction is limited to the delivery flow at the Parcel Guardian Box using QR verification and physical door access.

The design should prioritize:

- clear parcel status,
- minimal steps,
- obvious success/error feedback,
- mobile-friendly layout,
- clear distinction between live and stale device information.

---

## 2. Resident Web Structure

Recommended navigation:

`Dashboard | Parcels | Register Parcel | Notifications | Profile`

On mobile, this may become a compact menu or bottom navigation.

### 2.1 Register Account

Fields:

- Name
- Email
- Password
- Confirm Password

Behavior:

- validate required fields,
- reject duplicate email,
- show clear validation messages,
- redirect to Login after successful registration.

### 2.2 Login

Fields:

- Email
- Password

Actions:

- Login
- Link to Register Account

Do not include Courier login in the MVP.

### 2.3 Dashboard

The Dashboard should provide a quick overview rather than detailed management.

Recommended content:

- number of active parcels,
- parcels waiting for delivery,
- parcels ready for collection,
- latest parcel activity,
- latest notification,
- Guardian Box status.

Guardian Box status should show useful states such as:

- Available
- Occupied
- Door Open
- Door Closed
- Unavailable
- State Unknown

If device data is not current, display a visible label such as:

`Last updated: [time] — device status may be stale`

Old device data must not visually appear as confirmed live state.

---

## 3. Parcel Management

### 3.1 Parcel List

Show the Resident's parcels as cards or a table.

Each parcel should display:

- tracking/parcel identifier,
- sender,
- courier service,
- expected delivery date,
- current status.

Use only these status labels:

- `PENDING`
- `VERIFIED`
- `READY FOR COLLECTION`
- `COLLECTED`

Provide simple filtering if useful, such as Active and History.

### 3.2 Register Expected Parcel

Fields:

- Tracking / Parcel Identifier
- Sender Name
- Courier Service
- Expected Delivery Date
- Parcel Category
- Comments (optional)

Behavior:

- show required-field validation,
- reject an identifier already used as a QR verification credential,
- save the parcel as `PENDING`,
- show confirmation after successful registration.

### 3.3 Parcel Detail

Show:

- parcel information,
- current status,
- parcel status history,
- important delivery/collection events,
- relevant Guardian Box state.

When status is `READY FOR COLLECTION`, show:

`Unlock Box for Collection`

The button must only be active when the backend considers the request eligible.

When collection is in progress, show a clear session state instead of allowing repeated unlock requests.

After the Resident closes the box, provide:

`Confirm Collection`

If parcel presence or physical box state is uncertain, the interface should warn that the box cannot yet be treated as available for another delivery.

---

## 4. Notification Design

### 4.1 Website Notifications

The Notifications page should contain Resident-facing records such as:

- Parcel registered
- Delivery verified
- Parcel ready for collection
- Parcel collected
- Door left open too long
- Important device/access failure

Each item may show:

- message,
- parcel identifier where relevant,
- date/time,
- read/unread state.

Audit logs should not be exposed as ordinary Resident notifications.

### 4.2 Telegram

Telegram is the remote notification channel and does not depend on a native mobile app.

Recommended Telegram events:

- parcel successfully delivered / ready for collection,
- parcel collected,
- door left open too long,
- important failure requiring Resident attention.

Avoid sending redundant Telegram messages for every internal system event.

---

## 5. Courier Interaction

The Courier does not need a website account.

Expected MVP interaction:

1. Courier presents/scans the parcel QR at the Guardian Box.
2. System verifies the QR.
3. If accepted and the box is available, the box unlocks.
4. Courier opens the door.
5. Courier deposits the parcel.
6. Courier manually closes the door.
7. System relocks.
8. Delivery completes only after valid parcel presence, closed door, and completed relock action.

The exact physical QR interface is **TBD**.

Do not assume a touchscreen, keypad, courier mobile application, or display unless hardware is later approved.

### Courier Feedback

At minimum, the physical system should provide understandable feedback through the hardware that is eventually selected.

Examples of logical feedback states:

- Verification successful
- Verification failed
- Box occupied/unavailable
- Door left open
- Delivery completed

The exact LEDs, display, sound pattern, or hardware presentation remain TBD.

---

## 6. Error and Safety States

The web interface should provide clear messages for important cases:

- Invalid QR
- Expired delivery session
- Box occupied
- Box state unknown
- Device offline
- Unlock request rejected
- Parcel sensor unavailable
- Door still open
- Duplicate collection confirmation
- Telegram notification failed

A communication or notification failure should not be displayed as a successful physical operation.

If the physical state of the box is unknown, use wording such as:

`Box status cannot currently be confirmed. New access is temporarily blocked.`

---

## 7. Responsive Design

The Resident website should be designed mobile-first enough to work comfortably on a phone browser.

Guidelines:

- large touch targets,
- simple forms,
- avoid wide tables on small screens,
- convert parcel tables to cards where necessary,
- keep important actions visible,
- do not rely on hover-only interaction,
- use status text as well as color so status is understandable without color alone.

---

## 8. Visual Direction

Use a clean academic/prototype style.

Suggested visual structure:

- light background,
- simple cards,
- clear headings,
- consistent buttons,
- one visual style for status badges,
- minimal decorative elements.

The design should look complete enough for FYP demonstration but should not delay implementation for unnecessary visual polish.

---

## 9. Screens Required for MVP

Resident:

1. Register Account
2. Login
3. Dashboard
4. Parcel List
5. Register Parcel
6. Parcel Detail / Monitoring
7. Notifications
8. Profile

Courier:

- no normal authenticated web screens required for the MVP;
- physical QR verification flow only.

Optional mock/debug screens may exist during development but must not be presented as final user-facing features.

---

## 10. Design Constraints

The UI must follow backend authorization and device state; it must not independently assume that an unlock, lock, delivery, or collection succeeded.

Hardware-specific controls must not be designed around unconfirmed hardware.

Unexpected Parcel is not part of the required MVP interface.

When Codex builds the interface before physical hardware is ready, mock device states may be used for development and testing.
