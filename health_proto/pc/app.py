"""Streamlit prototip arayüz (geçici; asıl arayüz C'nin Vue.js uygulaması).

    streamlit run pc/app.py -- --db data/health.db
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
import streamlit as st  # noqa: E402

from analysis.analyze import analyze  # noqa: E402
from analysis.session_data import load_session  # noqa: E402
from pc.storage import SQLiteStorage  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--db", default="data/health.db")
args, _ = parser.parse_known_args()

st.set_page_config(page_title="health_proto", layout="wide")
st.title("Ön tarama prototipi")
st.caption("Araştırma prototipi; tıbbi cihaz değildir, teşhis koymaz.")

if not Path(args.db).exists():
    st.warning(f"Veritabanı yok: {args.db}. Önce collector ile bir oturum kaydedin.")
    st.stop()

storage = SQLiteStorage(args.db)
sessions = storage.list_sessions()
if not sessions:
    st.info("Kayıtlı oturum yok.")
    st.stop()

labels = {f"#{s.id} · {s.subject_code} · {s.source} · {s.started_at[:19]}": s.id for s in reversed(sessions)}
sid = labels[st.selectbox("Oturum", list(labels))]
data = load_session(storage, sid)
result = analyze(data)

q = result["quality"]
color = {"ok": "green", "degraded": "orange", "retry": "red"}[q["status"]]
st.markdown(f"**Kalite:** :{color}[{q['status']}]" + (f" — {q['message']}" if q["message"] else ""))
for r in q["reasons"]:
    st.write(f"- `{r['code']}` ({r['severity']}): {r['message']}")

cols = st.columns(4)
for col, (name, v) in zip(cols, result["vitals"].items()):
    col.metric(name, "—" if v["value"] is None else f"{v['value']} {v['unit']}", f"güven {v['confidence']}")

refs = storage.list_references(sid)
if refs:
    st.subheader("Referans ölçümler")
    st.table([{"metrik": r.metric, "değer": r.value, "birim": r.unit, "cihaz": r.device} for r in refs])

st.subheader("PPG (IR)")
if len(data.ppg_ir):
    step = max(1, len(data.ppg_ir) // 3000)
    st.line_chart(data.ppg_ir[::step])
st.subheader("Deri sıcaklığı")
st.line_chart(data.temp)
if len(data.accel):
    st.subheader("İvme büyüklüğü (g)")
    st.line_chart(np.linalg.norm(data.accel, axis=1))
with st.expander("Analiz sonucu (JSON)"):
    st.json(result)
