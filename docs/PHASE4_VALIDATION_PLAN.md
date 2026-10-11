# Phase 4 Prototype Validation Plan

## Purpose and limits

This plan supports the original FYP objective to evaluate prototype functionality and effectiveness through prototype testing. It is a blank recording template, not a report of completed tests. Do not fill actual results until a scenario has been run. No fixed repetition count is prescribed; choose and document repetitions with the supervisor and based on prototype availability.

The current software prototype uses `MockDeviceAdapter` only when explicitly enabled for development/test. Mock results validate software rules and do not validate sensor accuracy, lock mechanics, electrical safety, connectivity, or physical security. Physical execution remains pending hardware selection and assembly. Never use stale last-known state as proof of current physical state.

## Preparation record

- Run / session ID: `____________________________`
- Date and time: `____________________________`
- Tester: `____________________________`
- Environment: `software / mock / physical (specify): ____________________________`
- Software commit or working-tree identifier: `____________________________`
- Device adapter / build identifier, if applicable: `____________________________`
- Freshness, session-expiry, and door-warning development configuration used: `____________________________`
- Physical components and approved setup, if applicable: `____________________________`
- Deviations or setup notes: `________________________________________________________`

Before physical testing, fill component values only after they are confirmed in project records. Sensor/scanner model, GPIO, voltage/current, power arrangement, lock driver, lock-position feedback, and device protocol remain TBD until confirmed. Door closing is manual; motorized closing is out of scope.

## Scenario records

For each run, record the actual result, mark exactly one outcome, and add evidence or notes. Leave fields blank when not run. A software/mock pass must not be presented as a physical-prototype pass.

| ID | Test case | Preconditions | Steps | Expected result | Actual result | Pass / fail | Notes / evidence |
|---|---|---|---|---|---|---|---|
| V-01 | Resident registration and login | Fresh email not already registered; backend and web app available. | Register with valid details; log out; log in with the same credentials; try an invalid password. | Registration creates a Resident session; valid login succeeds; invalid credentials fail without exposing account secrets. |  |  |  |
| V-02 | Parcel registration | Authenticated Resident. | Register an expected parcel with a unique tracking identifier and required fields; view the parcel and history. | Parcel belongs to the signed-in Resident, starts `PENDING`, and its identifier is unique. |  |  |  |
| V-03 | Valid Courier verification | Eligible `PENDING` or retryable `VERIFIED` parcel; current box state confirmed empty, closed, and locked. | Submit the controlled identifier on the temporary Courier page. | A temporary delivery session is created and unlock is requested; `PENDING` may advance to `VERIFIED`; Resident private data is not returned. Identifier matching is not real-world Courier identity proof. |  |  |  |
| V-04 | Invalid / unknown QR prototype identifier | No internal parcel record has the submitted identifier. | Submit an unknown identifier. | Verification is rejected; no session is created and no parcel status changes. |  |  |  |
| V-05 | Occupied-box rejection | Current device report says parcel present. | Attempt a new delivery verification. | Access is rejected and the occupied physical state blocks availability even if a parcel record says `COLLECTED`. |  |  |  |
| V-06 | Unknown or unavailable device-state rejection | Adapter is unconfigured, disconnected, stale, or reports unknown required state. | Attempt delivery and collection access where applicable. | New access is denied. Persisted last-known state is shown as stale information only and is not used to unlock. |  |  |  |
| V-07 | Successful parcel deposit | Eligible parcel and fresh empty/closed/locked state; mock or approved physical setup. | Verify; unlock; open door manually; place parcel; confirm presence; close door manually. | Backend confirms a fresh report of parcel present, door closed, and successful relock, then moves `VERIFIED` to `READY_FOR_COLLECTION`. |  |  |  |
| V-08 | Missing parcel-presence evidence | Active delivery session; parcel-presence input remains absent/unknown. | Open the door, do not establish presence, and close it. | Delivery does not become `READY_FOR_COLLECTION`; the attempt is failed or otherwise remains incomplete according to the observed session result. |  |  |  |
| V-09 | Door-open condition | Active delivery or collection session; warning interval recorded from configuration. | Leave the door open beyond the configured interval; then close it manually. | No workflow completes while open. The configured buzzer/security warning behavior is recorded; closure permits only the applicable safe relock path. |  |  |  |
| V-10 | Relock failure | Active workflow; test adapter configured to reject or fail the relock command, or approved physical fault simulation. | Complete the presence/removal step; close the door; cause relock failure. | Session does not complete and parcel status does not advance. Box access stays blocked until state is re-established. |  |  |  |
| V-11 | Successful Resident collection | Parcel is `READY_FOR_COLLECTION`; signed-in Resident owns it; fresh state is present/closed/locked. | Start collection; unlock; open manually; remove parcel; confirm absence; close manually; allow relock; confirm in the Resident UI. | Only the owning Resident can complete; backend confirms absence, closed door, relock, and Resident confirmation before `READY_FOR_COLLECTION` → `COLLECTED`. |  |  |  |
| V-12 | Wrong Resident collection attempt | A different authenticated Resident; parcel belongs to another Resident. | Attempt to start or confirm collection using the other Resident's session. | Request is rejected without revealing private parcel data or changing the parcel/session outcome. |  |  |  |
| V-13 | Parcel still present during collection | Parcel is `READY_FOR_COLLECTION`; collection session active. | Open; leave presence detected; close; attempt confirmation. | Collection is not completed; status stays `READY_FOR_COLLECTION`. |  |  |  |
| V-14 | Backend restart during active session | Active delivery or collection session; record status and physical/mock state first. | Restart backend while the session is active; inspect state/session; attempt new access; re-establish a current device report. | The interrupted session is marked failed; status is not automatically completed; persisted state is stale; unknown state blocks new access until re-established. |  |  |  |
| V-15 | Device disconnection during active session | Active delivery or collection session and current state established. | Simulate disconnection/read failure during an event or command; restore connection and re-establish current state. | The workflow stops safely, does not advance status, and does not treat the last-known state as live. Safe closure/relock may proceed only after current state is re-established and the session evidence allows it. |  |  |  |
| V-16 | Website notification | Resident account; trigger a supported registration, delivery, collection, restart, or security event. | Trigger the event; open notification history; mark notification read. | Expected website notification is recorded for the owning Resident and read state remains Resident-scoped. |  |  |  |
| V-17 | Telegram notification success | Optional bot token configured outside source control; Resident has a manually configured destination the bot can message. | Trigger a supported notification event; inspect Telegram and backend notification record. | Backend sends to the configured destination and records success; parcel workflow outcome remains governed by device/session checks. |  |  |  |
| V-18 | Telegram notification failure | Missing/invalid bot configuration or a controlled sender failure; no secret values copied into notes. | Trigger a supported notification event with sender failure. | Telegram delivery is recorded as failed where applicable; successful parcel workflow state is not rolled back or corrupted. |  |  |  |

## Run summary (complete after execution)

- Scenarios run: `____________________________`
- Results by test mode (software/mock/physical): `________________________________________`
- Failures and reproduction notes: `____________________________________________________`
- Follow-up work: `__________________________________________________________________`
- Reviewer / supervisor comments: `___________________________________________________`
