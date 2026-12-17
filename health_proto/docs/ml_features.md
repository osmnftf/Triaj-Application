# ML özellikleri (v1.0)

Sahibi: **A** (Makine öğrenmesi dersi) · Kod: [`analysis/features.py`](../analysis/features.py) ·
Durum: özellik hattı hazır ve testli; **yalnızca sentetik veriyle** denendi.

İlk hedef, ROADMAP'teki "ölçüm kalitesi iyi/kötü" sınıflandırıcısıdır (C'nin H4 kartı). Veri az kalırsa
sunulacak görev de budur (ROADMAP, riskler).

## Satır = pencere

- Oturum **20 s** pencerelere, **10 s** kaydırmayla bölünür (`--window`, `--hop`). 120 s'lik dinlenme
  oturumu 11 satır verir. Oturum 20 s'den kısaysa tek, kısa bir pencere döner.
- 20 s, kalite kapısının analiz alt sınırıdır (`MIN_PPG_S`). Solunum özellikleri yoktur: solunum
  hesapları 30 s ister.
- Özellikler kalite kapısının **kararını** değil, ham ölçütlerini içerir; model kapıyı ezberlemesin.

## Etiket

Etiket oturum notundaki `task=` alanından gelir ([ölçüm protokolü](measurement_protocol.md) §4–5):

| `task` | Protokol | `quality_label` |
| --- | --- | --- |
| `rest` | Oturum R (dinlenme) | `good` |
| `motion` | Oturum M (el hareketi) | `bad` |
| `nofinger` | Oturum F (parmak yok) | `bad` |
| `weak` | yalnızca sentetik (gevşek temas) | `bad` |

Etiket oturum düzeyindedir. M oturumunda hareket ara ara olduğu için bazı pencereler aslında hareketsizdir
(gürültülü etiket). Değerlendirmede bu not edilir; pencere düzeyinde elle etiket şimdilik yok.

## Ayırma

Test verisi **katılımcıya göre** ayrılır: `split_by_subject(rows, test_fraction, seed)`. Aynı oturumun
pencereleri birbirine çok benzer; pencereye göre rastgele ayırmak test sonucunu şişirir. Az katılımcıda
(örn. < 10) tek ayırma yerine katılımcı başına bir dışarıda bırakma (leave-one-subject-out) önerilir.

## Özellik sözlüğü

Değer hesaplanamazsa NaN (CSV'de boş hücre).

| Özellik | Birim | Açıklama |
| --- | --- | --- |
| `ppg_dc_ir` | ADC sayımı | IR ortalaması; düşükse parmak yok |
| `ppg_dc_drift` | oran | pencerenin iki yarısı arasındaki DC farkı / DC; parmak kayması |
| `perfusion_index` | oran | nabız bandı (0.7–8 Hz) 5–95 yüzdelik aralığı / DC; gürültüyle şişer |
| `pulse_periodicity` | 0–1 | vuruş periyodunda otokorelasyon tepesi; yalnız gürültüde 0.1–0.2 |
| `pulse_perfusion_index` | oran | PI·√periyodiklik; nabız bileşeninin gücü |
| `hr_bpm` | bpm | tepe aralıklarından nabız |
| `hr_acf_gap_bpm` | bpm | tepe yöntemi ile otokorelasyon yönteminin farkı |
| `ibi_cv` | oran | vuruş aralıklarının değişim katsayısı |
| `n_beats` | adet | geçerli vuruş aralığı sayısı |
| `spo2_ratio_r` | oran | oranların oranı R (SpO2 kalibre değil, R ham verilir) |
| `accel_dyn_rms_g` | g | ivme büyüklüğünün medyandan sapmasının RMS'i |
| `gyro_mean_dps` | °/s | jiroskop büyüklüğü ortalaması |
| `fraction_moving` | 0–1 | hareketli 1 s'lik alt pencere oranı (`dsp.motion_mask`) |
| `temp_median_c` | °C | MAX30205 deri sıcaklığı medyanı |
| `temp_slope_c_per_s` | °C/s | sıcaklık eğimi; sensör hâlâ ısınıyor mu |
| `audio_rms_dbfs` | dBFS | ses seviyesi |
| `audio_clip_fraction` | 0–1 | kırpılmış ses örneği oranı |

Meta sütunlar: `session_id`, `subject_code`, `source`, `task`, `quality_label`, `win_start_s`,
`win_end_s`, `feature_version`. Bir özellik eklenir veya anlamı değişirse `FEATURE_VERSION` artar ve
bu tablo güncellenir.

## Sentetik kohortta ilk bakış (2026-12-07)

`python simulator/make_sessions.py --subjects 12 --no-audio` → 60 oturum (katılımcı başına 2 R, 1 M, 1 F,
1 zayıf temas), `analysis/features.py` → 408 pencere. Görev başına medyan:

| Görev | Pencere | `pulse_periodicity` | `pulse_perfusion_index` | `ppg_dc_ir` | `accel_dyn_rms_g` | `fraction_moving` | `ibi_cv` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| rest | 264 | 0.88 | 0.0089 | 120 000 | 0.004 | 0 | 0.026 |
| motion | 60 | 0.25 | 0.0208 | 120 000 | 0.128 | 0.35 | 0.187 |
| nofinger | 24 | 0.13 | 0.0846 | 1 495 | 0.004 | 0 | 0.205 |
| weak | 60 | 0.29 | 0.0010 | 120 000 | 0.004 | 0 | 0.189 |

Aynı kohortta kural tabanlı kalite kapısı oturum düzeyinde görevlerle **tam uyuşuyor** (M, F ve zayıf
temas 36/36 `retry`; R 24/24 değer verdi). Yani sentetik veride sınıflandırıcının kurala bir katkısı
gösterilemez: sentetik bozulmalar kuralların varsayımlarıyla aynı yoldan üretildi. ML'in değeri ancak
gerçek oturumlarda (kuralların kaçırdığı veya yanlış reddettiği durumlar) ölçülebilir.

## Sınırlılıklar

- Bütün sayılar sentetik veriden; **gerçek sensörde denenmedi** (kart yok, bkz. `hardware_log.md`).
- Sentetik katılımcılar yalnızca nabız, solunum, SpO2, deri sıcaklığı, perfüzyon ve gürültü düzeyinde
  farklıdır; gerçek kişiler arası farkın (cilt, parmak kalınlığı, damar yapısı) küçük bir kısmı.
- Sentetik veriyle eğitilen model raporlanmaz; yalnızca hattın çalıştığını gösterir.
