"""Ajan servisinin POST /api/triage ucu (B'nin API geçidi bunu çağırır)."""

import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from agent import server as agent_server
from agent.validator import validate_triage_payload


class TestAgentTriageEndpoint(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Canlı LLM çağrılmasın: yerleşik sentezleyici + kurallar
        agent_server.agent.api_key = ""
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), agent_server.AgentBridgeHandler)
        cls.url = f"http://127.0.0.1:{cls.httpd.server_address[1]}/api/triage"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def post(self, body):
        req = urllib.request.Request(self.url, data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_normal_measurement_returns_valid_template(self):
        status, out = self.post({"oturum_id": "u-1", "analiz_id": 7, "quality_status": "ok",
                                 "metrics": {"nabiz": 72.3, "spo2": 97.0}})
        self.assertEqual(status, 200)
        self.assertTrue(validate_triage_payload(out)[0])
        self.assertIn(out["sonuc"], ("normal", "izle"))

    def test_retry_quality_never_interprets(self):
        status, out = self.post({"analiz_id": 8, "quality_status": "retry", "metrics": {"nabiz": 72, "spo2": 97}})
        self.assertEqual(status, 200)
        self.assertEqual(out["sonuc"], "tekrar ölçün")
        self.assertEqual(out["kaynak"], "quality_gate")

    def test_red_flag_wins(self):
        status, out = self.post({"analiz_id": 9, "quality_status": "degraded", "metrics": {"nabiz": 80, "spo2": 86}})
        self.assertEqual(out["sonuc"], "doktora başvurun")
        self.assertIn("SPO2_CRITICAL_LOW", out["tetiklenen_kurallar"])

    def test_missing_vitals_and_quality(self):
        status, out = self.post({"analiz_id": 10, "metrics": {"nabiz": 72}})
        self.assertEqual(status, 400)
        status, out = self.post({"analiz_id": 11, "quality_status": "ok", "metrics": {"nabiz": None}})
        self.assertEqual(status, 200)
        self.assertTrue(validate_triage_payload(out)[0])


if __name__ == "__main__":
    unittest.main()
