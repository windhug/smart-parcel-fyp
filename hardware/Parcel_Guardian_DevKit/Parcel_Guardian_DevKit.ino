// Parcel Guardian integrated DOIT ESP32 DEVKIT V1 sketch.
// Keep the 12 V lock supply unplugged during upload and the USB-only check.
// Host backend authorizes the pulse; firmware owns its timing and local alarm.
constexpr uint8_t trigPin = 18;
constexpr uint8_t echoPin = 19;
constexpr uint8_t doorPin = 27;
constexpr uint8_t buzzerPin = 26;
constexpr uint8_t relayPin = 23;

constexpr unsigned long sampleIntervalMs = 500;
constexpr unsigned long echoTimeoutUs = 30000;
constexpr unsigned long beepDurationMs = 150;
constexpr unsigned long doorDebounceMs = 40;
constexpr unsigned long doorAlarmDelayMs = 10000;
constexpr unsigned long relayPulseMs = 5000;
constexpr unsigned long echoGuardMs = (echoTimeoutUs + 999) / 1000 + 5;
static_assert(relayPulseMs < 10000, "The configured lock pulse must be shorter than 10 seconds.");

unsigned long lastSampleMs = 0;
unsigned long lastEchoUs = 0;
unsigned long beepStartedMs = 0;
unsigned long rawDoorChangedMs = 0;
unsigned long doorOpenedMs = 0;
unsigned long relayChangedMs = 0;
bool rawDoorOpen = false;
bool doorOpen = false;
bool doorAlarmActive = false;
bool doorAlarmMuted = false;
bool manualBeepActive = false;
bool relayActive = false;
uint32_t sampleNumber = 0;
uint32_t doorOpenings = 0;

enum class UnlockState { Ready, Pulse, DoorNotClosed, NoEcho };

bool buzzerIsActive() {
  return manualBeepActive || (doorAlarmActive && !doorAlarmMuted);
}

void updateDoor(unsigned long now) {
  const bool reading = digitalRead(doorPin) == HIGH;
  if (!reading && !doorOpen) doorAlarmMuted = false;
  if (reading != rawDoorOpen) {
    rawDoorOpen = reading;
    rawDoorChangedMs = now;
    lastEchoUs = 0;
  }

  // Use the same debounced state for the display and the alarm.
  if (rawDoorOpen != doorOpen && now - rawDoorChangedMs >= doorDebounceMs) {
    doorOpen = rawDoorOpen;
    if (doorOpen) {
      doorOpenedMs = now;
      ++doorOpenings;
    } else {
      doorAlarmActive = false;
      doorAlarmMuted = false;
    }
  }

  if (doorOpen && rawDoorOpen && !doorAlarmActive &&
      now - doorOpenedMs >= doorAlarmDelayMs) {
    doorAlarmActive = true;
    manualBeepActive = false;
  }
}

void updateRelay(unsigned long now) {
  if (relayActive && now - relayChangedMs >= relayPulseMs) {
    digitalWrite(relayPin, LOW);
    relayActive = false;
    lastEchoUs = 0;
    Serial.println("Relay output LOW.");
  }
}

UnlockState getUnlockState(unsigned long now) {
  if (relayActive) return UnlockState::Pulse;
  if (doorOpen || rawDoorOpen || now - rawDoorChangedMs < doorDebounceMs) {
    return UnlockState::DoorNotClosed;
  }
  if (lastEchoUs == 0 || now - lastSampleMs > 2 * sampleIntervalMs) {
    return UnlockState::NoEcho;
  }
  return UnlockState::Ready;
}

const char *unlockStateName(UnlockState state) {
  switch (state) {
    case UnlockState::Ready: return "READY";
    case UnlockState::Pulse: return "PULSE";
    case UnlockState::DoorNotClosed: return "DOOR_NOT_CLOSED";
    case UnlockState::NoEcho: return "NO_ECHO";
  }
  return "UNKNOWN";
}

void reportUnlockStatus(unsigned long now) {
  Serial.printf("PG_TIMING_V1 pulse_ms=%lu cooldown_ms=0 state=%s\n",
                relayPulseMs, unlockStateName(getUnlockState(now)));
  Serial.println("PG_CAPS_V1 mute=1");
  Serial.println("PG_CAPS_V1 inspection=1");
}

void requestUnlock(unsigned long now, bool inspection) {
  const UnlockState state = getUnlockState(now);
  // The PC authorizes an owner inspection separately. It can waive only the echo.
  if (state != UnlockState::Ready && !(inspection && state == UnlockState::NoEcho)) {
    Serial.printf("PG_REFUSED %s\n", unlockStateName(state));
    return;
  }
  relayActive = true;
  relayChangedMs = millis();
  digitalWrite(relayPin, HIGH);
  Serial.printf("PG_ACK %lu\n", relayPulseMs);
}

void printReading() {
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(15);
  digitalWrite(trigPin, LOW);
  lastEchoUs = pulseIn(echoPin, HIGH, echoTimeoutUs);

  const bool stable = rawDoorOpen == doorOpen && millis() - rawDoorChangedMs >= doorDebounceMs;
  const char* contact = stable ? (doorOpen ? "OPEN" : "CLOSED") : "UNKNOWN";
  // One frame per new echo attempt. No echo is never interpreted as an empty box.
  Serial.printf("PG1 %lu %lu %s %s %s %lu\n",
                static_cast<unsigned long>(++sampleNumber), static_cast<unsigned long>(doorOpenings),
                contact, unlockStateName(getUnlockState(millis())),
                buzzerIsActive() ? "ON" : "OFF", lastEchoUs);
}

void setup() {
  // Preload inactive levels before enabling either output.
  pinMode(relayPin, INPUT_PULLDOWN);
  digitalWrite(relayPin, LOW);
  pinMode(relayPin, OUTPUT);
  digitalWrite(relayPin, LOW);

  pinMode(buzzerPin, INPUT_PULLUP);
  digitalWrite(buzzerPin, HIGH);
  pinMode(buzzerPin, OUTPUT);
  digitalWrite(buzzerPin, HIGH);

  pinMode(trigPin, OUTPUT);
  digitalWrite(trigPin, LOW);
  pinMode(echoPin, INPUT);
  pinMode(doorPin, INPUT_PULLUP);

  Serial.begin(115200);
  Serial.println("Parcel Guardian ready. Send b for one short beep.");
  Serial.println("Send ? for read-only timing status. Pulse requests come from the backend.");
  Serial.printf("Door alarm delay: %lu ms.\n", doorAlarmDelayMs);
  Serial.println("Relay output LOW. Waiting for valid door and distance readings.");
  lastSampleMs = millis();
}

void loop() {
  const unsigned long now = millis();
  updateRelay(now);

  const bool alarmWasActive = doorAlarmActive;
  updateDoor(now);
  if (manualBeepActive && now - beepStartedMs >= beepDurationMs) {
    manualBeepActive = false;
  }

  const int command = Serial.read();
  if (command == 'b' && !manualBeepActive && !doorAlarmActive && !doorAlarmMuted) {
    beepStartedMs = now;
    manualBeepActive = true;
  }
  if (command == 'm') {
    manualBeepActive = false;
    doorAlarmMuted = doorOpen || rawDoorOpen;
  }
  digitalWrite(buzzerPin, buzzerIsActive() ? LOW : HIGH);
  if (command == 'm') Serial.println("PG_BUZZER_ACK OFF");

  if (alarmWasActive != doorAlarmActive) {
    Serial.println(doorAlarmActive ? "Door alarm ON." : "Door alarm OFF.");
  }
  // A full, time-bounded token avoids adding a second single-key unlock.
  static const char inspectionToken[] = "PG_INSPECT\n";
  static size_t matched = 0;
  static unsigned long started = 0;
  if (matched && now - started > 500) matched = 0;
  if (command >= 0 && (matched || command == inspectionToken[0])) {
    if (!matched) started = now;
    if (command != inspectionToken[matched]) {
      matched = 0;
    } else if (++matched == sizeof(inspectionToken) - 1) {
      matched = 0;
      requestUnlock(now, true);
    }
  } else if (command == 'g') {
    requestUnlock(now, false);
  } else if (command == '?') {
    reportUnlockStatus(now);
  }

  // Leave time for the blocking echo measurement before the relay must turn off.
  const bool timeForEcho = !relayActive || millis() - relayChangedMs + echoGuardMs < relayPulseMs;
  if (timeForEcho && now - lastSampleMs >= sampleIntervalMs) {
    lastSampleMs = now;
    printReading();
  }

  delay(1);
}
