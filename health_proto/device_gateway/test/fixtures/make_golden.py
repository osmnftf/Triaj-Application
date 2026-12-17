"""Python referans kodlayıcısıyla (pc/frames.py) altın test akışı üretir.

JS çözücünün aynı sözleşmeyi uyguladığını doğrulamak için: golden.hex (bayt akışı, bozuk/çöp
baytlar dahil) ve golden.json (Python çözücünün bu akıştan çıkardığı çerçeveler).

    python device_gateway/test/fixtures/make_golden.py    # health_proto/ içinden
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from pc.frames import FrameDecoder, FrameType, encode_frame, encode_json  # noqa: E402

here = Path(__file__).parent
hello = {"device": "health_node", "fw": "0.1.0", "ppg_fs": 100, "imu_fs": 50, "audio_fs": 16000, "frame_ms": 250,
         "sensors": {"max30102": True, "max30205": True, "mpu6050": True, "inmp441": True, "mr60bha2": False}}
sensors = {"t": 250, "seq": 0, "ppg": {"ir": [120364, 120343], "red": [95210, 95201]},
           "imu": {"ax": [0.0012], "ay": [-0.0031], "az": [0.9987], "gx": [0.12], "gy": [-0.05], "gz": [0.0]},
           "temp_c": 33.412}
bad = bytearray(encode_json(FrameType.SENSORS, dict(sensors, seq=99)))
bad[-1] ^= 0xFF
stream = (
    b"\x00\xA5garbage"
    + encode_json(FrameType.HELLO, hello)
    + encode_json(FrameType.SENSORS, sensors)
    + bytes(bad)
    + encode_frame(FrameType.AUDIO, bytes(range(256)) * 4)
    + b"\xA5\x5A\x09\x01\x00\x00\x08"          # bilinmeyen tip
    + encode_frame(FrameType.RADAR, b"\xA5\x5A\x01\xff")
    + encode_json(FrameType.SENSORS, dict(sensors, t=500, seq=1, temp_c=None))
)
dec = FrameDecoder()
frames = [{"type": f.type, "payload_hex": f.payload.hex()} for f in dec.feed(stream)]
(here / "golden.hex").write_text(stream.hex() + "\n")
(here / "golden.json").write_text(json.dumps({
    "frames": frames, "checksum_errors": dec.checksum_errors, "bytes_skipped": dec.bytes_skipped,
}, indent=1) + "\n")
print(f"{len(frames)} çerçeve, checksum_errors={dec.checksum_errors}, bytes_skipped={dec.bytes_skipped}")
