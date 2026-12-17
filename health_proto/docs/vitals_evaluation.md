# Nabız ve solunum çıkarımı — sentetik doğruluk raporu

Üreten: `python analysis/evaluate.py --seeds 2 --out docs/vitals_evaluation.md` · hat sürümü `0.3.0` · Sahibi: **A**

Sentetik sinyal gerçek ölçüm değildir. Bu tablo hattın bilinen girdiyi geri bulduğunu gösterir;
**gerçek sensördeki doğruluğu göstermez** (referans cihaz kıyası: `analysis/compare_reference.py`).

Izgara: nabız 45, 55, 65, 75, 90, 110, 130, 150, 180 bpm × solunum 8, 12, 16, 20, 26, 32 nefes/dk × 2 tohum. Kabul ölçütü: hata < 3 bpm ve < 2 nefes/dk.
Hata yalnızca kalite kapısının değer verdiği (retry olmayan) oturumlarda hesaplanır.

| Koşul | n | ok / degraded / retry | Nabız OMH (bpm) | Nabız en büyük | Nabız ölçüt dışı | Solunum OMH (nefes/dk) | Solunum en büyük | Solunum ölçüt dışı | Solunum yok |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| temiz, 60 s | 108 | 108 / 0 / 0 | 0.00 | 0.0 | 0/108 | 0.03 | 0.3 | 0/108 | 0 |
| kısa kayıt, 30 s | 108 | 108 / 0 / 0 | 0.32 | 0.5 | 0/108 | 0.07 | 0.5 | 0/108 | 0 |
| gürültülü PPG (5×) | 108 | 108 / 0 / 0 | 0.00 | 0.1 | 0/108 | 0.03 | 0.3 | 0/108 | 0 |
| zayıf perfüzyon (0.3×) | 108 | 108 / 0 / 0 | 0.00 | 0.0 | 0/108 | 0.00 | 0.1 | 0/108 | 0 |
| zayıf perfüzyon + gürültü | 108 | 107 / 1 / 0 | 0.39 | 1.8 | 0/108 | 0.00 | 0.1 | 0/108 | 0 |
| nabız yok, yalnız gürültü | 108 | 0 / 0 / 108 | — | — | — | — | — | — | 0 |

OMH: ortalama mutlak hata. "Solunum yok": nabız verildi ama solunum hesaplanamadı (`respiration_unavailable`).

## En kötü durumlar

- temiz, 60 s · nabız: gerçek 45, tahmin 45 (nabız 45, solunum 8, tohum 0, kalite ok, solunum yöntemi fused_ppg_audio)
- temiz, 60 s · solunum: gerçek 32, tahmin 32.3 (nabız 45, solunum 32, tohum 0, kalite ok, solunum yöntemi fused_ppg_audio)
- kısa kayıt, 30 s · nabız: gerçek 180, tahmin 180.5 (nabız 180, solunum 32, tohum 0, kalite ok, solunum yöntemi ppg_riiv)
- kısa kayıt, 30 s · solunum: gerçek 32, tahmin 32.5 (nabız 45, solunum 32, tohum 0, kalite ok, solunum yöntemi ppg_riiv)
- gürültülü PPG (5×) · nabız: gerçek 45, tahmin 45.1 (nabız 45, solunum 8, tohum 0, kalite ok, solunum yöntemi fused_ppg_audio)
- gürültülü PPG (5×) · solunum: gerçek 32, tahmin 32.3 (nabız 45, solunum 32, tohum 0, kalite ok, solunum yöntemi fused_ppg_audio)
- zayıf perfüzyon (0.3×) · nabız: gerçek 45, tahmin 45 (nabız 45, solunum 8, tohum 0, kalite ok, solunum yöntemi fused_ppg_audio)
- zayıf perfüzyon (0.3×) · solunum: gerçek 32, tahmin 32.1 (nabız 45, solunum 32, tohum 0, kalite ok, solunum yöntemi fused_ppg_audio)
- zayıf perfüzyon + gürültü · nabız: gerçek 130, tahmin 131.8 (nabız 130, solunum 26, tohum 0, kalite ok, solunum yöntemi fused_ppg_audio)
- zayıf perfüzyon + gürültü · solunum: gerçek 32, tahmin 32.1 (nabız 45, solunum 32, tohum 1, kalite ok, solunum yöntemi fused_ppg_audio)
