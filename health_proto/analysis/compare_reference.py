"""Analiz tahminlerini referans cihaz ölçümleriyle karşılaştırır (kıyas tablosu).

Referans ölçümler `pc/reference.py` ile oturuma eklenir (parmak oksimetresi, termometre, sayılan nefes).
Bu araç referansı olan her oturumu analiz eder ve ölçüt başına fark tablosu ile özet üretir.

Oturum satırları ölçüm verisidir: çıktıyı `data/` altına yazın, depoya koymayın. Rapora yalnızca
özet tablo girer; küçük örneklemden genel sonuç çıkarılmaz (CLAUDE.md).

Örnek:
    python analysis/compare_reference.py --db data/health.db
    python analysis/compare_reference.py --db data/health.db --source hardware --out data/reference_table.md
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from analysis.analyze import PIPELINE_VERSION, analyze  # noqa: E402
from analysis.session_data import load_session  # noqa: E402
from pc.storage import SQLiteStorage, Storage  # noqa: E402

# referans ölçütü → analiz sonucundaki vital
METRIC_TO_VITAL = {
    "heart_rate": "heart_rate",
    "spo2": "spo2",
    "respiration_rate": "respiration_rate",
    "temperature": "skin_temperature",
}
NOTES = {
    "spo2": "SpO2 kalibre değil (110 − 25R); fark kalibrasyon için kullanılır.",
    "temperature": "Analiz deri sıcaklığı verir; referans termometre vücut sıcaklığıysa fark beklenir.",
}


@dataclass
class Row:
    session_id: int
    subject_code: str
    source: str
    status: str
    metric: str
    reference: float
    n_reference: int
    estimate: float | None
    unit: str

    @property
    def diff(self) -> float | None:
        return None if self.estimate is None else self.estimate - self.reference


def compare(storage: Storage, sources: set[str] | None = None) -> list[Row]:
    rows: list[Row] = []
    for sess in storage.list_sessions():
        if sources and sess.source not in sources:
            continue
        refs = storage.list_references(sess.id)
        if not refs:
            continue
        result = analyze(load_session(storage, sess.id))
        for metric, vital in METRIC_TO_VITAL.items():
            values = [r.value for r in refs if r.metric == metric]
            if not values:
                continue
            v = result["vitals"][vital]
            rows.append(Row(sess.id, sess.subject_code, sess.source, result["quality"]["status"], metric,
                            float(np.mean(values)), len(values), v["value"], v["unit"]))
    return rows


def summarize(rows: list[Row]) -> list[dict]:
    out = []
    for metric in METRIC_TO_VITAL:
        ms = [r for r in rows if r.metric == metric]
        if not ms:
            continue
        d = np.asarray([r.diff for r in ms if r.diff is not None], dtype=float)
        out.append({
            "metric": metric, "unit": ms[0].unit, "sessions": len(ms), "compared": len(d),
            "no_estimate": len(ms) - len(d),
            "subjects": len({r.subject_code for r in ms if r.diff is not None}),
            "bias": float(d.mean()) if len(d) else None,
            "mae": float(np.abs(d).mean()) if len(d) else None,
            "max_abs": float(np.abs(d).max()) if len(d) else None,
        })
    return out


def _f(x: float | None, nd: int = 1) -> str:
    return "—" if x is None else f"{x:.{nd}f}"


def to_markdown(rows: list[Row]) -> str:
    lines = [f"# Referans cihaz kıyası (hat sürümü `{PIPELINE_VERSION}`)", ""]
    if not rows:
        return "\n".join(lines + ["Referans ölçümü olan oturum yok.", ""])
    synthetic = sum(r.source != "hardware" for r in rows)
    if synthetic:
        lines += [f"**Uyarı:** {synthetic} satır gerçek donanımdan değil (simülatör/sentetik); doğruluk kanıtı sayılmaz.", ""]
    lines += [
        "## Özet",
        "",
        "| Ölçüt | Birim | Oturum | Kıyaslanan | Tahmin yok | Katılımcı | Yanlılık (tahmin − referans) | OMH | En büyük fark |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for s in summarize(rows):
        lines.append(f"| {s['metric']} | {s['unit']} | {s['sessions']} | {s['compared']} | {s['no_estimate']} | "
                     f"{s['subjects']} | {_f(s['bias'], 2)} | {_f(s['mae'], 2)} | {_f(s['max_abs'])} |")
    lines += ["", "OMH: ortalama mutlak hata. \"Tahmin yok\": kalite kapısı değer vermedi (retry) veya vital hesaplanamadı.",
              "Örneklem küçüktür; bu tablo ön bulgudur, genel doğruluk iddiası değildir."]
    lines += [f"- {m}: {NOTES[m]}" for m in NOTES if any(r.metric == m for r in rows)]
    lines += [
        "",
        "## Oturumlar (ölçüm verisi — depoya konmaz)",
        "",
        "| Oturum | Kod | Kaynak | Kalite | Ölçüt | Referans (n) | Tahmin | Fark |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in rows:
        lines.append(f"| {r.session_id} | {r.subject_code} | {r.source} | {r.status} | {r.metric} | "
                     f"{_f(r.reference)} ({r.n_reference}) | {_f(r.estimate)} | {_f(r.diff)} |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--db", default="data/health.db")
    p.add_argument("--source", action="append", choices=["hardware", "simulator", "synthetic"],
                   help="yalnızca bu kaynak(lar); varsayılan hepsi")
    p.add_argument("--out", help="tabloyu dosyaya yaz (data/ altına)")
    args = p.parse_args(argv)

    with SQLiteStorage(args.db) as st:
        text = to_markdown(compare(st, set(args.source) if args.source else None))
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
