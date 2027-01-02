// PharmaTwin Component 2 - ESP32-C3 cold-chain logger (reference firmware).
//
// Uploads readings straight to the app's Supabase project through the
// database function cold_chain_ingest_readings (migration
// 20261204000000_cold_chain_direct_ingest.sql), so no laptop or backend has to
// be reachable during a trip. The function checks this device's own key and
// files every reading under the trip that used the device at that time.
//
// Fill in the four settings below. Never put the Supabase secret /
// service_role key here, and keep the filled-in sketch out of git.
//
// Libraries: DHT sensor library, ArduinoJson (7.x), TinyGPSPlus.
// ESP32-C3: Tools -> USB CDC On Boot -> Enabled, to see the Serial Monitor.

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <TinyGPSPlus.h>
#include <time.h>
#include <math.h>

// ========== SETTINGS ==========
const char* WIFI_SSID     = "YOUR_WIFI";
const char* WIFI_PASS     = "YOUR_WIFI_PASSWORD";
const char* SUPABASE_URL  = "https://uiqnjpotvebqekkexygr.supabase.co/rest/v1/rpc/cold_chain_ingest_readings";
const char* SUPABASE_KEY  = "sb_publishable_...";   // the project's PUBLISHABLE key
const char* DEVICE_ID     = "ESP32-C3";             // exactly as in Cold Chain -> Devices
const char* DEVICE_KEY    = "ccd_...";              // this device's key (Devices -> rotate key)

#define DHT_PIN 5
#define DHT_TYPE DHT22
// GPS wiring (crossed): GPS TX -> GPS_RX_PIN, GPS RX -> GPS_TX_PIN.
#define GPS_RX_PIN 20
#define GPS_TX_PIN 21

const unsigned long INTERVAL_MS   = 60000;   // one reading a minute
const unsigned long WIFI_RETRY_MS = 10000;
const unsigned long GPS_LOG_MS    = 10000;   // GPS status on the Serial Monitor
const int BUFFER_MAX = 300;                  // 5 hours of readings while offline
const int BATCH_MAX  = 50;                   // the function accepts up to 300

DHT dht(DHT_PIN, DHT_TYPE);
TinyGPSPlus gps;
HardwareSerial gpsSerial(1);

// ========== OFFLINE BUFFER ==========
struct Reading {
  time_t recordedAt;
  float temperature, humidity;      // NAN = not measured
  bool hasGps;
  double lat, lng;
  float speed;
};
Reading buffer[BUFFER_MAX];
int bufferCount = 0;

unsigned long lastSample = 0, lastWiFiAttempt = 0, lastGpsLog = 0;
bool firstSample = true;

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.println("Connecting to WiFi...");
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);   // helps some ESP32-C3 boards connect
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  lastWiFiAttempt = millis();
}

bool timeReady() { return time(nullptr) > 1700000000; }

// ISO 8601 in UTC, e.g. 2026-12-03T10:00:00Z (the sensor time of the reading).
String isoTime(time_t t) {
  struct tm utc;
  gmtime_r(&t, &utc);
  char text[25];
  strftime(text, sizeof(text), "%Y-%m-%dT%H:%M:%SZ", &utc);
  return String(text);
}

void logGps() {
  Serial.printf("GPS: chars=%lu sentences=%lu sats=%d fix=%s\n",
                gps.charsProcessed(), gps.passedChecksum(),
                gps.satellites.isValid() ? (int) gps.satellites.value() : 0,
                gps.location.isValid() ? "yes" : "no");
}

// Take one reading into the buffer (oldest dropped when full).
void sample() {
  Reading r;
  r.recordedAt = time(nullptr);
  r.temperature = dht.readTemperature();
  r.humidity = dht.readHumidity();
  r.hasGps = gps.location.isValid() && gps.location.age() < 10000;
  r.lat = gps.location.lat();
  r.lng = gps.location.lng();
  r.speed = gps.speed.kmph();

  if (isnan(r.temperature) && isnan(r.humidity) && !r.hasGps) {
    Serial.println("ERROR: no valid DHT22 or GPS data - check wiring.");
    return;
  }
  if (bufferCount == BUFFER_MAX) {
    memmove(buffer, buffer + 1, sizeof(Reading) * (BUFFER_MAX - 1));
    bufferCount--;
  }
  buffer[bufferCount++] = r;
  Serial.printf("\nReading: %.2f C, %.2f %%, GPS %s  (buffered: %d)\n",
                r.temperature, r.humidity, r.hasGps ? "fix" : "no fix", bufferCount);
}

// Upload the buffer in batches. Drop readings on 2xx/4xx (stored, duplicate or
// never acceptable), keep them on 5xx or no answer and retry later.
void upload() {
  while (bufferCount > 0) {
    int n = min(bufferCount, BATCH_MAX);
    JsonDocument doc;
    doc["p_device_code"] = DEVICE_ID;
    doc["p_device_key"] = DEVICE_KEY;
    JsonArray list = doc["p_readings"].to<JsonArray>();
    for (int i = 0; i < n; i++) {
      JsonObject o = list.add<JsonObject>();
      o["device_id"] = DEVICE_ID;
      o["recorded_at"] = isoTime(buffer[i].recordedAt);
      if (isnan(buffer[i].temperature)) o["temperature"] = nullptr; else o["temperature"] = round(buffer[i].temperature * 100) / 100.0;
      if (isnan(buffer[i].humidity))    o["humidity"] = nullptr;    else o["humidity"] = round(buffer[i].humidity * 100) / 100.0;
      if (buffer[i].hasGps) {
        o["lat"] = serialized(String(buffer[i].lat, 6));
        o["lng"] = serialized(String(buffer[i].lng, 6));
        o["speed_kmh"] = round(buffer[i].speed * 100) / 100.0;
      } else {
        o["lat"] = nullptr;
        o["lng"] = nullptr;
        o["speed_kmh"] = nullptr;
      }
    }
    String body;
    serializeJson(doc, body);

    WiFiClientSecure client;
    client.setInsecure();   // simplest HTTPS; pin Supabase's root CA for production use
    HTTPClient http;
    http.setTimeout(15000);
    if (!http.begin(client, SUPABASE_URL)) { Serial.println("ERROR: cannot start HTTPS"); return; }
    http.addHeader("Content-Type", "application/json");
    http.addHeader("apikey", SUPABASE_KEY);
    int code = http.POST(body);
    String response = code > 0 ? http.getString() : http.errorToString(code);
    http.end();

    Serial.printf("HTTP %d: %s\n", code, response.c_str());
    if (code <= 0 || code >= 500) {
      Serial.println("Upload failed - will retry (no internet or Supabase unavailable).");
      return;
    }
    if (code == 401 || code == 403) Serial.println("Check SUPABASE_KEY (publishable), DEVICE_ID and DEVICE_KEY.");
    if (code == 404) Serial.println("404: apply migration 20261204000000 and reload the schema (notify pgrst).");
    // 200: see "accepted" and "rejected"; e.g. "no trip of this device was in progress" means start the trip first.
    memmove(buffer, buffer + n, sizeof(Reading) * (bufferCount - n));
    bufferCount -= n;
  }
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n=== ESP32-C3 COLD CHAIN TRACKER (Supabase) ===");
  dht.begin();
  gpsSerial.begin(9600, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
  connectWiFi();
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");   // UTC
}

void loop() {
  while (gpsSerial.available() > 0) gps.encode(gpsSerial.read());

  if (millis() - lastGpsLog >= GPS_LOG_MS) {
    lastGpsLog = millis();
    logGps();
  }

  static bool wasConnected = false;
  bool connected = WiFi.status() == WL_CONNECTED;
  if (!connected && millis() - lastWiFiAttempt >= WIFI_RETRY_MS) connectWiFi();
  if (connected && !wasConnected) {
    Serial.print("WiFi connected, ESP32 IP: ");
    Serial.println(WiFi.localIP());
  }
  if (!connected && wasConnected) Serial.println("WiFi connection lost - readings are buffered.");
  wasConnected = connected;

  // Sample once the clock is set (needs WiFi once), then every INTERVAL_MS - also offline.
  if (timeReady() && (firstSample || millis() - lastSample >= INTERVAL_MS)) {
    firstSample = false;
    lastSample = millis();
    sample();
    if (connected) upload();
  }
  delay(2);
}
