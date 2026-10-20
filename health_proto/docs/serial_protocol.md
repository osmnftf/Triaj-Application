# Seri çerçeve protokolü (sözleşme v1)

Sahibi: **A** · Bekleyen: **B** (cihaz geçidi, Node.js) · Sabitlenme: Hafta 1

Bu çerçeve sahibi (A) ve geçidi yazan kişi (B) haber vermeden değiştirilemez. Değişiklik gerekirse
aynı gün haber verilir; bozucu değişiklikler aşama sonuna bırakılır.

## Bağlantı

- USB seri (ESP32-S3 yerel USB CDC), 921600 baud, 8N1.
- Simülatör aynı bayt akışını TCP üzerinden de verir (`socket://127.0.0.1:7000`).

## Çerçeve

```
+------+------+------+--------+--------+-----------------+-----+
| 0xA5 | 0x5A | type | len_lo | len_hi | payload (len B) | xor |
+------+------+------+--------+--------+-----------------+-----+
```

- `len`: payload uzunluğu, 16 bit little-endian (0–65535).
- `xor`: `type ^ len_lo ^ len_hi ^ payload[0] ^ … ^ payload[len-1]`. Senkron baytları **dahil değildir**.
- Çözücü, checksum hatalıysa veya tip bilinmiyorsa senkrondan **1 bayt** ilerleyip yeniden arar.
  Payload içinde `A5 5A` geçmesi sorun değildir.
- Referans uygulamalar: `pc/frames.py` (Python), `firmware/health_node/health_node.ino` (`sendFrame`).

## Tipler

| type | Ad | Payload | Sıklık |
| --- | --- | --- | --- |
| 0 | HELLO | UTF-8 JSON | açılışta + her 5 s |
| 1 | SENSORS | UTF-8 JSON | her 250 ms |
| 2 | AUDIO | PCM16 LE, mono, 16 kHz | 512 örnek (1024 B) / çerçeve, ~31 çerçeve/s |
| 3 | RADAR | ham UART baytları | geldikçe (isteğe bağlı; format **doğrulanmadı**) |

### HELLO

```json
{"device":"health_node","fw":"0.1.0","ppg_fs":100,"imu_fs":50,"audio_fs":16000,"frame_ms":250,
 "sensors":{"max30102":true,"max30205":true,"mpu6050":true,"inmp441":true,"mr60bha2":false}}
```

Simülatör ayrıca `"simulated": true` ve `"scenario"` (sentetik) veya `"replay_of"` (tekrar oynatma) ekler.

### SENSORS

```json
{"t":12250,"seq":48,
 "ppg":{"ir":[120364,120343,...],"red":[95210,...]},
 "imu":{"ax":[0.0012,...],"ay":[...],"az":[0.9987,...],"gx":[0.12,...],"gy":[...],"gz":[...]},
 "temp_c":33.412}
```

| Alan | Birim | Not |
| --- | --- | --- |
| `t` | ms | cihaz `millis()`; çerçeve gönderim anı |
| `seq` | — | 0'dan artan sayaç; boşluk = kayıp çerçeve |
| `ppg.ir`, `ppg.red` | ham ADC sayımı (18 bit) | MAX30102, 100 Hz, beklenen 25 örnek/çerçeve; `ir` ve `red` eşit uzunlukta |
| `imu.ax/ay/az` | g | MPU6050 ±2 g, 50 Hz, ~12–13 örnek/çerçeve |
| `imu.gx/gy/gz` | °/s | MPU6050 ±250 °/s |
| `temp_c` | °C | MAX30205 **deri** sıcaklığı; okunamazsa `null` |

Bir sensör yoksa ilgili dizi boş gelir (`[]`) ve HELLO'daki bayrağı `false` olur.

### AUDIO

INMP441'den 24 bit örnekler `>> 14` ile 16 bite indirilir (kazanç **doğrulanmadı**). Çerçevede zaman
damgası yoktur; ses sürekli akış kabul edilir ve oturum başına hizalanır.

## Bant genişliği

SENSORS ~1.1 kB × 4/s + AUDIO 32 kB/s ≈ 37 kB/s; 921600 baud (~92 kB/s) için yeterli pay var.
