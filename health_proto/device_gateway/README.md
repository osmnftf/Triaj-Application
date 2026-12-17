# device_gateway — cihaz geçidi (Node.js)

Sahibi: **A** · Destek: **B**. SOA'daki entegrasyon katmanının parçası: ESP32 gRPC konuşmaz, bu geçit
USB seri (veya simülatörün TCP) bayt akışını çözüp servislere iletir.

```
ESP32 / simülatör ──seri/TCP──▶ frames.js ──▶ messages.js ──▶ sink
                                (çözücü)      (düz mesaj)     gRPC (SensorService) · B'nin SensorIngest · JSONL
```

| Dosya | Görev |
| --- | --- |
| `src/frames.js` | Seri çerçeve çözücü — `pc/frames.py` ile aynı sözleşme (altın testle doğrulanır) |
| `src/messages.js` | Çerçeve → `device_info` / `sensor_batch` / `audio_chunk` / `radar_chunk` ([`../docs/gateway_messages.md`](../docs/gateway_messages.md)) |
| `src/gateway.js` | Akış çekirdeği + sayaçlar (checksum, seq boşluğu, cihaz yeniden başlaması) |
| `src/sources.js` | Seri port (`serialport`) veya `socket://host:port` |
| `src/sinks.js` | JSONL çıkışı; birden çok çıkışa yazma |
| `src/grpc_sink.js` | gRPC çıkışı: mesaj → `SensorData`, client-streaming, yeniden bağlanma, geri basınç |
| `src/ingest_sink.js` | B'nin `SensorIngest.StoreMeasurement` çıkışı: 1 s pencerede ivme ortalaması, sıcaklık medyanı, ses RMS |
| `src/cli.js` | Komut satırı, kaynağa yeniden bağlanma |
| `proto/sensor_proposal.proto` | `sensor.proto` için **öneri** (karar B'nin; bkz. [`../docs/sensor_proto_review.md`](../docs/sensor_proto_review.md)) |
| `proto/sensor_b.proto` | B'nin `proto/sensor.proto` kopyası (@45d5255); B'nin dalı main'e girince silinir |
| `tools/mock_sensor_service.js` | **Sahte** `SensorService`: akışı sayar, kaydetmez. Asıl servis B'nin |
| `tools/mock_ingest_service.js` | **Sahte** `SensorIngest`: istekleri sayar, kaydetmez |
| `tools/store_analysis.js` | Analiz sonucunu (nabız + SpO2, deri sıcaklığı) `StoreMeasurement` ile yazar; `retry` ise yazmaz |

## Kullanım

```bash
cd health_proto/device_gateway
npm install
npm test

# simülatör → geçit → gRPC (health_proto/ içinden, üç terminal)
node device_gateway/tools/mock_sensor_service.js --port 50051        # B'nin servisi yokken
python simulator/simulator.py --synthetic --tcp 7000 --loop
node device_gateway/src/cli.js --port socket://127.0.0.1:7000 --grpc 127.0.0.1:50051 --session demo --reconnect

# B'nin servisine (SensorIngest → PostgreSQL); oturum UUID'si SOAP StartSession'dan
node device_gateway/src/cli.js --port socket://127.0.0.1:7000 --ingest 127.0.0.1:50051 --session <UUID> --subject S900
node device_gateway/tools/store_analysis.js --ingest 127.0.0.1:50051 --session <UUID> --subject S900 data/s.json

# yalnızca JSONL
node device_gateway/src/cli.js --port socket://127.0.0.1:7000 --out data/gw.jsonl --session demo

# ESP32 ile
node device_gateway/src/cli.js --port COM5 --grpc 127.0.0.1:50051 --no-audio
```

Seçenekler: `--grpc HOST:PORT` (gRPC çıkışı), `--proto DOSYA` (varsayılan öneri proto; B'nin dosyası
sabitlenince `--proto ../../proto/sensor.proto`), `--ingest HOST:PORT` (B'nin `SensorIngest`'i; `--session` UUID zorunlu, `--subject` anonim kod,
`--ingest-proto DOSYA` varsayılan `proto/sensor_b.proto`), `--out FILE|-` (JSONL; `--grpc`/`--ingest` yoksa varsayılan stdout,
`--grpc` ile birlikte verilirse ikisine de yazılır), `--session ID`, `--no-audio`, `--reconnect`
(kart çıkarılıp takılırsa veya simülatör yeniden başlarsa bağlanır), `--duration S`, `--baud`.
Her 5 s'de stderr'e sayaç özeti basılır; gRPC'de `written`, `dropped_audio`, `dropped_other`,
`stream_errors`, `--ingest`'te `sent`, `stored`, `rejected` (servis reddi, ör. DB CHECK), `errors`, `dropped` da görünür. Kapanışta servisin `StreamResponse` yanıtı yazılır.

## Durum

| Parça | Durum |
| --- | --- |
| Çözücü, mesaj çevirisi, JSONL, TCP kaynağı | testli; simülatörle uçtan uca denendi |
| gRPC çıkışı | testli (sahte servisle); simülatör → geçit → sahte servis denendi (2026-11-14: 30 s oturum, 120/120 sensör paketi, 3000 PPG örneği ulaştı). **B'nin gerçek servisiyle ve DB yazımıyla denenmedi** |
| B'nin `SensorIngest` çıkışı | testli (sahte servisle); 2026-12-13 B'nin gerçek gRPC sunucusu + geçici PostgreSQL 19 ile denendi: 60 s oturum, 180/180 satır yazıldı ([`../docs/integration_check.md`](../docs/integration_check.md)) |
| `sensor.proto` | B'nin 12 Ara sürümü derleniyor ama ham örnek taşımıyor; geçit iki çıkışı da sunuyor (`--grpc` ham, `--ingest` türetilmiş) |
| Seri port kaynağı | yazıldı, **ESP32 ile denenmedi** |

Not: simülatör `--speed 0` ile (gerçek zamandan hızlı) oynatılırsa geri basınç devreye girer ve ses parçaları
atılır (yukarıdaki denemede 937 ses parçasının 70'i); sensör paketleri atılmaz.

Altın test verisi Python referansından üretilir: `python device_gateway/test/fixtures/make_golden.py`
(`health_proto/` içinden). Çerçeve sözleşmesi değişirse önce bu dosya yeniden üretilir.
