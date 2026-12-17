"""ML için pencere bazlı özellik çıkarımı (ölçüm kalitesi iyi/kötü sınıflandırıcısı ve sonraki modeller).

Her oturum WINDOW_S uzunluğunda, HOP_S kaydırmalı pencerelere bölünür; her pencere bir satırdır.
Özellikler `analysis/dsp.py` ile aynı hesapları kullanır, kalite kapısının *kararını* değil ham ölçütlerini
verir (model kapıyı ezberlemesin). Etiket, oturum notundaki `task=` alanıdır (ölçüm protokolü, docs/
measurement_protocol.md); pencere düzeyinde etiket yoktur. Özellik sözlüğü: docs/ml_features.md.

Test verisi **katılımcıya göre** ayrılır (CLAUDE.md): `split_by_subject`. Pencereler aynı oturumdan geldiği
için pencereye göre rastgele ayırmak sızıntı olur.

Örnek:
    python analysis/features.py --db data/health.db --out data/features.csv
"""

from __future__ import annotations

import argparse
import csv
import sys
from dataclasses import replace
from pathlib import Path

import numpy as np

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from analysis import dsp  # noqa: E402
from analysis.session_data import SessionData, load_session  # noqa: E402

FEATURE_VERSION = "1.0"
WINDOW_S = 20.0
HOP_S = 10.0
QUALITY_LABEL = {"rest": "good", "motion": "bad", "nofinger": "bad", "weak": "bad"}

# Sıra CSV sütun sırasıdır; açıklamalar docs/ml_features.md'de. Değer yoksa NaN (CSV'de boş).
FEATURES = (
    "ppg_dc_ir", "ppg_dc_drift", "perfusion_index", "pulse_periodicity", "pulse_perfusion_index",
    "hr_bpm", "hr_acf_gap_bpm", "ibi_cv", "n_beats", "spo2_ratio_r",
    "accel_dyn_rms_g", "gyro_mean_dps", "fraction_moving",
    "temp_median_c", "temp_slope_c_per_s",
    "audio_rms_dbfs", "audio_clip_fraction",
)
META = ("session_id", "subject_code", "source", "task", "quality_label", "win_start_s", "win_end_s", "feature_version")


def parse_notes(notes: str) -> dict:
    """`protocol=v1 task=rest finger=index_left` → sözlük; `=` içermeyen sözcükler yok sayılır."""
    return dict(tok.split("=", 1) for tok in (notes or "").split() if "=" in tok)


def _slice(data: SessionData, start_s: float, end_s: float) -> SessionData:
    def cut(x: np.ndarray | None, fs: float):
        return None if x is None else x[int(start_s * fs): int(end_s * fs)]

    keep = (data.temp_t > start_s) & (data.temp_t <= end_s)
    return replace(data, ppg_ir=cut(data.ppg_ir, data.ppg_fs), ppg_red=cut(data.ppg_red, data.ppg_fs),
                   accel=cut(data.accel, data.imu_fs), gyro=cut(data.gyro, data.imu_fs),
                   temp=data.temp[keep], temp_t=data.temp_t[keep], audio=cut(data.audio, data.audio_fs))


def window_features(w: SessionData) -> dict:
    """Bir pencerenin (zaten kesilmiş SessionData) özellikleri."""
    nan = float("nan")
    f = dict.fromkeys(FEATURES, nan)
    ir, fs = w.ppg_ir, w.ppg_fs

    if len(ir):
        pq = dsp.pulse_quality(ir, fs)
        f.update(ppg_dc_ir=pq["dc"], perfusion_index=pq["pi"], pulse_periodicity=pq["periodicity"],
                 pulse_perfusion_index=pq["pulse_pi"])
        half = len(ir) // 2
        if pq["dc"] > 0 and half:
            f["ppg_dc_drift"] = abs(float(ir[half:].mean() - ir[:half].mean())) / pq["dc"]
        hr = dsp.heart_rate(ir, fs)
        f["n_beats"] = float(hr.details.get("n_beats", 0))
        if hr.value is not None:
            f["hr_bpm"] = hr.value
            f["ibi_cv"] = hr.details["ibi_cv"]
            if hr.details["acf_bpm"] is not None:
                f["hr_acf_gap_bpm"] = abs(hr.value - hr.details["acf_bpm"])
        sp = dsp.spo2_ratio_of_ratios(ir, w.ppg_red, fs)
        if sp.value is not None:
            f["spo2_ratio_r"] = sp.details["R"]

    if len(w.accel) >= w.imu_fs:
        moving, dyn = dsp.motion_mask(w.accel, w.gyro, w.imu_fs)
        f["accel_dyn_rms_g"] = dyn
        f["fraction_moving"] = float(moving.mean()) if len(moving) else nan
        if len(w.gyro):
            f["gyro_mean_dps"] = float(np.linalg.norm(w.gyro, axis=1).mean())

    ok = ~np.isnan(w.temp)
    if ok.sum() >= 4:
        f["temp_median_c"] = float(np.median(w.temp[ok]))
        f["temp_slope_c_per_s"] = float(np.polyfit(w.temp_t[ok], w.temp[ok], 1)[0])

    if w.audio is not None and len(w.audio):
        rms = float(np.sqrt(np.mean(w.audio ** 2)))
        f["audio_rms_dbfs"] = 20 * np.log10(rms + 1e-12)
        f["audio_clip_fraction"] = float(np.mean(np.abs(w.audio) >= 0.999))
    return f


def session_rows(data: SessionData, notes: str = "", window_s: float = WINDOW_S, hop_s: float = HOP_S) -> list[dict]:
    """Oturumu pencerelere böler. Oturum pencereden kısaysa tek (kısa) pencere döner ki kayıp olmasın."""
    tags = parse_notes(notes)
    task = tags.get("task", "")
    starts = list(np.arange(0.0, data.duration_s - window_s + 1e-9, hop_s)) or [0.0]
    rows = []
    for s in starts:
        e = min(s + window_s, data.duration_s)
        row = {"session_id": data.session_id, "subject_code": data.subject_code, "source": data.source,
               "task": task, "quality_label": QUALITY_LABEL.get(task, ""),
               "win_start_s": round(float(s), 2), "win_end_s": round(float(e), 2), "feature_version": FEATURE_VERSION}
        row.update(window_features(_slice(data, s, e)))
        rows.append(row)
    return rows


def split_by_subject(rows: list[dict], test_fraction: float = 0.25, seed: int = 0) -> tuple[list[dict], list[dict]]:
    """Katılımcı kodlarını karıştırıp ayırır; bir katılımcının tüm pencereleri tek tarafta kalır."""
    subjects = sorted({r["subject_code"] for r in rows})
    if len(subjects) < 2:
        raise ValueError("katılımcıya göre ayırmak için en az 2 katılımcı gerekir")
    rng = np.random.default_rng(seed)
    rng.shuffle(subjects)
    n_test = min(len(subjects) - 1, max(1, round(len(subjects) * test_fraction)))
    test = set(subjects[:n_test])
    return [r for r in rows if r["subject_code"] not in test], [r for r in rows if r["subject_code"] in test]


def _fmt(v):
    if isinstance(v, float):
        return "" if not np.isfinite(v) else f"{v:.6g}"
    return "" if v is None else v


def write_csv(rows: list[dict], path: str | Path) -> None:
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(META) + list(FEATURES))
        w.writeheader()
        for r in rows:
            w.writerow({k: _fmt(r[k]) for k in w.fieldnames})


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--db", default="data/health.db")
    p.add_argument("--out", default="data/features.csv", help="CSV (ölçüm verisi: data/ altında kalır, commit edilmez)")
    p.add_argument("--window", type=float, default=WINDOW_S)
    p.add_argument("--hop", type=float, default=HOP_S)
    p.add_argument("--source", choices=("hardware", "simulator", "synthetic"), help="yalnızca bu kaynaktaki oturumlar")
    args = p.parse_args(argv)

    sys.stdout.reconfigure(encoding="utf-8")
    from pc.storage import SQLiteStorage

    rows: list[dict] = []
    with SQLiteStorage(args.db) as st:
        for sess in st.list_sessions():
            if args.source and sess.source != args.source:
                continue
            rows += session_rows(load_session(st, sess.id), sess.notes, args.window, args.hop)
    write_csv(rows, args.out)
    tasks: dict[str, int] = {}
    for r in rows:
        tasks[r["task"] or "?"] = tasks.get(r["task"] or "?", 0) + 1
    n_subj = len({r["subject_code"] for r in rows})
    print(f"{len(rows)} pencere, {n_subj} katılımcı → {args.out}  görev: {tasks}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
