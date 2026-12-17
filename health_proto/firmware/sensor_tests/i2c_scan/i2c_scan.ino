// i2c_scan.ino — I2C hattındaki cihazları listeler (sahibi: A)
//
// DURUM: DONANIMDA DENENMEDİ. Sonucu docs/hardware_log.md'ye yazın.
// Seri monitör: 115200 baud. Beklenen: 0x48 MAX30205, 0x57 MAX30102, 0x68 MPU6050.

#include <Arduino.h>
#include <Wire.h>

static const int PIN_SDA = 8, PIN_SCL = 9;

static const char *deviceName(uint8_t addr) {
  switch (addr) {
    case 0x48: return "MAX30205 (sicaklik)";
    case 0x57: return "MAX30102 (PPG/SpO2)";
    case 0x68: return "MPU6050 (IMU, AD0=GND)";
    case 0x69: return "MPU6050 (IMU, AD0=VCC) - firmware 0x68 bekliyor!";
    default: return "bilinmiyor";
  }
}

void setup() {
  Serial.begin(115200);
  delay(1500);  // USB CDC açılsın
  Wire.begin(PIN_SDA, PIN_SCL, 100000);  // tarama için yavaş hız
  Serial.printf("i2c_scan: SDA=%d SCL=%d\n", PIN_SDA, PIN_SCL);
}

void loop() {
  int found = 0;
  bool want48 = false, want57 = false, want68 = false;
  Serial.println("--- I2C taramasi ---");
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("  0x%02X  %s\n", addr, deviceName(addr));
      found++;
      want48 |= addr == 0x48;
      want57 |= addr == 0x57;
      want68 |= addr == 0x68;
    }
  }
  Serial.printf("%d cihaz bulundu. Eksik: %s%s%s%s\n", found,
                want48 ? "" : "MAX30205 ", want57 ? "" : "MAX30102 ", want68 ? "" : "MPU6050 ",
                (want48 && want57 && want68) ? "yok" : "");
  delay(3000);
}
