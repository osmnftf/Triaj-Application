"""
Hafta 7-8 Teslimi: ML Modeli + Kural Motoru + Canlı Gemini LLM Ajan Orkestratörü
"""

import json
import os
import urllib.request
import urllib.error
from typing import Dict, Any, Optional, Callable
from analysis.ml_triage_model import TriageMLModel
from agent.rule_engine import (
    MIN_QUALITY_SCORE,
    check_red_flags,
    evaluate_deterministic_triage,
    utc_now_iso,
)
from agent.tools import AgentToolbox, TOOL_DEFINITIONS
from agent.validator import validate_triage_payload


def _load_local_env() -> None:
    """health_proto/.env ve depo kökündeki .env dosyasını (servislerle ortak) ortam değişkenlerine yükler."""
    here = os.path.dirname(__file__)
    for env_path in (os.path.join(here, "..", ".env"), os.path.join(here, "..", "..", ".env")):
        env_path = os.path.abspath(env_path)
        if not os.path.exists(env_path):
            continue
        with open(env_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if key and key not in os.environ:
                    os.environ[key] = val


# Kararların ağırlık sırası: ajan kural motorundan daha hafif karar veremez.
SEVERITY = {"normal": 0, "izle": 1, "doktora başvurun": 2}


class TriageOrchestratorAgent:
    def __init__(
        self,
        ml_model: Optional[TriageMLModel] = None,
        llm_callable: Optional[Callable[[Dict[str, Any]], str]] = None,
    ):
        _load_local_env()
        self.ml_model = ml_model or TriageMLModel()
        self.llm_callable = llm_callable
        self.api_key = os.environ.get("LLM_API_KEY", "").strip()
        self.model_name = os.environ.get("LLM_MODEL", "gemini-2.5-flash").strip()
        self.timeout = int(os.environ.get("LLM_TIMEOUT_SECONDS", "10"))

    def _has_live_api_key(self) -> bool:
        return bool(self.api_key) and self.api_key != "your_api_key_here"

    def _call_gemini_api(self, tool_bundle: Dict[str, Any]) -> str:
        """Araç verilerini Gemini REST API'ye gönderir ve sabit şemaya uygun JSON string alır."""
        analiz_id = int(tool_bundle["get_session_analysis"]["analiz_id"])
        now_iso = utc_now_iso()

        system_instruction = (
            "Sen evde ön tarama ve yönlendirme prototipinin karar destek ajanısın. "
            "Tıbbi cihaz değilsin; kesinlikle tıbbi teşhis koyma, hastalık adı "
            "(ör. enfeksiyon, zatürre, pnömoni, aritmi, hipoksi) veya ilaç tavsiyesi kullanma. "
            "Yalnızca verilen ölçüm bulgularını ve ML ön tahminini yorumlayarak sade Türkçe gerekçe yaz."
        )

        user_prompt = f"""
Aşağıdaki araç çıktılarını değerlendir ve SADECE geçerli bir JSON nesnesi döndür.
JSON alanları birebir şu kurallara uymalıdır:
- "triyaj_id": null
- "analiz_id": {analiz_id}
- "sonuc": yalnızca "normal", "izle" veya "doktora başvurun" değerlerinden biri
- "gerekce": 15 ile 280 karakter arasında, teşhis dili içermeyen sade Türkçe açıklama
- "sonuc_zaman": "{now_iso}"
- "kaynak": "llm_agent"
- "tetiklenen_kurallar": []

Ajan Araç Çıktıları:
{json.dumps(tool_bundle, ensure_ascii=False, indent=2)}
"""

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model_name}:generateContent?key={self.api_key}"
        )

        payload = {
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.2,
            },
        }

        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        with urllib.request.urlopen(req, timeout=self.timeout) as response:
            body = json.loads(response.read().decode("utf-8"))
            return body["candidates"][0]["content"]["parts"][0]["text"]

    def _default_structured_synthesis(self, tool_bundle: Dict[str, Any]) -> str:
        """API anahtarı olmadığında veya çevrimdışı testlerde kullanılan yerleşik sentezleyici."""
        analysis = tool_bundle["get_session_analysis"]
        ml_pred = tool_bundle["get_ml_risk_estimate"]["ml_output"].get("ml_prediction", "izle")
        metrics = analysis["metrics"]

        # Ölçülmeyen değer metne girmez (ör. deri sıcaklığı ajana vücut sıcaklığı diye gönderilmez)
        parts = []
        if metrics.get("nabiz") is not None:
            parts.append(f"Nabız: {metrics['nabiz']} bpm")
        if metrics.get("spo2") is not None:
            parts.append(f"SpO2: %{metrics['spo2']}")
        if metrics.get("sicaklik") is not None:
            parts.append(f"Sıcaklık: {metrics['sicaklik']} °C")
        bulgular = ", ".join(parts) or "ölçülen değer yok"

        if ml_pred == "normal":
            gerekce = f"Ölçüm bulguları ({bulgular}) olağan aralıkta değerlendirildi."
        elif ml_pred == "doktora başvurun":
            gerekce = (
                f"Ölçüm bulguları ({bulgular}) "
                "dikkat gerektiriyor. Bir sağlık kuruluşuna başvurun."
            )
        else:
            gerekce = (
                f"Ölçüm değerlerinde ({bulgular}) "
                "sınırda sapma görüldü. Dinlenip ölçümü tekrarlayın."
            )

        candidate = {
            "triyaj_id": None,
            "analiz_id": int(analysis["analiz_id"]),
            "sonuc": ml_pred if ml_pred in ("normal", "izle", "doktora başvurun") else "izle",
            "gerekce": gerekce[:300],
            "sonuc_zaman": utc_now_iso(),
            "kaynak": "llm_agent",
            "tetiklenen_kurallar": [],
        }
        return json.dumps(candidate, ensure_ascii=False)

    def run(
        self,
        oturum_id: int,
        analiz_id: int,
        metrics: Dict[str, Any],
        kalite_skoru: float,
        referans_olcum: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        # 1. Katman: Kalite Kapısı
        if float(kalite_skoru) < MIN_QUALITY_SCORE:
            return evaluate_deterministic_triage(
                analiz_id=analiz_id,
                metrics=metrics,
                kalite_skoru=kalite_skoru,
            )

        # 2. Katman: Bağımsız Kırmızı Bayrak Kuralları (LLM'i geçersiz kılar)
        if check_red_flags(metrics):
            return evaluate_deterministic_triage(
                analiz_id=analiz_id,
                metrics=metrics,
                kalite_skoru=kalite_skoru,
            )

        # 3. Katman: ML Ön Tahmini ve Ajan Araç Çağrıları
        ml_features = {
            "nabiz_mean": metrics.get("nabiz", 75.0),
            "nabiz_std": metrics.get("nabiz_std", 1.5),
            "spo2_mean": metrics.get("spo2", 98.0),
            "spo2_min": metrics.get("spo2", 98.0),
            "sicaklik_mean": metrics.get("sicaklik", 36.6),
            "kalite_skoru": kalite_skoru,
        }
        ml_output = self.ml_model.predict(ml_features)

        toolbox = AgentToolbox(
            {
                "analiz_id": analiz_id,
                "metrics": metrics,
                "kalite_skoru": kalite_skoru,
                "referans_olcum": referans_olcum,
                "ml_output": ml_output,
            }
        )

        tool_results = {
            tool["function"]["name"]: toolbox.execute(
                tool["function"]["name"], {"oturum_id": oturum_id}
            )
            for tool in TOOL_DEFINITIONS
        }

        # 4. Katman: Canlı Gemini / Özel Callable / Yerleşik Sentezleyici + Doğrulama + Fallback
        try:
            if self.llm_callable is not None:
                raw_response = self.llm_callable(tool_results)
            elif self._has_live_api_key():
                raw_response = self._call_gemini_api(tool_results)
            else:
                raw_response = self._default_structured_synthesis(tool_results)

            parsed = json.loads(raw_response) if isinstance(raw_response, str) else raw_response
            is_valid, _ = validate_triage_payload(parsed)
            if is_valid:
                # LLM/ML kararı ağırlaştırabilir ama hafifletemez; kural daha ağırsa kural geçerlidir.
                rule = evaluate_deterministic_triage(
                    analiz_id=analiz_id,
                    metrics=metrics,
                    kalite_skoru=kalite_skoru,
                )
                if SEVERITY.get(parsed["sonuc"], -1) < SEVERITY[rule["sonuc"]]:
                    return rule
                return parsed
        except Exception as err:
            print(f"[Uyarı] LLM çağrısı başarısız oldu, kural motoruna dönülüyor: {err}")

        return evaluate_deterministic_triage(
            analiz_id=analiz_id,
            metrics=metrics,
            kalite_skoru=kalite_skoru,
        )