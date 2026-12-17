"""Kalite kapısı (hat 0.3.0): nabız sinyalinin gücü gürültüden bağımsız ölçülür."""

import numpy as np
import pytest

from analysis import dsp
from analysis.analyze import PERIODICITY_MIN, PI_MIN, analyze, validate
from analysis.session_data import load_stream
from simulator.simulator import synthetic_events
from simulator.synthetic import SyntheticParams


def run(**kw) -> dict:
    r = analyze(load_stream(b"".join(e[1] for e in synthetic_events(SyntheticParams(**kw)))))
    validate(r)
    return r


@pytest.mark.parametrize("seed", range(3))
def test_noise_without_pulse_is_rejected(seed):
    """Parmak temasta ama nabız yok: eski kapı gürültüyü sinyal sayıp 70-88 bpm uyduruyordu."""
    r = run(perfusion=0.0, ppg_noise=400.0, seed=seed)
    m = r["quality"]["metrics"]
    assert m["perfusion_index"] > PI_MIN            # ham PI gürültüyle eşiği geçiyor
    assert m["pulse_periodicity"] < PERIODICITY_MIN
    assert r["quality"]["status"] == "retry" and "weak_signal" in [x["code"] for x in r["quality"]["reasons"]]
    assert r["vitals"]["heart_rate"]["value"] is None


@pytest.mark.parametrize("hr", [45, 90, 180])
def test_pulse_pi_does_not_grow_with_noise(hr):
    """Aynı zayıf nabız temiz ve gürültülü kayıtta aynı kapı kararını almalı."""
    clean = run(heart_rate=hr, perfusion=0.0036)["quality"]["metrics"]
    noisy = run(heart_rate=hr, perfusion=0.0036, ppg_noise=200.0)["quality"]["metrics"]
    assert noisy["perfusion_index"] > clean["perfusion_index"]
    assert noisy["pulse_perfusion_index"] == pytest.approx(clean["pulse_perfusion_index"], rel=0.15)


def test_pulse_pi_nearly_flat_over_heart_rate():
    """HR_BAND (≤3.5 Hz) yüksek nabızda dalga harmoniklerini kesip PI'yi düşürüyordu."""
    pis = [run(heart_rate=hr)["quality"]["metrics"]["pulse_perfusion_index"] for hr in (55, 180)]
    assert min(pis) / max(pis) > 0.7


def test_pulse_quality_on_short_or_empty_signal():
    assert dsp.pulse_quality(np.full(100, 1000.0), 100)["pulse_pi"] == 0.0
