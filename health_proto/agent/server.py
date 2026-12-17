"""
Vue.js Ön Yüzü ile Canlı ML + Kural Motoru + Gemini Ajanı Arasındaki Yerel HTTP Köprüsü
"""

from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import sys
import time

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from analysis.quality_classifier import evaluate_measurement_quality
from agent.triage_agent import TriageOrchestratorAgent

# 3000 B'nin API geçidinde; ajan servisi ayrı portta çalışır, arayüz geçit üzerinden gelir.
PORT = int(os.environ.get("AGENT_PORT", "8002"))
SCENARIO_DURATION_SEC = 10  # Her 10 saniyede bir sonraki demo senaryosuna geçer

agent = TriageOrchestratorAgent()
START_TIME = time.time()
MEASUREMENT_COUNTER = 1
CACHED_DECISIONS = {}

SCENARIOS = [
    {
        "analiz_id": 501,
        "nabiz": 74.0,
        "spo2": 98.3,
        "sicaklik": 36.6,
        "accel_x": 0.01,
        "accel_y": -0.01,
        "accel_z": 9.81,
        "motion_detected": False,
    },
    {
        "analiz_id": 502,
        "nabiz": 93.0,
        "spo2": 95.8,
        "sicaklik": 37.7,
        "accel_x": 0.02,
        "accel_y": 0.01,
        "accel_z": 9.80,
        "motion_detected": False,
    },
    {
        "analiz_id": 503,
        "nabiz": 124.0,
        "spo2": 88.0,
        "sicaklik": 38.5,
        "accel_x": 0.01,
        "accel_y": 0.0,
        "accel_z": 9.81,
        "motion_detected": False,
    },
    {
        "analiz_id": 504,
        "nabiz": 116.0,
        "spo2": 91.0,
        "sicaklik": 36.7,
        "accel_x": 2.7,
        "accel_y": -1.9,
        "accel_z": 11.6,
        "motion_detected": True,
    },
]


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_live_packet(session_id: int = 101) -> dict:
    global MEASUREMENT_COUNTER
    elapsed = int(time.time() - START_TIME)
    idx = (elapsed // SCENARIO_DURATION_SEC) % len(SCENARIOS)
    sc = SCENARIOS[idx]

    measurement = {
        "olcum_id": MEASUREMENT_COUNTER,
        "oturum_id": session_id,
        "nabiz": sc["nabiz"],
        "spo2": sc["spo2"],
        "sicaklik": sc["sicaklik"],
        "accel_x": sc["accel_x"],
        "accel_y": sc["accel_y"],
        "accel_z": sc["accel_z"],
        "gyro_x": 0.1,
        "gyro_y": 0.0,
        "gyro_z": -0.1,
        "motion_detected": sc["motion_detected"],
        "olcum_zaman": utc_now(),
    }
    MEASUREMENT_COUNTER += 1

    # API kotasını korumak için aynı senaryoda Gemini'yi yalnızca 1 kez çağırır
    if idx not in CACHED_DECISIONS:
        quality = evaluate_measurement_quality([measurement])
        triage = agent.run(
            oturum_id=session_id,
            analiz_id=sc["analiz_id"],
            metrics={
                "nabiz": sc["nabiz"],
                "spo2": sc["spo2"],
                "sicaklik": sc["sicaklik"],
            },
            kalite_skoru=quality.kalite_skoru,
        )
        CACHED_DECISIONS[idx] = (quality, triage)

    quality, triage = CACHED_DECISIONS[idx]

    return {
        "oturum": {
            "oturum_id": session_id,
            "anonim_kod": "SUBJ-LIVE-AGENT",
            "cihaz_ad": "ESP32-S3 + Gemini Agent",
            "onay_durum": True,
            "baslangic": utc_now(),
        },
        "olcum": measurement,
        "analiz_sonucu": {
            "analiz_id": sc["analiz_id"],
            "oturum_id": session_id,
            "aciklama": " ".join(quality.reasons),
            "kalite_skoru": round(quality.kalite_skoru, 2),
            "analiz_zaman": utc_now(),
        },
        "triyaj_sonucu": triage,
        "gecmis_oturumlar": [
            {
                "oturum_id": session_id,
                "anonim_kod": "SUBJ-LIVE-AGENT",
                "cihaz_ad": "ESP32-S3 + Gemini Agent",
                "baslangic": triage["sonuc_zaman"],
                "kalite_skoru": round(quality.kalite_skoru, 2),
                "sonuc": triage["sonuc"],
                "gerekce": triage["gerekce"],
                "referans_kiyas": [
                    {"olcum_tur": "SpO2", "sensor_deger": sc["spo2"], "referans_deger": 98.0},
                    {"olcum_tur": "Sıcaklık", "sensor_deger": sc["sicaklik"], "referans_deger": 36.6},
                ],
            }
        ],
    }


# Kalite durumu (A'nın analiz şablonu: ok/degraded/retry) → ajanın 0–1 kalite skoru. Ölçülmüş bir skor
# değil, sabit eşlemedir (bkz. docs/decisions.md); retry kapıda kalır, ok/degraded eşiği (0.60) geçer.
QUALITY_STATUS_SCORE = {"ok": 1.0, "degraded": 0.7, "retry": 0.0}


def triage_from_request(body: dict) -> dict:
    """POST /api/triage gövdesi: {oturum_id, analiz_id, metrics{nabiz,spo2,sicaklik}, kalite_skoru | quality_status}."""
    metrics = {k: float(v) for k, v in (body.get("metrics") or {}).items()
               if k in ("nabiz", "spo2", "sicaklik") and v is not None}
    if body.get("kalite_skoru") is not None:
        kalite_skoru = float(body["kalite_skoru"])
    elif body.get("quality_status") in QUALITY_STATUS_SCORE:
        kalite_skoru = QUALITY_STATUS_SCORE[body["quality_status"]]
    else:
        raise ValueError("kalite_skoru veya quality_status (ok/degraded/retry) zorunlu")
    return agent.run(
        oturum_id=body.get("oturum_id"),
        analiz_id=int(body.get("analiz_id") or 1),
        metrics=metrics,
        kalite_skoru=kalite_skoru,
        referans_olcum=body.get("referans_olcum"),
    )


class AgentBridgeHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, data: dict):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send_json(200, {"status": "ok"})

    def do_GET(self):
        if self.path.startswith("/api/sessions/"):
            self._send_json(200, get_live_packet(101))
        else:
            self._send_json(404, {"error": "Endpoint bulunamadı"})

    def do_POST(self):
        if self.path != "/api/triage":
            self._send_json(404, {"error": "Endpoint bulunamadı"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            self._send_json(200, triage_from_request(body))
        except (ValueError, TypeError) as err:
            self._send_json(400, {"error": str(err)})

    def log_message(self, format, *args):
        print(f"[Agent API] {args[0]}")


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), AgentBridgeHandler)
    print(f"Canlı Ajan API Sunucusu çalışıyor: http://localhost:{PORT}")
    print("Durdurmak için Ctrl+C tuşlarına basın.")
    server.serve_forever()