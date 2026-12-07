"""ML özellik hattı (analysis/features.py) ve sentetik kohort (simulator/make_sessions.py)."""

import csv
import math

import numpy as np
import pytest

from analysis.analyze import FINGER_DC_MIN, PERIODICITY_MIN
from analysis.features import FEATURES, META, parse_notes, session_rows, split_by_subject, write_csv
from analysis.session_data import load_session, load_stream
from pc.storage import SQLiteStorage
from simulator.make_sessions import make_subject, record, subject_codes
from simulator.simulator import synthetic_events
from simulator.synthetic import SyntheticParams


def rows_for(notes: str, **kw) -> list[dict]:
    data = load_stream(b"".join(e[1] for e in synthetic_events(SyntheticParams(**kw))))
    data.subject_code = "S900"
    return session_rows(data, notes)


def test_parse_notes():
    assert parse_notes("protocol=v1 task=rest ilk deneme a=b=c") == {"protocol": "v1", "task": "rest", "a": "b=c"}
    assert parse_notes("") == {}


def test_windows_and_columns():
    rows = rows_for("protocol=v1 task=rest", duration_s=40.0, heart_rate=75)
    assert [(r["win_start_s"], r["win_end_s"]) for r in rows] == [(0.0, 20.0), (10.0, 30.0), (20.0, 40.0)]
    for r in rows:
        assert set(r) == set(META) | set(FEATURES)
        assert r["task"] == "rest" and r["quality_label"] == "good"
        assert r["hr_bpm"] == pytest.approx(75, abs=3)
        assert r["pulse_periodicity"] > PERIODICITY_MIN
        assert r["fraction_moving"] == 0.0


def test_short_session_gives_one_window():
    rows = rows_for("task=nofinger", duration_s=12.0, finger=False)
    assert len(rows) == 1 and rows[0]["win_end_s"] == 12.0
    assert rows[0]["ppg_dc_ir"] < FINGER_DC_MIN and rows[0]["quality_label"] == "bad"


def test_motion_shows_in_imu_features():
    still = rows_for("task=rest", duration_s=20.0, seed=1)[0]
    moving = rows_for("task=motion", duration_s=20.0, motion="constant", seed=1)[0]
    assert moving["accel_dyn_rms_g"] > 10 * still["accel_dyn_rms_g"]
    assert moving["fraction_moving"] == 1.0


def test_split_by_subject_keeps_subjects_apart():
    rows = [{"subject_code": f"S9{k:02d}", "i": i} for k in range(10) for i in range(5)]
    train, test = split_by_subject(rows, test_fraction=0.3, seed=1)
    assert len(train) + len(test) == len(rows)
    tr, te = {r["subject_code"] for r in train}, {r["subject_code"] for r in test}
    assert not tr & te and len(te) == 3
    with pytest.raises(ValueError):
        split_by_subject(rows[:5])


def test_csv_writes_nan_as_empty(tmp_path):
    rows = rows_for("task=rest", duration_s=8.0)   # nabız ve SpO2 için çok kısa → NaN
    write_csv(rows, tmp_path / "f.csv")
    back = list(csv.DictReader(open(tmp_path / "f.csv", encoding="utf-8")))
    assert list(back[0]) == list(META) + list(FEATURES)
    empty = [f for f in FEATURES if isinstance(rows[0][f], float) and math.isnan(rows[0][f])]
    assert {"hr_bpm", "spo2_ratio_r"} <= set(empty) and all(back[0][f] == "" for f in empty)


def test_subject_codes_stay_in_synthetic_range():
    assert subject_codes("S910", 3) == ["S910", "S911", "S912"]
    for first, n in (("S001", 1), ("S995", 10)):
        with pytest.raises(ValueError):
            subject_codes(first, n)


def test_record_writes_labelled_synthetic_session(tmp_path):
    subj = make_subject("S950", np.random.default_rng(0))
    with SQLiteStorage(tmp_path / "c.db") as st:
        sid = record(st, subj, "rest", seed=7, audio_dir=None)
        sess = st.get_session(sid)
        assert sess.source == "synthetic" and sess.consent
        assert parse_notes(sess.notes)["task"] == "rest"
        refs = {r.metric: r.value for r in st.list_references(sid)}
        assert refs["heart_rate"] == pytest.approx(subj.heart_rate, abs=4)
        rows = session_rows(load_session(st, sid), sess.notes)
    assert len(rows) == 11 and {r["subject_code"] for r in rows} == {"S950"}
    assert np.median([r["hr_bpm"] for r in rows]) == pytest.approx(subj.heart_rate, abs=3)
