// max30205_test.ino — MAX30205 deri sıcaklığı testi (sahibi: A)
//
// DURUM: DONANIMDA DENENMEDİ. Sonucu docs/hardware_log.md'ye yazın.
// Seri monitör: 115200 baud. Okuma health_node.ino ile aynıdır (reg 0x00, 1 LSB = 1/256 °C).
//
// Doğrulanacak: (1) oda sıcaklığında makul değer (referans termometreyle kıyaslayın),
// (2) deriye temas ettirildikten sonra değerin oturma süresi (ölçüm protokolündeki ısınma süresi
// buna göre ayarlanır), (3) okuma hatası olmuyor.

#include <Arduino.h>
#include <Wire.h>

static const int PIN_SDA = 8, PIN_SCL = 9;
static const uint8_t ADDR_MAX30205 = 0x48;

static bool readRegs(uint8_t reg, uint8_t *buf, uint8_t n) {
  Wire.beginTransmission(ADDR_MAX30205);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ADDR_MAX30205, n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Wire.begin(PIN_SDA, PIN_SCL, 400000);
  uint8_t cfg;
  if (!readRegs(0x01, &cfg, 1)) {
    Serial.println("HATA: MAX30205 cevap vermiyor (0x48). A0-A2 adres pinlerini kontrol edin.");
    while (true) delay(1000);
  }
  Serial.printf("MAX30205 config reg: 0x%02X (0x00 = surekli donusum)\n", cfg);
  Serial.println("t_s,temp_c,degisim_10s");
}

void loop() {
  static float history[20];
  static int idx = 0, filled = 0;
  static uint32_t errors = 0;
  uint8_t b[2];
  if (readRegs(0x00, b, 2)) {
    float t = (int16_t)((b[0] << 8) | b[1]) * 0.00390625f;
    float delta = filled == 20 ? t - history[idx] : NAN;  // 20 × 500 ms = 10 s önceki değere göre
    history[idx] = t;
    idx = (idx + 1) % 20;
    if (filled < 20) filled++;
    Serial.printf("%.1f,%.3f,%.3f\n", millis() / 1000.0f, t, delta);
  } else {
    Serial.printf("okuma hatasi (%lu)\n", (unsigned long)++errors);
  }
  delay(500);
}
