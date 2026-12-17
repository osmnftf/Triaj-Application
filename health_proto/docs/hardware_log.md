# Donanım deneme kaydı

CLAUDE.md kuralı: donanımda denenmemiş kod "çalışıyor" diye raporlanmaz. Her denemeyi buraya yazın.

| Tarih | Kart | Sensör(ler) | Firmware sürümü | Ne denendi | Sonuç | Kişi |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-10-26 | — (kart yok) | — | 0.1.0 | `health_node` + 5 sensör test sketch'i derlendi (arduino-cli 1.3.1, esp32 2.0.17, `esp32s3:CDCOnBoot=cdc`) | derleme OK; tek uyarı SparkFun kütüphanesinde `I2C_BUFFER_LENGTH redefined` (zararsız) | A |

## Doğrulanacaklar (Hafta 1-2)

Sıra ve beklenen değerler: [`../firmware/sensor_tests/README.md`](../firmware/sensor_tests/README.md).

- [x] `health_node.ino` derleniyor (arduino-esp32 sürümü: 2.0.17)
- [ ] `i2c_scan`: 0x48, 0x57, 0x68 görünüyor
- [ ] MAX30102 parmakla IR DC değeri (kalite kapısı eşiği 50 000 bu ayarlarla geçerli mi?)
- [ ] MAX30205 okuma ve deri teması sonrası ısınma süresi
- [ ] MPU6050 ölçek (hareketsizken |a| ≈ 1 g)
- [ ] INMP441 L/R pin bağlantısı (sol kanal varsayıldı) ve `>> 14` kazancı (kırpılma / sessizlik)
- [ ] `pc/link_check.py --duration 600`: 921600 baud'da 10 dk, `checksum=0 seq_boşluk=0`
- [ ] MR60BHA2: besleme voltajı ve UART çerçeve formatı (**doğrulanmadı**)
