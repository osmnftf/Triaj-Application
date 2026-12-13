"""
Hafta 4 Teslimi: Ölçüm Kalitesi Sınıflandırıcısı ve Kalite Kapısı (C Kişisi)

Ham veya pencerelenmiş sensör ölçümlerinden (nabız, SpO2, sıcaklık, ivmeölçer/jiroskop)
0.0 - 1.0 aralığında kalite skoru hesaplar. Skor 0.60 altındaysa klinik yorumu engeller
ve 'tekrar ölçün' kararı üretir.
"""

from dataclasses import dataclass
from typing import Dict, List, Any
import math

QUALITY_THRESHOLD = 0.60


@dataclass
class QualityAssessment:
    kalite_skoru: float
    is_acceptable: bool
    reasons: List[str]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "kalite_skoru": round(self.kalite_skoru, 3),
            "is_acceptable": self.is_acceptable,
            "reasons": self.reasons,
        }


def evaluate_measurement_quality(measurements: List[Dict[str, Any]]) -> QualityAssessment:
    """
    Oturuma ait ölçüm listesinden sinyal kalitesi ve hareket gürültüsü değerlendirmesi yapar.
    """
    if not measurements:
        return QualityAssessment(
            kalite_skoru=0.0,
            is_acceptable=False,
            reasons=["Ölçüm verisi bulunamadı."],
        )

    score = 1.0
    reasons: List[str] = []

    motion_count = 0
    invalid_vital_count = 0
    accel_magnitudes: List[float] = []

    for m in measurements:
        if bool(m.get("motion_detected", False)):
            motion_count += 1

        ax = float(m.get("accel_x", 0.0) or 0.0)
        ay = float(m.get("accel_y", 0.0) or 0.0)
        az = float(m.get("accel_z", 9.81) or 9.81)
        mag = math.sqrt(ax * ax + ay * ay + az * az)
        accel_magnitudes.append(abs(mag - 9.81))

        nabiz = m.get("nabiz")
        spo2 = m.get("spo2")
        sicaklik = m.get("sicaklik")

        if (
            nabiz is None
            or not (35.0 <= float(nabiz) <= 220.0)
            or spo2 is None
            or not (70.0 <= float(spo2) <= 100.0)
            or sicaklik is None
            or not (34.0 <= float(sicaklik) <= 42.5)
        ):
            invalid_vital_count += 1

    total = len(measurements)
    motion_ratio = motion_count / total
    invalid_ratio = invalid_vital_count / total
    mean_accel_dev = sum(accel_magnitudes) / total

    if motion_ratio > 0:
        penalty = min(0.55, motion_ratio * 0.75)
        score -= penalty
        reasons.append(f"Ölçümlerin %{int(motion_ratio * 100)} kısmında hareket algılandı.")

    if mean_accel_dev > 1.2:
        penalty = min(0.30, (mean_accel_dev - 1.2) * 0.15)
        score -= penalty
        reasons.append("İvmeölçer sapması yüksek (sensör teması kararsız).")

    if invalid_ratio > 0:
        penalty = min(0.50, invalid_ratio * 0.80)
        score -= penalty
        reasons.append("Fizyolojik aralık dışı veya eksik sensör okuması mevcut.")

    score = max(0.0, min(1.0, score))
    is_acceptable = score >= QUALITY_THRESHOLD

    if is_acceptable and not reasons:
        reasons.append("Sinyal kalitesi ve sensör kararlılığı yeterli.")

    return QualityAssessment(
        kalite_skoru=score,
        is_acceptable=is_acceptable,
        reasons=reasons,
    )
