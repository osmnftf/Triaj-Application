# `proto/sensor.proto` incelemesi (A → B)

Yazan: **A** (cihaz geçidi sahibi, `sensor.proto` tüketicisi) · Karar veren: **B** · Tarih: 2026-11-14

İncelenen sürüm: `origin/b/week1-sensor-proto` dalı, `b080da4` ("Sensor.proto düzenlemesi").
Karşı öneri: [`../../proto/sensor_raw.proto`](../../proto/sensor_raw.proto) — **2026-12-18 güncellemesi:** öneri
silinmedi, ham akış sözleşmesi olarak `proto/` altına taşındı ve kendi paketini aldı (`iot.sensors.raw`).
B'nin `sensor.proto`'su DB'ye yazan sözleşme olarak kaldı; ayrıntı `decisions.md` (2026-12-18).

## Bulgular

| # | Bulgu | Etki |
| --- | --- | --- |
| 1 | `HeartRate` ve `AudioData` mesajlarının kapanış `}` işareti yok | Dosya derlenmiyor (`protoc` / `@grpc/proto-loader`) |
| 2 | `StreamResponse` ve `SensorService` iki kez tanımlı | Dosya derlenmiyor |
| 3 | `HeartRate { bpm, spo2 }` türetilmiş değer taşıyor; ham PPG (IR/kırmızı) alanı yok | Geçit nabız/SpO2 bilmez — onları analiz servisi ham sinyalden hesaplar. Ham örnek gitmezse analiz, kalite kapısı ve ML verisi olmaz |
| 4 | `AudioData.decibel` türetilmiş değer | Geçitte hesaplanmıyor; `raw_pcm_data` yeterli |
| 5 | `MotionData` tek örnek taşıyor (alanlar `repeated` değil) | 50 Hz IMU için saniyede 50 mesaj; seri çerçevede 250 ms'lik paket var (12–13 örnek) |
| 6 | `seq` ve cihaz zamanı (`millis`) yok | Kayıp çerçeve ve cihaz yeniden başlaması servis tarafında görülemez (`frames_dropped` kalite kodu buna dayanıyor) |
| 7 | `session_id` yok | Ölçüm hangi oturuma yazılacak? `session.wsdl` `StartSession` bir `sessionId` dönüyor ama akışta taşınmıyor |
| 8 | Örnekleme hızları ve `simulated` bilgisi (HELLO) yok | Servis PPG/IMU/ses hızını ve verinin simülatörden geldiğini bilemez; DB'de oturum kaynağı yazılamaz |
| 9 | Radar için mesaj yok | İsteğe bağlı; ham bayt iletmek için tek alan yeter |

## Öneride korunanlar

Paket (`iot.sensors`), servis (`SensorService`), RPC (`StreamSensorData`, client-streaming), zarf mesajı
(`SensorData`: `device_id`, `timestamp`, `oneof payload`) ve `StreamResponse` adları B'nin dosyasındaki gibidir.
Değişen: `oneof payload` içeriği ham paketler oldu (`DeviceInfo`, `SensorBatch`, `AudioChunk`, `RadarChunk`),
zarfa `session_id` ve yanıta `received` eklendi. Alan anlamları: [`gateway_messages.md`](gateway_messages.md).

## B'nin kararını bekleyenler

- `session_id` türü: öneride `string`; `session.wsdl`'de `xsd:int`. DB anahtarına göre B seçer.
- Ses ayrı RPC olsun mu? Öneride tek akış; geçit geri basınçta sesi atar, sensör paketlerini bekletir.
- `session_id` geçide nereden gelir: şimdilik `--session` ile elle veriliyor.
