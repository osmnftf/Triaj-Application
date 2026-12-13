# Entegrasyon testi — simülatör → geçit → B'nin servisleri → PostgreSQL (2026-12-13)

Sahibi: **A** · İlgili: **B** (servisler, DB), **C** (arayüz, triyaj şablonu). Hafta 8'in "entegrasyon testi"
maddesi. Denenen dallar: `b/week1-sensor-proto` @ `45d5255` (12 Ara), `c` @ `6d9c2dc` (9 Ara),
`a/week8-integration`.

## Nasıl denendi

Makinede PostgreSQL kurulu olmadığı için depo dışında (geçici dizin) `embedded-postgres` paketiyle
**PostgreSQL 19.0** (Windows x64, `--locale=C --encoding=UTF8`) açıldı. B'nin dosyaları değiştirilmeden
çalıştırıldı; yalnızca B'nin dalında eksik olan iki dosya geçici dizinde yerine kondu (aşağıda 1 ve 2).

1. `db/schema.sql` + `db/view_function_procedure.sql` boş veritabanına uygulandı → **hatasız**.
2. B'nin üç servisi açıldı: gRPC `SensorIngest` (50061), SOAP `SessionService` (8011), API geçidi (3010).
3. SOAP `StartSession(S900, health_node-sim, consentGiven=false)` → **reddedildi** ("Onam olmadan oturum
   açılamaz"); `consentGiven=true` → oturum UUID'si döndü.
4. Simülatör (sentetik, 72 bpm, 14 nefes/dk, 60 s, tohum 1) → TCP → geçit `--ingest` (yeni, bkz. aşağıda)
   → B'nin gRPC sunucusu → `measurement`: 240 SENSORS + 1875 AUDIO çerçevesi, **180/180 istek yazıldı**
   (saniyede hareket + sıcaklık + ses RMS), checksum/seq hatası 0.
5. Aynı oturum `analysis/analyze.py` → `ok`, 72.0 bpm, SpO2 96.9, 14 nefes/dk, deri 33.13 °C →
   `tools/store_analysis.js` → 2/2 satır yazıldı. API `GET /api/sessions/:id` → `measurement_count 182`,
   `avg_heart_rate 72.00`, `avg_spo2 96.90`.
6. API `POST /api/triage/:id` → `normal`, `vw_triage_history`'de görünüyor. Rolsüz istekle
   `/api/analyst/sessions` → 403; `x-user-role: analyst` → maskeli satırlar.
7. Hatalı girdiler (gRPC'ye doğrudan) ve DB rolleri ayrıca denendi — sonuçlar bulgularda.

**Sonuç:** veri hattı kapısı ("sensör veya simülatör verisi gRPC ile veritabanına yazılır") **simülatörle
ve geçici DB'yle geçti**, ama B'nin dalı olduğu gibi çalışmıyor (bulgu 1–2). Gerçek kartla denenmedi.

## Geçitte değişen: `--ingest`

B'nin proto'su (`SensorIngest.StoreMeasurement`, unary) ham PPG örneklerini değil türetilmiş değerleri
taşıyor. Geçit artık iki gRPC çıkışı sunar; ikisi aynı anda da kullanılabilir:

| Çıkış | Proto | Ne gider |
| --- | --- | --- |
| `--grpc` | A'nın önerisi (`SensorService.StreamSensorData`) | ham örnekler (PPG, IMU, ses, radar) — analiz servisi için |
| `--ingest` | B'nin `sensor.proto`'su (kopya: `device_gateway/proto/sensor_b.proto`) | her 1 s: ivme ortalaması, deri sıcaklığı medyanı, ses RMS |

Nabız ve SpO2 geçitte bilinmez; analizden sonra `tools/store_analysis.js` yazar (kalite `retry` ise
hiçbir şey yazmaz). Ham PPG şu an hiçbir DB tablosuna girmiyor; analiz servisi ham sinyali geçidin
`--grpc` akışından ya da kayıt dosyasından alır.

## Bulgular — B için

| # | Önem | Bulgu | Öneri |
| --- | --- | --- | --- |
| 1 | engelleyici | `services/db.js` dalda yok; üç servis de `require("../db")` ile açılışta düşer | `pg` havuzu + `query`, `getClient` dışa veren 5 satırlık modül (denemede kullanılan: aşağıda) |
| 2 | engelleyici | `services/grpc/package.json` boş dosya; Node gRPC sunucusunu "Invalid package config" ile başlatmıyor | geçerli `package.json` (bağımlılıklar: `@grpc/grpc-js`, `@grpc/proto-loader`, `pg`, `dotenv`, `soap`, `express`, `axios`) |
| 3 | yüksek | **Maskeleme sızıyor:** `analyst_role`'a `vw_session_summary` ve `vw_triage_history` de verilmiş; ikisi `subject_code` gösteriyor (denendi: `S900` döndü). CLAUDE.md: analist yalnızca maskeli görünümü görür | analist GRANT'ını yalnızca `vw_analyst_masked`'e indirmek |
| 4 | orta | `vw_analyst_masked` `measurement` × `analysis_result` birleşimi: oturumda 2 analiz satırı olunca 183 satır 366 oluyor | analizi oturum başına son satırla (`LATERAL ... LIMIT 1`) birleştirmek |
| 5 | orta | proto3 `double` alanı boş değer taşıyamaz: `HeartRate{bpm}` SpO2'siz gelince `spo2 = 0` yazılmaya çalışılıyor ve `measurement_spo2_check` satırı reddediyor; nabız da kayboluyor | `optional double spo2 = 2;` (ve sunucuda `has` kontrolü) |
| 6 | orta | Her istek tek `oneof` taşıdığı için `measurement` satırlarının çoğu tek sütun dolu; `vw_live_session` yalnızca son satırı aldığından denemede `temperature_c` boş göründü | view'da sütun başına son dolu değer, ya da `HeartRate`'i diğerleriyle aynı mesajda taşımak |
| 7 | düşük | `timestamp_ms = 0` kontrolü geçiyor (`longs: String` → `"0"` doğru sayılıyor), satır 1970 tarihli yazıldı | `Number(d.timestamp_ms) > 0` |
| 8 | düşük | WSDL'deki `soap:address` 8001'e sabit; `SOAP_PORT` değişince istemci yanlış adrese gidiyor | adresi ortamdan üretmek ya da belgelemek |
| 9 | düşük | Kayıt dışı deri sıcaklığı (< 25 °C, parmak temas etmiyor) CHECK'e takılıp reddediliyor | beklenen davranış; geçit bunu `rejected` sayacında gösteriyor |

Doğru çalışanlar: şema ve nesneler hatasız kuruluyor; onamsız oturum SOAP'ta, `consent` CHECK'inde ve
`sp_start_session`'da reddediliyor; FK (olmayan oturum), UUID tipi ve fizyolojik CHECK'ler çalışıyor; `sp_save_triage` geçersiz
kararı reddediyor; `analyst_role` `participant` ve `measurement` tablolarını okuyamıyor; API rol kontrolü 403
veriyor.

Denemede `services/db.js` yerine kullanılan geçici modül (B kendi sürümünü yazar):

```js
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
module.exports = { query: (t, p) => pool.query(t, p), getClient: () => pool.connect() };
```

## Bulgular — C için

| # | Bulgu | Öneri |
| --- | --- | --- |
| 1 | `veri_okuyucu/services/dataReader.js` `../mock/sampleSession.json`'u içe aktarıyor, dosya dalda yok | mock dosyasını eklemek |
| 2 | API modu `GET /api/sessions/101/latest` çağırıyor; B'nin geçidinde bu uç yok, oturum kimliği UUID ve alanlar İngilizce (`heart_rate_bpm`, `spo2`, `temperature_c`), okuyucu Türkçe alan bekliyor (`nabiz`, `sicaklik`) | uç ve alan adlarında B ile anlaşmak; `normalizeMeasurement` eşlemesi |
| 3 | Triyaj etiketleri: şablonda `normal / izle / doktora başvurun / tekrar ölçün`, B'nin DB'si ve `orchestrator.js`'inde `normal / monitor / seek_care / remeasure` | tek liste veya sabit eşleme tablosu (`decisions.md`) |
| 4 | Kalite eşiği: okuyucuda `kalite_skoru < 0.6` (0–1), B'nin orkestratöründe `quality < 60` (0–100); analiz şablonu sayısal skor değil `quality.status` (`ok/degraded/retry`) veriyor | kapıyı `quality.status === 'retry'` üzerinden kurmak |

## Analiz sonucu → DB `analysis_result` eşlemesi (öneri, karar B'nin)

B'nin tablosu `quality_score` (0–100), `quality_label` (`good/poor/unknown`), `summary JSONB` taşıyor.
Analiz şablonu v1.0 ile önerilen eşleme:

| Tablo sütunu | Analiz sonucu |
| --- | --- |
| `quality_label` | `ok` → `good`, `degraded` → `good` (gerekçeler `summary`'de), `retry` → `poor` |
| `quality_score` | `NULL` — hat sayısal kalite skoru üretmiyor; uydurulmamalı |
| `summary` | analiz sonucunun tamamı (şema sürümü, `quality.reasons`, vitallerin `confidence`'ı, `spo2.calibrated`) |

Bu tabloya yazan bir servis ucu yok; analiz servisi ya doğrudan DB'ye (uygulama rolüyle) ya da B'nin
ekleyeceği bir uçla yazmalı.

## Tekrar üretmek

```bash
# B'nin dalı (db.js ve package.json eklendikten sonra) ve PostgreSQL açıkken, health_proto/ içinden:
psql -f db/schema.sql && psql -f db/view_function_procedure.sql      # B'nin dalında
python simulator/simulator.py --synthetic --hr 72 --rr 14 --duration 60 --seed 1 --tcp 7100
node device_gateway/src/cli.js --port socket://127.0.0.1:7100 --ingest 127.0.0.1:50051 \
     --session <SOAP StartSession UUID> --subject S900 --duration 70
python simulator/simulator.py --synthetic --hr 72 --rr 14 --duration 60 --seed 1 --out data/s1.bin
python analysis/analyze.py --stream data/s1.bin --out data/s1.json
node device_gateway/tools/store_analysis.js --ingest 127.0.0.1:50051 --session <UUID> --subject S900 data/s1.json
```

Bu deneme otomatik teste dönüştürülmedi: PostgreSQL ve B'nin servisleri depoda kurulu/çalışır değil.
Geçidin iki çıkışı sahte servislerle `npm test` içinde sınanıyor (`test/ingest_sink.test.js`).
