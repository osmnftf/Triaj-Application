# Cihaz geçidi mesajları (sensor.proto için öneri)

Sahibi: **A** (geçit) · Karar veren: **B** (`sensor.proto` sahibi) · Durum: **öneri**; gRPC çıkışı bu öneriyle
çalışıyor (Hafta 3), B'nin onayı bekleniyor

Cihaz geçidi seri çerçeveleri ([`serial_protocol.md`](serial_protocol.md)) aşağıdaki düz mesajlara
çevirir. Mesajlar JSONL olarak yazılabilir (`--out`) veya gRPC ile `SensorService.StreamSensorData`
akışına gönderilir (`--grpc`). gRPC eşlemesi
[`../device_gateway/proto/sensor_proposal.proto`](../device_gateway/proto/sensor_proposal.proto) dosyasındadır;
B'nin `proto/sensor.proto` dosyasıyla farkı ve gerekçesi: [`sensor_proto_review.md`](sensor_proto_review.md).
Alan adları öneridir — `sensor.proto` farklı karar verirse geçit ona uyar, bu belge güncellenir.

## Ortak alanlar

| Alan | Tür | gRPC (`SensorData`) | Not |
| --- | --- | --- | --- |
| `kind` | string | `oneof payload` | `device_info` \| `sensor_batch` \| `audio_chunk` \| `radar_chunk` |
| `session_id` | string \| null | `session_id` (boş = yok) | SOAP oturum servisinden (B) gelir; şimdilik `--session` ile verilir |
| `host_ts_ms` | int64 | `timestamp` | PC'nin çerçeveyi aldığı an, Unix ms |
| — | — | `device_id` | HELLO'daki `device`; sonraki mesajlara da yazılır |

## `device_info` (HELLO, açılışta + 5 s'de bir)

`device`, `fw` (string; gRPC'de `firmware`) · `ppg_fs`, `imu_fs`, `audio_fs`, `frame_ms` (int) ·
`sensors` (map<string,bool>) · `simulated` (bool)

## `sensor_batch` (SENSORS, 250 ms'de bir)

| Alan | Tür | Birim |
| --- | --- | --- |
| `device_t_ms` | uint32 | cihaz `millis()` |
| `seq` | uint32 | boşluk = kayıp çerçeve; azalırsa cihaz yeniden başladı |
| `ppg_ir`, `ppg_red` | repeated uint32 | ham ADC, 100 Hz, ~25 örnek |
| `accel_x/y/z` | repeated float | g, 50 Hz, ~12–13 örnek |
| `gyro_x/y/z` | repeated float | °/s |
| `temp_c` | optional float | deri sıcaklığı; okunamazsa JSONL'de `null`, gRPC'de alan yok (0 °C değil) |

## `audio_chunk` (AUDIO, ~31/s)

`sample_rate` (int, HELLO'dan) · `pcm16le` (bytes; JSONL'de base64) — 512 örnek, mono.

## `radar_chunk` (RADAR, isteğe bağlı)

`data` (bytes) — MR60BHA2 çerçeve formatı **doğrulanmadı**, ham iletilir.

## gRPC akış davranışı (geçit tarafı)

- Oturum boyunca tek client-streaming çağrı; kaynak (kart/simülatör) kopup yeniden bağlansa da akış açık kalır.
- Servise ulaşılamazsa veya akış koparsa geçit durmaz: mesajlar sayılarak atılır (`dropped_*`), en erken
  1 s sonra yeni akış açılır ve ilk mesaj olarak son `device_info` yeniden gönderilir.
- Geri basınç: sensör paketleri bekler, ses parçaları atılır (`dropped_audio`).
- Bağlantı şifresizdir (`createInsecure`); yalnızca aynı makine / yerel ağ için.

## B için açık sorular

- Akış tek bir client-streaming RPC mi kalsın, yoksa ses ayrı RPC mi? Ses bant genişliğinin çoğunu (~32 kB/s) oluşturuyor.
- `session_id` geçide nasıl gelecek: geçit SOAP'tan mı alır, yoksa orkestrasyon mu verir? Türü `string` mi `int` mi?
- Yukarıdaki geri basınç ve yeniden bağlanma davranışı servis için uygun mu?
