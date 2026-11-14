"""Sensör simülatörü: ESP32 yerine seri çerçeve akışı üretir.

İki kaynak:
  --replay SESSION_ID   kayıtlı oturumu (DB + WAV) aynen tekrar oynatır
  --synthetic           parametreli sentetik oturum üretir (nabız, solunum, hareket, parmak yok ...)

Üç hedef:
  --tcp PORT            TCP sunucusu; collector/geçit `socket://127.0.0.1:PORT` ile bağlanır
  --serial COMx         sanal seri port çiftine yazar (örn. com0com COM10<->COM11)
  --out FILE            ham bayt akışını dosyaya yazar (test/fixture için)

Örnekler:
    python simulator/simulator.py --synthetic --hr 80 --rr 16 --motion burst --tcp 7000
    python simulator/simulator.py --replay 3 --db data/health.db --tcp 7000 --loop
    python simulator/simulator.py --synthetic --no-finger --duration 20 --out data/nofinger.bin
"""

from __future__ import annotations

import argparse
import socket
import sys
import threading
import time
import wave
from pathlib import Path
from typing import Callable, Iterable, Iterator

import numpy as np

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pc.frames import FrameType, encode_frame, encode_json  # noqa: E402
from pc.storage import SQLiteStorage  # noqa: E402
from simulator.synthetic import (  # noqa: E402
    AUDIO_CHUNK, AUDIO_FS, FRAME_MS, HELLO, IMU_FS, PPG_FS, SyntheticParams, generate_signals,
)

Event = tuple[int, bytes]  # (cihaz zamanı ms, kodlanmış çerçeve)


def sensor_payload(t_ms: int, seq: int, ir, red, accel, gyro, temp_c: float | None) -> dict:
    """SENSORS JSON yükü — firmware ile aynı alanlar (docs/serial_protocol.md)."""
    return {
        "t": int(t_ms),
        "seq": int(seq),
        "ppg": {"ir": [int(v) for v in ir], "red": [int(v) for v in red]},
        "imu": {
            "ax": [round(float(v), 4) for v in accel[:, 0]],
            "ay": [round(float(v), 4) for v in accel[:, 1]],
            "az": [round(float(v), 4) for v in accel[:, 2]],
            "gx": [round(float(v), 2) for v in gyro[:, 0]],
            "gy": [round(float(v), 2) for v in gyro[:, 1]],
            "gz": [round(float(v), 2) for v in gyro[:, 2]],
        },
        "temp_c": None if temp_c is None else round(float(temp_c), 3),
    }


def _audio_events(pcm: np.ndarray, t0_ms: float, fs: int) -> Iterator[Event]:
    for i in range(0, len(pcm) - AUDIO_CHUNK + 1, AUDIO_CHUNK):
        t = t0_ms + (i + AUDIO_CHUNK) * 1000 / fs
        yield int(t), encode_frame(FrameType.AUDIO, pcm[i : i + AUDIO_CHUNK].astype("<i2").tobytes())


def _merge(*streams: Iterable[Event]) -> list[Event]:
    return sorted((e for s in streams for e in s), key=lambda e: e[0])


def synthetic_events(p: SyntheticParams) -> list[Event]:
    s = generate_signals(p)
    hello = dict(HELLO, simulated=True, scenario={
        "heart_rate": p.heart_rate, "respiration_rate": p.respiration_rate, "spo2": p.spo2,
        "skin_temp": p.skin_temp, "motion": p.motion, "finger": p.finger, "seed": p.seed,
    })
    ppg_per = PPG_FS * FRAME_MS // 1000
    sensors = []
    for k in range(len(s.temp)):
        a, b = k * ppg_per, (k + 1) * ppg_per
        ia, ib = k * IMU_FS * FRAME_MS // 1000, (k + 1) * IMU_FS * FRAME_MS // 1000
        t_ms = (k + 1) * FRAME_MS
        payload = sensor_payload(t_ms, k, s.ppg_ir[a:b], s.ppg_red[a:b], s.accel[ia:ib], s.gyro[ia:ib], s.temp[k])
        sensors.append((t_ms, encode_json(FrameType.SENSORS, payload)))
    return [(0, encode_json(FrameType.HELLO, hello))] + _merge(sensors, _audio_events(s.audio, 0, AUDIO_FS))


def replay_events(db: str, session_id: int) -> list[Event]:
    with SQLiteStorage(db) as st:
        sess = st.get_session(session_id)
        if sess is None:
            raise KeyError(f"session {session_id} not found in {db}")
        rows = list(st.iter_sensor_frames(session_id))
    if not rows:
        raise ValueError(f"session {session_id} has no sensor frames")
    hello = dict(sess.device_info or HELLO, simulated=True, replay_of=session_id)
    t_first = rows[0].t_ms
    sensors = [(r.t_ms - t_first + FRAME_MS, encode_json(FrameType.SENSORS, r.payload)) for r in rows]
    audio: Iterable[Event] = ()
    if sess.audio_path and Path(sess.audio_path).exists():
        with wave.open(sess.audio_path, "rb") as w:
            fs = w.getframerate()
            pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
        audio = _audio_events(pcm, 0, fs)
    return [(0, encode_json(FrameType.HELLO, hello))] + _merge(sensors, audio)


def stream(events: list[Event], write: Callable[[bytes], None], speed: float = 1.0) -> int:
    """Çerçeveleri cihaz zamanına göre yazar. speed=0: beklemeden. Yazılan bayt sayısını döner."""
    start = time.monotonic()
    sent = 0
    for t_ms, data in events:
        if speed > 0:
            delay = start + t_ms / 1000 / speed - time.monotonic()
            if delay > 0:
                time.sleep(delay)
        write(data)
        sent += len(data)
    return sent


def _serve_client(conn: socket.socket, addr, events_fn: Callable[[], list[Event]], speed: float, loop: bool) -> None:
    print(f"bağlandı: {addr}")
    with conn:
        try:
            while True:
                n = stream(events_fn(), conn.sendall, speed)
                print(f"  {n} bayt gönderildi ({addr[1]})")
                if not loop:
                    break
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            print(f"istemci bağlantıyı kapattı ({addr[1]})")


def serve_tcp(events_fn: Callable[[], list[Event]], port: int, speed: float, loop: bool, host: str = "127.0.0.1",
              srv: socket.socket | None = None) -> None:
    """--loop yokken tek istemciye bir kez oynatıp çıkar. --loop ile birden çok istemci aynı anda
    bağlanabilir (collector + geçit); her istemci akışı kendi HELLO'sundan, baştan alır."""
    with srv or socket.create_server((host, port)) as srv:
        print(f"simülatör tcp://{host}:{port} dinliyor (collector: --port socket://{host}:{port})")
        while True:
            conn, addr = srv.accept()
            if not loop:
                _serve_client(conn, addr, events_fn, speed, loop)
                return
            threading.Thread(target=_serve_client, args=(conn, addr, events_fn, speed, loop), daemon=True).start()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--synthetic", action="store_true")
    src.add_argument("--replay", type=int, metavar="SESSION_ID")
    dst = p.add_mutually_exclusive_group(required=True)
    dst.add_argument("--tcp", type=int, metavar="PORT")
    dst.add_argument("--serial", metavar="PORT")
    dst.add_argument("--out", metavar="FILE")
    p.add_argument("--db", default="data/health.db")
    p.add_argument("--speed", type=float, default=1.0, help="1 = gerçek zaman, 0 = beklemeden")
    p.add_argument("--loop", action="store_true", help="bitince baştan oynat")
    p.add_argument("--baud", type=int, default=921600)
    g = p.add_argument_group("sentetik senaryo")
    g.add_argument("--duration", type=float, default=60.0)
    g.add_argument("--hr", type=float, default=72.0)
    g.add_argument("--rr", type=float, default=14.0)
    g.add_argument("--spo2", type=float, default=97.0)
    g.add_argument("--temp", type=float, default=33.5)
    g.add_argument("--motion", choices=["none", "burst", "constant"], default="none")
    g.add_argument("--no-finger", action="store_true")
    g.add_argument("--seed", type=int, default=0)
    g.add_argument("--ppg-noise", type=float, default=40.0, help="PPG gürültüsü (ADC sayımı, std)")
    g.add_argument("--perfusion", type=float, default=0.012, help="IR perfüzyon indeksi (zayıf sinyal için düşür)")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    a = parse_args(argv)
    if a.synthetic:
        params = SyntheticParams(a.duration, a.hr, a.rr, a.spo2, a.temp, a.motion, not a.no_finger, a.seed,
                                 ppg_noise=a.ppg_noise, perfusion=a.perfusion)
        events_fn = lambda: synthetic_events(params)  # noqa: E731
    else:
        events_fn = lambda: replay_events(a.db, a.replay)  # noqa: E731

    if a.tcp is not None:
        try:
            serve_tcp(events_fn, a.tcp, a.speed, a.loop)
        except KeyboardInterrupt:
            pass
        return 0

    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        with open(a.out, "wb") as f:
            n = stream(events_fn(), f.write, speed=0)
        print(f"{n} bayt yazıldı: {a.out}")
        return 0

    import serial

    with serial.Serial(a.serial, a.baud) as ser:
        try:
            while True:
                stream(events_fn(), ser.write, a.speed)
                if not a.loop:
                    break
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
