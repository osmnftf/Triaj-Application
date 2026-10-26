// mpu6050_test.ino — MPU6050 IMU testi (sahibi: A)
//
// DURUM: DONANIMDA DENENMEDİ. Sonucu docs/hardware_log.md'ye yazın.
// Seri monitör: 115200 baud. Kayıt ayarları health_node.ino ile aynıdır (±2 g, ±250 °/s, DLPF ~44 Hz).
//
// Doğrulanacak: (1) WHO_AM_I = 0x68, (2) hareketsizken |a| ≈ 1.00 g, jiroskop ≈ 0 °/s,
// (3) sallayınca |a| ve jiroskop belirgin değişiyor (kalite kapısındaki hareket eşiği için).

#include <Arduino.h>
#include <Wire.h>

static const int PIN_SDA = 8, PIN_SCL = 9;
static const uint8_t ADDR = 0x68;

static void writeReg(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

static bool readRegs(uint8_t reg, uint8_t *buf, uint8_t n) {
  Wire.beginTransmission(ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ADDR, n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Wire.begin(PIN_SDA, PIN_SCL, 400000);
  uint8_t who = 0;
  if (!readRegs(0x75, &who, 1)) {
    Serial.println("HATA: MPU6050 cevap vermiyor (0x68). AD0 pinini ve i2c_scan'i kontrol edin.");
    while (true) delay(1000);
  }
  Serial.printf("WHO_AM_I: 0x%02X (beklenen 0x68)\n", who);
  writeReg(0x6B, 0x00);  // uyandır
  writeReg(0x1A, 0x03);  // DLPF ~44 Hz
  writeReg(0x1B, 0x00);  // ±250 °/s
  writeReg(0x1C, 0x00);  // ±2 g
  Serial.println("ax,ay,az,|a|,gx,gy,gz  (1 s ortalama, 50 Hz)");
}

void loop() {
  static uint32_t last = millis();
  static double sum[6] = {0};
  static double sumMag = 0, maxDev = 0;
  static int n = 0;

  uint8_t b[14];
  if (readRegs(0x3B, b, 14)) {
    int16_t v[7];
    for (int i = 0; i < 7; i++) v[i] = (int16_t)((b[2 * i] << 8) | b[2 * i + 1]);
    float s[6] = {v[0] / 16384.0f, v[1] / 16384.0f, v[2] / 16384.0f, v[4] / 131.0f, v[5] / 131.0f, v[6] / 131.0f};
    float mag = sqrtf(s[0] * s[0] + s[1] * s[1] + s[2] * s[2]);
    for (int i = 0; i < 6; i++) sum[i] += s[i];
    sumMag += mag;
    if (fabsf(mag - 1.0f) > maxDev) maxDev = fabsf(mag - 1.0f);
    n++;
  }
  delay(20);  // ~50 Hz

  if (millis() - last >= 1000 && n > 0) {
    Serial.printf("%.3f,%.3f,%.3f,%.3f,%.2f,%.2f,%.2f  n=%d  max||a|-1|=%.3f g\n", sum[0] / n, sum[1] / n,
                  sum[2] / n, sumMag / n, sum[3] / n, sum[4] / n, sum[5] / n, n, maxDev);
    last = millis();
    for (double &x : sum) x = 0;
    sumMag = maxDev = 0;
    n = 0;
  }
}
