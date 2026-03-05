
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include "esp_camera.h"
#include "ESP32_OV5640_AF.h"
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "Base64.h"

// ========== WiFi credentials ==========
const char* ssid = "Samsung";
const char* password = "eerr123f";

// ========== Local AI Backend (Your PC) ==========
// Your PC's current IP is 10.245.70.65
const char* localServerUrl = "http://10.245.70.65:5000/api/upload-reading";
const char* deviceId = "ph-meter-01"; 

// ========== Google Apps Script (Backup) ==========
String myDeploymentID = "AKfycbyxYSw0Y9QQDIOzGeXxd06Yo7RQiYtOEH2M2SYj36UNDYFNArRDkxtVQY0rZ4GEOXlA";
String myMainFolderName = "ESP32CAM";

// ========= OV5640 AutoFocus Object =========
OV5640 ov5640 = OV5640();

// ========= AI THINKER Pinout =========
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

WiFiClientSecure secureClient;
WiFiClient client;
unsigned long previousMillis = 0;
const int uploadInterval = 10000; // 10 seconds between AI analysis

void initCamera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0       = Y2_GPIO_NUM;
  config.pin_d1       = Y3_GPIO_NUM;
  config.pin_d2       = Y4_GPIO_NUM;
  config.pin_d3       = Y5_GPIO_NUM;
  config.pin_d4       = Y6_GPIO_NUM;
  config.pin_d5       = Y7_GPIO_NUM;
  config.pin_d6       = Y8_GPIO_NUM;
  config.pin_d7       = Y9_GPIO_NUM;
  config.pin_xclk     = XCLK_GPIO_NUM;
  config.pin_pclk     = PCLK_GPIO_NUM;
  config.pin_vsync    = VSYNC_GPIO_NUM;
  config.pin_href     = HREF_GPIO_NUM;
  config.pin_sscb_sda = SIOD_GPIO_NUM;
  config.pin_sscb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn     = PWDN_GPIO_NUM;
  config.pin_reset    = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;

  if (psramFound()) {
    config.frame_size = FRAMESIZE_XGA; // 1024x768 for high-quality OCR
    config.jpeg_quality = 8;           // Balanced quality
    config.fb_count = 2;
  } else {
    config.frame_size = FRAMESIZE_VGA;
    config.jpeg_quality = 10;
    config.fb_count = 1;
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed 0x%x", err);
    ESP.restart();
  }

  sensor_t* s = esp_camera_sensor_get();
  ov5640.start(s);
  s->set_vflip(s, 1); // Flip if necessary

  if (ov5640.focusInit() == 0) Serial.println("OV5640 Focus Init Successful");
  if (ov5640.autoFocusMode() == 0) Serial.println("OV5640 Auto Focus Mode Enabled");
}

void uploadToLocalBackend(camera_fb_t* fb) {
  Serial.println(">>> Sending to Local AI Backend...");
  
  // Extract host and port from the URL
  // URL: http://10.245.70.65:5000/api/upload-reading
  const char* host = "10.245.70.65";
  int port = 5000;

  if (!client.connect(host, port)) {
    Serial.println("Local Backend connection failed");
    return;
  }

  String boundary = "----ESP32Boundary";
  
  // Construct the multipart body parts
  String bodyHead = "--" + boundary + "\r\n";
  bodyHead += "Content-Disposition: form-data; name=\"deviceId\"\r\n\r\n" + String(deviceId) + "\r\n";
  bodyHead += "--" + boundary + "\r\n";
  bodyHead += "Content-Disposition: form-data; name=\"image\"; filename=\"capture.jpg\"\r\n";
  bodyHead += "Content-Type: image/jpeg\r\n\r\n";
  
  String bodyTail = "\r\n--" + boundary + "--\r\n";

  uint32_t totalLen = bodyHead.length() + fb->len + bodyTail.length();

  // Send HTTP Header
  client.println("POST /api/upload-reading HTTP/1.1");
  client.println("Host: " + String(host));
  client.println("Content-Length: " + String(totalLen));
  client.println("Content-Type: multipart/form-data; boundary=" + boundary);
  client.println(); // Header end

  // Send Body
  client.print(bodyHead);
  
  // Send Image payload in chunks to avoid memory issues
  uint8_t *fbBuf = fb->buf;
  size_t fbLen = fb->len;
  for (size_t n=0; n<fbLen; n=n+1024) {
    if (n+1024 < fbLen) {
      client.write(fbBuf, 1024);
      fbBuf += 1024;
    } else if (fbLen % 1024 > 0) {
      client.write(fbBuf, fbLen % 1024);
    }
  }
  
  client.print(bodyTail);

  // Wait for response - AI pipeline can take up to 15 seconds
  long timeout = millis();
  while (!client.available() && millis() - timeout < 15000) {
    delay(100);
  }

  if (client.available()) {
    String response = client.readString();
    Serial.println("Server Response: " + response);
  } else {
    Serial.println("No response from server");
  }

  client.stop();
}

void uploadToGoogleDrive(uint8_t* imageData, size_t imageLen) {
  Serial.println(">>> Sending to Google Drive Backup...");
  const char* host = "script.google.com";

  if (!secureClient.connect(host, 443)) {
    Serial.println("Google Connection failed");
    return;
  }

  String url = "/macros/s/" + myDeploymentID + "/exec?folder=" + myMainFolderName;
  secureClient.println("POST " + url + " HTTP/1.1");
  secureClient.println("Host: script.google.com");
  secureClient.println("Transfer-Encoding: chunked");
  secureClient.println("Content-Type: text/plain");
  secureClient.println();

  const int chunkSize = 3000;
  const char* input = (const char*)imageData;
  int remaining = imageLen;

  while (remaining > 0) {
    int thisChunk = min(chunkSize, remaining);
    int encodedLen = base64_enc_len(thisChunk);
    char encoded[encodedLen + 1];
    base64_encode(encoded, (char*)input, thisChunk);
    encoded[encodedLen] = '\0';

    secureClient.print(String(encodedLen, HEX) + "\r\n");
    secureClient.print(encoded);
    secureClient.print("\r\n");

    input += thisChunk;
    remaining -= thisChunk;
    delay(10);
  }

  secureClient.print("0\r\n\r\n");

  long timeout = millis();
  while (!secureClient.available() && millis() - timeout < 10000) {
    delay(100);
  }

  Serial.println("Google Upload complete\n");
  secureClient.stop();
}

void autoFocusAndCapture() {
  Serial.println("\n--- Starting New AI Cycle ---");
  Serial.println("Triggering AutoFocus...");
  ov5640.autoFocusMode();

  uint32_t timeout = millis();
  while (true) {
    uint8_t status = ov5640.getFWStatus();
    if (status == FW_STATUS_S_FOCUSED) {
      Serial.println("Focus Locked!");
      break;
    } else if (millis() - timeout > 5000) {
      Serial.println("Focus Timeout - Proceeding anyway");
      break;
    }
    delay(100);
  }

  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("Camera capture failed");
    return;
  }

  // 1. Send to Local Backend for real-time AI analysis & Alerts
  uploadToLocalBackend(fb);

  // 2. Send to Google Drive for backup storage
  uploadToGoogleDrive(fb->buf, fb->len);

  esp_camera_fb_return(fb);
}

void setup() {
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
  Serial.begin(115200);

  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi connected! IP: " + WiFi.localIP().toString());

  secureClient.setInsecure(); // Required for Google Scripts
  initCamera();
  Serial.println("ESP32-CAM AI System Ready!");
}

void loop() {
  if (millis() - previousMillis >= uploadInterval) {
    previousMillis = millis();
    autoFocusAndCapture();
  }
}
