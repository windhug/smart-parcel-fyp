Please revise the existing Smart Parcel Delivery and Guardian System prototype without redesigning the interface from scratch.

IMPORTANT DESIGN REQUIREMENTS

1. Preserve the existing visual design.
- Keep the current blue-and-white theme.
- Keep the existing typography, cards, charts, sidebar layout, navigation style, spacing, and professional dashboard appearance.
- Maintain responsive desktop and mobile-oriented layouts.
- Only modify the system terminology, user workflow, parcel statuses, permissions, and inconsistent prototype functions.

2. Preserve the official project name:
Smart Parcel Delivery and Guardian System

The word “Delivery” refers to the final residential delivery stage. The system does not replace commercial courier-company logistics platforms and does not manage warehouses, parcel sorting, fleet management, route optimisation, or driver scheduling.

USER ROLES

The system has two user roles:

1. Resident
2. Courier

Telegram Service is an external notification service.

Sender is stored as parcel information and is not a registered system user. A Sender may be a business, family member, friend, online seller, or another individual.

RESIDENT MODULE

Keep the following Resident pages:

- Dashboard
- Parcel Registration
- Expected Parcels
- Parcel Monitoring
- Parcel History
- Notifications
- Parcel Collection
- User Profile
- Settings

Resident functions include:

- Register an expected parcel
- View expected parcels
- Monitor parcel status
- View parcel history
- View notifications
- Remotely unlock the Parcel Guardian Box
- Confirm parcel collection
- Manage profile and Telegram notification settings

Remove QR scanning from the Resident interface.

Remove or rename “QR Verification” in the Resident sidebar.

Preferred replacement:
Verification Records

The Verification Records page must be read-only and may display:

- Tracking Number
- Verification Date and Time
- Verification Result
- Failed QR Attempts
- Related Parcel Information

The Resident must not scan parcel QR codes.

REMOVE RESIDENT COLLECTION QR FEATURES

Delete the following Resident functions:

- Your Collection QR Code
- Generate Collection QR
- Regenerate QR
- QR Expiry Countdown
- Collection QR Authentication
- Ask Resident to Show QR Code

Resident parcel collection must use this workflow:

1. View Parcel Information
2. Unlock Guardian Box
3. Retrieve Parcel
4. Confirm Collection
5. Complete

Unlocking the Guardian Box must not immediately mark the parcel as collected.

The parcel status changes to Collected only after the Resident selects “Confirm Collection”.

COURIER MODULE

Keep the Courier module because the prototype is inspired by existing courier mobile applications.

Keep the following Courier pages:

- Courier Login
- Courier Dashboard
- Parcel Deposit
- Courier Profile

The Courier module supports only the final residential delivery interaction. It does not include:

- Warehouse Operations
- Parcel Sorting
- Fleet Management
- Route Optimisation
- Driver Scheduling
- Commercial Courier Database Integration
- Courier Company Administration

COURIER DASHBOARD

Retain a simple Courier Dashboard inspired by courier mobile applications.

The dashboard may display:

- New Parcel Deposit
- Recent Delivery Activities
- Successful Deposits
- Failed Verification Attempts
- Courier Profile
- Parcel QR Verification

Do not display:

- Assigned Routes
- Route Optimisation
- Warehouse Tasks
- Fleet Information
- Sorting Centre Information
- Commercial Courier Assignments

Replace “Today’s Delivery List” with:

Recent Delivery Activities

Replace courier scheduling language such as:

- Assigned to You
- Pending Deliveries for Today

with neutral prototype wording such as:

Recent parcel verification and deposit activities.

Remove unsupported Export functions.

COURIER PARCEL DEPOSIT PAGE

Rename the page:

Parcel Deposit

Use the description:

Verify and deposit a parcel into the Parcel Guardian Box.

Use these four steps:

1. Scan Parcel QR
2. Verify Parcel
3. Deposit Parcel
4. Complete

Replace:

Scan Resident QR

with:

Scan Parcel QR Code

Replace:

Scan Recipient QR Code

with:

Scan Parcel QR Code

Replace:

Scan the resident’s collection QR code

with:

Scan the parcel QR code to verify the expected parcel before deposit.

Replace:

Ask the resident to show the QR code

with:

Present the parcel QR code to the scanner.

Replace:

Confirm QR Verification

with:

Scan and Verify Parcel

After a successful QR scan, display:

- Parcel Verified
- Tracking Number
- Sender Name
- Courier Service
- Verification Status
- Guardian Box Available
- Guardian Box Unlocked
- Proceed to Deposit Parcel

Do not require the Courier to manually select “Confirm Delivery”.

After the verified parcel is deposited, the system automatically performs the following:

1. Detect the parcel using the parcel sensor
2. Record the parcel deposit event
3. Update the parcel status to Ready for Collection
4. Send a Telegram notification to the Resident
5. Relock the Parcel Guardian Box

If prototype simulation buttons are retained, place them inside a clearly labelled section:

Prototype Simulation Controls

Possible simulation controls:

- Valid QR
- Invalid QR
- Unreadable QR
- Guardian Box Unavailable
- Parcel Not Detected

PARCEL STATUS STANDARDISATION

Use only the following parcel statuses throughout all pages:

- Pending
- Verified
- Ready for Collection
- Collected

Internal status values:

- PENDING
- VERIFIED
- READY_FOR_COLLECTION
- COLLECTED

Use the following transition:

Parcel Registration
→ Pending

Successful Parcel QR Verification
→ Verified

Successful Parcel Deposit and Detection
→ Ready for Collection

Resident Confirms Collection
→ Collected

Remove or replace these inconsistent statuses:

- Waiting
- Arrived
- Delivered
- Completed
- Pending Collection
- In Transit

Do not display “In Transit” because the prototype does not connect directly to commercial courier-company tracking databases.

RESIDENT DASHBOARD

The Resident Dashboard should display:

- Pending Parcels
- Verified Parcels
- Ready for Collection
- Collected Parcels
- Recent Parcel Activities
- Latest Parcel Status
- Recent Notifications
- Parcel Guardian Box Connection Status

Ensure that all summary cards, charts, filters, badges, and parcel records use the same four standard parcel statuses.

EXPECTED PARCELS PAGE

Keep:

- Register New Parcel
- Search
- Filter
- View Parcel Details

Use status filters:

- All
- Pending
- Verified
- Ready for Collection
- Collected

Replace:

Waiting

with:

Pending

Replace:

Arrived or Pending Collection

with:

Ready for Collection

PARCEL REGISTRATION PAGE

Keep these fields:

- Tracking Number
- Sender Name
- Courier Service
- Parcel Category
- Expected Delivery Date
- Estimated Weight
- Additional Notes

After successful registration, create the parcel with:

Pending status

Remove the guideline:

A QR code will be generated for parcel collection.

Replace it with:

The parcel QR code will be used to verify the expected parcel during delivery.

Alternative wording:

Parcel information will be verified before access to the Parcel Guardian Box is granted.

PARCEL MONITORING PAGE

Use this parcel progress timeline:

1. Registered
2. Verified
3. Ready for Collection
4. Collected

If a parcel is Ready for Collection:

- QR Verification must display Verified
- Parcel Detected must display Yes
- Collection must remain Pending until the Resident confirms collection

Do not show “Parcel Collected” in the activity log while the current parcel status is still Ready for Collection.

Rename:

Unlock Door

to:

Unlock Guardian Box

Enable the Unlock Guardian Box button only when the parcel status is Ready for Collection.

PARCEL COLLECTION PAGE

Retain the four-stage interface:

1. Parcel Info
2. Unlock Box
3. Confirm
4. Complete

Rename:

Unlock Parcel Box

to:

Unlock Guardian Box

The collection process must be:

1. Resident selects a Ready for Collection parcel
2. Resident reviews parcel information
3. Resident selects Unlock Guardian Box
4. The system validates Resident authorisation
5. The Parcel Guardian Box unlocks
6. Resident retrieves the parcel
7. Resident selects Confirm Collection
8. The system updates the parcel status to Collected
9. The record appears in Parcel History

Do not mark the parcel as Collected immediately after unlocking.

A “QR Verified” label may be displayed to show that the Courier successfully verified the parcel during delivery. It must not imply that the Resident must scan another QR code.

NOTIFICATIONS PAGE

Keep the following notification categories:

- All
- System
- Delivery
- Collection
- Security
- Unread

Possible notifications include:

- Expected Parcel Registered
- Parcel Verification Successful
- Parcel Verification Failed
- Parcel Delivered to Parcel Guardian Box
- Parcel Ready for Collection
- Guardian Box Unavailable
- Parcel Detection Failed
- Parcel Collection Confirmed
- Unauthorised Unlock Attempt

Replace:

Parcel Arrived at Smart Box A

with:

Parcel Delivered to Parcel Guardian Box

Classify:

Parcel Registered

as:

System Notification

Failed QR attempts should appear as read-only Security notifications for the Resident.

Telegram is the main external notification channel.

Notification failure must not reverse parcel registration, parcel deposit, status updates, locking operations, or parcel collection.

PARCEL HISTORY PAGE

Display completed parcel records with:

- Tracking Number
- Sender Name
- Courier Service
- Delivery Date
- Collection Date
- Final Status
- Parcel Activity Details

Parcel History should mainly display parcels with Collected status.

Remove unsupported functions:

- Generate Report
- Export CSV

Do not add these functions unless they are formally included in the system scope.

RESIDENT PROFILE PAGE

Keep:

- Personal Information
- Account Settings
- Security Settings
- Notification Preferences
- Parcel Activity Summary

Replace:

SMS Notifications

with:

Telegram Notifications

Notification settings may include:

- Delivery Alerts
- Collection Reminders
- Security Alerts
- Telegram Notifications

Remove Two-Factor Authentication unless it is clearly labelled:

Future Enhancement

Use fictional prototype data instead of real personal information.

Example test data:

Resident One
resident@example.com
+60 12-000 0000

GUARDIAN BOX TERMINOLOGY

Replace all occurrences of:

- Smart Box A
- Smart Box B
- Smart Box C
- Locker Terminal
- Terminal
- Slot 2
- Slot 3
- Assigned Smart Box

with:

Parcel Guardian Box

Do not show multiple slots unless the physical prototype genuinely contains multiple independent storage compartments.

Use:

Destination: Parcel Guardian Box

instead of:

Assigned Smart Box

DATE FORMAT

Use unambiguous dates throughout the prototype.

Preferred format:

2 Aug 2026
3 Aug 2026
7 Aug 2026, 3:20 PM

Do not use ambiguous formats such as:

08/01/2026
08/03/2026

HARDWARE MODEL

Retain the proposed three-dimensional Parcel Guardian Box design, but update the module descriptions.

1. QR Scanning Unit
Replace OCR shipping-label extraction with:

Captures and decodes parcel QR codes for expected-parcel verification.

2. Ultrasonic Distance Sensor
Use:

Measures the internal clearance distance to detect whether a parcel is present inside the Parcel Guardian Box.

3. 12V Solenoid Lock
Use:

Provides electronically controlled access to the Parcel Guardian Box through a relay-driven locking mechanism.

4. ESP32 Control and Communication Unit
Replace “Edge Gateway and ESP32” with:

ESP32 Control and Communication Unit

Use the description:

Processes sensor readings, controls the electronic lock and buzzer, and communicates parcel-related events with the web-based platform.

Remove:

- Edge OCR Decoding
- Wi-Fi 6
- Unimplemented 4G LTE Module
- Unimplemented OTA Firmware Update

5. Active Warning Buzzer
Use:

Provides audible warnings for invalid QR verification, storage unavailability, parcel detection failure, and other system-related alerts.

Label the cabinet dimensions as:

Proposed Prototype Dimensions
25 cm × 20 cm × 15 cm

Do not present these dimensions as final manufactured measurements.

FINAL SYSTEM CONSISTENCY

The final prototype must clearly demonstrate this complete workflow:

Resident Registers Expected Parcel
→ Status: Pending
→ Courier Scans Parcel QR Code
→ System Verifies Parcel
→ Status: Verified
→ Parcel Guardian Box Unlocks
→ Courier Deposits Parcel
→ Sensor Detects Parcel
→ Status: Ready for Collection
→ Telegram Notification Sent
→ Resident Remotely Unlocks Guardian Box
→ Resident Retrieves Parcel
→ Resident Confirms Collection
→ Status: Collected
→ Parcel Record Appears in Parcel History

Do not redesign the prototype from scratch. Preserve the existing professional appearance and modify only the inconsistent roles, wording, parcel statuses, permissions, notifications, and operational workflow.