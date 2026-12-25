"""
Sunum demosu: simülatör -> cihaz geçidi -> gRPC -> PostgreSQL -> analiz -> API geçidi -> ajan.

Servisler ve PostgreSQL açıkken (kök README) tek komutla bir oturumu uçtan uca çalıştırır:

    python scripts/demo_pipeline.py                       # normal ölçüm
    python scripts/demo_pipeline.py --scenario motion     # hareketli ölçüm -> "tekrar ölçün"
    python scripts/demo_pipeline.py --scenario lowspo2    # düşük SpO2 -> kırmızı bayrak

Veri sentetiktir (donanımda denenmedi); gerçek kart bağlıysa bu betik kullanılmaz.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

HP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PY = sys.executable
SCENARIOS = {
    "normal": [],
    "motion": ["--motion", "constant"],
    "lowspo2": ["--spo2", "86"],
}


def step(msg):
    print(f"\n=== {msg}", flush=True)


def run(cmd, **kw):
    return subprocess.run(cmd, cwd=HP, capture_output=True, text=True, encoding="utf-8", **kw)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--scenario", choices=SCENARIOS, default="normal")
    p.add_argument("--subject", default="S900")
    p.add_argument("--duration", type=int, default=20, help="geçide canlı akan süre (sn)")
    p.add_argument("--gateway", default="http://127.0.0.1:3000")
    p.add_argument("--soap", default="http://127.0.0.1:8001/session")
    p.add_argument("--grpc", default="127.0.0.1:50051")
    p.add_argument("--port", type=int, default=7100)
    a = p.parse_args()

    extra = SCENARIOS[a.scenario]
    os.makedirs(os.path.join(HP, "data"), exist_ok=True)
    stream, result = os.path.join("data", "demo.bin"), os.path.join("data", "demo.json")

    step(f"1/4 Simülatör ({a.scenario}) -> geçit -> SOAP oturumu + gRPC -> PostgreSQL")
    sim = subprocess.Popen(
        [PY, "simulator/simulator.py", "--synthetic", "--duration", str(a.duration), "--seed", "1",
         "--tcp", str(a.port), *extra],
        cwd=HP, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(2)
    gw = run(["node", "device_gateway/src/cli.js", "--port", f"socket://127.0.0.1:{a.port}",
              "--ingest", a.grpc, "--soap", a.soap, "--subject", a.subject, "--consent",
              "--duration", str(a.duration + 5)])
    sim.wait(timeout=30)
    out = gw.stdout + gw.stderr
    m = re.search(r"SOAP oturumu açıldı: ([0-9a-f-]{36})", out)
    if not m:
        sys.exit("Oturum açılamadı (SOAP/gRPC/PostgreSQL açık mı?):\n" + out[-800:])
    sid = m.group(1)
    summary = re.findall(r'"ingest":(\{[^}]*\})', out)
    print(f"oturum: {sid}\ngeçit ingest özeti: {summary[-1] if summary else '-'}")

    step("2/4 Aynı senaryodan analiz (sinyal işleme + kalite kapısı)")
    for cmd in (
        [PY, "simulator/simulator.py", "--synthetic", "--duration", "60", "--seed", "1", "--out", stream, *extra],
        [PY, "analysis/analyze.py", "--stream", stream, "--out", result],
    ):
        r = run(cmd)
        if r.returncode:
            sys.exit(r.stderr[-800:])
    analysis = json.load(open(os.path.join(HP, result), encoding="utf-8"))
    print("kalite:", analysis["quality"]["status"], "| nabız:", analysis["vitals"].get("heart_rate", {}).get("value"),
          "| SpO2:", analysis["vitals"].get("spo2", {}).get("value"))

    step("3/4 Analiz değerleri PostgreSQL'e (kalite 'retry' ise yazılmaz)")
    r = run(["node", "device_gateway/tools/store_analysis.js", "--ingest", a.grpc, "--session", sid,
             "--subject", a.subject, result])
    print((r.stdout + r.stderr).strip() or "-")

    step("4/4 API geçidi -> ajan (kural motoru + ML + LLM) -> triyaj")
    req = urllib.request.Request(f"{a.gateway}/api/triage/{sid}", data=json.dumps(analysis).encode(),
                                 headers={"Content-Type": "application/json", "x-user-role": "app"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        triage = json.load(resp)
    print(json.dumps(triage, ensure_ascii=False, indent=2))
    print(f"\nhttp://localhost:5173 → Sunucu kayıtları → En yeniyi aç (katılımcı {a.subject})")


if __name__ == "__main__":
    main()
