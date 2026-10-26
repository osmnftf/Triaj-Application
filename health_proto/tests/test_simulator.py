import socket
import threading
import wave

from pc import collector
from pc.frames import FrameDecoder
from pc.storage import SQLiteStorage
from simulator.simulator import stream, synthetic_events
from simulator.synthetic import SyntheticParams


def test_collector_writes_session(tmp_path):
    st = SQLiteStorage(tmp_path / "h.db")
    sid = st.create_session("S002", consent=True, source="synthetic")
    col = collector.Collector(st, sid, "S002", tmp_path / "audio")
    dec = FrameDecoder()
    for _, raw in synthetic_events(SyntheticParams(duration_s=5)):
        for f in dec.feed(raw):
            col.handle(f, 0.0)
    col.close()
    sess = st.get_session(sid)
    assert sess.device_info["ppg_fs"] == 100 and sess.ended_at
    frames = list(st.iter_sensor_frames(sid))
    assert len(frames) == 20 and len(frames[0].payload["ppg"]["ir"]) == 25
    with wave.open(sess.audio_path) as w:
        assert w.getframerate() == 16000
        assert abs(w.getnframes() - 5 * 16000) <= 512


def test_end_to_end_over_tcp(tmp_path):
    """simülatör (TCP sunucu) → collector main (socket://) → SQLite + WAV."""
    events = synthetic_events(SyntheticParams(duration_s=3))
    srv = socket.create_server(("127.0.0.1", 0))
    port = srv.getsockname()[1]

    def serve():
        conn, _ = srv.accept()
        with conn:
            stream(events, conn.sendall, speed=0)
        srv.close()

    threading.Thread(target=serve, daemon=True).start()
    db = tmp_path / "h.db"
    rc = collector.main([
        "--port", f"socket://127.0.0.1:{port}", "--subject", "S004", "--consent", "--source", "simulator",
        "--db", str(db), "--audio-dir", str(tmp_path / "audio"), "--duration", "5",
    ])
    assert rc == 0
    with SQLiteStorage(db) as st:
        (sess,) = st.list_sessions()
        assert sess.source == "simulator" and sess.device_info.get("simulated") is True
        assert len(list(st.iter_sensor_frames(sess.id))) == 12
