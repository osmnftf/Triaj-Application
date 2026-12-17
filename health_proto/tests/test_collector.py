import wave

import pytest

from pc import collector
from pc.frames import FrameDecoder, FrameType, encode_frame, encode_json
from pc.storage import SQLiteStorage


def test_refuses_without_consent(tmp_path, capsys):
    db = tmp_path / "h.db"
    rc = collector.main(["--port", "COM99", "--subject", "S001", "--db", str(db)])
    assert rc == 2
    assert "--consent" in capsys.readouterr().err
    assert not db.exists()


@pytest.mark.parametrize("code", ["Ahmet", "s001", "S01", "S0001"])
def test_refuses_non_anonymous_subject(tmp_path, code):
    rc = collector.main(["--port", "COM99", "--subject", code, "--consent", "--db", str(tmp_path / "h.db")])
    assert rc == 2


def test_storage_rejects_no_consent():
    st = SQLiteStorage(":memory:")
    with pytest.raises(PermissionError):
        st.create_session("S001", consent=False)


def test_reference_requires_session():
    st = SQLiteStorage(":memory:")
    with pytest.raises(KeyError):
        st.add_reference(42, "spo2", 97, "%", "oksimetre")
    sid = st.create_session("S003", consent=True)
    st.add_reference(sid, "spo2", 97, "%", "oksimetre")
    assert st.list_references(sid)[0].value == 97


def test_collector_handles_each_frame_type(tmp_path):
    st = SQLiteStorage(tmp_path / "h.db")
    sid = st.create_session("S002", consent=True)
    col = collector.Collector(st, sid, "S002", tmp_path / "audio")
    raw = (
        encode_json(FrameType.HELLO, {"device": "health_node", "audio_fs": 16000})
        + encode_json(FrameType.SENSORS, {"t": 250, "seq": 0, "ppg": {"ir": [1, 2], "red": [3, 4]}, "temp_c": 33.0})
        + encode_frame(FrameType.AUDIO, bytes(1024))
        + encode_frame(FrameType.RADAR, b"\x01\x02")
        + encode_frame(FrameType.SENSORS, b"{not json")
    )
    for f in FrameDecoder().feed(raw):
        col.handle(f, 0.0)
    col.close()
    sess = st.get_session(sid)
    assert sess.device_info["device"] == "health_node" and sess.ended_at
    (row,) = st.iter_sensor_frames(sid)
    assert row.t_ms == 250 and row.payload["temp_c"] == 33.0
    assert col.json_errors == 1
    with wave.open(sess.audio_path) as w:
        assert w.getframerate() == 16000 and w.getnframes() == 512
