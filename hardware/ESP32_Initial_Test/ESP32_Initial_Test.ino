
void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("ESP32 started successfully!");
}

void loop() {
  Serial.println("ESP32 is running...");
  delay(2000);
}
