"""Nabız ve solunum çıkarımının sentetik veride doğruluk raporu.

Bilinen nabız/solunum değerleriyle sentetik oturumlar üretir, analiz hattından geçirir ve hatayı
koşul başına özetler. Kabul ölçütü (Trello, H4): sentetik veride hata < 3 bpm ve < 2 nefes/dk.

Sentetik sinyal gerçek ölçüm değildir: bu rapor hattın kendi içinde tutarlı çalıştığını gösterir,
gerçek sensördeki doğruluğu göstermez (o, referans cihaz kıyasıyla ölçülür: compare_reference.py).

Örnek:
    python analysis/evaluate.py                      # özet tablo
    python analysis/evaluate.py --out docs/vitals_evaluation.md
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from analysis.analyze import PIPELINE_VERSION, analyze  # noqa: E402
from analysis.session_data import load_stream  # noqa: E402
from simulator.simulator import synthetic_events  # noqa: E402
from simulator.synthetic import SyntheticParams  # noqa: E402

HR_TOL_BPM = 3.0
RR_TOL_BPM = 2.0
HEART_RATES = (45, 55, 65, 75, 90, 110, 130, 150, 180)
RESP_RATES = (8, 12, 16, 20, 26, 32)

# Koşul adı → SyntheticParams'a eklenecek alanlar
CONDITIONS: dict[str, dict] = {
    "temiz, 60 s": {},
    "kısa kayıt, 30 s": {"duration_s": 30.0},
    "gürültülü PPG (5×)": {"ppg_noise": 200.0},
    "zayıf perfüzyon (0.3×)": {"perfusion": 0.0036},
    "zayıf perfüzyon + gürültü": {"perfusion": 0.0036, "ppg_noise": 200.0},
    "nabız yok, yalnız gürültü": {"perfusion": 0.0, "ppg_noise": 400.0},   # beklenen: hepsi retry
}


@dataclass
class Case:
    condition: str
    hr: float
    rr: float
    seed: int
    status: str
    hr_est: float | None
    rr_est: float | None
    rr_method: str


@dataclass
class Summary:
    condition: str
    n: int = 0
    status: dict = field(default_factory=lambda: {"ok": 0, "degraded": 0, "retry": 0})
    hr_err: list = field(default_factory=list)
    rr_err: list = field(default_factory=list)
    rr_missing: int = 0
    worst_hr: Case | None = None
    worst_rr: Case | None = None


def run_case(condition: str, hr: float, rr: float, seed: int) -> Case:
    params = SyntheticParams(**{"duration_s": 60.0, "heart_rate": hr, "respiration_rate": rr, "seed": seed,
                                **CONDITIONS[condition]})
    r = analyze(load_stream(b"".join(e[1] for e in synthetic_events(params))))
    v = r["vitals"]
    return Case(condition, hr, rr, seed, r["quality"]["status"], v["heart_rate"]["value"],
                v["respiration_rate"]["value"], v["respiration_rate"]["method"])


def summarize(cases: list[Case]) -> list[Summary]:
    out: dict[str, Summary] = {}
    for c in cases:
        s = out.setdefault(c.condition, Summary(c.condition))
        s.n += 1
        s.status[c.status] += 1
        if c.status == "retry":
            continue   # kalite kapısı değer vermedi; hata tanımsız
        e = abs(c.hr_est - c.hr)
        s.hr_err.append(e)
        if s.worst_hr is None or e > abs(s.worst_hr.hr_est - s.worst_hr.hr):
            s.worst_hr = c
        if c.rr_est is None:
            s.rr_missing += 1
            continue
        e = abs(c.rr_est - c.rr)
        s.rr_err.append(e)
        if s.worst_rr is None or e > abs(s.worst_rr.rr_est - s.worst_rr.rr):
            s.worst_rr = c
    return list(out.values())


def _stats(errs: list[float], tol: float) -> str:
    if not errs:
        return "— | — | —"
    a = np.asarray(errs)
    return f"{a.mean():.2f} | {a.max():.1f} | {int((a >= tol).sum())}/{len(a)}"


def to_markdown(summaries: list[Summary], seeds: int) -> str:
    lines = [
        "# Nabız ve solunum çıkarımı — sentetik doğruluk raporu",
        "",
        f"Üreten: `python analysis/evaluate.py --seeds {seeds} --out docs/vitals_evaluation.md` · "
        f"hat sürümü `{PIPELINE_VERSION}` · Sahibi: **A**",
        "",
        "Sentetik sinyal gerçek ölçüm değildir. Bu tablo hattın bilinen girdiyi geri bulduğunu gösterir;",
        "**gerçek sensördeki doğruluğu göstermez** (referans cihaz kıyası: `analysis/compare_reference.py`).",
        "",
        f"Izgara: nabız {', '.join(map(str, HEART_RATES))} bpm × solunum {', '.join(map(str, RESP_RATES))} nefes/dk "
        f"× {seeds} tohum. Kabul ölçütü: hata < {HR_TOL_BPM:.0f} bpm ve < {RR_TOL_BPM:.0f} nefes/dk.",
        "Hata yalnızca kalite kapısının değer verdiği (retry olmayan) oturumlarda hesaplanır.",
        "",
        "| Koşul | n | ok / degraded / retry | Nabız OMH (bpm) | Nabız en büyük | Nabız ölçüt dışı "
        "| Solunum OMH (nefes/dk) | Solunum en büyük | Solunum ölçüt dışı | Solunum yok |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for s in summaries:
        st = s.status
        lines.append(f"| {s.condition} | {s.n} | {st['ok']} / {st['degraded']} / {st['retry']} | "
                     f"{_stats(s.hr_err, HR_TOL_BPM)} | {_stats(s.rr_err, RR_TOL_BPM)} | {s.rr_missing} |")
    lines += ["", "OMH: ortalama mutlak hata. \"Solunum yok\": nabız verildi ama solunum hesaplanamadı (`respiration_unavailable`).",
              "", "## En kötü durumlar", ""]
    for s in summaries:
        for name, c, est, true in (("nabız", s.worst_hr, "hr_est", "hr"), ("solunum", s.worst_rr, "rr_est", "rr")):
            if c is not None:
                lines.append(f"- {s.condition} · {name}: gerçek {getattr(c, true):g}, tahmin {getattr(c, est):g} "
                             f"(nabız {c.hr:g}, solunum {c.rr:g}, tohum {c.seed}, kalite {c.status}, solunum yöntemi {c.rr_method})")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--seeds", type=int, default=2, help="ızgara noktası başına tohum sayısı")
    p.add_argument("--out", help="raporu Markdown dosyasına yaz")
    args = p.parse_args(argv)

    cases = [run_case(cond, hr, rr, seed)
             for cond in CONDITIONS for hr in HEART_RATES for rr in RESP_RATES for seed in range(args.seeds)]
    text = to_markdown(summarize(cases), args.seeds)
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
