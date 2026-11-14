"""Sentetik sensör oturumu üretici.

Gerçek donanım/kayıt yokken B ve C'nin çalışabilmesi ve kalite kapısının test edilmesi için
firmware ile aynı biçimde çerçeveler üretir. Sinyaller fizyolojik olarak *makul* görünür
ama gerçek ölçümün yerine geçmez; ML eğitiminde gerçek veri yerine kullanılmamalıdır.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy import signal as sps

PPG_FS = 100
IMU_FS = 50
AUDIO_FS = 16000
FRAME_MS = 250            # SENSORS çerçeve aralığı (firmware ile aynı)
AUDIO_CHUNK = 512         # örnek / AUDIO çerçevesi (32 ms)

HELLO = {
    "device": "health_node",
    "fw": "0.1.0",
    "ppg_fs": PPG_FS,
    "imu_fs": IMU_FS,
    "audio_fs": AUDIO_FS,
    "frame_ms": FRAME_MS,
    "sensors": {"max30102": True, "max30205": True, "mpu6050": True, "inmp441": True, "mr60bha2": False},
}


@dataclass
class SyntheticParams:
    duration_s: float = 60.0
    heart_rate: float = 72.0          # bpm
    respiration_rate: float = 14.0    # nefes/dk
    spo2: float = 97.0                # %
    skin_temp: float = 33.5           # °C (MAX30205 deri sıcaklığı, vücut iç sıcaklığı değil)
    motion: str = "none"              # none | burst | constant
    finger: bool = True               # False: parmak sensörde değil
    seed: int = 0
    extra: dict = field(default_factory=dict)
    ppg_noise: float = 40.0           # PPG ölçüm gürültüsü (ADC sayımı, std)
    perfusion: float = 0.012          # IR perfüzyon indeksi (AC/DC); soğuk/zayıf temas için düşür


@dataclass
class SyntheticSignals:
    ppg_ir: np.ndarray
    ppg_red: np.ndarray
    accel: np.ndarray   # (n, 3) g
    gyro: np.ndarray    # (n, 3) deg/s
    temp: np.ndarray    # FRAME_MS başına bir değer
    audio: np.ndarray   # int16


def _pulse_wave(phase: np.ndarray) -> np.ndarray:
    """Dikrotik çentikli basit nabız dalgası, faz [0,1) → [0,1] civarı."""
    p = phase % 1.0
    systolic = np.exp(-((p - 0.18) / 0.07) ** 2)
    diastolic = 0.45 * np.exp(-((p - 0.45) / 0.10) ** 2)
    return systolic + diastolic


def _motion_envelope(n: int, fs: float, mode: str, rng: np.random.Generator) -> np.ndarray:
    env = np.zeros(n)
    if mode == "constant":
        env[:] = 1.0
    elif mode == "burst":
        t = 0.0
        dur = n / fs
        while t < dur:
            t += rng.uniform(4, 10)
            length = rng.uniform(1.5, 4)
            a, b = int(t * fs), int(min(dur, t + length) * fs)
            env[a:b] = 1.0
            t += length
    elif mode != "none":
        raise ValueError(f"unknown motion mode {mode!r}")
    return env


def generate_signals(p: SyntheticParams) -> SyntheticSignals:
    rng = np.random.default_rng(p.seed)

    # --- PPG -------------------------------------------------------------
    n_ppg = int(p.duration_s * PPG_FS)
    t = np.arange(n_ppg) / PPG_FS
    rr_hz = p.respiration_rate / 60.0
    resp = np.sin(2 * np.pi * rr_hz * t)
    # Solunumsal sinüs aritmisi + yavaş HRV: anlık nabız frekansı
    inst_hr = p.heart_rate * (1 + 0.03 * resp) + 1.5 * np.sin(2 * np.pi * 0.05 * t)
    phase = np.cumsum(inst_hr / 60.0) / PPG_FS
    pulse = _pulse_wave(phase)
    pulse = pulse - pulse.mean()

    motion_ppg = _motion_envelope(n_ppg, PPG_FS, p.motion, rng)
    if p.finger:
        dc_ir, dc_red = 120_000.0, 95_000.0
        pi_ir = p.perfusion                             # perfüzyon indeksi (AC/DC)
        r = (110.0 - p.spo2) / 25.0                     # SpO2 ≈ 110 − 25R ilişkisinin tersi
        pi_red = r * pi_ir
        baseline = 1 + 0.004 * resp + 0.002 * np.sin(2 * np.pi * 0.02 * t)
        ir = dc_ir * baseline * (1 - pi_ir * pulse / np.ptp(pulse))   # sistolde yansıma azalır
        red = dc_red * baseline * (1 - pi_red * pulse / np.ptp(pulse))
        art = np.cumsum(rng.normal(0, 1, n_ppg))
        art = sps.filtfilt(*sps.butter(2, [0.5, 6], btype="band", fs=PPG_FS), art)
        art = art / (np.std(art) + 1e-9) * 0.03 * motion_ppg
        ir = ir * (1 + art) + rng.normal(0, p.ppg_noise, n_ppg)
        red = red * (1 + art) + rng.normal(0, p.ppg_noise, n_ppg)
    else:
        ir = 1500 + rng.normal(0, 300, n_ppg)
        red = 1200 + rng.normal(0, 300, n_ppg)

    # --- IMU -------------------------------------------------------------
    n_imu = int(p.duration_s * IMU_FS)
    motion_imu = _motion_envelope(n_imu, IMU_FS, p.motion, np.random.default_rng(p.seed))
    accel = np.tile([0.0, 0.0, 1.0], (n_imu, 1)) + rng.normal(0, 0.004, (n_imu, 3))
    gyro = rng.normal(0, 0.4, (n_imu, 3))
    shake = sps.filtfilt(*sps.butter(2, [0.5, 5], btype="band", fs=IMU_FS), rng.normal(0, 1, (n_imu, 3)), axis=0)
    shake /= shake.std(axis=0) + 1e-9
    accel += 0.25 * shake * motion_imu[:, None]
    gyro += 40 * shake * motion_imu[:, None]

    # --- Sıcaklık ----------------------------------------------------------
    n_temp = int(p.duration_s * 1000 / FRAME_MS)
    if p.finger:
        approach = 1 - np.exp(-np.arange(n_temp) * FRAME_MS / 1000 / 20)  # sensör ısınması
        temp = 28.0 + (p.skin_temp - 28.0) * approach + rng.normal(0, 0.02, n_temp)
    else:
        temp = 24.0 + rng.normal(0, 0.05, n_temp)

    # --- Ses: nefes sesi (bant sınırlı gürültü, solunum zarfıyla) --------
    n_audio = int(p.duration_s * AUDIO_FS)
    ta = np.arange(n_audio) / AUDIO_FS
    noise = sps.sosfilt(sps.butter(4, [200, 1200], btype="band", fs=AUDIO_FS, output="sos"), rng.normal(0, 1, n_audio))
    noise /= noise.std() + 1e-9
    breath_phase = (ta * rr_hz) % 1.0
    inhale = np.where(breath_phase < 0.4, np.sin(np.pi * breath_phase / 0.4), 0.0)
    exhale = np.where((breath_phase >= 0.45) & (breath_phase < 0.85),
                      0.7 * np.sin(np.pi * (breath_phase - 0.45) / 0.4), 0.0)
    envelope = inhale + exhale
    audio = 0.05 * envelope * noise + 0.001 * rng.normal(0, 1, n_audio)
    audio_i16 = np.clip(audio * 32767, -32768, 32767).astype(np.int16)

    return SyntheticSignals(ir, red, accel, gyro, temp, audio_i16)
