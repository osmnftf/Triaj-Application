"""Seri çerçeve protokolü: kodlayıcı ve akış çözücü.

Sözleşme (sahibi: A, bekleyen: B / cihaz geçidi) — ayrıntı: docs/serial_protocol.md

    0xA5 0x5A | type (1 B) | len (2 B, little-endian) | payload (len B) | xor (1 B)

xor = type ^ len_lo ^ len_hi ^ payload[0] ^ ... ^ payload[n-1]
(senkron baytları checksum'a dahil değildir.)
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from enum import IntEnum
from typing import Iterator

SYNC = b"\xA5\x5A"
HEADER_LEN = 5  # sync(2) + type(1) + len(2)
MAX_PAYLOAD = 0xFFFF


class FrameType(IntEnum):
    HELLO = 0    # JSON: cihaz/firmware bilgisi
    SENSORS = 1  # JSON: PPG, IMU, sıcaklık paketi
    AUDIO = 2    # PCM16 LE, mono, 16 kHz
    RADAR = 3    # ham bayt (MR60BHA2 çerçevesi doğrulanmadı)


_VALID_TYPES = frozenset(int(t) for t in FrameType)


@dataclass(frozen=True)
class Frame:
    type: int
    payload: bytes

    def json(self) -> dict:
        return json.loads(self.payload.decode("utf-8"))


def checksum(ftype: int, payload: bytes) -> int:
    n = len(payload)
    c = ftype ^ (n & 0xFF) ^ (n >> 8)
    for b in payload:
        c ^= b
    return c & 0xFF


def encode_frame(ftype: int, payload: bytes) -> bytes:
    if len(payload) > MAX_PAYLOAD:
        raise ValueError(f"payload too large: {len(payload)} > {MAX_PAYLOAD}")
    n = len(payload)
    return SYNC + bytes([ftype & 0xFF, n & 0xFF, n >> 8]) + payload + bytes([checksum(ftype, payload)])


def encode_json(ftype: int, obj: dict) -> bytes:
    return encode_frame(ftype, json.dumps(obj, separators=(",", ":")).encode("utf-8"))


class FrameDecoder:
    """Bayt akışından çerçeve çıkarır.

    Hatalı checksum veya bilinmeyen tipte senkron baytından bir bayt ilerleyip
    yeniden senkronize olur; bu yüzden yarım/bozuk veri sonraki çerçeveleri kaybettirmez.
    """

    def __init__(self, max_payload: int = MAX_PAYLOAD) -> None:
        self._buf = bytearray()
        self.max_payload = max_payload
        self.frames_ok = 0
        self.checksum_errors = 0
        self.bytes_skipped = 0

    def feed(self, data: bytes) -> Iterator[Frame]:
        self._buf.extend(data)
        while True:
            start = self._buf.find(SYNC)
            if start < 0:
                # Son bayt 0xA5 ise bir sonraki okumada senkronun yarısı olabilir.
                keep = 1 if self._buf[-1:] == SYNC[:1] else 0
                self.bytes_skipped += len(self._buf) - keep
                del self._buf[: len(self._buf) - keep]
                return
            if start:
                self.bytes_skipped += start
                del self._buf[:start]
            if len(self._buf) < HEADER_LEN:
                return
            ftype = self._buf[2]
            n = self._buf[3] | (self._buf[4] << 8)
            if ftype not in _VALID_TYPES or n > self.max_payload:
                self._resync()
                continue
            total = HEADER_LEN + n + 1
            if len(self._buf) < total:
                return
            payload = bytes(self._buf[HEADER_LEN : HEADER_LEN + n])
            if checksum(ftype, payload) != self._buf[total - 1]:
                self.checksum_errors += 1
                self._resync()
                continue
            del self._buf[:total]
            self.frames_ok += 1
            yield Frame(ftype, payload)

    def _resync(self) -> None:
        self.bytes_skipped += 1
        del self._buf[:1]
