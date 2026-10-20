# Donanım deneme kaydı

CLAUDE.md kuralı: donanımda denenmemiş kod "çalışıyor" diye raporlanmaz. Her denemeyi buraya yazın.

| Tarih | Kart | Sensör(ler) | Firmware sürümü | Ne denendi | Sonuç | Kişi |
| --- | --- | --- | --- | --- | --- | --- |
| — | — | — | 0.1.0 | Henüz denenmedi; derlenmedi | — | A |

## Doğrulanacaklar (Hafta 1-2)

- [ ] `health_node.ino` derleniyor (arduino-esp32 sürümü: __)
- [ ] MAX30102 parmakla IR DC değeri (kalite kapısı eşiği 50 000 bu ayarlarla geçerli mi?)
- [ ] MAX30205 okuma ve deri teması sonrası ısınma süresi
- [ ] MPU6050 ölçek (hareketsizken |a| ≈ 1 g)
- [ ] INMP441 L/R pin bağlantısı (sol kanal varsayıldı) ve `>> 14` kazancı (kırpılma / sessizlik)
- [ ] 921600 baud'da 10 dk kayıt, `checksum_err` ve `seq` boşlukları
- [ ] MR60BHA2: besleme voltajı ve UART çerçeve formatı (**doğrulanmadı**)
