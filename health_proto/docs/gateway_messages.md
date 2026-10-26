# Cihaz geçidi mesajları (sensor.proto için öneri)

Sahibi: **A** (geçit) · Karar veren: **B** (`sensor.proto` sahibi) · Durum: **öneri**, Hafta 2

Cihaz geçidi seri çerçeveleri ([`serial_protocol.md`](serial_protocol.md)) aşağıdaki düz mesajlara
çevirir. Hafta 2'de bu mesajlar JSONL olarak yazılır; Hafta 3'te aynı alanlar B'nin `sensor.proto`'suna
eşlenip gRPC ile gönderilir. Alan adları öneridir — `sensor.proto` farklı karar verirse geçit ona uyar,
bu belge güncellenir.

## Ortak alanlar

| Alan | Tür | Not |
| --- | --- | --- |
| `kind` | string | `device_info` \| `sensor_batch` \| `audio_chunk` \| `radar_chunk` (proto'da `oneof`) |
| `session_id` | string \| null | SOAP oturum servisinden (B) gelir; şimdilik `--session` ile verilir |
| `host_ts_ms` | int64 | PC'nin çerçeveyi aldığı an, Unix ms |

## `device_info` (HELLO, açılışta + 5 s'de bir)

`device`, `fw` (string) · `ppg_fs`, `imu_fs`, `audio_fs`, `frame_ms` (int) ·
`sensors` (map<string,bool>) · `simulated` (bool)

## `sensor_batch` (SENSORS, 250 ms'de bir)

| Alan | Tür | Birim |
| --- | --- | --- |
| `device_t_ms` | uint32 | cihaz `millis()` |
| `seq` | uint32 | boşluk = kayıp çerçeve; azalırsa cihaz yeniden başladı |
| `ppg_ir`, `ppg_red` | repeated uint32 | ham ADC, 100 Hz, ~25 örnek |
| `accel_x/y/z` | repeated float | g, 50 Hz, ~12–13 örnek |
| `gyro_x/y/z` | repeated float | °/s |
| `temp_c` | optional float | deri sıcaklığı; okunamazsa yok/`null` |

## `audio_chunk` (AUDIO, ~31/s)

`sample_rate` (int, HELLO'dan) · `pcm16le` (bytes; JSONL'de base64) — 512 örnek, mono.

## `radar_chunk` (RADAR, isteğe bağlı)

`data` (bytes) — MR60BHA2 çerçeve formatı **doğrulanmadı**, ham iletilir.

## B için açık sorular

- Akış tek bir client-streaming RPC mi (`stream SensorMessage → Ack`), yoksa ses ayrı RPC mi?
  Ses bant genişliğinin çoğunu (~32 kB/s) oluşturuyor.
- `session_id` geçide nasıl gelecek: geçit SOAP'tan mı alır, yoksa orkestrasyon mu verir?
- Geri basınç: servis yavaşsa geçit tamponlasın mı, en eski sesi mi atsın?
