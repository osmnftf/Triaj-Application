# Analiz sonuç şablonu (sözleşme v1.0)

Sahibi: **A** · Bekleyen: **C** (ajan araçları), **B** (rapor servisi) · Durum: **v1.0 sabitleme adayı**
(Hafta 3, 2026-11-14) — A tarafında donduruldu ve sözleşme testine bağlandı; C ve B'nin onayı Trello
kartında bekleniyor. Onaydan sonra alan eklemek/çıkarmak `schema_version` artışı ve `decisions.md` kaydı ister;
eşik ve yöntem ayarları (`pipeline_version`) şemayı değiştirmez. `quality.metrics` açık bir sözlüktür
(sayı veya null); yeni ölçüt eklemek şema sürümünü değiştirmez (0.3.0: `pulse_periodicity`, `pulse_perfusion_index`).

- Şema: [`analysis/schema/analysis_result.schema.json`](../analysis/schema/analysis_result.schema.json) (JSON Schema 2020-12)
- Örnekler: [`analysis/schema/examples/`](../analysis/schema/examples/) — `ok.json`, `motion.json` (retry), `nofinger.json` (retry)
- Üreten: `python analysis/analyze.py --session N` veya `--stream dosya.bin`
- Sözleşme testi: `tests/test_analysis_contract.py` — şema, örnekler, aşağıdaki kod tablosu ve `analyze.py` birbirinden kayarsa kırılır

## Kurallar (ajan ve servisler için)

1. Bu çıktı **yalnızca sayısal tahmin** içerir; yorum, teşhis veya triyaj kararı içermez. Triyaj C'nin
   kural motoru + ajanınındır.
2. `quality.status`:
   - `ok` — tüm sinyaller yeterli.
   - `degraded` — değerler var ama bazı sinyaller eksik/zayıf; `reasons` ve her vitalin `confidence` değeri dikkate alınmalı.
   - `retry` — **tüm vital değerleri `null`'dır.** Ajan yorum yapmaz, "tekrar ölçün" der (`quality.message`).
3. `spo2.calibrated = false` iken SpO2 değeri genel literatür katsayısıyla (110 − 25R) hesaplanmıştır;
   referans oksimetre ile karşılaştırılmadan kırmızı bayrak kuralında **tek başına** kullanılmamalıdır.
4. `skin_temperature` deri sıcaklığıdır, vücut iç sıcaklığı değildir; ateş eşiği olarak doğrudan kullanılmamalı.
5. `confidence` 0–1 arası sezgisel bir güvendir (olasılık değildir).

## Kalite kodları

| code | severity | Anlamı |
| --- | --- | --- |
| `too_short` | retry | kayıt < 20 s |
| `motion` | retry | hareketsiz en uzun bölüm < 20 s |
| `no_finger` | retry | IR DC < 50 000 |
| `weak_signal` | retry | nabız bileşeninin perfüzyon indeksi (`pulse_perfusion_index`) < 0.002 veya vuruş periyodikliği (`pulse_periodicity`) < 0.3 |
| `hr_unavailable` | retry | nabız vuruşu bulunamadı |
| `motion_partial` | degraded | pencerelerin > %10'unda hareket; yalnızca hareketsiz bölüm kullanıldı |
| `imu_missing` | degraded | IMU verisi yok, hareket kontrol edilemedi |
| `frames_dropped` | degraded | > %5 çerçeve kaybı (`seq` boşlukları) |
| `ibi_variability_high` | degraded | vuruş aralıkları değişkenlik katsayısı > 0.15 |
| `hr_inconsistent` | degraded | tepe sayımı ile otokorelasyon nabzı > 8 bpm farklı |
| `audio_missing` / `audio_silent` / `audio_clipping` | degraded | ses yok / < −65 dBFS / > %1 kırpılma |
| `respiration_unavailable` / `respiration_inconsistent` | degraded | solunum hesaplanamadı / PPG ve ses > 3 nefes/dk farklı |
| `temp_no_contact` | degraded | sıcaklık < 30 °C (cilde temas yok) |

Eşikler **sentetik veriyle** seçildi; gerçek sensör verisi ve referans cihaz kıyasıyla (Hafta 6-7) ayarlanacak.

## Yöntemler (özet)

Sentetik veride doğruluk (hat `0.3.0`): [`vitals_evaluation.md`](vitals_evaluation.md). Gerçek oturumlarda referans
cihaz kıyası `python analysis/compare_reference.py` ile üretilir; henüz gerçek oturum yok.

| Vital | Yöntem |
| --- | --- |
| Nabız | IR, 0.7–3.5 Hz bant geçiren; otokorelasyonla vuruş periyodu (periyodun katı yerine en kısa güçlü tepe), buna göre sınırlanmış tepe tespiti; medyana yakın vuruş aralıklarının ortalaması |
| SpO2 | Oranların oranı R = (AC/DC)kırmızı / (AC/DC)IR; SpO2 ≈ 110 − 25R (kalibre değil) |
| Solunum | (a) PPG taban çizgisi (RIIV) ve (b) nefes sesi zarfı; ikisi de 0.1–0.6 Hz, otokorelasyon periyodu (PPG'de en kısa güçlü tepe); uyuşurlarsa güven ağırlıklı ortalama |
| Deri sıcaklığı | Son 10 s medyanı; eğim > 0.02 °C/s ise (ısınma sürüyor) güven düşer |
| Nabız sinyali gücü (kapı) | 0.7–8 Hz bantta PI = (p95 − p5)/DC; vuruş periyodundaki otokorelasyon tepesi `pulse_periodicity` ≈ sinyal/(sinyal+gürültü); kapı `pulse_perfusion_index` = PI·√periodiklik kullanır, ham PI gürültüyle şiştiği için kullanılmaz |
| Hareket | 1 s pencerelerde dinamik ivme std > 0.03 g veya jiroskop ort. > 15 °/s → hareketli; analiz en uzun hareketsiz bölümde yapılır |
