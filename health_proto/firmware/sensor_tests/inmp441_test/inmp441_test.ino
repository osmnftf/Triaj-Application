// inmp441_test.ino — INMP441 I2S mikrofon testi (sahibi: A)
//
// DURUM: DONANIMDA DENENMEDİ. Sonucu docs/hardware_log.md'ye yazın.
// Seri monitör: 115200 baud. I2S ayarları health_node.ino ile aynıdır (arduino-esp32 2.x, driver/i2s.h).
//
// Saniyede bir: >>14 sonrası PCM16'nın RMS, tepe ve DC değeri, kırpılan örnek sayısı, sıfır örnek oranı.
// Doğrulanacak: (1) sessiz odada RMS küçük ama sıfır değil (hepsi 0 ise L/R pini veya kablolama yanlış),
// (2) mikrofona yakın konuşunca/nefes verince RMS belirgin artıyor, (3) normal seste kırpılma yok
// (çok kırpılma varsa kaydırmayı 14'ten büyütün; çok sessizse küçültün — firmware'de AUDIO_SHIFT).

#include <Arduino.h>
#include <driver/i2s.h>

static const int PIN_I2S_BCLK = 4, PIN_I2S_WS = 5, PIN_I2S_SD = 6;
static const int AUDIO_FS = 16000;
static const int CHUNK = 512;
static const int SHIFT = 14;

void setup() {
  Serial.begin(115200);
  delay(1500);
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
  cfg.sample_rate = AUDIO_FS;
  cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  cfg.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;  // L/R pini GND varsayıldı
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
  if (i2s_driver_install(I2S_NUM_0, &cfg, 0, nullptr) != ESP_OK || i2s_set_pin(I2S_NUM_0, &pins) != ESP_OK) {
    Serial.println("HATA: I2S surucusu kurulamadi.");
    while (true) delay(1000);
  }
  Serial.printf("INMP441: BCLK=%d WS=%d SD=%d fs=%d shift=%d\n", PIN_I2S_BCLK, PIN_I2S_WS, PIN_I2S_SD, AUDIO_FS, SHIFT);
}

void loop() {
  static int32_t raw[CHUNK];
  static uint32_t samples = 0, clipped = 0, zeros = 0;
  static double sum = 0, sumSq = 0;
  static int32_t peak = 0;
  static uint32_t last = millis();

  size_t got = 0;
  if (i2s_read(I2S_NUM_0, raw, sizeof(raw), &got, portMAX_DELAY) != ESP_OK) return;
  for (size_t i = 0; i < got / sizeof(int32_t); i++) {
    int32_t s = raw[i] >> SHIFT;
    if (s > 32767 || s < -32768) clipped++;
    if (raw[i] == 0) zeros++;
    s = s > 32767 ? 32767 : s < -32768 ? -32768 : s;
    sum += s;
    sumSq += (double)s * s;
    if (abs(s) > peak) peak = abs(s);
    samples++;
  }

  if (millis() - last >= 1000 && samples > 0) {
    double mean = sum / samples;
    double rms = sqrt(sumSq / samples - mean * mean);
    Serial.printf("n=%lu/s  rms=%.0f  tepe=%ld  dc=%.0f  kirpilan=%lu  sifir=%.0f%%\n", (unsigned long)samples, rms,
                  (long)peak, mean, (unsigned long)clipped, 100.0 * zeros / samples);
    last = millis();
    samples = clipped = zeros = 0;
    sum = sumSq = 0;
    peak = 0;
  }
}
