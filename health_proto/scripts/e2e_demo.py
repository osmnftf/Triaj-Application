"""
Hafta 8 Teslimi: Uçtan Uca Entegrasyon ve Demo Betiği (C Kişisi)

4 kritik senaryoyu uçtan uca çalıştırır:
1. Normal ölçüm oturumu -> LLM + ML sentezi ('normal')
2. Sınırda sıcaklık artışı -> ('izle')
3. Kritik düşük SpO2 -> Kırmızı bayrak kuralı LLM'i geçersiz kılar ('doktora başvurun')
4. Hareketli / düşük kaliteli ölçüm -> Kalite kapısı ('tekrar ölçün')
"""

import json
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from analysis.quality_classifier import evaluate_measurement_quality
from agent.triage_agent import TriageOrchestratorAgent
from agent.validator import validate_triage_payload


def run_demo():
    agent = TriageOrchestratorAgent()

    scenarios = [
        {
            "name": "Senaryo 1: Olağan Ölçüm Oturumu",
            "oturum_id": 101,
            "analiz_id": 501,
            "raw_measurements": [
                {"nabiz": 73, "spo2": 98.5, "sicaklik": 36.6, "accel_x": 0.01, "accel_y": 0.0, "accel_z": 9.81, "motion_detected": False},
                {"nabiz": 75, "spo2": 98.2, "sicaklik": 36.6, "accel_x": 0.02, "accel_y": -0.01, "accel_z": 9.80, "motion_detected": False},
            ],
            "summary_metrics": {"nabiz": 74.0, "spo2": 98.3, "sicaklik": 36.6},
        },
        {
            "name": "Senaryo 2: Hafif Sıcaklık Artışı (İzle)",
            "oturum_id": 102,
            "analiz_id": 502,
            "raw_measurements": [
                {"nabiz": 92, "spo2": 96.0, "sicaklik": 37.7, "accel_x": 0.0, "accel_y": 0.0, "accel_z": 9.81, "motion_detected": False},
            ],
            "summary_metrics": {"nabiz": 92.0, "spo2": 96.0, "sicaklik": 37.7},
        },
        {
            "name": "Senaryo 3: Kırmızı Bayrak Override (SpO2 %88)",
            "oturum_id": 103,
            "analiz_id": 503,
            "raw_measurements": [
                {"nabiz": 122, "spo2": 88.0, "sicaklik": 38.4, "accel_x": 0.02, "accel_y": 0.01, "accel_z": 9.81, "motion_detected": False},
            ],
            "summary_metrics": {"nabiz": 122.0, "spo2": 88.0, "sicaklik": 38.4},
        },
        {
            "name": "Senaryo 4: Yüksek Hareket / Düşük Sinyal Kalitesi",
            "oturum_id": 104,
            "analiz_id": 504,
            "raw_measurements": [
                {"nabiz": 115, "spo2": 91.0, "sicaklik": 36.7, "accel_x": 2.6, "accel_y": -1.9, "accel_z": 11.4, "motion_detected": True},
                {"nabiz": 119, "spo2": 90.0, "sicaklik": 36.7, "accel_x": 2.9, "accel_y": -2.1, "accel_z": 11.8, "motion_detected": True},
            ],
            "summary_metrics": {"nabiz": 117.0, "spo2": 90.5, "sicaklik": 36.7},
        },
    ]

    print("=" * 72)
    print("EVDE ÖN TARAMA VE YÖNLENDİRME PROTOTİPİ — UÇTAN UCA DEMO (C KİŞİSİ)")
    print("=" * 72)

    for sc in scenarios:
        quality = evaluate_measurement_quality(sc["raw_measurements"])
        triage = agent.run(
            oturum_id=sc["oturum_id"],
            analiz_id=sc["analiz_id"],
            metrics=sc["summary_metrics"],
            kalite_skoru=quality.kalite_skoru,
        )
        valid, msg = validate_triage_payload(triage)
        assert valid, f"Şema doğrulama başarısız: {msg}"

        print(f"\n>>> {sc['name']}")
        print(f"Kalite Skoru : {quality.kalite_skoru:.2f} (Kabul: {quality.is_acceptable})")
        print("Triyaj JSON  :")
        print(json.dumps(triage, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    run_demo()
