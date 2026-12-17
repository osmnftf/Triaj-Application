// health_node.ino — ESP32-S3 sensör düğümü (sahibi: A, destek: B)
//
// DURUM: DONANIMDA DENENMEDİ. Derleniyor: arduino-cli 1.3.1, esp32:esp32@2.0.17,
//        FQBN esp32:esp32:esp32s3:CDCOnBoot=cdc (2026-10-26).
// Denendiğinde hangi kart/sensörle denendiği docs/hardware_log.md'ye yazılmalı.
//
// Akış: sensörler → seri çerçeve (docs/serial_protocol.md) → USB → PC collector / cihaz geçidi.
//   HELLO   (0) JSON, açılışta ve her 5 s'de
//   SENSORS (1) JSON, her 250 ms: 25 PPG örneği (100 Hz), ~12-13 IMU örneği (50 Hz), sıcaklık
//   AUDIO   (2) PCM16 LE 16 kHz, 512 örnek/çerçeve (ayrı FreeRTOS görevi, çekirdek 0)
//   RADAR   (3) ham UART baytları (ENABLE_RADAR=1 ise; MR60BHA2 voltaj/çerçeve DOĞRULANMADI)
//
// Kütüphane: SparkFun MAX3010x Pulse and Proximity Sensor Library.
// Çekirdek: arduino-esp32 2.x için yazıldı (eski I2S sürücüsü driver/i2s.h). 3.x'te bu sürücü
// "deprecated" uyarısı verir; çalışmazsa ESP_I2S kütüphanesine geçilmeli.

#include <Arduino.h>
#include <Wire.h>
#include <driver/i2s.h>
#include "MAX30105.h"

#define FW_VERSION "0.1.0"
#define ENABLE_RADAR 0

// --- Pinler (CLAUDE.md) ------------------------------------------------------
static const int PIN_SDA = 8, PIN_SCL = 9;
static const int PIN_I2S_BCLK = 4, PIN_I2S_WS = 5, PIN_I2S_SD = 6;
static const int PIN_RADAR_RX = 18, PIN_RADAR_TX = 17;

// --- I2C adresleri -----------------------------------------------------------
static const uint8_t ADDR_MAX30205 = 0x48;
static const uint8_t ADDR_MPU6050 = 0x68;
// MAX30102 = 0x57 (kütüphane içinde)

// --- Örnekleme -----------------------------------------------------------------
static const uint32_t FRAME_MS = 250;
static const uint32_t IMU_PERIOD_MS = 20;      // 50 Hz
static const uint32_t HELLO_PERIOD_MS = 5000;
static const int PPG_FS = 100;                 // 400 Hz / sampleAverage 4
static const int IMU_FS = 50;
static const int AUDIO_FS = 16000;
static const int AUDIO_CHUNK = 512;
static const int AUDIO_SHIFT = 14;             // 32 bit yuva → PCM16; kazanç DOĞRULANMADI (inmp441_test)
static const int MAX_PPG = 40;                 // çerçeve başına tampon (beklenen 25)
static const int MAX_IMU = 20;                 // çerçeve başına tampon (beklenen 12-13)

// --- Seri çerçeve ----------------------------------------------------------------
enum FrameType : uint8_t { FT_HELLO = 0, FT_SENSORS = 1, FT_AUDIO = 2, FT_RADAR = 3 };
static SemaphoreHandle_t txMutex;

static void sendFrame(uint8_t type, const uint8_t *payload, uint16_t len) {
  uint8_t hdr[5] = {0xA5, 0x5A, type, (uint8_t)(len & 0xFF), (uint8_t)(len >> 8)};
  uint8_t x = type ^ hdr[3] ^ hdr[4];
  for (uint16_t i = 0; i < len; i++) x ^= payload[i];
  xSemaphoreTake(txMutex, portMAX_DELAY);
  Serial.write(hdr, sizeof(hdr));
  Serial.write(payload, len);
  Serial.write(&x, 1);
  xSemaphoreGive(txMutex);
}

// --- Sensör durumları ----------------------------------------------------------
static MAX30105 ppg;
static bool hasPpg = false, hasTemp = false, hasImu = false, hasMic = false;

static uint32_t ppgIr[MAX_PPG], ppgRed[MAX_PPG];
static int nPpg = 0;
static float imuBuf[MAX_IMU][6];
static int nImu = 0;
static uint32_t seq = 0;

static bool i2cPresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

static void writeReg(uint8_t addr, uint8_t reg, uint8_t val) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

static bool readRegs(uint8_t addr, uint8_t reg, uint8_t *buf, uint8_t n) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(addr, n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}

// MAX30205: sıcaklık reg 0x00, 16 bit, 1 LSB = 0.00390625 °C (sürekli dönüşüm, varsayılan)
static bool readTemp(float *out) {
  uint8_t b[2];
  if (!readRegs(ADDR_MAX30205, 0x00, b, 2)) return false;
  *out = (int16_t)((b[0] << 8) | b[1]) * 0.00390625f;
  return true;
}

// MPU6050: ±2 g (16384 LSB/g), ±250 °/s (131 LSB/(°/s))
static void imuInit() {
  writeReg(ADDR_MPU6050, 0x6B, 0x00);  // PWR_MGMT_1: uyandır
  writeReg(ADDR_MPU6050, 0x1A, 0x03);  // CONFIG: DLPF ~44 Hz
  writeReg(ADDR_MPU6050, 0x1B, 0x00);  // GYRO_CONFIG ±250
  writeReg(ADDR_MPU6050, 0x1C, 0x00);  // ACCEL_CONFIG ±2 g
}

static void imuSample() {
  uint8_t b[14];
  if (nImu >= MAX_IMU || !readRegs(ADDR_MPU6050, 0x3B, b, 14)) return;
  int16_t v[7];
  for (int i = 0; i < 7; i++) v[i] = (int16_t)((b[2 * i] << 8) | b[2 * i + 1]);
  float *o = imuBuf[nImu++];
  o[0] = v[0] / 16384.0f; o[1] = v[1] / 16384.0f; o[2] = v[2] / 16384.0f;   // v[3] = sıcaklık, atla
  o[3] = v[4] / 131.0f;   o[4] = v[5] / 131.0f;   o[5] = v[6] / 131.0f;
}

static void ppgPoll() {
  ppg.check();
  while (ppg.available()) {
    if (nPpg < MAX_PPG) {
      ppgRed[nPpg] = ppg.getFIFORed();
      ppgIr[nPpg] = ppg.getFIFOIR();
      nPpg++;
    }
    ppg.nextSample();
  }
}

// --- JSON (ArduinoJson bağımlılığı olmadan, sabit tampon) -------------------------
static char json[3072];
static size_t jlen;

static void jput(const char *fmt, ...) {
  if (jlen >= sizeof(json)) return;
  va_list ap;
  va_start(ap, fmt);
  int n = vsnprintf(json + jlen, sizeof(json) - jlen, fmt, ap);
  va_end(ap);
  if (n > 0) jlen += n;
}

static void sendHello() {
  jlen = 0;
  jput("{\"device\":\"health_node\",\"fw\":\"%s\",\"ppg_fs\":%d,\"imu_fs\":%d,\"audio_fs\":%d,\"frame_ms\":%lu,",
       FW_VERSION, PPG_FS, IMU_FS, AUDIO_FS, (unsigned long)FRAME_MS);
  jput("\"sensors\":{\"max30102\":%s,\"max30205\":%s,\"mpu6050\":%s,\"inmp441\":%s,\"mr60bha2\":%s}}",
       hasPpg ? "true" : "false", hasTemp ? "true" : "false", hasImu ? "true" : "false",
       hasMic ? "true" : "false", ENABLE_RADAR ? "true" : "false");
  if (jlen < sizeof(json)) sendFrame(FT_HELLO, (const uint8_t *)json, jlen);
}

static void putFloatArray(const char *key, int col, int prec) {
  jput("\"%s\":[", key);
  for (int i = 0; i < nImu; i++) jput(i ? ",%.*f" : "%.*f", prec, imuBuf[i][col]);
  jput("]");
}

static void sendSensors() {
  jlen = 0;
  jput("{\"t\":%lu,\"seq\":%lu,\"ppg\":{\"ir\":[", (unsigned long)millis(), (unsigned long)seq++);
  for (int i = 0; i < nPpg; i++) jput(i ? ",%lu" : "%lu", (unsigned long)ppgIr[i]);
  jput("],\"red\":[");
  for (int i = 0; i < nPpg; i++) jput(i ? ",%lu" : "%lu", (unsigned long)ppgRed[i]);
  jput("]},\"imu\":{");
  putFloatArray("ax", 0, 4); jput(","); putFloatArray("ay", 1, 4); jput(","); putFloatArray("az", 2, 4); jput(",");
  putFloatArray("gx", 3, 2); jput(","); putFloatArray("gy", 4, 2); jput(","); putFloatArray("gz", 5, 2);
  float t;
  if (hasTemp && readTemp(&t)) jput("},\"temp_c\":%.3f}", t);
  else jput("},\"temp_c\":null}");
  nPpg = 0;
  nImu = 0;
  if (jlen < sizeof(json)) sendFrame(FT_SENSORS, (const uint8_t *)json, jlen);  // taşarsa çerçeve atlanır (seq boşluğu)
}

// --- Ses (INMP441, I2S) -------------------------------------------------------------
static bool micInit() {
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
  cfg.sample_rate = AUDIO_FS;
  cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  cfg.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;   // L/R pini GND'ye bağlı varsayıldı
  cfg.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  cfg.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  cfg.dma_buf_count = 8;
  cfg.dma_buf_len = 256;
  i2s_pin_config_t pins = {};
  pins.mck_io_num = I2S_PIN_NO_CHANGE;
  pins.bck_io_num = PIN_I2S_BCLK;
  pins.ws_io_num = PIN_I2S_WS;
  pins.data_out_num = I2S_PIN_NO_CHANGE;
  pins.data_in_num = PIN_I2S_SD;
  if (i2s_driver_install(I2S_NUM_0, &cfg, 0, nullptr) != ESP_OK) return false;
  return i2s_set_pin(I2S_NUM_0, &pins) == ESP_OK;
}

static void audioTask(void *) {
  static int32_t raw[AUDIO_CHUNK];
  static int16_t pcm[AUDIO_CHUNK];
  for (;;) {
    size_t got = 0;
    if (i2s_read(I2S_NUM_0, raw, sizeof(raw), &got, portMAX_DELAY) != ESP_OK || got != sizeof(raw)) continue;
    for (int i = 0; i < AUDIO_CHUNK; i++) {
      // 24 bit veri 32 bit yuvanın üstünde; >>14 = +6 dB kazanç (DOĞRULANMADI, kayda göre ayarlanacak)
      int32_t s = raw[i] >> AUDIO_SHIFT;
      pcm[i] = (int16_t)(s > 32767 ? 32767 : s < -32768 ? -32768 : s);
    }
    sendFrame(FT_AUDIO, (const uint8_t *)pcm, sizeof(pcm));
  }
}

// --- Kurulum / döngü ------------------------------------------------------------------
void setup() {
  Serial.setTxBufferSize(16384);
  Serial.begin(921600);
  txMutex = xSemaphoreCreateMutex();
  Wire.begin(PIN_SDA, PIN_SCL, 400000);

  hasPpg = ppg.begin(Wire, I2C_SPEED_FAST);
  if (hasPpg) {
    // ledBrightness, sampleAverage, ledMode(2=Red+IR), sampleRate, pulseWidth, adcRange
    ppg.setup(60, 4, 2, 400, 411, 16384);
  }
  hasTemp = i2cPresent(ADDR_MAX30205);
  hasImu = i2cPresent(ADDR_MPU6050);
  if (hasImu) imuInit();
  hasMic = micInit();
  if (hasMic) xTaskCreatePinnedToCore(audioTask, "audio", 4096, nullptr, 2, nullptr, 0);
#if ENABLE_RADAR
  Serial1.begin(115200, SERIAL_8N1, PIN_RADAR_RX, PIN_RADAR_TX);  // baud DOĞRULANMADI
#endif
  sendHello();
}

void loop() {
  static uint32_t lastFrame = millis(), lastImu = millis(), lastHello = millis();
  uint32_t now = millis();

  if (hasPpg) ppgPoll();
  if (hasImu && now - lastImu >= IMU_PERIOD_MS) {
    lastImu += IMU_PERIOD_MS;
    imuSample();
  }
  if (now - lastFrame >= FRAME_MS) {
    lastFrame += FRAME_MS;
    sendSensors();
  }
  if (now - lastHello >= HELLO_PERIOD_MS) {
    lastHello = now;
    sendHello();
  }
#if ENABLE_RADAR
  static uint8_t rbuf[256];
  int n = Serial1.available();
  if (n > 0) {
    n = Serial1.readBytes(rbuf, n > (int)sizeof(rbuf) ? sizeof(rbuf) : n);
    sendFrame(FT_RADAR, rbuf, n);
  }
#endif
  delay(1);
}
