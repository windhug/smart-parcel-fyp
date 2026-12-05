// Isolated ESP32-CAM still-photo bench test.
// The camera GPIO map below is the Ai-Thinker ESP32-CAM reference map selected
// for this test from the supplied product-spec match. The physical PCB is
// marked V1.0A; its manufacturer identity is not confirmed.
// Connect only the ESP32-CAM-MB USB base and the camera board for this test.

#include "esp_camera.h"
#include "esp_heap_caps.h"

// Ai-Thinker ESP32-CAM camera pin map (selected bench-test profile).
constexpr int CAMERA_PIN_PWDN = 32;
constexpr int CAMERA_PIN_RESET = -1;
constexpr int CAMERA_PIN_XCLK = 0;
constexpr int CAMERA_PIN_SIOD = 26;
constexpr int CAMERA_PIN_SIOC = 27;
constexpr int CAMERA_PIN_D0 = 5;
constexpr int CAMERA_PIN_D1 = 18;
constexpr int CAMERA_PIN_D2 = 19;
constexpr int CAMERA_PIN_D3 = 21;
constexpr int CAMERA_PIN_D4 = 36;
constexpr int CAMERA_PIN_D5 = 39;
constexpr int CAMERA_PIN_D6 = 34;
constexpr int CAMERA_PIN_D7 = 35;
constexpr int CAMERA_PIN_VSYNC = 25;
constexpr int CAMERA_PIN_HREF = 23;
constexpr int CAMERA_PIN_PCLK = 22;

bool cameraReady = false;
esp_err_t cameraResult = ESP_FAIL;
camera_config_t cameraConfig = {};

void reportCameraStatus() {
  if (cameraReady) {
    Serial.println("SERIAL_CAMERA_READY");
  } else {
    Serial.printf("CAMERA_INIT_FAILED: 0x%x (%s)\n",
                  static_cast<unsigned>(cameraResult), esp_err_to_name(cameraResult));
  }
}

void reportMemory(const char *stage) {
  Serial.printf("MEMORY_%s: heap=%u psram_free=%u psram_largest=%u\n",
                stage,
                static_cast<unsigned>(heap_caps_get_free_size(MALLOC_CAP_8BIT)),
                static_cast<unsigned>(heap_caps_get_free_size(MALLOC_CAP_SPIRAM)),
                static_cast<unsigned>(heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM)));
}

void configureCamera() {
  cameraConfig = {};
  cameraConfig.ledc_channel = LEDC_CHANNEL_0;
  cameraConfig.ledc_timer = LEDC_TIMER_0;
  cameraConfig.pin_d0 = CAMERA_PIN_D0;
  cameraConfig.pin_d1 = CAMERA_PIN_D1;
  cameraConfig.pin_d2 = CAMERA_PIN_D2;
  cameraConfig.pin_d3 = CAMERA_PIN_D3;
  cameraConfig.pin_d4 = CAMERA_PIN_D4;
  cameraConfig.pin_d5 = CAMERA_PIN_D5;
  cameraConfig.pin_d6 = CAMERA_PIN_D6;
  cameraConfig.pin_d7 = CAMERA_PIN_D7;
  cameraConfig.pin_xclk = CAMERA_PIN_XCLK;
  cameraConfig.pin_pclk = CAMERA_PIN_PCLK;
  cameraConfig.pin_vsync = CAMERA_PIN_VSYNC;
  cameraConfig.pin_href = CAMERA_PIN_HREF;
  cameraConfig.pin_sccb_sda = CAMERA_PIN_SIOD;
  cameraConfig.pin_sccb_scl = CAMERA_PIN_SIOC;
  cameraConfig.pin_pwdn = CAMERA_PIN_PWDN;
  cameraConfig.pin_reset = CAMERA_PIN_RESET;
  cameraConfig.xclk_freq_hz = 20000000;
  cameraConfig.pixel_format = PIXFORMAT_JPEG;
  cameraConfig.frame_size = FRAMESIZE_VGA;
  cameraConfig.jpeg_quality = 12;
  // Keep two temporary PSRAM frames so LATEST can discard an older queued frame.
  cameraConfig.fb_count = 2;
  cameraConfig.fb_location = CAMERA_FB_IN_PSRAM;
  cameraConfig.grab_mode = CAMERA_GRAB_LATEST;
}

bool initializeCamera() {
  cameraResult = esp_camera_init(&cameraConfig);
  cameraReady = cameraResult == ESP_OK;
  if (cameraReady) {
    const sensor_t *sensor = esp_camera_sensor_get();
    if (sensor != nullptr) {
      Serial.printf("CAMERA_SENSOR_PID: 0x%02x\n", static_cast<unsigned>(sensor->id.PID));
    }
  }
  return cameraReady;
}

void handleCapture() {
  camera_fb_t *frame = esp_camera_fb_get();
  if (frame == nullptr) {
    Serial.println("CAPTURE_RETRY: restarting camera driver once");
    reportMemory("BEFORE_RECOVERY");
    const esp_err_t deinitResult = esp_camera_deinit();
    Serial.printf("CAMERA_DEINIT: 0x%x (%s)\n",
                  static_cast<unsigned>(deinitResult), esp_err_to_name(deinitResult));
    cameraReady = false;
    delay(250);
    if (!initializeCamera()) {
      reportCameraStatus();
      return;
    }
    reportMemory("AFTER_RECOVERY");
    frame = esp_camera_fb_get();
    if (frame == nullptr) {
      Serial.println("CAPTURE_FAILED: no frame buffer after camera restart");
      return;
    }
    Serial.println("CAPTURE_RETRY_OK");
  }
  if (frame->format != PIXFORMAT_JPEG || frame->len < 4 ||
      frame->buf[0] != 0xff || frame->buf[1] != 0xd8 ||
      frame->buf[frame->len - 2] != 0xff || frame->buf[frame->len - 1] != 0xd9) {
    esp_camera_fb_return(frame);
    Serial.println("CAPTURE_FAILED: invalid JPEG frame");
    return;
  }
  Serial.printf("JPEG %u %u %u\n",
                static_cast<unsigned>(frame->width),
                static_cast<unsigned>(frame->height),
                static_cast<unsigned>(frame->len));
  Serial.write(frame->buf, frame->len);
  Serial.flush();
  esp_camera_fb_return(frame);
}

void setup() {
  Serial.begin(115200);
  delay(800);
  Serial.println();
  Serial.println("ESP32-CAM isolated still-photo test");
  Serial.println("Camera profile: Ai-Thinker reference map, selected for this bench test");
  Serial.printf("PSRAM: %s\n", psramFound() ? "FOUND" : "NOT FOUND");

  configureCamera();
  reportMemory("BEFORE_INIT");
  initializeCamera();
  reportMemory("AFTER_INIT");
  reportCameraStatus();
}

void loop() {
  const int command = Serial.read();
  if (command == 'C' && cameraReady) {
    handleCapture();
  } else if (command == '?' || command == 'C') {
    reportCameraStatus();
  }
  delay(2);
}
