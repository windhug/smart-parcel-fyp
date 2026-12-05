// Standalone DOIT ESP32 DEVKIT V1 bench sketch.
// Keep the 12 V lock supply unplugged during upload and the USB-only check.
// The door alarm delay and serial unlock command are for bench testing.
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
bool manualBeepActive = false;
bool relayActive = false;
bool testPulseUsed = false;

enum class UnlockState { Ready, Pulse, Used, DoorNotClosed, NoEcho };

void updateDoor(unsigned long now) {
  const bool reading = digitalRead(doorPin) == HIGH;
  if (reading != rawDoorOpen) {
    rawDoorOpen = reading;
    rawDoorChangedMs = now;
  }

  // Use the same debounced state for the display and the alarm.
  if (rawDoorOpen != doorOpen && now - rawDoorChangedMs >= doorDebounceMs) {
    doorOpen = rawDoorOpen;
    if (doorOpen) {
      doorOpenedMs = now;
    } else {
      doorAlarmActive = false;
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
    Serial.println("Relay output LOW. Test pulse complete.");
  }
}

UnlockState getUnlockState(unsigned long now) {
  if (relayActive) return UnlockState::Pulse;
  if (testPulseUsed) return UnlockState::Used;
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
    case UnlockState::Used: return "USED";
    case UnlockState::DoorNotClosed: return "DOOR_NOT_CLOSED";
    case UnlockState::NoEcho: return "NO_ECHO";
  }
  return "UNKNOWN";
}

void reportUnlockStatus(unsigned long now) {
  Serial.printf("QR_UNLOCK_DEMO_V2 pulse_ms=%lu state=%s\n",
                relayPulseMs, unlockStateName(getUnlockState(now)));
}

void requestUnlock(unsigned long now) {
  const UnlockState state = getUnlockState(now);
  if (state != UnlockState::Ready) {
    Serial.printf("Unlock refused: %s.\n", unlockStateName(state));
    return;
  }
  relayActive = true;
  testPulseUsed = true;
  relayChangedMs = millis();
  digitalWrite(relayPin, HIGH);
  Serial.printf("Relay output HIGH for %lu ms.\n", relayPulseMs);
}

void printReading() {
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(15);
  digitalWrite(trigPin, LOW);
  lastEchoUs = pulseIn(echoPin, HIGH, echoTimeoutUs);

  Serial.print(doorOpen ? "Door: OPEN" : "Door: CLOSED");
  Serial.print(" | Distance: ");
  if (lastEchoUs == 0) {
    Serial.println("No echo");
    return;
  }

  // The echo measures the round trip, at about 0.0343 cm/us.
  Serial.print(lastEchoUs * 0.0343f / 2.0f, 1);
  Serial.println(" cm");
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
  Serial.println("ESP32 integration test ready. Send b for one short beep.");
  Serial.println("Send ? for status or u for the one unlock test allowed per boot.");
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
  if (command == 'b' && !manualBeepActive && !doorAlarmActive) {
    beepStartedMs = now;
    manualBeepActive = true;
  }
  digitalWrite(buzzerPin, manualBeepActive || doorAlarmActive ? LOW : HIGH);

  if (alarmWasActive != doorAlarmActive) {
    Serial.println(doorAlarmActive ? "Door alarm ON." : "Door alarm OFF.");
  }
  if (command == 'u') {
    requestUnlock(now);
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
