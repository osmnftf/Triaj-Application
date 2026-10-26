# Sensör testleri (tek tek)

Sahibi: **A**. Her sensörü `health_node` firmware'inden önce ayrı ayrı doğrulamak için küçük sketch'ler.
Ayarlar (pinler, örnekleme, ölçek) `health_node.ino` ile aynıdır; bir sensör burada çalışıyorsa ana firmware'de
de aynı kodla okunuyor demektir. Sonuçları [`../../docs/hardware_log.md`](../../docs/hardware_log.md)'ye yazın.

Kart: ESP32-S3 (arduino-esp32 **2.0.x**), seri monitör **115200** baud (ana firmware 921600).
Pinler: I2C SDA=8, SCL=9 · I2S BCLK=4, WS=5, SD=6.

| Sıra | Sketch | Doğrulanacak | Beklenen |
| --- | --- | --- | --- |
| 1 | `i2c_scan` | I2C kablolama | 0x48, 0x57, 0x68 listelenir |
| 2 | `max30102_test` | PPG örnekleme ve parmak DC'si | ~100 örnek/s; parmakla IR DC > 50 000 (eşik doğrulanacak), parmaksız çok düşük; `PLOTTER 1` ile nabız dalgası görünür |
| 3 | `max30205_test` | deri sıcaklığı ve ısınma süresi | odada ortam sıcaklığı; deriye değince 30–60 s içinde oturur (`degisim_10s` ≈ 0) |
| 4 | `mpu6050_test` | ölçek ve gürültü | WHO_AM_I 0x68; hareketsiz `|a|` ≈ 1.00 g, jiroskop ≈ 0 |
| 5 | `inmp441_test` | I2S, L/R pini, kazanç | sessizde küçük RMS (hepsi 0 değil), nefeste artar, kırpılma yok |
| 6 | `../health_node` + `pc/link_check.py` | hepsi birlikte, çerçeve akışı | tüm satırlar `OK`; 10 dk'da `checksum=0 seq_boşluk=0` |

## Derleme ve yükleme (arduino-cli)

```bash
arduino-cli core install esp32:esp32@2.0.17
arduino-cli lib install "SparkFun MAX3010x Pulse and Proximity Sensor Library"

FQBN=esp32:esp32:esp32s3:CDCOnBoot=cdc
arduino-cli compile --fqbn $FQBN firmware/sensor_tests/i2c_scan
arduino-cli upload  --fqbn $FQBN -p COM5 firmware/sensor_tests/i2c_scan
arduino-cli monitor -p COM5 -c baudrate=115200
```

`CDCOnBoot=cdc`: kartın yerel USB portu kullanılıyorsa `Serial` USB CDC'ye gider. Kartta ayrı bir USB-UART
(CH340/CP210x) portu kullanılıyorsa bu seçeneği kaldırın. Arduino IDE'de: Araçlar → USB CDC On Boot → Enabled.

## Sık sorunlar

- `i2c_scan` hiçbir şey bulmuyor: SDA/SCL yer değiştirmiş olabilir; modüllerde pull-up direnci var mı bakın.
- MPU6050 0x69'da: AD0 pini VCC'ye bağlı; GND'ye alın (firmware 0x68 bekliyor).
- INMP441 hep 0: L/R pini GND'ye bağlı değil (sağ kanala düşüyor) veya SD/WS karışmış.
- MAX30102 bulunmuyor ama i2c_scan 0x57 görüyor: bazı klon modüllerin part id'si farklı olabilir; part id'yi kaydedin.
