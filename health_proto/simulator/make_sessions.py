"""Sentetik katılımcı kohortu: ölçüm protokolündeki oturumları (R/M/F + zayıf temas) DB'ye yazar.

Kart yokken ML özellik hattını, katılımcıya göre ayırmayı ve referans kıyas aracını uçtan uca denemek için.
Her sanal katılımcının kendi fizyolojisi (nabız, solunum, SpO2, deri sıcaklığı, perfüzyon, sensör gürültüsü)
vardır; böylece katılımcıya göre ayırma gerçekten farklı kişilere genellemeyi sınar.

Bu oturumlar **gerçek ölçüm değildir**: `source=synthetic`, kodlar S900–S999 (protokolde ekip/sentetik için
ayrılmış aralık). ML modeli bunlarla yalnızca hat denemesi için eğitilir; raporlanan sonuçlar gerçek veriyle.

Örnek (≈1 dk, sesle ~250 MB; sessiz: --no-audio):
    python simulator/make_sessions.py --subjects 12 --db data/health.db --audio-dir data/audio
    python analysis/features.py --db data/health.db --source synthetic --out data/features.csv
"""

from __future__ import annotations

import argparse
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pc.collector import Collector  # noqa: E402
from pc.frames import FrameDecoder  # noqa: E402
from pc.storage import SQLiteStorage, Storage, validate_subject_code  # noqa: E402
from simulator.simulator import synthetic_events  # noqa: E402
from simulator.synthetic import SyntheticParams  # noqa: E402

COHORT_TAG = "c1"
REFERENCE_DEVICE = "sentetik: üretim parametresi (gerçek cihaz değil)"

# görev → (süre s, SyntheticParams'a eklenecek alanlar). R/M/F ölçüm protokolü v1'den; weak yalnızca sentetik.
TASKS: dict[str, tuple[float, dict]] = {
    "rest": (120.0, {}),
    "motion": (60.0, {"motion": "burst"}),
    "nofinger": (30.0, {"finger": False}),
    "weak": (60.0, {"perfusion": 0.0012, "ppg_noise": 150.0}),
}


@dataclass
class Subject:
    code: str
    heart_rate: float
    respiration_rate: float
    spo2: float
    skin_temp: float
    perfusion: float
    ppg_noise: float


def make_subject(code: str, rng: np.random.Generator) -> Subject:
    return Subject(
        code=code,
        heart_rate=float(rng.uniform(55, 95)),
        respiration_rate=float(rng.uniform(10, 20)),
        spo2=float(rng.uniform(95, 99)),
        skin_temp=float(rng.uniform(32.0, 35.0)),
        perfusion=float(np.clip(rng.lognormal(np.log(0.01), 0.4), 0.004, 0.025)),
        ppg_noise=float(rng.uniform(25, 80)),
    )


def subject_codes(first: str, n: int) -> list[str]:
    start = int(validate_subject_code(first)[1:])
    codes = [f"S{k:03d}" for k in range(start, start + n)]
    if start < 900 or start + n - 1 > 999:
        raise ValueError("sentetik kodlar S900–S999 aralığında olmalı (ölçüm protokolü §2)")
    return codes


def record(storage: Storage, subj: Subject, task: str, seed: int, audio_dir: Path | None,
           rest_jitter: float = 0.0) -> int:
    duration, extra = TASKS[task]
    params = SyntheticParams(
        duration_s=duration, heart_rate=subj.heart_rate + rest_jitter, respiration_rate=subj.respiration_rate,
        spo2=subj.spo2, skin_temp=subj.skin_temp, perfusion=subj.perfusion, ppg_noise=subj.ppg_noise, seed=seed,
    )
    for k, v in extra.items():
        setattr(params, k, v)
    notes = f"protocol=v1 task={task} cohort={COHORT_TAG} seed={seed}"
    # Sentetik katılımcının "onamı" yok; consent=True collector'ın kuralını korumak için (kod aralığı S9xx).
    sid = storage.create_session(subj.code, consent=True, notes=notes, source="synthetic")
    col = Collector(storage, sid, subj.code, audio_dir)
    dec = FrameDecoder()
    t0 = time.time()
    for t_ms, raw in synthetic_events(params):
        for frame in dec.feed(raw):
            col.handle(frame, t0 + t_ms / 1000)
    col.close()
    if task == "rest":
        rng = np.random.default_rng(seed + 1)
        for metric, value, unit in (("heart_rate", params.heart_rate + rng.normal(0, 1), "bpm"),
                                    ("spo2", params.spo2 + rng.normal(0, 0.5), "%"),
                                    ("respiration_rate", params.respiration_rate, "breaths/min")):
            storage.add_reference(sid, metric, round(float(value)), unit, REFERENCE_DEVICE, notes="synthetic")
    return sid


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--subjects", type=int, default=12)
    p.add_argument("--first", default="S910", help="ilk katılımcı kodu (S900–S999)")
    p.add_argument("--rest-sessions", type=int, default=2, help="katılımcı başına dinlenme oturumu")
    p.add_argument("--tasks", default="rest,motion,nofinger,weak")
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--db", default="data/health.db")
    p.add_argument("--audio-dir", default="data/audio")
    p.add_argument("--no-audio", action="store_true")
    args = p.parse_args(argv)

    sys.stdout.reconfigure(encoding="utf-8")
    tasks = [t for t in args.tasks.split(",") if t]
    unknown = set(tasks) - set(TASKS)
    if unknown:
        p.error(f"bilinmeyen görev: {', '.join(sorted(unknown))}")
    audio_dir = None if args.no_audio else Path(args.audio_dir)
    Path(args.db).parent.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(args.seed)
    n = 0
    with SQLiteStorage(args.db) as st:
        for i, code in enumerate(subject_codes(args.first, args.subjects)):
            subj = make_subject(code, rng)
            for task in tasks:
                reps = args.rest_sessions if task == "rest" else 1
                for r in range(reps):
                    seed = args.seed * 100_000 + i * 100 + len(TASKS) * r + list(TASKS).index(task)
                    jitter = float(rng.normal(0, 3)) if task == "rest" and r else 0.0
                    sid = record(st, subj, task, seed, audio_dir, jitter)
                    n += 1
                    print(f"{code} {task:8s} oturum {sid}")
    print(f"{n} sentetik oturum → {args.db}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
