"""Sinyal işleme: nabız, SpO2 (kalibre değil), solunum hızı, deri sıcaklığı, hareket.

Bu fonksiyonlar yalnızca sayısal tahmin üretir; yorum/triyaj ajan ve kural motorunun işidir.
Eşikler ve yöntemler sentetik veriyle test edildi; gerçek sensörde referans cihazla
karşılaştırılıp ayarlanmaları gerekir (Hafta 6-7).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import signal as sps

HR_BAND = (0.7, 3.5)     # Hz → 42–210 bpm
RESP_BAND = (0.1, 0.6)   # Hz → 6–36 nefes/dk
PULSE_BAND = (0.7, 8.0)  # Hz; HR_BAND gibi ama dalga biçiminin harmonikleri de dahil (yoksa yüksek nabızda AC kırpılır)
SUBHARMONIC_RATIO = 0.85  # otokorelasyonda periyodun katı yerine periyodun kendisini seçme eşiği


@dataclass
class Estimate:
    value: float | None
    confidence: float
    method: str
    details: dict


def bandpass(x: np.ndarray, fs: float, lo: float, hi: float, order: int = 3) -> np.ndarray:
    sos = sps.butter(order, [lo, hi], btype="band", fs=fs, output="sos")
    return sps.sosfiltfilt(sos, x)


def perfusion_index(ir: np.ndarray, fs: float) -> tuple[float, float]:
    """(DC, AC/DC). AC = nabız bandındaki sinyalin 5–95 yüzdelik aralığı (gürültü dahil)."""
    dc = float(np.mean(ir))
    if len(ir) < fs * 3 or dc <= 0:
        return dc, 0.0
    ac = bandpass(ir - dc, fs, *PULSE_BAND)
    p5, p95 = np.percentile(ac, [5, 95])
    return dc, float((p95 - p5) / dc)


def pulse_quality(ir: np.ndarray, fs: float) -> dict:
    """Gürültüden bağımsız nabız sinyali ölçütleri.

    periodicity: vuruş periyodundaki otokorelasyon tepesi. Periyodik s + gürültü n için ≈ var(s)/(var(s)+var(n)),
    yalnızca gürültüde ≈ 0.1–0.2. pulse_pi = PI·√periodicity, PI'nin nabız bileşenine düşen kısmı; ham PI gürültüyle
    şişer (gürültü de yüzdelik aralığa girer), pulse_pi şişmez.
    """
    dc, pi = perfusion_index(ir, fs)
    out = {"dc": dc, "pi": pi, "periodicity": 0.0, "pulse_pi": 0.0}
    if pi == 0.0:
        return out
    x = -bandpass(ir - dc, fs, *PULSE_BAND)
    _, peak = _dominant_period_acf(x, fs, 1 / HR_BAND[1], 1 / HR_BAND[0], SUBHARMONIC_RATIO)
    out.update(periodicity=peak, pulse_pi=pi * float(np.sqrt(peak)))
    return out


def _dominant_period_acf(x: np.ndarray, fs: float, min_period: float, max_period: float,
                         first_peak_ratio: float | None = None) -> tuple[float | None, float]:
    """Otokorelasyonun [min,max] aralığındaki en yüksek tepesi → (periyot s, tepe değeri 0..1).

    Periyodik bir sinyalin otokorelasyonu periyodun katlarında da tepe yapar ve gürültüde 2T/3T tepesi
    T'ninkini geçebilir (yarı/üçte bir hız hatası). `first_peak_ratio` verilirse en yüksek tepenin bu
    oranına ulaşan en kısa gecikmeli tepe seçilir.
    """
    x = x - x.mean()
    if np.allclose(x, 0) or len(x) < fs * max_period * 1.5:
        return None, 0.0
    acf = sps.correlate(x, x, mode="full", method="fft")[len(x) - 1 :]
    acf = acf / acf[0]
    lo, hi = int(min_period * fs), min(int(max_period * fs), len(acf) - 1)
    peaks, _ = sps.find_peaks(acf[lo : hi + 1])
    if len(peaks) == 0:
        return None, 0.0
    best = peaks[np.argmax(acf[lo + peaks])]
    if first_peak_ratio is not None:
        best = peaks[np.argmax(acf[lo + peaks] >= first_peak_ratio * acf[lo + best])]
    k = lo + best
    # Parabolik ara değerleme ile alt-örnek periyot
    if 0 < k < len(acf) - 1:
        y0, y1, y2 = acf[k - 1], acf[k], acf[k + 1]
        denom = y0 - 2 * y1 + y2
        k = k + (0.5 * (y0 - y2) / denom if denom != 0 else 0.0)
    return k / fs, float(max(0.0, acf[lo + best]))


def heart_rate(ir: np.ndarray, fs: float) -> Estimate:
    if len(ir) < fs * 10:
        return Estimate(None, 0.0, "ppg_peaks", {"reason": "too_short"})
    x = -bandpass(ir - ir.mean(), fs, *HR_BAND)   # sistolde IR yansıması azalır → ters çevir
    # Otokorelasyon tam vuruş periyodunu verir (dikrotik tümsek/harmonik yerine); tepe
    # aralığını buna göre sınırlamak düşük nabızda ikinci tümseğin sayılmasını önler.
    period, _ = _dominant_period_acf(x, fs, 1 / HR_BAND[1], 1 / HR_BAND[0], SUBHARMONIC_RATIO)
    acf_bpm = None if period is None else 60 / period
    min_dist = 0.6 * period if period else 60 / 220
    peaks, _ = sps.find_peaks(x, distance=max(1, int(fs * min_dist)), prominence=0.3 * np.std(x))
    ibi = np.diff(peaks) / fs
    ibi = ibi[(ibi > 60 / 210) & (ibi < 60 / 42)]
    if len(ibi) < 5:
        return Estimate(None, 0.0, "ppg_peaks", {"reason": "few_beats", "n_beats": int(len(ibi)), "acf_bpm": acf_bpm})

    # Tepe konumları 1/fs'e yuvarlıdır; medyan aralık yüksek nabızda 3-4 bpm'lik basamak yapar.
    # Medyana yakın aralıkların ortalaması bu basamağı ortalar, kaçan/fazla vuruşlar dışarıda kalır.
    med = np.median(ibi)
    hr = float(60 / np.mean(ibi[np.abs(ibi - med) <= 0.25 * med]))
    ibi_cv = float(np.std(ibi) / np.mean(ibi))
    conf = 1.0
    if acf_bpm is None or abs(hr - acf_bpm) > 8:
        conf *= 0.5
    if ibi_cv > 0.15:
        conf *= 0.7
    if len(ibi) < 15:
        conf *= 0.7
    return Estimate(round(hr, 1), round(conf, 2), "ppg_peaks", {
        "n_beats": int(len(ibi)), "ibi_cv": round(ibi_cv, 3),
        "acf_bpm": None if acf_bpm is None else round(acf_bpm, 1),
    })


def spo2_ratio_of_ratios(ir: np.ndarray, red: np.ndarray, fs: float) -> Estimate:
    """SpO2 ≈ 110 − 25·R. Genel literatür katsayısı; bu sensör için KALİBRE EDİLMEDİ."""
    if len(ir) < fs * 10:
        return Estimate(None, 0.0, "ratio_of_ratios", {"reason": "too_short"})
    dc_ir, dc_red = np.mean(ir), np.mean(red)
    if dc_ir <= 0 or dc_red <= 0:
        return Estimate(None, 0.0, "ratio_of_ratios", {"reason": "no_dc"})
    ac_ir = np.std(bandpass(ir - dc_ir, fs, *HR_BAND))
    ac_red = np.std(bandpass(red - dc_red, fs, *HR_BAND))
    r = float((ac_red / dc_red) / (ac_ir / dc_ir))
    spo2 = float(np.clip(110 - 25 * r, 70, 100))
    conf = 0.5 if 0.4 <= r <= 1.2 else 0.2   # kalibrasyon yokken tavan 0.5
    return Estimate(round(spo2, 1), conf, "ratio_of_ratios", {"R": round(r, 3)})


def respiration_from_ppg(ir: np.ndarray, fs: float) -> Estimate:
    """Solunumla oluşan taban çizgisi değişimi (RIIV) üzerinden."""
    if len(ir) < fs * 30:
        return Estimate(None, 0.0, "ppg_riiv", {"reason": "too_short"})
    q = max(1, int(fs // 10))
    x = sps.decimate(ir - ir.mean(), q, ftype="fir") if q > 1 else ir - ir.mean()
    fs2 = fs / q
    x = bandpass(x, fs2, *RESP_BAND, order=2)
    period, peak = _dominant_period_acf(x, fs2, 1 / RESP_BAND[1], 1 / RESP_BAND[0], SUBHARMONIC_RATIO)
    if period is None:
        return Estimate(None, 0.0, "ppg_riiv", {"reason": "no_periodicity"})
    return Estimate(round(60 / period, 1), round(peak, 2), "ppg_riiv", {"acf_peak": round(peak, 3)})


def audio_envelope(audio: np.ndarray, fs: float, env_fs: float = 20.0) -> np.ndarray:
    hop = int(fs / env_fs)
    n = len(audio) // hop
    frames = audio[: n * hop].reshape(n, hop)
    return np.sqrt(np.mean(frames ** 2, axis=1))


def respiration_from_audio(audio: np.ndarray, fs: float) -> Estimate:
    """Nefes sesi zarfının periyodikliği. Nefes alma+verme iki tümsek yapar; otokorelasyon
    tam döngüyü (ikinci tümseği değil) seçer çünkü iki tümsek genlikçe farklıdır."""
    if audio is None or len(audio) < fs * 30:
        return Estimate(None, 0.0, "audio_envelope", {"reason": "too_short"})
    env_fs = 20.0
    env = audio_envelope(bandpass(audio, fs, 150, 2000, order=4), fs, env_fs)
    env = bandpass(env, env_fs, *RESP_BAND, order=2)
    period, peak = _dominant_period_acf(env, env_fs, 1 / RESP_BAND[1], 1 / RESP_BAND[0])
    if period is None:
        return Estimate(None, 0.0, "audio_envelope", {"reason": "no_periodicity"})
    return Estimate(round(60 / period, 1), round(peak, 2), "audio_envelope", {"acf_peak": round(peak, 3)})


def fuse_respiration(ppg: Estimate, audio: Estimate, agree_bpm: float = 3.0) -> Estimate:
    cands = [e for e in (ppg, audio) if e.value is not None and e.confidence >= 0.2]
    if not cands:
        return Estimate(None, 0.0, "none", {"ppg": ppg.details, "audio": audio.details})
    if len(cands) == 2:
        if abs(ppg.value - audio.value) <= agree_bpm:
            w = ppg.confidence + audio.confidence
            v = (ppg.value * ppg.confidence + audio.value * audio.confidence) / w
            return Estimate(round(v, 1), round(min(1.0, max(ppg.confidence, audio.confidence) + 0.1), 2),
                            "fused_ppg_audio", {"ppg_bpm": ppg.value, "audio_bpm": audio.value})
        best = max(cands, key=lambda e: e.confidence)
        return Estimate(best.value, round(best.confidence * 0.5, 2), best.method,
                        {"disagreement": True, "ppg_bpm": ppg.value, "audio_bpm": audio.value})
    return cands[0]


def skin_temperature(temp: np.ndarray, temp_t: np.ndarray, contact_min_c: float = 30.0) -> Estimate:
    ok = ~np.isnan(temp)
    if ok.sum() < 4:
        return Estimate(None, 0.0, "max30205_median", {"reason": "no_samples"})
    t, x = temp_t[ok], temp[ok]
    tail = t >= t[-1] - 10
    value = float(np.median(x[tail]))
    if value < contact_min_c:
        return Estimate(None, 0.0, "max30205_median", {"reason": "no_contact", "median_c": round(value, 2)})
    slope = float(np.polyfit(t[tail], x[tail], 1)[0]) if tail.sum() >= 3 else 0.0
    conf = 0.8 if abs(slope) < 0.02 else 0.4   # hâlâ ısınıyorsa düşük güven
    return Estimate(round(value, 2), conf, "max30205_median", {"slope_c_per_s": round(slope, 4)})


def motion_mask(accel: np.ndarray, gyro: np.ndarray, fs: float, win_s: float = 1.0,
                accel_std_g: float = 0.03, gyro_dps: float = 15.0) -> tuple[np.ndarray, float]:
    """Pencere başına hareket var/yok maskesi ve dinamik ivme RMS'i (g)."""
    n = int(win_s * fs)
    if len(accel) < n:
        return np.zeros(0, dtype=bool), 0.0
    mag = np.linalg.norm(accel, axis=1)
    dyn = mag - np.median(mag)
    gmag = np.linalg.norm(gyro, axis=1) if len(gyro) == len(accel) else np.zeros(len(accel))
    k = len(accel) // n
    moving = (dyn[: k * n].reshape(k, n).std(axis=1) > accel_std_g) | (gmag[: k * n].reshape(k, n).mean(axis=1) > gyro_dps)
    return moving, float(np.sqrt(np.mean(dyn ** 2)))


def longest_still_segment(moving: np.ndarray, win_s: float) -> tuple[float, float]:
    """Hareketsiz en uzun ardışık bölüm (başlangıç s, bitiş s)."""
    best, start, best_span = (0.0, 0.0), None, 0
    for i, m in enumerate(list(moving) + [True]):
        if not m and start is None:
            start = i
        elif m and start is not None:
            if i - start > best_span:
                best_span, best = i - start, (start * win_s, i * win_s)
            start = None
    return best
