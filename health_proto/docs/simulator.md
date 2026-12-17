# Sensör simülatörü (sözleşme v1)

Sahibi: **A** · Kullananlar: **B** (geçit → gRPC → DB), **C** (arayüz, kalite sınıflandırıcısı, ajan testleri) ·
Sabitlenme: Hafta 2

Gerçek donanım yokken ESP32'nin yerine geçer: aynı seri çerçeve akışını ([`serial_protocol.md`](serial_protocol.md))
aynı zamanlamayla üretir. B ve C donanımı beklemez.

## Garantiler

- Bayt düzeyinde firmware ile aynı çerçeveler: HELLO açılışta, SENSORS 250 ms'de bir (25 PPG + 12–13 IMU
  örneği), AUDIO 512 örnek/çerçeve (16 kHz). `seq` 0'dan artar, boşluk yok.
- HELLO'ya ek alanlar: `"simulated": true` ve `"scenario"` (sentetik) veya `"replay_of"` (tekrar oynatma).
  Tüketici gerçek ve simüle veriyi bu alanla ayırır; DB'de oturum kaynağı `synthetic` / `simulator` olarak yazılır.
- `--seed` aynıysa sentetik akış bayt bayt aynıdır (tekrarlanabilir test).
- Sentetik sinyaller *makul* görünür ama gerçek ölçüm değildir: **ML eğitiminde gerçek verinin yerine kullanılmaz**,
  yalnızca boru hattı ve kalite kapısı testleri içindir.

## Kaynaklar ve hedefler

| Seçenek | Anlam |
| --- | --- |
| `--synthetic` | parametreli sentetik oturum |
| `--replay ID --db data/health.db` | collector'ın kaydettiği oturumu (sensör + WAV) tekrar oynatır |
| `--tcp PORT` | TCP sunucusu; istemci `socket://127.0.0.1:PORT`. `--loop` ile birden çok istemci aynı anda bağlanabilir (collector + geçit); her biri akışı baştan, kendi HELLO'suyla alır |
| `--serial COMx` | sanal seri port çiftine yazar (ör. com0com) |
| `--out FILE` | ham bayt akışını dosyaya yazar (bekleme yok) |
| `--speed 1` / `0` | gerçek zaman / beklemeden |
| `--loop` | bitince baştan |

## Sentetik senaryolar

| Senaryo | Komut | Beklenen kalite kapısı |
| --- | --- | --- |
| Normal | `--hr 72 --rr 14 --spo2 97` | ok |
| Yüksek nabız / düşük SpO2 | `--hr 125 --spo2 91` | ok (değerler kural motorunu tetiklemeli) |
| Ara ara hareket | `--motion burst` | degraded veya retry |
| Sürekli hareket | `--motion constant` | retry |
| Parmak yok | `--no-finger` | retry |
| Çok kısa | `--duration 15` | retry |
| Zayıf ve gürültülü nabız sinyali | `--perfusion 0.004 --ppg-noise 200` | ok veya retry (`weak_signal`); değer verilirse doğru olmalı |
| Parmak temasta ama nabız yok | `--perfusion 0 --ppg-noise 400` | retry (`weak_signal`) |

`--perfusion` (varsayılan 0.012) ve `--ppg-noise` (varsayılan 40) Hafta 4'te eklendi; varsayılanlarla akış
bayt bayt eskisiyle aynıdır.

Değiştirilecekse (yeni alan, yeni senaryo) bekleyenlere aynı gün haber verilir ve `decisions.md`'ye yazılır.
