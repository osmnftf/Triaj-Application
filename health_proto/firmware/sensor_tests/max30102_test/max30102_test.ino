// max30102_test.ino — MAX30102 PPG testi (sahibi: A)
//
// DURUM: DONANIMDA DENENMEDİ. Sonucu docs/hardware_log.md'ye yazın.
// Kütüphane: SparkFun MAX3010x. Ayarlar health_node.ino ile aynıdır (100 Hz efektif).
// Seri monitör: 115200 baud.
//
// PLOTTER 0: saniyede bir özet (örnek sayısı, IR/kırmızı DC, AC tepe-tepe, parmak var mı)
// PLOTTER 1: her örnek "ir:..,red:.." (Arduino Serial Plotter ile nabız dalgasını görmek için)
//
// Doğrulanacak: (1) saniyede ~100 örnek, (2) parmakla IR DC değeri — kalite kapısı eşiği
// 50 000 bu ayarlarla geçerli mi, (3) parmak yokken değerler, (4) dalgada nabız görünüyor mu.

#include <Arduino.h>
#include <Wire.h>
#include "MAX30105.h"

#define PLOTTER 0

static const int PIN_SDA = 8, PIN_SCL = 9;
static const uint32_t FINGER_IR_THRESHOLD = 50000;  // analiz tarafındaki eşikle aynı tutun

static MAX30105 ppg;

void setup() {
  Serial.begin(115200);
  delay(1500);
  Wire.begin(PIN_SDA, PIN_SCL, 400000);
  if (!ppg.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("HATA: MAX30102 bulunamadi (0x57). Kablolamayi ve i2c_scan'i kontrol edin.");
    while (true) delay(1000);
  }
  Serial.printf("MAX30102 part id: 0x%02X rev: 0x%02X\n", ppg.readPartID(), ppg.getRevisionID());
  // ledBrightness, sampleAverage, ledMode(2=Red+IR), sampleRate, pulseWidth, adcRange
  ppg.setup(60, 4, 2, 400, 411, 16384);
  ppg.enableDIETEMPRDY();
}

void loop() {
  static uint32_t windowStart = millis();
  static uint32_t n = 0;
  static uint64_t sumIr = 0, sumRed = 0;
  static uint32_t minIr = UINT32_MAX, maxIr = 0;

  ppg.check();
  while (ppg.available()) {
    uint32_t red = ppg.getFIFORed();
    uint32_t ir = ppg.getFIFOIR();
    ppg.nextSample();
#if PLOTTER
    Serial.printf("ir:%lu,red:%lu\n", (unsigned long)ir, (unsigned long)red);
#endif
    n++;
    sumIr += ir;
    sumRed += red;
    if (ir < minIr) minIr = ir;
    if (ir > maxIr) maxIr = ir;
  }

#if !PLOTTER
  uint32_t now = millis();
  if (now - windowStart >= 1000) {
    uint32_t dcIr = n ? sumIr / n : 0, dcRed = n ? sumRed / n : 0;
    Serial.printf("t=%lus n=%lu/s  IR dc=%lu ac_pp=%lu  RED dc=%lu  parmak=%s  kristal=%.2fC\n",
                  (unsigned long)(now / 1000), (unsigned long)n, (unsigned long)dcIr,
                  (unsigned long)(n ? maxIr - minIr : 0), (unsigned long)dcRed,
                  dcIr > FINGER_IR_THRESHOLD ? "VAR" : "yok", ppg.readTemperature());
    windowStart = now;
    n = 0;
    sumIr = sumRed = 0;
    minIr = UINT32_MAX;
    maxIr = 0;
  }
#endif
}
