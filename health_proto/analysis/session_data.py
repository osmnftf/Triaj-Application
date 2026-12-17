"""Kayıtlı oturumu (DB + WAV veya ham çerçeve akışı) analiz için numpy dizilerine çevirir."""

from __future__ import annotations

import wave
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from pc.frames import FrameDecoder, FrameType
from pc.storage import Storage

DEFAULT_PPG_FS = 100
DEFAULT_IMU_FS = 50
DEFAULT_FRAME_MS = 250


@dataclass
class SessionData:
    ppg_ir: np.ndarray
    ppg_red: np.ndarray
    ppg_fs: float
    accel: np.ndarray          # (n, 3) g
    gyro: np.ndarray           # (n, 3) deg/s
    imu_fs: float
    temp: np.ndarray           # çerçeve başına °C (NaN = okunamadı)
    temp_t: np.ndarray         # s, oturum başından
    audio: np.ndarray | None   # float [-1, 1]
    audio_fs: float
    frames_total: int = 0
    frames_missing: int = 0
    session_id: int | None = None
    subject_code: str | None = None
    source: str = "unknown"
    device_info: dict = field(default_factory=dict)

    @property
    def duration_s(self) -> float:
        return len(self.ppg_ir) / self.ppg_fs if self.ppg_fs else 0.0


def from_payloads(payloads: list[dict], device_info: dict | None = None, audio_pcm: np.ndarray | None = None,
                  audio_fs: float = 16000) -> SessionData:
    info = device_info or {}
    ppg_fs = float(info.get("ppg_fs", DEFAULT_PPG_FS))
    imu_fs = float(info.get("imu_fs", DEFAULT_IMU_FS))
    frame_ms = float(info.get("frame_ms", DEFAULT_FRAME_MS))

    ir, red = [], []
    imu = {k: [] for k in ("ax", "ay", "az", "gx", "gy", "gz")}
    temps = []
    seqs = []
    for p in payloads:
        ppg = p.get("ppg") or {}
        a, b = ppg.get("ir") or [], ppg.get("red") or []
        n = min(len(a), len(b))
        ir.extend(a[:n])
        red.extend(b[:n])
        m = p.get("imu") or {}
        if m:
            n_imu = min(len(m.get(k) or []) for k in imu)
            for k in imu:
                imu[k].extend(m[k][:n_imu])
        t = p.get("temp_c")
        temps.append(np.nan if t is None else float(t))
        if "seq" in p:
            seqs.append(int(p["seq"]))

    missing = 0
    if len(seqs) > 1:
        expected = seqs[-1] - seqs[0] + 1
        missing = max(0, expected - len(set(seqs)))

    accel = np.column_stack([imu["ax"], imu["ay"], imu["az"]]).astype(float) if imu["ax"] else np.empty((0, 3))
    gyro = np.column_stack([imu["gx"], imu["gy"], imu["gz"]]).astype(float) if imu["gx"] else np.empty((0, 3))
    audio = None if audio_pcm is None or len(audio_pcm) == 0 else audio_pcm.astype(float) / 32768.0
    return SessionData(
        ppg_ir=np.asarray(ir, dtype=float), ppg_red=np.asarray(red, dtype=float), ppg_fs=ppg_fs,
        accel=accel, gyro=gyro, imu_fs=imu_fs,
        temp=np.asarray(temps, dtype=float), temp_t=(np.arange(len(temps)) + 1) * frame_ms / 1000,
        audio=audio, audio_fs=audio_fs, frames_total=len(payloads), frames_missing=missing, device_info=info,
    )


def _read_wav(path: str | Path) -> tuple[np.ndarray, int]:
    with wave.open(str(path), "rb") as w:
        if w.getsampwidth() != 2 or w.getnchannels() != 1:
            raise ValueError(f"{path}: expected mono PCM16")
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2"), w.getframerate()


def load_session(storage: Storage, session_id: int) -> SessionData:
    sess = storage.get_session(session_id)
    if sess is None:
        raise KeyError(f"session {session_id} not found")
    payloads = [r.payload for r in storage.iter_sensor_frames(session_id)]
    pcm, fs = (None, 16000)
    if sess.audio_path and Path(sess.audio_path).exists():
        pcm, fs = _read_wav(sess.audio_path)
    data = from_payloads(payloads, sess.device_info, pcm, fs)
    data.session_id = session_id
    data.subject_code = sess.subject_code
    data.source = sess.source
    return data


def load_stream(raw: bytes) -> SessionData:
    """Ham seri bayt akışından (örn. simülatör --out çıktısı) oturum oluşturur."""
    dec = FrameDecoder()
    info: dict = {}
    payloads: list[dict] = []
    audio_chunks: list[bytes] = []
    for f in dec.feed(raw):
        if f.type == FrameType.HELLO:
            info = f.json()
        elif f.type == FrameType.SENSORS:
            payloads.append(f.json())
        elif f.type == FrameType.AUDIO:
            audio_chunks.append(f.payload[: len(f.payload) & ~1])
    pcm = np.frombuffer(b"".join(audio_chunks), dtype="<i2") if audio_chunks else None
    data = from_payloads(payloads, info, pcm, float(info.get("audio_fs", 16000)))
    data.source = "simulator" if info.get("simulated") else "unknown"
    return data
