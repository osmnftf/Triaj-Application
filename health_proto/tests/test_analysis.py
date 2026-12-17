import pytest

from analysis.analyze import analyze, validate
from analysis.session_data import load_session, load_stream
from pc.frames import FrameDecoder
from pc import collector
from pc.storage import SQLiteStorage
from simulator.simulator import replay_events, synthetic_events
from simulator.synthetic import SyntheticParams


def run(p: SyntheticParams) -> dict:
    raw = b"".join(e[1] for e in synthetic_events(p))
    result = analyze(load_stream(raw))
    validate(result)
    return result


@pytest.mark.parametrize("hr,rr,dur", [(72, 14, 60), (110, 22, 60), (50, 8, 90), (90, 18, 45)])
def test_vitals_recovered(hr, rr, dur):
    r = run(SyntheticParams(duration_s=dur, heart_rate=hr, respiration_rate=rr, seed=hr))
    v = r["vitals"]
    assert r["quality"]["status"] == "ok", r["quality"]["reasons"]
    assert v["heart_rate"]["value"] == pytest.approx(hr, abs=3)
    assert v["respiration_rate"]["value"] == pytest.approx(rr, abs=1.5)
    assert v["spo2"]["calibrated"] is False
    assert v["skin_temperature"]["value"] == pytest.approx(33.5, abs=1.0)


def test_spo2_tracks_ratio():
    lo = run(SyntheticParams(spo2=91, seed=7))["vitals"]["spo2"]["value"]
    hi = run(SyntheticParams(spo2=98, seed=7))["vitals"]["spo2"]["value"]
    assert lo == pytest.approx(91, abs=2) and hi == pytest.approx(98, abs=2)


@pytest.mark.parametrize("params,code", [
    (SyntheticParams(motion="constant"), "motion"),
    (SyntheticParams(motion="burst", seed=3), "motion"),
    (SyntheticParams(finger=False), "no_finger"),
    (SyntheticParams(duration_s=12), "too_short"),
])
def test_quality_gate_retry_withholds_values(params, code):
    r = run(params)
    assert r["quality"]["status"] == "retry"
    assert code in [x["code"] for x in r["quality"]["reasons"]]
    assert r["quality"]["message"]
    assert all(v["value"] is None for v in r["vitals"].values())


def test_db_session_and_replay_match(tmp_path):
    """Kaydedilen oturum ve onun simülatör tekrarı aynı sonucu vermeli."""
    st = SQLiteStorage(tmp_path / "h.db")
    sid = st.create_session("S010", consent=True, source="synthetic")
    col = collector.Collector(st, sid, "S010", tmp_path / "audio")
    dec = FrameDecoder()
    for _, raw in synthetic_events(SyntheticParams(duration_s=40, heart_rate=66, respiration_rate=12)):
        for f in dec.feed(raw):
            col.handle(f, 0.0)
    col.close()
    direct = analyze(load_session(st, sid))
    st.close()
    validate(direct)
    assert direct["session_id"] == sid and direct["subject_code"] == "S010"

    replayed = analyze(load_stream(b"".join(e[1] for e in replay_events(str(tmp_path / "h.db"), sid))))
    assert replayed["vitals"]["heart_rate"]["value"] == direct["vitals"]["heart_rate"]["value"]
    assert replayed["vitals"]["respiration_rate"]["value"] == direct["vitals"]["respiration_rate"]["value"]
