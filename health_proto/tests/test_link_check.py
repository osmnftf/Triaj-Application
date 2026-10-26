import socket
import threading

from pc import collector, link_check
from pc.frames import FrameDecoder, FrameType, encode_frame, encode_json
from pc.storage import SQLiteStorage

HELLO = {"device": "health_node", "sensors": {"max30102": True, "max30205": True, "mpu6050": True,
                                               "inmp441": True, "mr60bha2": False}}


def sensors(seq: int, ir: int = 120_000, temp: float | None = 33.0) -> bytes:
    return encode_json(FrameType.SENSORS, {
        "t": (seq + 1) * 250, "seq": seq,
        "ppg": {"ir": [ir] * 25, "red": [ir] * 25},
        "imu": {"ax": [0.0] * 12, "ay": [0.0] * 12, "az": [1.0] * 12, "gx": [0] * 12, "gy": [0] * 12, "gz": [0] * 12},
        "temp_c": temp,
    })


def feed(stats: link_check.LinkStats, raw: bytes, dt: float = 0.25) -> FrameDecoder:
    dec = FrameDecoder()
    for i, f in enumerate(dec.feed(raw)):
        stats.handle(f, i * dt)
    return dec


def test_healthy_stream_all_ok():
    raw = encode_json(FrameType.HELLO, HELLO) + b"".join(sensors(i) for i in range(20))
    raw += encode_frame(FrameType.AUDIO, (1000).to_bytes(2, "little", signed=True) * 512)
    st = link_check.LinkStats()
    r = st.report(feed(st, raw, dt=0.25))
    assert r["frames"]["SENSORS"] == 20 and r["seq_gaps"] == 0
    assert r["ppg_per_frame"]["mean"] == 25 and r["acc_mag_g"]["mean"] == 1.0
    assert r["audio_rms"] == 1000.0
    assert all(status == "OK" for status, _ in link_check.verdicts(r)), link_check.verdicts(r)


def test_detects_gaps_missing_sensor_and_silence():
    hello = dict(HELLO, sensors=dict(HELLO["sensors"], max30205=False))
    raw = encode_json(FrameType.HELLO, hello) + sensors(0, temp=None) + sensors(3, temp=None)
    raw += encode_frame(FrameType.AUDIO, bytes(1024))
    st = link_check.LinkStats()
    r = st.report(feed(st, raw))
    assert r["seq_gaps"] == 2 and r["temp_nulls"] == 2
    msgs = {m: s for s, m in link_check.verdicts(r)}
    assert any("max30205" in m and s == "UYARI" for m, s in msgs.items())
    assert any("sessiz" in m for m in msgs)
    assert any("sıcaklık verisi yok" in m for m in msgs)


def test_no_finger_is_reported():
    st = link_check.LinkStats()
    r = st.report(feed(st, b"".join(sensors(i, ir=1500) for i in range(4))))
    assert any("parmak yok" in m for _, m in link_check.verdicts(r))


def test_no_sensors_is_error():
    st = link_check.LinkStats()
    r = st.report(feed(st, encode_json(FrameType.HELLO, HELLO)))
    assert ("HATA", "SENSORS çerçevesi gelmedi") in link_check.verdicts(r)


def _serve_once(raw: bytes) -> int:
    srv = socket.create_server(("127.0.0.1", 0))
    port = srv.getsockname()[1]

    def serve():
        conn, _ = srv.accept()
        with conn:
            conn.sendall(raw)
        srv.close()

    threading.Thread(target=serve, daemon=True).start()
    return port


def test_main_over_tcp(capsys):
    port = _serve_once(encode_json(FrameType.HELLO, HELLO) + b"".join(sensors(i) for i in range(8)))
    rc = link_check.main(["--port", f"socket://127.0.0.1:{port}", "--duration", "2"])
    assert rc == 0
    assert "'SENSORS': 8" in capsys.readouterr().out


def test_collector_no_audio(tmp_path):
    port = _serve_once(encode_json(FrameType.HELLO, HELLO) + sensors(0) + encode_frame(FrameType.AUDIO, bytes(1024)))
    db = tmp_path / "h.db"
    rc = collector.main([
        "--port", f"socket://127.0.0.1:{port}", "--subject", "S005", "--consent", "--no-audio",
        "--db", str(db), "--audio-dir", str(tmp_path / "audio"), "--duration", "2",
    ])
    assert rc == 0
    with SQLiteStorage(db) as st:
        (sess,) = st.list_sessions()
        assert sess.audio_path is None
    assert not (tmp_path / "audio").exists()
