"""
Hafta 6 Teslimi: LLM Ajanı Araç Tanımları (Tool Definitions & Handlers)

Ajanın veritabanı/servis katmanından oturum özetini, kalite skorunu,
referans cihaz kıyas sapmasını ve ML ön tahminini okumak için kullandığı araçlar.
"""

from typing import Dict, Any, Callable

TOOL_DEFINITIONS = [
    {
        "type": "function",
        "function": {
            "name": "get_session_analysis",
            "description": "Oturuma ait özet vital bulguları ve sinyal kalite skorunu getirir.",
            "parameters": {
                "type": "object",
                "properties": {
                    "oturum_id": {"type": "integer", "description": "Oturum kimliği"}
                },
                "required": ["oturum_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_reference_comparison",
            "description": "Varsa referans cihaz (parmak oksimetresi / termometre) farkını getirir.",
            "parameters": {
                "type": "object",
                "properties": {
                    "oturum_id": {"type": "integer", "description": "Oturum kimliği"}
                },
                "required": ["oturum_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_ml_risk_estimate",
            "description": "Makine öğrenmesi modelinin ön risk sınıfı tahminini döndürür.",
            "parameters": {
                "type": "object",
                "properties": {
                    "oturum_id": {"type": "integer", "description": "Oturum kimliği"}
                },
                "required": ["oturum_id"],
            },
        },
    },
]


class AgentToolbox:
    """Oturum bağlamı üzerinde çalışan araç yürütücüsü."""

    def __init__(self, context_store: Dict[str, Any]):
        self.context = context_store
        self._handlers: Dict[str, Callable[[Dict[str, Any]], Dict[str, Any]]] = {
            "get_session_analysis": self.get_session_analysis,
            "get_reference_comparison": self.get_reference_comparison,
            "get_ml_risk_estimate": self.get_ml_risk_estimate,
        }

    def execute(self, tool_name: str, arguments: Dict[str, Any]) -> Dict[str, Any]:
        if tool_name not in self._handlers:
            raise ValueError(f"Tanımsız ajan aracı: {tool_name}")
        return self._handlers[tool_name](arguments)

    def get_session_analysis(self, args: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "oturum_id": args.get("oturum_id"),
            "analiz_id": self.context.get("analiz_id"),
            "metrics": self.context.get("metrics", {}),
            "kalite_skoru": self.context.get("kalite_skoru", 0.0),
        }

    def get_reference_comparison(self, args: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "oturum_id": args.get("oturum_id"),
            "referans_olcum": self.context.get("referans_olcum", None),
        }

    def get_ml_risk_estimate(self, args: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "oturum_id": args.get("oturum_id"),
            "ml_output": self.context.get("ml_output", {}),
        }
