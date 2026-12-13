# Doğrulama sonuçları ve sınırlılıklar (Hafta 8)

Sahibi: **A** · Hat sürümü `0.3.0` · Tarih: 2026-12-13. Sunumda A'nın ML ve veri hattı bölümünün kaynağıdır.

**Özet:** Gerçek sensörle hiçbir ölçüm yapılmadı (kart yok, [`hardware_log.md`](hardware_log.md)). Aşağıdaki
bütün sayılar simülatörden veya sentetik kohorttan gelir. Bu sayılar hattın bilinen girdiyi geri bulduğunu
ve parçaların birbirine bağlandığını gösterir. **Sensörün ya da sistemin gerçek doğruluğunu göstermez.**

## 1. Ne doğrulandı

| Ne | Nasıl | Sonuç | Kaynak |
| --- | --- | --- | --- |
| Seri çerçeve sözleşmesi | Python ↔ Node.js altın test, bozuk bayt/checksum testleri | çözücüler aynı çıktıyı veriyor, hatada yeniden senkron | `tests/test_frames.py`, `device_gateway/test/frames.test.js` |
| Nabız ve solunum çıkarımı | sentetik ızgara: 9 nabız × 6 solunum × 2 tohum × 6 koşul (648 oturum) | nabız OMH ≤ 0.39 bpm (en büyük 1.8), solunum OMH ≤ 0.07 nefes/dk; ölçüt (< 3 bpm, < 2 nefes/dk) dışı 0 | [`vitals_evaluation.md`](vitals_evaluation.md) |
| Kalite kapısı | aynı ızgara + sentetik kohort (12 katılımcı × 5 oturum) | nabızsız gürültüde 108/108 `retry` (uydurma nabız yok); kohortta hareket, parmak yok ve zayıf temas 36/36 `retry`, dinlenme 24/24 değer verdi | `vitals_evaluation.md`, [`ml_features.md`](ml_features.md) |
| Referans kıyas aracı | sentetik kohortun 24 dinlenme oturumu, "referans" = sentetik gerçek değer (cihaz değil) | nabız OMH 0.82 bpm (en büyük 1.8), SpO2 OMH 0.44 (en büyük 1.3), solunum OMH 0.26 (en büyük 0.5); 12 katılımcı | `analysis/compare_reference.py` (tablo `data/` altında, depoya girmez) |
| ML özellik hattı | 20 s pencere, 17 özellik, katılımcıya göre ayırma | 408 pencere; ayırmada aynı katılımcı iki tarafta yok | `tests/test_features.py`, `ml_features.md` |
| Uçtan uca veri hattı | simülatör → geçit → B'nin gRPC sunucusu → PostgreSQL → analiz → API → triyaj | 180/180 + 2/2 satır yazıldı, `vw_session_summary` 72 bpm / SpO2 96.9 gösterdi; B'nin dalında 2 engelleyici eksik | [`integration_check.md`](integration_check.md) |
| Testler | `pytest` (health_proto/), `npm test` (device_gateway/) | hepsi geçiyor | — |

## 2. Ne doğrulanmadı

- **Donanım:** firmware yalnızca derleniyor; I2C taraması, sensör okumaları, 921600 baud uzun süre bağlantı,
  INMP441 kazancı, MAX30205 ısınma süresi denenmedi. MR60BHA2 voltajı ve çerçeve formatı **doğrulanmadı**.
- **Gerçek oturum yok:** ölçüm protokolündeki R/M/F oturumları ve referans cihaz (parmak oksimetresi,
  termometre, sayılan nefes) kıyası yapılmadı. Referans kıyas tablosu gerçek veri için **boş**.
- **Kalite kapısı eşikleri** (IR DC 50 000, pulse PI 0.002, periyodiklik 0.3, hareket 0.03 g / 15 °/s)
  yalnızca sentetik veriyle seçildi.
- **ML katkısı:** sentetik kohortta kural tabanlı kapı görevleri zaten tam ayırıyor; sınıflandırıcının
  kurala ne kattığı ölçülemedi. Sentetik veriyle eğitilen model raporlanmaz.
- **Seri port kaynağı** ESP32 ile denenmedi; geçit yalnızca simülatörün TCP akışıyla denendi.
- **Entegrasyon** geçici bir PostgreSQL 19 ile yapıldı; ekibin kullanacağı sürüm ve kurulumla tekrarlanmalı.

## 3. Sınırlılıklar

1. **Sentetik veri kendi varsayımlarımızı sınar.** Bozulmalar (DC düşüşü, IMU hareketi, periyodiklik kaybı)
   kuralların aradığı şeylerle aynı yoldan üretildi. Bu yüzden sentetik verideki yüksek uyum beklenen bir
   sonuç; gerçek doğruluk için kanıt değil.
2. **SpO2 kalibre değil** (110 − 25R genel katsayı). Referans oksimetreyle kalibre edilmeden kırmızı bayrak
   kuralında tek başına kullanılmamalı (analiz şablonu kural 3).
3. **Deri sıcaklığı vücut sıcaklığı değil.** Ateş eşiği olarak doğrudan kullanılamaz; sensör ısınırken
   güven düşürülüyor.
4. **Küçük örneklem.** Gerçek oturum yapılsa da planlanan katılımcı sayısı küçüktür; sonuçlar ön bulgu
   olarak sunulmalı, genel doğruluk iddiası yapılmamalı. ML test verisi katılımcıya göre ayrılır.
5. **Ham sinyal DB'de değil.** B'nin şeması türetilmiş değerleri tutuyor. Ham PPG kayıt dosyasında ve
   geçidin `--grpc` akışında. Analizi sonradan tekrarlamak için kayıt dosyası gerekir. Ölçüm verisi
   herkese açık depoya konmaz.
6. **Konfor ve hareket.** Ölçüm 60 s hareketsiz durmayı gerektiriyor. Hareketli bölüm atılıyor, 20 s'den
   kısa hareketsiz bölüm kalırsa sonuç "tekrar ölçün" oluyor.
7. **Tıbbi cihaz değil.** Çıktı teşhis değildir; yalnızca `normal / izle / doktora başvurun` ve gerekçe
   (triyaj C'nin kural motoru ve ajanında).

## 4. Kart gelirse (sırasıyla)

`firmware/sensor_tests` → `pc/link_check.py --duration 600` → protokole göre ekip oturumları (S900–S999
dışı gerçek kodlar, `--consent`) → `pc/reference.py` ile referans değerleri →
`analysis/compare_reference.py --source hardware` → bu belgedeki 1. ve 2. bölümü güncelle →
`hardware_log.md`'ye kart ve sensörlerle birlikte kaydet.
