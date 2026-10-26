# health_proto

Evde ön tarama ve doktora yönlendirme **araştırma prototipi**. Tıbbi cihaz değildir, teşhis koymaz.
Proje kuralları: [`../CLAUDE.md`](../CLAUDE.md).

Hafta 1 (Kurulum, 26 Eki – 1 Kas) — A şeridi: firmware, sensör testleri, seri çerçeve sözleşmesi, veri
toplayıcı, onam formu ve ölçüm protokolü. Plan: [`../ROADMAP.md`](../ROADMAP.md).

```
firmware/health_node/health_node.ino  ESP32-S3 firmware (DONANIMDA DENENMEDİ)
firmware/sensor_tests/                sensörleri tek tek deneme sketch'leri + prosedür
pc/frames.py                          seri çerçeve kodlayıcı/çözücü (sözleşme)
pc/storage.py                         Storage arayüzü + SQLiteStorage (geçici şema)
pc/collector.py                       seri/TCP akışı → SQLite + WAV (--consent zorunlu)
pc/reference.py                       referans cihaz ölçümü ekleme
pc/link_check.py                      kaydetmeden bağlantı/sensör kontrolü (oturum öncesi)
docs/                                 sözleşme, onam formu, ölçüm protokolü, karar notları, donanım kaydı
tests/                                pytest
```

## Kurulum

```bash
cd health_proto
python -m venv ../.venv && ../.venv/Scripts/activate   # Linux/macOS: source ../.venv/bin/activate
pip install -r pc/requirements.txt
python -m pytest tests
```

## Donanımla

Önce sensörleri tek tek deneyin: [`firmware/sensor_tests/README.md`](firmware/sensor_tests/README.md).
Katılımcılı ölçüm [`docs/measurement_protocol.md`](docs/measurement_protocol.md) ve
[`docs/consent_form.md`](docs/consent_form.md)'a göre yapılır.

```bash
python pc/link_check.py --port COM5 --duration 10      # kaydetmez; tüm satırlar OK olmalı
python pc/collector.py --port COM5 --subject S001 --consent --notes "ilk deneme" --db data/health.db --audio-dir data/audio
python pc/reference.py --session 1 --metric spo2 --value 97 --device "parmak oksimetresi"
```

`--port` bir pyserial URL'si de olabilir; `socket://127.0.0.1:7000` simülatör (Hafta 2) içindir.

Firmware: Arduino IDE / arduino-cli, kart ESP32-S3, kütüphane "SparkFun MAX3010x". Pinler: I2C SDA=8, SCL=9;
I2S BCLK=4, WS=5, SD=6; radar RX=18, TX=17. Denemeleri [`docs/hardware_log.md`](docs/hardware_log.md)'ye yazın.

## Sözleşmeler ve belgeler (A sahibi)

- Seri çerçeve: [`docs/serial_protocol.md`](docs/serial_protocol.md)
- Onam formu (taslak): [`docs/consent_form.md`](docs/consent_form.md)
- Ölçüm protokolü (taslak): [`docs/measurement_protocol.md`](docs/measurement_protocol.md)

## Durum

| Parça | Durum |
| --- | --- |
| Seri çerçeve, collector, storage, link_check | birim testleri geçiyor (pytest) |
| Firmware ve sensör test sketch'leri | ESP32-S3 için **derleniyor** (esp32 2.0.17); **donanımda denenmedi** |
| Onam formu, ölçüm protokolü | taslak; ekip onayı bekliyor |
| Sensör simülatörü, cihaz geçidi başlangıcı | Hafta 2 |
| Cihaz geçidi (gRPC), analiz sonuç şablonu | Hafta 3 |
| Sinyal işleme, kalite kapısı | Hafta 4-5 |
