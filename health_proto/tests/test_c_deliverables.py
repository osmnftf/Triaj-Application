import json
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from analysis.quality_classifier import evaluate_measurement_quality
from analysis.ml_triage_model import TriageMLModel, build_synthetic_pilot_dataset
from agent.rule_engine import evaluate_deterministic_triage
from agent.triage_agent import TriageOrchestratorAgent
from agent.validator import validate_triage_payload


class TestPersonCDeliverables(unittest.TestCase):
    def test_quality_gate_rejects_noisy_motion_session(self):
        noisy = [
            {"nabiz": 115, "spo2": 92, "sicaklik": 36.7, "accel_x": 2.5, "accel_y": -1.8, "accel_z": 11.5, "motion_detected": True},
            {"nabiz": 120, "spo2": 91, "sicaklik": 36.7, "accel_x": 2.8, "accel_y": -2.0, "accel_z": 11.9, "motion_detected": True},
        ]
        res = evaluate_measurement_quality(noisy)
        self.assertFalse(res.is_acceptable)
        self.assertLess(res.kalite_skoru, 0.60)

    def test_ml_model_uses_participant_group_split(self):
        X, y, groups = build_synthetic_pilot_dataset()
        model = TriageMLModel()
        metrics = model.train_and_evaluate(X, y, groups)
        self.assertIn("group_split_accuracy", metrics)
        pred = model.predict({"nabiz_mean": 73, "spo2_mean": 98.4, "sicaklik_mean": 36.6})
        self.assertIn(pred["ml_prediction"], ("normal", "izle", "doktora başvurun"))

    def test_red_flag_overrides_llm_agent(self):
        def rogue_llm(_tools):
            return json.dumps({
                "triyaj_id": None,
                "analiz_id": 701,
                "sonuc": "normal",
                "gerekce": "Her şey gayet iyi görünüyor.",
                "sonuc_zaman": "2026-12-08T10:00:00Z",
                "kaynak": "llm_agent",
                "tetiklenen_kurallar": [],
            })

        agent = TriageOrchestratorAgent(llm_callable=rogue_llm)
        result = agent.run(
            oturum_id=201,
            analiz_id=701,
            metrics={"nabiz": 85, "spo2": 87.5, "sicaklik": 36.8},
            kalite_skoru=0.92,
        )
        self.assertEqual(result["sonuc"], "doktora başvurun")
        self.assertEqual(result["kaynak"], "rule_engine")
        self.assertIn("SPO2_CRITICAL_LOW", result["tetiklenen_kurallar"])

    def test_invalid_llm_json_falls_back_to_rule_engine(self):
        def broken_llm(_tools):
            return "{bozuk json çıktısı"

        agent = TriageOrchestratorAgent(llm_callable=broken_llm)
        result = agent.run(
            oturum_id=202,
            analiz_id=702,
            metrics={"nabiz": 74, "spo2": 98.0, "sicaklik": 36.6},
            kalite_skoru=0.95,
        )
        valid, _ = validate_triage_payload(result)
        self.assertTrue(valid)
        self.assertEqual(result["kaynak"], "rule_engine")
        self.assertEqual(result["sonuc"], "normal")

    def test_diagnostic_language_is_rejected_and_falls_back(self):
        def diagnostic_llm(_tools):
            return json.dumps({
                "triyaj_id": None,
                "analiz_id": 703,
                "sonuc": "doktora başvurun",
                "gerekce": "Hastada kesin zatürre enfeksiyonu teşhisi konuldu.",
                "sonuc_zaman": "2026-12-08T10:05:00Z",
                "kaynak": "llm_agent",
                "tetiklenen_kurallar": [],
            })

        agent = TriageOrchestratorAgent(llm_callable=diagnostic_llm)
        result = agent.run(
            oturum_id=203,
            analiz_id=703,
            metrics={"nabiz": 95, "spo2": 95.5, "sicaklik": 37.8},
            kalite_skoru=0.90,
        )
        valid, _ = validate_triage_payload(result)
        self.assertTrue(valid)
        self.assertEqual(result["kaynak"], "rule_engine")
        self.assertEqual(result["sonuc"], "izle")


if __name__ == "__main__":
    unittest.main()
