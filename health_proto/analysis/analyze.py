"""Analiz hattı: ham oturum → kalite kapısı → analiz sonuç şablonu (schema/analysis_result.schema.json).

Kalite kapısı kuralı (CLAUDE.md): ölçüm kötüyse (hareket, zayıf sinyal) yorum yapılmaz;
status="retry" olur ve tüm vital değerleri null döner ("tekrar ölçün").

Örnekler:
    python analysis/analyze.py --db data/health.db --session 3
    python analysis/analyze.py --stream data/sim.bin
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from analysis import dsp  # noqa: E402
from analysis.session_data import SessionData, load_session, load_stream  # noqa: E402

SCHEMA_VERSION = "1.0"
PIPELINE_VERSION = "0.3.0"
SCHEMA_PATH = Path(__file__).parent / "schema" / "analysis_result.schema.json"
DISCLAIMER = "Araştırma prototipi; tıbbi cihaz değildir ve teşhis koymaz. Değerler referans cihazla doğrulanmamıştır."
RETRY_MESSAGE = "Ölçüm kalitesi yetersiz; lütfen hareketsiz durup tekrar ölçün."

# Kalite kapısı eşikleri (sentetik veriyle seçildi; gerçek sensörle ayarlanacak)
MIN_PPG_S = 20.0           # analiz penceresi alt sınırı
FINGER_DC_MIN = 50_000     # MAX30102 IR DC; altı = parmak yok (SparkFun örneklerindeki eşik)
PI_MIN = 0.002             # nabız bileşeninin perfüzyon indeksi (pulse_pi) alt sınırı
PERIODICITY_MIN = 0.3      # vuruş periyodunda otokorelasyon; yalnızca gürültü ≈ 0.1–0.2
MOVING_DEGRADED = 0.10     # hareketli pencere oranı üstü → degraded
AUDIO_SILENT_DBFS = -65.0
AUDIO_CLIP_MAX = 0.01
FRAMES_MISSING_MAX = 0.05
MOTION_WIN_S = 1.0

UNITS = {"heart_rate": "bpm", "spo2": "%", "respiration_rate": "breaths/min", "skin_temperature": "degC"}


class _Reasons:
    def __init__(self) -> None:
        self.items: list[dict] = []

    def add(self, code: str, signal: str, severity: str, message: str) -> None:
        self.items.append({"code": code, "signal": signal, "severity": severity, "message": message})

    @property
    def status(self) -> str:
        sev = {r["severity"] for r in self.items}
        return "retry" if "retry" in sev else "degraded" if sev else "ok"


def _vital(name: str, est: dsp.Estimate | None, **extra) -> dict:
    out = {"value": None, "unit": UNITS[name], "confidence": 0.0, "method": "none"}
    if est is not None:
        out.update(value=est.value, confidence=est.confidence if est.value is not None else 0.0, method=est.method)
    out.update(extra)
    return out


def _r(x: float | None, nd: int = 4) -> float | None:
    return None if x is None or not np.isfinite(x) else round(float(x), nd)


def analyze(data: SessionData) -> dict:
    reasons = _Reasons()
    metrics: dict = {"recording_duration_s": _r(data.duration_s, 2)}

    # --- Kayıp çerçeve ---------------------------------------------------
    if data.frames_total:
        miss = data.frames_missing / (data.frames_total + data.frames_missing)
        metrics["frames_missing_fraction"] = _r(miss)
        if miss > FRAMES_MISSING_MAX:
            reasons.add("frames_dropped", "stream", "degraded", "Akışta kayıp çerçeveler var.")

    # --- Hareket ve analiz penceresi -------------------------------------
    win = (0.0, data.duration_s)
    fraction_moving, motion_index = None, None
    imu_ok = len(data.accel) >= data.imu_fs * MOTION_WIN_S
    if imu_ok:
        moving, motion_index = dsp.motion_mask(data.accel, data.gyro, data.imu_fs, MOTION_WIN_S)
        fraction_moving = float(moving.mean()) if len(moving) else 0.0
        win = dsp.longest_still_segment(moving, MOTION_WIN_S)
        win = (win[0], min(win[1], data.duration_s))
        if fraction_moving > MOVING_DEGRADED:
            reasons.add("motion_partial", "imu", "degraded", "Ölçümün bir kısmında hareket var; yalnızca hareketsiz bölüm kullanıldı.")
    else:
        reasons.add("imu_missing", "imu", "degraded", "Hareket sensörü verisi yok; hareket kontrolü yapılamadı.")
    win_dur = win[1] - win[0]
    metrics["fraction_moving"] = _r(fraction_moving)

    a, b = int(win[0] * data.ppg_fs), int(win[1] * data.ppg_fs)
    ir, red = data.ppg_ir[a:b], data.ppg_red[a:b]

    # --- Retry kuralları ---------------------------------------------------
    pq = dsp.pulse_quality(ir, data.ppg_fs) if len(ir) else {"dc": 0.0, "pi": 0.0, "periodicity": 0.0, "pulse_pi": 0.0}
    dc = pq["dc"]
    metrics["ppg_dc_ir"] = _r(dc, 1)
    metrics["perfusion_index"] = _r(pq["pi"])
    metrics["pulse_periodicity"] = _r(pq["periodicity"], 3)
    metrics["pulse_perfusion_index"] = _r(pq["pulse_pi"])
    if data.duration_s < MIN_PPG_S:
        reasons.add("too_short", "ppg", "retry", f"Ölçüm en az {MIN_PPG_S:.0f} saniye sürmeli.")
    elif win_dur < MIN_PPG_S:
        reasons.add("motion", "imu", "retry", "Hareket nedeniyle yeterince uzun hareketsiz bölüm yok.")
    if len(ir) and dc < FINGER_DC_MIN:
        reasons.add("no_finger", "ppg", "retry", "Parmak sensörde algılanmadı.")
    elif len(ir) and (pq["pulse_pi"] < PI_MIN or pq["periodicity"] < PERIODICITY_MIN):
        reasons.add("weak_signal", "ppg", "retry", "Nabız sinyali çok zayıf veya gürültü içinde kayboluyor.")

    # --- Vitaller ------------------------------------------------------------
    hr = spo2 = resp = None
    resp_ppg = resp_audio = None
    if reasons.status != "retry":
        hr = dsp.heart_rate(ir, data.ppg_fs)
        if hr.value is None:
            reasons.add("hr_unavailable", "ppg", "retry", "Nabız tespit edilemedi.")
        else:
            if hr.details.get("ibi_cv", 0) > 0.15:
                reasons.add("ibi_variability_high", "ppg", "degraded", "Nabız aralıkları değişken; nabız tahmininin güveni düşük.")
            if hr.details["acf_bpm"] is None or abs(hr.value - hr.details["acf_bpm"]) > 8:
                reasons.add("hr_inconsistent", "ppg", "degraded", "Nabız tahmin yöntemleri uyuşmuyor.")
        spo2 = dsp.spo2_ratio_of_ratios(ir, red, data.ppg_fs)

        resp_ppg = dsp.respiration_from_ppg(ir, data.ppg_fs)
        if data.audio is not None:
            audio = data.audio[int(win[0] * data.audio_fs) : int(win[1] * data.audio_fs)]
            rms = float(np.sqrt(np.mean(audio ** 2))) if len(audio) else 0.0
            metrics["audio_rms_dbfs"] = _r(20 * np.log10(rms + 1e-12), 1)
            metrics["audio_clip_fraction"] = _r(float(np.mean(np.abs(audio) >= 0.999)) if len(audio) else 0.0)
            if metrics["audio_rms_dbfs"] < AUDIO_SILENT_DBFS:
                reasons.add("audio_silent", "audio", "degraded", "Mikrofon sinyali yok veya çok zayıf.")
            else:
                if metrics["audio_clip_fraction"] > AUDIO_CLIP_MAX:
                    reasons.add("audio_clipping", "audio", "degraded", "Ses kaydı kırpılmış; mikrofon çok yakın veya kazanç yüksek.")
                resp_audio = dsp.respiration_from_audio(audio, data.audio_fs)
        else:
            reasons.add("audio_missing", "audio", "degraded", "Ses verisi yok.")
        resp = dsp.fuse_respiration(resp_ppg, resp_audio or dsp.Estimate(None, 0.0, "audio_envelope", {}))
        if resp.value is None:
            reasons.add("respiration_unavailable", "respiration", "degraded", "Solunum hızı hesaplanamadı.")
        elif resp.details.get("disagreement"):
            reasons.add("respiration_inconsistent", "respiration", "degraded", "PPG ve ses solunum tahminleri uyuşmuyor.")

    temp = None
    if reasons.status != "retry":
        temp = dsp.skin_temperature(data.temp, data.temp_t)
        if temp.value is None:
            reasons.add("temp_no_contact", "temperature", "degraded", "Sıcaklık sensörü cilde temas etmiyor.")

    status = reasons.status
    if status == "retry":   # Kapı: kötü ölçümde hiçbir değer dışarı verilmez
        hr = spo2 = resp = temp = None

    return {
        "schema_version": SCHEMA_VERSION,
        "pipeline_version": PIPELINE_VERSION,
        "session_id": data.session_id,
        "subject_code": data.subject_code,
        "source": data.source if data.source in ("hardware", "simulator", "synthetic") else "unknown",
        "analyzed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "window": {"start_s": _r(win[0], 2), "end_s": _r(win[1], 2), "duration_s": _r(win_dur, 2)},
        "quality": {
            "status": status,
            "message": RETRY_MESSAGE if status == "retry" else None,
            "reasons": reasons.items,
            "metrics": metrics,
        },
        "vitals": {
            "heart_rate": _vital("heart_rate", hr),
            "spo2": _vital("spo2", spo2, calibrated=False),
            "respiration_rate": _vital("respiration_rate", resp),
            "skin_temperature": _vital("skin_temperature", temp),
        },
        "motion": {"imu_available": imu_ok, "fraction_moving": _r(fraction_moving), "index_g": _r(motion_index)},
        "disclaimer": DISCLAIMER,
    }


def validate(result: dict) -> None:
    import jsonschema

    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    jsonschema.validate(result, schema)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--session", type=int)
    src.add_argument("--stream", help="ham çerçeve akışı dosyası (simulator --out)")
    p.add_argument("--db", default="data/health.db")
    p.add_argument("--out", help="sonucu dosyaya yaz")
    args = p.parse_args(argv)

    if args.stream:
        data = load_stream(Path(args.stream).read_bytes())
    else:
        from pc.storage import SQLiteStorage

        with SQLiteStorage(args.db) as st:
            data = load_session(st, args.session)
    result = analyze(data)
    validate(result)
    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.out:
        Path(args.out).write_text(text + "\n", encoding="utf-8")
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
