# health_proto

Evde ön tarama ve doktora yönlendirme **araştırma prototipi**. Tıbbi cihaz değildir, teşhis koymaz.
Proje kuralları: [`../CLAUDE.md`](../CLAUDE.md).

Hafta 1 (Temel aşaması) — A şeridi: firmware, seri çerçeve sözleşmesi, veri toplayıcı ve kayıt.

```
firmware/health_node/health_node.ino  ESP32-S3 firmware (DONANIMDA DENENMEDİ, derlenmedi)
pc/frames.py                          seri çerçeve kodlayıcı/çözücü (sözleşme)
pc/storage.py                         Storage arayüzü + SQLiteStorage (geçici şema)
pc/collector.py                       seri/TCP akışı → SQLite + WAV (--consent zorunlu)
pc/reference.py                       referans cihaz ölçümü ekleme
docs/                                 sözleşme, karar notları, donanım deneme kaydı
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

```bash
python pc/collector.py --port COM5 --subject S001 --consent --notes "ilk deneme" --db data/health.db --audio-dir data/audio
python pc/reference.py --session 1 --metric spo2 --value 97 --device "parmak oksimetresi"
```

`--port` bir pyserial URL'si de olabilir; `socket://127.0.0.1:7000` simülatör (Hafta 2) içindir.

Firmware: Arduino IDE / arduino-cli, kart ESP32-S3, kütüphane "SparkFun MAX3010x". Pinler: I2C SDA=8, SCL=9;
I2S BCLK=4, WS=5, SD=6; radar RX=18, TX=17. Denemeleri [`docs/hardware_log.md`](docs/hardware_log.md)'ye yazın.

## Sözleşmeler (A sahibi)

- Seri çerçeve: [`docs/serial_protocol.md`](docs/serial_protocol.md)

## Durum

| Parça | Durum |
| --- | --- |
| Seri çerçeve, collector, storage | birim testleri geçiyor (pytest) |
| Firmware | yazıldı, **derlenmedi ve donanımda denenmedi** |
| Sensör simülatörü | Hafta 2 |
| Sinyal işleme, kalite kapısı, analiz sonuç şablonu | Hafta 3-5 |
