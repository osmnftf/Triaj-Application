"""
Hafta 7 Teslimi: JSON Şema Doğrulama, Teşhis Dili Denetimi ve Geri Dönüş (Fallback)
"""

import json
import os
from typing import Dict, Any, Tuple
import jsonschema
from jsonschema import Draft7Validator, FormatChecker

SCHEMA_PATH = os.path.join(os.path.dirname(__file__), "triage_schema.json")

FORBIDDEN_DIAGNOSTIC_TERMS = [
    "teşhis",
    "tanı",
    "enfeksiyon",
    "zatürre",
    "pnömoni",
    "aritmi",
    "hipoksi",
    "kalp krizi",
    "reçete",
    "ilaç kullanın",
]


def load_triage_schema() -> Dict[str, Any]:
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def contains_diagnostic_language(text: str) -> bool:
    lowered = text.lower()
    return any(term in lowered for term in FORBIDDEN_DIAGNOSTIC_TERMS)


def validate_triage_payload(payload: Any) -> Tuple[bool, str]:
    """
    Üretilen JSON çıktısını Draft-07 şemasına ve etik dil kurallarına göre doğrular.
    """
    if not isinstance(payload, dict):
        return False, "Çıktı geçerli bir JSON nesnesi değil."

    schema = load_triage_schema()
    validator = Draft7Validator(schema, format_checker=FormatChecker())
    errors = sorted(validator.iter_errors(payload), key=lambda e: e.path)
    if errors:
        return False, f"JSON şema doğrulama hatası: {errors[0].message}"

    gerekce = payload.get("gerekce", "")
    if contains_diagnostic_language(gerekce):
        return False, "Etik kural ihlali: Gerekçe metninde yasaklı teşhis dili tespit edildi."

    return True, "OK"
