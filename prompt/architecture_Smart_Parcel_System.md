# architecture.md — IoT-Based Smart Delivery and Secure Storage System

## 1. Architecture Goal

This architecture implements the final PRD as a small academic prototype with clear separation between web application logic, IoT device control, and hardware-specific code.

The system shall support:

- Resident account and parcel management through a responsive web application,
- QR-based temporary Courier delivery sessions,
- Parcel Guardian Box monitoring and control,
- Telegram notifications,
- parcel/notification/activity history,
- safe handling of invalid, expired, duplicated, occupied, or unknown device states.

Hardware details that are not yet confirmed remain **TBD**.

---

## 2. Logical Components

### A. Resident Web Application

Responsibilities:

- account registration, login, logout and profile management,
- expected parcel registration,
- parcel status/history display,
- website notification history,
- collection unlock request and collection confirmation,
- display of Guardian Box state, including stale/unavailable indication.

The first version is responsive web only. No native mobile application is required.

### B. Backend Application

The backend is the main authority for business rules.

Responsibilities:

- Resident authentication and authorization,
- parcel ownership and status management,
- QR verification,
- temporary delivery/collection session management,
- box availability checks,
- device command authorization,
- activity/audit logging,
- Telegram notification requests,
- failure/retry handling.

The backend shall enforce:

`PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`

No client or ESP32 should independently change parcel status without backend validation.

### C. Database

The database stores:

- Resident accounts,
- parcel records,
- parcel status history,
- delivery/collection sessions,
- website notifications,
- audit/activity logs,
- latest known Guardian Box state.

Any identifier used directly as a QR verification credential must remain unique across historical parcel records.

Exact database technology and schema are **TBD** until implementation planning.

### D. QR Verification Interface

The QR unit supplies decoded parcel/delivery data to the system.

For the prototype, QR verification means matching controlled delivery information to an eligible internal parcel record. It does not prove the Courier's real-world identity.

The exact scanner/camera hardware and QR payload format remain **TBD**.

The QR layer should expose a simple logical result such as:

`qr_data -> backend verification request`

so hardware can later be replaced without changing parcel workflow logic.

### E. IoT / ESP32 Controller

The ESP32 handles physical device I/O and communicates state/events with the backend.

Logical inputs:

- `parcel_present`
- `door_state`
- device health/availability

Logical outputs:

- unlock command
- relock command
- buzzer control

The ESP32 must not make parcel business decisions such as setting `READY_FOR_COLLECTION`; it reports events and executes authorized commands.

GPIO pins, voltages, power arrangement, sensor models, QR hardware, and final lock-driver circuit remain **TBD**.

---

## 3. Core Runtime Flows

### Delivery

1. Courier presents QR.
2. Backend verifies the parcel/session rules.
3. Backend confirms the box is available and physical state is known.
4. Backend creates a temporary delivery session.
5. Parcel becomes `VERIFIED`.
6. Backend sends an authorized unlock command.
7. ESP32 reports door and parcel-presence events.
8. Courier deposits parcel and manually closes the door.
9. ESP32 executes relock.
10. Backend changes parcel to `READY_FOR_COLLECTION` only after valid parcel presence, closed door, and completed lock action.
11. Website history and Telegram notification are generated.

### Collection

1. Authenticated Resident requests unlock for a `READY_FOR_COLLECTION` parcel.
2. Backend creates a temporary collection session.
3. ESP32 executes authorized unlock.
4. Resident removes parcel and closes the door.
5. ESP32 relocks.
6. Resident confirms collection.
7. Backend changes status to `COLLECTED`.
8. If the box still appears occupied or physical state is unknown, the box remains unavailable for new delivery.

---

## 4. Failure and Recovery Rules

- Expired delivery sessions must not remain authorized.
- A failed `VERIFIED` delivery may retry only through a new controlled session.
- An occupied box must reject a new delivery.
- Unknown occupancy, door, or lock state must block new physical access until state is re-established.
- Sensor or communication failure must not silently complete a delivery.
- Telegram failure must not undo a valid parcel event.
- Repeated, expired, duplicated, or unauthorized commands must be rejected and logged.
- Stale device readings must be labelled as stale and never treated as proof of current physical state.

---

## 5. Security Review

### Resident Access
Resident routes require authenticated sessions and ownership checks. One Resident must not access another Resident's parcels or box controls.

### Courier Access
Courier access is accountless but temporary. A valid QR match authorizes only one specific delivery operation and must not provide general system access.

### Device Commands
Backend-to-ESP32 commands must include a practical mechanism to reject unauthorized, duplicated, or expired commands. The exact mechanism is **TBD**, but command authorization, expiry, acknowledgement, and logging are required.

### Secrets
Passwords, Telegram tokens, API secrets, and device credentials must not be stored in frontend code or committed to public source control.

### Fail-Safe Principle
When the system cannot establish a trusted physical state, it must prefer denying new unlock access rather than assuming the box is safe or empty.

---

## 6. Implementation Boundary

Codex may implement software using mock QR, sensor, door, lock, and ESP32 events before hardware is finalized.

Codex must **not invent**:

- sensor model,
- QR scanner model,
- GPIO assignments,
- voltage/current values,
- power-supply design,
- relay/MOSFET choice,
- final communication protocol.

Those decisions are finalized only after hardware validation.
