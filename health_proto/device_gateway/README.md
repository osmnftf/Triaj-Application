# device_gateway — cihaz geçidi (Node.js)

Sahibi: **A** · Destek: **B**. SOA'daki entegrasyon katmanının parçası: ESP32 gRPC konuşmaz, bu geçit
USB seri (veya simülatörün TCP) bayt akışını çözüp servislere iletir.

```
ESP32 / simülatör ──seri/TCP──▶ frames.js ──▶ messages.js ──▶ sink
                                (çözücü)      (düz mesaj)     JSONL (Hafta 2) · gRPC (Hafta 3, sensor.proto)
```

| Dosya | Görev |
| --- | --- |
| `src/frames.js` | Seri çerçeve çözücü — `pc/frames.py` ile aynı sözleşme (altın testle doğrulanır) |
| `src/messages.js` | Çerçeve → `device_info` / `sensor_batch` / `audio_chunk` / `radar_chunk` ([`../docs/gateway_messages.md`](../docs/gateway_messages.md)) |
| `src/gateway.js` | Akış çekirdeği + sayaçlar (checksum, seq boşluğu, cihaz yeniden başlaması) |
| `src/sources.js` | Seri port (`serialport`) veya `socket://host:port` |
| `src/sinks.js` | JSONL çıkışı |
| `src/cli.js` | Komut satırı, yeniden bağlanma |

## Kullanım

```bash
cd health_proto/device_gateway
npm install
npm test

# simülatörle (health_proto/ içinden, iki terminal)
python simulator/simulator.py --synthetic --tcp 7000 --loop
node device_gateway/src/cli.js --port socket://127.0.0.1:7000 --out data/gw.jsonl --session demo --reconnect

# ESP32 ile
node device_gateway/src/cli.js --port COM5 --no-audio
```

Seçenekler: `--out FILE|-` (varsayılan stdout), `--session ID`, `--no-audio`, `--reconnect`
(kart çıkarılıp takılırsa veya simülatör yeniden başlarsa bağlanır), `--duration S`, `--baud`.
Her 5 s'de stderr'e sayaç özeti basılır.

## Durum

| Parça | Durum |
| --- | --- |
| Çözücü, mesaj çevirisi, JSONL, TCP kaynağı | testli; simülatörle uçtan uca denendi |
| Seri port kaynağı | yazıldı, **ESP32 ile denenmedi** |
| gRPC çıkışı | Hafta 3 — B'nin `sensor.proto`'su bekleniyor |

Altın test verisi Python referansından üretilir: `python device_gateway/test/fixtures/make_golden.py`
(`health_proto/` içinden). Çerçeve sözleşmesi değişirse önce bu dosya yeniden üretilir.
