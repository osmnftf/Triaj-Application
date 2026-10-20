"""Referans cihaz ölçümünü (parmak oksimetresi, termometre) bir oturuma ekler.

Örnek:
    python pc/reference.py --db data/health.db --session 3 --metric spo2 --value 97 --device "parmak oksimetresi"
    python pc/reference.py --db data/health.db --session 3 --list
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pc.storage import SQLiteStorage  # noqa: E402

UNITS = {"heart_rate": "bpm", "spo2": "%", "respiration_rate": "breaths/min", "temperature": "degC"}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--db", default="data/health.db")
    p.add_argument("--session", type=int, required=True)
    p.add_argument("--metric", choices=sorted(UNITS))
    p.add_argument("--value", type=float)
    p.add_argument("--device", help="referans cihazın türü/modeli")
    p.add_argument("--notes", default="")
    p.add_argument("--list", action="store_true", help="oturumun referans ölçümlerini listele")
    args = p.parse_args(argv)

    with SQLiteStorage(args.db) as st:
        if args.list:
            for r in st.list_references(args.session):
                print(f"{r.id}\t{r.metric}\t{r.value} {r.unit}\t{r.device}\t{r.measured_at}\t{r.notes}")
            return 0
        if args.metric is None or args.value is None or not args.device:
            p.error("--metric, --value ve --device gerekli (veya --list)")
        try:
            rid = st.add_reference(args.session, args.metric, args.value, UNITS[args.metric], args.device, args.notes)
        except KeyError as e:
            print(f"HATA: {e}", file=sys.stderr)
            return 1
    print(f"referans ölçüm {rid} eklendi")
    return 0


if __name__ == "__main__":
    sys.exit(main())
