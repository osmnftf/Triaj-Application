"""
Hafta 5 Teslimi: İlk Makine Öğrenmesi Ön Tarama Modeli (C Kişisi)

Proje Kuralları:
1. Test verisi kesinlikle katılımcıya göre ayrılır (GroupShuffleSplit / anonim_kod).
2. Küçük örneklemden genel klinik sonuç çıkarılmaz; çıktılar 'ön bulgu' olarak raporlanır.
3. Model yalnızca 'normal', 'izle', 'doktora başvurun' sınıflarını tahmin eder.
"""

from typing import Dict, List, Any, Tuple
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import GroupShuffleSplit
from sklearn.metrics import accuracy_score

CLASSES = ["normal", "izle", "doktora başvurun"]


def extract_features(sample: Dict[str, Any]) -> List[float]:
    """Oturum özetinden ML özellik vektörü çıkarır."""
    return [
        float(sample.get("nabiz_mean", 75.0)),
        float(sample.get("nabiz_std", 2.0)),
        float(sample.get("spo2_mean", 98.0)),
        float(sample.get("spo2_min", 97.0)),
        float(sample.get("sicaklik_mean", 36.6)),
        float(sample.get("kalite_skoru", 0.9)),
    ]


def build_synthetic_pilot_dataset() -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Gerçek insan verisi birikene kadar pipeline doğrulaması için katılımcı kodlu
    sentetik pilot veri seti üretir.
    """
    records = [
        # katilimci, nabiz_mean, nabiz_std, spo2_mean, spo2_min, sicaklik_mean, kalite_skoru, label
        ("P01", 72, 1.5, 98.5, 98.0, 36.5, 0.95, "normal"),
        ("P01", 75, 1.8, 98.0, 97.5, 36.6, 0.92, "normal"),
        ("P02", 68, 1.2, 99.0, 98.5, 36.4, 0.96, "normal"),
        ("P02", 70, 1.4, 98.2, 98.0, 36.7, 0.91, "normal"),
        ("P03", 80, 2.0, 97.5, 97.0, 36.8, 0.90, "normal"),
        ("P04", 94, 3.2, 95.5, 95.0, 37.6, 0.88, "izle"),
        ("P04", 98, 3.5, 95.0, 94.5, 37.8, 0.85, "izle"),
        ("P05", 102, 4.0, 94.8, 94.0, 37.7, 0.87, "izle"),
        ("P06", 90, 2.8, 95.8, 95.0, 37.5, 0.89, "izle"),
        ("P07", 124, 6.5, 90.5, 89.0, 38.9, 0.84, "doktora başvurun"),
        ("P07", 128, 7.0, 89.5, 88.0, 39.1, 0.82, "doktora başvurun"),
        ("P08", 118, 5.2, 91.0, 90.0, 38.8, 0.86, "doktora başvurun"),
        ("P09", 44, 3.0, 91.5, 90.5, 36.2, 0.83, "doktora başvurun"),
        ("P10", 76, 1.6, 98.1, 97.8, 36.6, 0.94, "normal"),
    ]

    X = np.array([extract_features({
        "nabiz_mean": r[1],
        "nabiz_std": r[2],
        "spo2_mean": r[3],
        "spo2_min": r[4],
        "sicaklik_mean": r[5],
        "kalite_skoru": r[6],
    }) for r in records], dtype=float)
    y = np.array([r[7] for r in records])
    groups = np.array([r[0] for r in records])
    return X, y, groups


class TriageMLModel:
    """Katılımcı bazlı ayrılmış veriyle eğitilen ön tarama sınıflandırıcısı."""

    def __init__(self, random_state: int = 42):
        self.model = RandomForestClassifier(
            n_estimators=60,
            max_depth=4,
            random_state=random_state,
        )
        self.is_trained = False
        self.pilot_metrics: Dict[str, Any] = {}

    def train_and_evaluate(
        self, X: np.ndarray, y: np.ndarray, participant_groups: np.ndarray
    ) -> Dict[str, Any]:
        splitter = GroupShuffleSplit(n_splits=1, test_size=0.3, random_state=42)
        train_idx, test_idx = next(splitter.split(X, y, groups=participant_groups))

        train_participants = set(participant_groups[train_idx].tolist())
        test_participants = set(participant_groups[test_idx].tolist())
        assert train_participants.isdisjoint(test_participants), (
            "Veri sızıntısı hatası: Eğitim ve test katılımcıları kesişemez!"
        )

        self.model.fit(X[train_idx], y[train_idx])
        preds = self.model.predict(X[test_idx])
        acc = float(accuracy_score(y[test_idx], preds))

        # Tüm örneklerle final pilot modelini güncelle
        self.model.fit(X, y)
        self.is_trained = True

        self.pilot_metrics = {
            "group_split_accuracy": round(acc, 3),
            "train_participant_count": len(train_participants),
            "test_participant_count": len(test_participants),
            "note": "Küçük örneklem ön bulgusudur; klinik genelleme yapılmaz.",
        }
        return self.pilot_metrics

    def predict(self, summary_features: Dict[str, Any]) -> Dict[str, Any]:
        if not self.is_trained:
            X, y, groups = build_synthetic_pilot_dataset()
            self.train_and_evaluate(X, y, groups)

        vec = np.array([extract_features(summary_features)], dtype=float)
        pred_label = str(self.model.predict(vec)[0])
        probs = self.model.predict_proba(vec)[0]
        class_probs = {
            str(cls): round(float(prob), 3)
            for cls, prob in zip(self.model.classes_, probs)
        }
        return {
            "ml_prediction": pred_label,
            "probabilities": class_probs,
            "disclaimer": "Ön bulgu niteliğindedir; tıbbi teşhis yerine geçmez.",
        }
