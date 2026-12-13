# health_proto

Evde ön tarama ve doktora yönlendirme **araştırma prototipi**. Tıbbi cihaz değildir, teşhis koymaz.
Proje kuralları: [`../CLAUDE.md`](../CLAUDE.md).

Hafta 1-8 — A şeridi: firmware, sensör testleri, seri çerçeve sözleşmesi, veri toplayıcı, onam formu,
ölçüm protokolü (H1); sensör simülatörü, cihaz geçidi ve simülatörle ilk oturum kaydı (H2); cihaz geçidinin
gRPC çıkışı ve analiz sonuç şablonu v1.0 (H3); nabız ve solunum çıkarımının değerlendirmesi ve düzeltmeleri,
referans kıyas aracı (H4); gürültüden bağımsız kalite kapısı (H5); sentetik katılımcı kohortu ve ML
özellik hattı (H6); geçidin B'nin `sensor.proto`'suna bağlanması, B'nin servisleriyle uçtan uca
entegrasyon testi, doğrulama sonuçları, sınırlılıklar ve sunum taslağı (H7-8). Plan: [`../ROADMAP.md`](../ROADMAP.md).

```
firmware/health_node/health_node.ino  ESP32-S3 firmware (DONANIMDA DENENMEDİ)
firmware/sensor_tests/                sensörleri tek tek deneme sketch'leri + prosedür
pc/frames.py                          seri çerçeve kodlayıcı/çözücü (sözleşme)
pc/storage.py                         Storage arayüzü + SQLiteStorage (geçici şema)
pc/collector.py                       seri/TCP akışı → SQLite + WAV (--consent zorunlu)
pc/reference.py                       referans cihaz ölçümü ekleme
pc/link_check.py                      kaydetmeden bağlantı/sensör kontrolü (oturum öncesi)
pc/app.py                             Streamlit prototip arayüz (geçici; asıl arayüz C'nin Vue.js'i)
simulator/                            sentetik oturum + kayıtlı oturumu tekrar oynatma (TCP/seri/dosya)
simulator/make_sessions.py            sentetik katılımcı kohortu: protokol oturumları (R/M/F + zayıf temas) → DB
analysis/                             ham oturum → kalite kapısı → analiz sonuç şablonu (JSON Schema)
analysis/evaluate.py                  nabız/solunum çıkarımının sentetik ızgarada doğruluk raporu
analysis/compare_reference.py         analiz tahmini ↔ referans cihaz kıyas tablosu
analysis/features.py                  ML için pencere bazlı özellikler (CSV) + katılımcıya göre ayırma
device_gateway/                       Node.js cihaz geçidi: seri/TCP → mesaj → gRPC (SensorService / B'nin SensorIngest) veya JSONL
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

## Donanımsız uçtan uca deneme (simülatör)

```bash
# 1. terminal: sentetik oturum yayınla (gerçek zaman)
python simulator/simulator.py --synthetic --hr 80 --rr 16 --tcp 7000 --loop

# 2. terminal: kaydet (collector) veya geçitten geçir
python pc/collector.py --port socket://127.0.0.1:7000 --subject S900 --consent --source synthetic --duration 65
node device_gateway/src/cli.js --port socket://127.0.0.1:7000 --grpc 127.0.0.1:50051 --session demo --reconnect
```

`--loop` ile collector ve geçit simülatöre aynı anda bağlanabilir. Geçidin `--grpc` hedefi B'nin
`SensorService`'idir; o yokken denemek için `node device_gateway/tools/mock_sensor_service.js` (kaydetmez).
JSONL için `--grpc` yerine `--out data/gw.jsonl`. Ayrıntı: [`device_gateway/README.md`](device_gateway/README.md).

```bash
# 3. kaydedilen oturumu analiz et (sonuç şablonu: docs/analysis_result.md)
python analysis/analyze.py --db data/health.db --session 1 --out data/result1.json
streamlit run pc/app.py -- --db data/health.db   # isteğe bağlı görsel kontrol
```

```bash
# 4. çıkarım doğruluğu: sentetik ızgara (≈3 dk) ve referans cihaz kıyası
python analysis/evaluate.py --out docs/vitals_evaluation.md
python analysis/compare_reference.py --db data/health.db --out data/reference_table.md   # çıktı depoya konmaz
```

```bash
# 5. ML veri seti: sentetik kohort (S910–S921, ≈40 s) → pencere özellikleri (CSV data/ altında kalır)
python simulator/make_sessions.py --subjects 12 --db data/health.db --no-audio
python analysis/features.py --db data/health.db --source synthetic --out data/features.csv
```

Senaryolar: `--motion burst|constant`, `--no-finger`, `--spo2 92`, `--duration 15` (çok kısa), `--seed N`,
`--perfusion 0.004 --ppg-noise 200` (zayıf ve gürültülü nabız sinyali), `--perfusion 0 --ppg-noise 400` (nabız yok).
Kayıtlı bir oturumu tekrar oynatmak için: `python simulator/simulator.py --replay 1 --tcp 7000 --loop`.
Bekleme olmadan dosyaya yazmak için: `--out data/sim.bin`. Ayrıntı: [`docs/simulator.md`](docs/simulator.md).

## Donanımla

Önce sensörleri tek tek deneyin: [`firmware/sensor_tests/README.md`](firmware/sensor_tests/README.md).
Katılımcılı ölçüm [`docs/measurement_protocol.md`](docs/measurement_protocol.md) ve
[`docs/consent_form.md`](docs/consent_form.md)'a göre yapılır.

```bash
python pc/link_check.py --port COM5 --duration 10      # kaydetmez; tüm satırlar OK olmalı
python pc/collector.py --port COM5 --subject S001 --consent --notes "ilk deneme" --db data/health.db --audio-dir data/audio
python pc/reference.py --session 1 --metric spo2 --value 97 --device "parmak oksimetresi"
```

`--port` bir pyserial URL'si de olabilir; `socket://127.0.0.1:7000` simülatör içindir.

Firmware: Arduino IDE / arduino-cli, kart ESP32-S3, kütüphane "SparkFun MAX3010x". Pinler: I2C SDA=8, SCL=9;
I2S BCLK=4, WS=5, SD=6; radar RX=18, TX=17. Denemeleri [`docs/hardware_log.md`](docs/hardware_log.md)'ye yazın.

## Sözleşmeler ve belgeler (A sahibi)

- Seri çerçeve: [`docs/serial_protocol.md`](docs/serial_protocol.md)
- Onam formu (taslak): [`docs/consent_form.md`](docs/consent_form.md)
- Ölçüm protokolü (taslak): [`docs/measurement_protocol.md`](docs/measurement_protocol.md)
- Sensör simülatörü: [`docs/simulator.md`](docs/simulator.md)
- Geçit mesajları (`sensor.proto` için öneri, B karar verir): [`docs/gateway_messages.md`](docs/gateway_messages.md)
- B'nin `sensor.proto` dosyasının incelemesi ve karşı öneri: [`docs/sensor_proto_review.md`](docs/sensor_proto_review.md)
- Analiz sonuç şablonu (v1.0 sabitleme adayı; C ve B onayı bekleniyor): [`docs/analysis_result.md`](docs/analysis_result.md)
- ML özellik sözlüğü ve etiketleme (v1.0): [`docs/ml_features.md`](docs/ml_features.md)
- Entegrasyon testi ve B/C'ye bulgular (2026-12-13): [`docs/integration_check.md`](docs/integration_check.md)
- Doğrulama sonuçları ve sınırlılıklar: [`docs/validation.md`](docs/validation.md)
- Sunum, A bölümü taslağı: [`docs/presentation_a.md`](docs/presentation_a.md)

## Durum

| Parça | Durum |
| --- | --- |
| Seri çerçeve, collector, storage, link_check, simülatör | birim testleri geçiyor (pytest) |
| Cihaz geçidi (Node.js) | `npm test` geçiyor; simülatörle uçtan uca denendi; seri port ESP32 ile denenmedi |
| Cihaz geçidi gRPC çıkışı | testli; simülatör → geçit → **sahte** servis denendi (2026-11-14). A'nın proto önerisiyle çalışıyor; B'nin servisi ve DB yazımıyla **denenmedi** — veri hattı kapısı açık |
| Firmware ve sensör test sketch'leri | ESP32-S3 için **derleniyor** (esp32 2.0.17); **donanımda denenmedi** |
| Onam formu, ölçüm protokolü | taslak; ekip onayı bekliyor |
| İlk oturum kaydı | **simülatörle** yapıldı (2026-11-03: sentetik 80 bpm / 16 nefes/dk → analiz 80 bpm / 16 nefes/dk); gerçek kartla kayıt donanım gelince |
| Analiz hattı ve kalite kapısı (hat 0.3.0) | pytest geçiyor; zayıf sinyal kararı gürültüden bağımsız (`pulse_perfusion_index`, `pulse_periodicity`); nabızsız gürültüde artık uydurma nabız yok. Eşikler **yalnızca sentetik veriyle** seçildi |
| Analiz sonuç şablonu v1.0 | A tarafında donduruldu, sözleşme testi var; C ve B onayı bekleniyor |
| Nabız ve solunum çıkarımı (hat 0.3.0) | **sentetik** ızgarada (648 oturum, 6 koşul) hata < 3 bpm / 2 nefes/dk: [`docs/vitals_evaluation.md`](docs/vitals_evaluation.md). Gerçek sensörde **denenmedi** |
| Sentetik kohort (`make_sessions.py`) | pytest geçiyor; 12 sanal katılımcı × 5 oturum ≈ 40 s. Kodlar S900–S999, `source=synthetic`, referans değerleri "gerçek cihaz değil" diye işaretli |
| ML özellikleri v1.0 (`features.py`) | pytest geçiyor; 20 s pencere, 17 özellik, etiket `task=` notundan, katılımcıya göre ayırma. Sentetik kohortta görevleri ayırıyor ama kural kapısı da ayırıyor — ML katkısı **gerçek veri** gerektirir: [`docs/ml_features.md`](docs/ml_features.md) |
| Cihaz geçidi ↔ B'nin gRPC sunucusu | 2026-12-13: geçit `--ingest` ile B'nin yeni `SensorIngest` proto'suna bağlandı; simülatör → geçit → B'nin gRPC/SOAP/API servisleri → **geçici** PostgreSQL 19 uçtan uca denendi (180/180 + 2/2 satır). Veri hattı kapısı **simülatörle geçti**; B'nin dalı olduğu gibi açılmıyor (`services/db.js` yok, `package.json` boş): [`docs/integration_check.md`](docs/integration_check.md) |
| Referans cihaz kıyas tablosu | araç hazır ve testli; sentetik kohortta uçtan uca çalıştı (24 oturum, nabız OMH 0.82 bpm — doğruluk kanıtı değil). **Gerçek oturum yok**, gerçek tablo boş — kart gelince doldurulacak |
| Kalite kapısının gerçek veriyle ayarı, ilk gerçek oturumlar | **bloklu: kart yok** (H5 kartı). Kart gelince: sensör sketch'leri → `link_check` → protokolle oturumlar → `compare_reference.py` |
