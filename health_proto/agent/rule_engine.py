"""
Hafta 6 Teslimi: Deterministik Kural Motoru ve Kırmızı Bayrak (Red Flag) Denetleyicisi

Kurallar (Değiştirilemez):
1. Kalite kapısı (kalite_skoru < 0.60) düşükse yorum yapılmaz -> 'tekrar ölçün'.
2. Kırmızı bayrak kuralları LLM'den bağımsız çalışır ve LLM kararını geçersiz kılar -> 'doktora başvurun'.
3. LLM JSON doğrulaması başarısız olursa sistem bu modülün çıktısına geri döner (fallback).
4. Teşhis dili kesinlikle kullanılmaz.
"""

from datetime import datetime, timezone
from typing import Dict, List, Any, Optional

MIN_QUALITY_SCORE = 0.60


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def check_red_flags(metrics: Dict[str, Any]) -> List[Dict[str, str]]:
    """
    LLM'den bağımsız çalışan kritik eşik (Kırmızı Bayrak) kuralları.
    Herhangi biri tetiklenirse sonuç zorunlu olarak 'doktora başvurun' olur.
    """
    triggers: List[Dict[str, str]] = []

    spo2 = metrics.get("spo2")
    nabiz = metrics.get("nabiz")
    sicaklik = metrics.get("sicaklik")

    if spo2 is not None and float(spo2) < 90.0:
        triggers.append({
            "code": "SPO2_CRITICAL_LOW",
            "detail": f"Oksijen satürasyonu %{float(spo2):.1f} ile kritik eşiğin altında ölçüldü."
        })

    if sicaklik is not None and float(sicaklik) >= 39.0:
        triggers.append({
            "code": "TEMP_CRITICAL_HIGH",
            "detail": f"Vücut sıcaklığı {float(sicaklik):.1f} °C ile yüksek eşik üzerinde ölçüldü."
        })

    if nabiz is not None and float(nabiz) > 130.0:
        triggers.append({
            "code": "HR_CRITICAL_HIGH",
            "detail": f"Nabız {float(nabiz):.0f} bpm ile üst sınırın üzerinde ölçüldü."
        })

    if nabiz is not None and float(nabiz) < 45.0:
        triggers.append({
            "code": "HR_CRITICAL_LOW",
            "detail": f"Nabız {float(nabiz):.0f} bpm ile alt sınırın altında ölçüldü."
        })

    return triggers


def evaluate_deterministic_triage(
    analiz_id: int,
    metrics: Dict[str, Any],
    kalite_skoru: float,
    sonuc_zaman: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Kalite kapısı, kırmızı bayrak ve ara izleme eşiklerine göre
    sabit şemaya %100 uyumlu triyaj JSON nesnesi üretir.
    """
    ts = sonuc_zaman or utc_now_iso()

    # 1. Öncelik: Kalite Kapısı
    if float(kalite_skoru) < MIN_QUALITY_SCORE:
        return {
            "triyaj_id": None,
            "analiz_id": int(analiz_id),
            "sonuc": "tekrar ölçün",
            "gerekce": (
                f"Ölçüm kalite skoru ({float(kalite_skoru):.2f}) düşük kaldı veya hareket algılandı. "
                "Lütfen sabit durarak ölçümü tekrarlayın."
            ),
            "sonuc_zaman": ts,
            "kaynak": "quality_gate",
            "tetiklenen_kurallar": ["QUALITY_BELOW_THRESHOLD"],
        }

    # 2. Öncelik: Kırmızı Bayrak Kuralları (LLM'i geçersiz kılar)
    red_flags = check_red_flags(metrics)
    if red_flags:
        codes = [r["code"] for r in red_flags]
        details = " ".join(r["detail"] for r in red_flags)
        return {
            "triyaj_id": None,
            "analiz_id": int(analiz_id),
            "sonuc": "doktora başvurun",
            "gerekce": f"{details} Vakit kaybetmeden bir sağlık kuruluşuna başvurun."[:300],
            "sonuc_zaman": ts,
            "kaynak": "rule_engine",
            "tetiklenen_kurallar": codes,
        }

    # 3. Öncelik: Ara İzleme Eşikleri ('izle')
    watch_reasons: List[str] = []
    watch_codes: List[str] = []

    spo2 = metrics.get("spo2")
    nabiz = metrics.get("nabiz")
    sicaklik = metrics.get("sicaklik")

    if spo2 is not None and 90.0 <= float(spo2) < 95.0:
        watch_codes.append("SPO2_BORDERLINE")
        watch_reasons.append(f"SpO2 %{float(spo2):.1f} ile sınırda ölçüldü.")

    if sicaklik is not None and 37.5 <= float(sicaklik) < 39.0:
        watch_codes.append("TEMP_MILD_ELEVATED")
        watch_reasons.append(f"Vücut sıcaklığı {float(sicaklik):.1f} °C ile hafif yüksek ölçüldü.")

    if nabiz is not None and (100.0 < float(nabiz) <= 130.0 or 45.0 <= float(nabiz) < 55.0):
        watch_codes.append("HR_BORDERLINE")
        watch_reasons.append(f"Nabız {float(nabiz):.0f} bpm ile sınır aralıkta ölçüldü.")

    if watch_reasons:
        msg = " ".join(watch_reasons) + " Bir süre dinlenip ölçümü tekrarlayın."
        return {
            "triyaj_id": None,
            "analiz_id": int(analiz_id),
            "sonuc": "izle",
            "gerekce": msg[:300],
            "sonuc_zaman": ts,
            "kaynak": "rule_engine",
            "tetiklenen_kurallar": watch_codes,
        }

    # 4. Öncelik: Olağan Aralık ('normal')
    return {
        "triyaj_id": None,
        "analiz_id": int(analiz_id),
        "sonuc": "normal",
        "gerekce": "Nabız, oksijen satürasyonu ve vücut sıcaklığı beklenen olağan aralıkta ölçüldü.",
        "sonuc_zaman": ts,
        "kaynak": "rule_engine",
        "tetiklenen_kurallar": [],
    }
