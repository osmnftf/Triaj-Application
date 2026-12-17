import pytest

from pc.frames import FrameDecoder, FrameType, checksum, encode_frame, encode_json


def test_encode_layout():
    raw = encode_frame(FrameType.AUDIO, b"\x01\x02\x03")
    assert raw[:2] == b"\xA5\x5A"
    assert raw[2] == 2
    assert raw[3:5] == b"\x03\x00"
    assert raw[5:8] == b"\x01\x02\x03"
    assert raw[8] == 2 ^ 3 ^ 0 ^ 1 ^ 2 ^ 3


def test_roundtrip_json():
    raw = encode_json(FrameType.SENSORS, {"t": 5, "temp_c": 33.1})
    frames = list(FrameDecoder().feed(raw))
    assert len(frames) == 1 and frames[0].type == FrameType.SENSORS
    assert frames[0].json() == {"t": 5, "temp_c": 33.1}


def test_byte_by_byte_feed():
    raw = encode_json(FrameType.HELLO, {"fw": "x"}) + encode_frame(FrameType.AUDIO, bytes(1024))
    dec = FrameDecoder()
    out = [f for b in raw for f in dec.feed(bytes([b]))]
    assert [f.type for f in out] == [FrameType.HELLO, FrameType.AUDIO]


def test_resync_after_garbage_and_bad_checksum():
    good = encode_json(FrameType.SENSORS, {"t": 1})
    bad = bytearray(encode_json(FrameType.SENSORS, {"t": 2}))
    bad[-1] ^= 0xFF
    stream = b"\x00\xA5\x13garbage" + bytes(bad) + good
    dec = FrameDecoder()
    frames = list(dec.feed(stream))
    assert [f.json()["t"] for f in frames] == [1]
    assert dec.checksum_errors == 1


def test_sync_bytes_inside_payload():
    payload = b"\xA5\x5A\x01\xff\xff" * 10
    frames = list(FrameDecoder().feed(encode_frame(FrameType.RADAR, payload)))
    assert frames[0].payload == payload


def test_unknown_type_is_skipped():
    weird = b"\xA5\x5A\x09\x01\x00\x00" + bytes([checksum(9, b"\x00")])
    good = encode_frame(FrameType.RADAR, b"ok")
    assert [f.payload for f in FrameDecoder().feed(weird + good)] == [b"ok"]


def test_payload_too_large():
    with pytest.raises(ValueError):
        encode_frame(FrameType.AUDIO, bytes(70_000))
