"""Nabız/solunum çıkarımı: yarı hız (alt harmonik) hataları, çözünürlük ve değerlendirme araçları."""

import pytest

from analysis import compare_reference, dsp, evaluate
from analysis.session_data import load_stream
from pc import collector
from pc.frames import FrameDecoder
from pc.storage import SQLiteStorage
from simulator.simulator import synthetic_events
from simulator.synthetic import SyntheticParams, generate_signals

WEAK_NOISY = {"perfusion": 0.0036, "ppg_noise": 200.0}


def session(**kw):
    return load_stream(b"".join(e[1] for e in synthetic_events(SyntheticParams(**kw))))


def test_default_synthetic_stream_unchanged_by_new_params():
    """Yeni parametrelerin varsayılanları eski akışı bayt bayt korur (simülatör sözleşmesi)."""
    a = generate_signals(SyntheticParams(duration_s=5, seed=3))
    b = generate_signals(SyntheticParams(duration_s=5, seed=3, ppg_noise=40.0, perfusion=0.012))
    assert (a.ppg_ir == b.ppg_ir).all() and (a.ppg_red == b.ppg_red).all()


@pytest.mark.parametrize("hr", [110, 130, 150, 180])
def test_heart_rate_not_halved_on_weak_noisy_signal(hr):
    """Otokorelasyon gürültüde 2T/3T tepesini seçip nabzı yarıya/üçte bire düşürüyordu."""
    d = session(heart_rate=hr, **WEAK_NOISY)
    est = dsp.heart_rate(d.ppg_ir, d.ppg_fs)
    assert est.value == pytest.approx(hr, abs=evaluate.HR_TOL_BPM)


def test_heart_rate_resolution_at_high_rate():
    """Medyan vuruş aralığı 100 Hz'de 150 bpm'i 150/153.8 basamaklarına yuvarlıyordu."""
    d = session(heart_rate=152, respiration_rate=14)
    assert dsp.heart_rate(d.ppg_ir, d.ppg_fs).value == pytest.approx(152, abs=1.0)


def test_ppg_respiration_not_halved_near_pulse_band():
    """Hızlı solunum + yavaş nabızda PPG solunumu yarı hıza (16) düşüyordu."""
    d = session(heart_rate=45, respiration_rate=32)
    assert dsp.respiration_from_ppg(d.ppg_ir, d.ppg_fs).value == pytest.approx(32, abs=evaluate.RR_TOL_BPM)


def test_evaluation_grid_meets_acceptance(monkeypatch):
    monkeypatch.setattr(evaluate, "HEART_RATES", (55, 130))
    monkeypatch.setattr(evaluate, "RESP_RATES", (10, 28))
    cases = [evaluate.run_case(c, hr, rr, 0) for c in ("temiz, 60 s", "zayıf perfüzyon + gürültü")
             for hr in evaluate.HEART_RATES for rr in evaluate.RESP_RATES]
    summaries = evaluate.summarize(cases)
    for s in summaries:
        assert s.status["retry"] == 0 and s.rr_missing == 0
        assert max(s.hr_err) < evaluate.HR_TOL_BPM and max(s.rr_err) < evaluate.RR_TOL_BPM
    report = evaluate.to_markdown(summaries, seeds=1)
    assert "gerçek sensördeki doğruluğu göstermez" in report and report.count("| 4 |") == 2


def _record(st, tmp_path, code, **params):
    sid = st.create_session(code, consent=True, source="synthetic")
    col = collector.Collector(st, sid, code, tmp_path / "audio")
    dec = FrameDecoder()
    for _, raw in synthetic_events(SyntheticParams(**params)):
        for f in dec.feed(raw):
            col.handle(f, 0.0)
    col.close()
    return sid


def test_compare_reference_table(tmp_path):
    st = SQLiteStorage(tmp_path / "h.db")
    good = _record(st, tmp_path, "S901", duration_s=40, heart_rate=70, respiration_rate=15)
    bad = _record(st, tmp_path, "S902", duration_s=40, finger=False)
    _record(st, tmp_path, "S903", duration_s=25)                     # referansı yok → tabloya girmez
    st.add_reference(good, "heart_rate", 72, "bpm", "parmak oksimetresi")
    st.add_reference(good, "heart_rate", 74, "bpm", "parmak oksimetresi")   # iki okuma → ortalama 73
    st.add_reference(good, "spo2", 98, "%", "parmak oksimetresi")
    st.add_reference(bad, "heart_rate", 80, "bpm", "parmak oksimetresi")

    rows = compare_reference.compare(st)
    assert [(r.session_id, r.metric) for r in rows] == [(good, "heart_rate"), (good, "spo2"), (bad, "heart_rate")]
    hr_good, _, hr_bad = rows
    assert hr_good.reference == 73 and hr_good.n_reference == 2
    assert hr_good.diff == pytest.approx(-3, abs=1.5)
    assert hr_bad.status == "retry" and hr_bad.estimate is None and hr_bad.diff is None

    (hr_sum, spo2_sum) = compare_reference.summarize(rows)
    assert (hr_sum["sessions"], hr_sum["compared"], hr_sum["no_estimate"], hr_sum["subjects"]) == (2, 1, 1, 1)
    assert hr_sum["bias"] == pytest.approx(hr_good.diff) and spo2_sum["metric"] == "spo2"

    text = compare_reference.to_markdown(rows)
    assert "gerçek donanımdan değil" in text and "kalibre değil" in text
    assert compare_reference.compare(st, {"hardware"}) == []
    st.close()
