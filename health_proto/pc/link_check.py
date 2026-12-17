"""Bağlantı ve sensör kontrolü: firmware akışını kaydetmeden okur ve özet verir.

Ölçüm protokolünde oturumdan önce çalıştırılır (docs/measurement_protocol.md). Hiçbir şey
kaydetmez, bu yüzden `--consent` istemez; katılımcı verisi toplamak için collector kullanılır.

Örnekler:
    python pc/link_check.py --port COM5 --duration 10
    python pc/link_check.py --port COM5 --duration 600        # 921600 baud'da 10 dk dayanıklılık
    python pc/link_check.py --port socket://127.0.0.1:7000    # simülatör
"""

from __future__ import annotations

import argparse
import math
import sys
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pc.collector import open_transport  # noqa: E402
from pc.frames import Frame, FrameDecoder, FrameType  # noqa: E402

FINGER_IR_THRESHOLD = 50_000   # analiz tarafındaki kalite kapısı eşiğiyle aynı (doğrulanmadı)
EXPECTED_PPG_PER_FRAME = 25    # 100 Hz × 250 ms
EXPECTED_IMU_PER_FRAME = 12.5  # 50 Hz × 250 ms


def _stats(xs: list[float]) -> dict | None:
    if not xs:
        return None
    return {"min": min(xs), "mean": sum(xs) / len(xs), "max": max(xs)}


class LinkStats:
    """Çözülmüş çerçevelerden bağlantı ve sensör özeti çıkarır (taşımadan bağımsız)."""

    def __init__(self) -> None:
        self.counts = {t: 0 for t in FrameType}
        self.json_errors = 0
        self.hello: dict | None = None
        self.seq_gaps = 0
        self.seq_resets = 0
        self._last_seq: int | None = None
        self.ppg_per_frame: list[int] = []
        self.imu_per_frame: list[int] = []
        self.ir_dc: list[float] = []
        self.acc_mag: list[float] = []
        self.temps: list[float] = []
        self.temp_nulls = 0
        self.audio_samples = 0
        self._audio_sq = 0.0
        self.audio_peak = 0
        self.first_host_ts: float | None = None
        self.last_host_ts: float | None = None

    def handle(self, frame: Frame, host_ts: float) -> None:
        if self.first_host_ts is None:
            self.first_host_ts = host_ts
        self.last_host_ts = host_ts
        ftype = FrameType(frame.type)
        self.counts[ftype] += 1
        if ftype in (FrameType.HELLO, FrameType.SENSORS):
            try:
                obj = frame.json()
            except (UnicodeDecodeError, ValueError):
                self.json_errors += 1
                return
            if ftype == FrameType.HELLO:
                self.hello = obj
            else:
                self._sensors(obj)
        elif ftype == FrameType.AUDIO:
            n = len(frame.payload) // 2
            for i in range(n):
                v = int.from_bytes(frame.payload[2 * i : 2 * i + 2], "little", signed=True)
                self._audio_sq += v * v
                if abs(v) > self.audio_peak:
                    self.audio_peak = abs(v)
            self.audio_samples += n

    def _sensors(self, obj: dict) -> None:
        seq = obj.get("seq")
        if isinstance(seq, int):
            if self._last_seq is not None:
                if seq < self._last_seq:
                    self.seq_resets += 1          # cihaz yeniden başladı
                elif seq > self._last_seq + 1:
                    self.seq_gaps += seq - self._last_seq - 1
            self._last_seq = seq
        ppg = obj.get("ppg") or {}
        ir = ppg.get("ir") or []
        self.ppg_per_frame.append(len(ir))
        if ir:
            self.ir_dc.append(sum(ir) / len(ir))
        imu = obj.get("imu") or {}
        ax, ay, az = imu.get("ax") or [], imu.get("ay") or [], imu.get("az") or []
        self.imu_per_frame.append(len(ax))
        self.acc_mag.extend(math.sqrt(x * x + y * y + z * z) for x, y, z in zip(ax, ay, az))
        t = obj.get("temp_c")
        if t is None:
            self.temp_nulls += 1
        else:
            self.temps.append(float(t))

    def report(self, decoder: FrameDecoder | None = None) -> dict:
        elapsed = (self.last_host_ts - self.first_host_ts) if self.first_host_ts is not None else 0.0
        audio_rms = math.sqrt(self._audio_sq / self.audio_samples) if self.audio_samples else None
        return {
            "elapsed_s": round(elapsed, 2),
            "frames": {t.name: n for t, n in self.counts.items()},
            "checksum_errors": decoder.checksum_errors if decoder else None,
            "bytes_skipped": decoder.bytes_skipped if decoder else None,
            "json_errors": self.json_errors,
            "seq_gaps": self.seq_gaps,
            "seq_resets": self.seq_resets,
            "hello": self.hello,
            "ppg_per_frame": _stats(self.ppg_per_frame),
            "imu_per_frame": _stats(self.imu_per_frame),
            "ir_dc": _stats(self.ir_dc),
            "acc_mag_g": _stats(self.acc_mag),
            "temp_c": _stats(self.temps),
            "temp_nulls": self.temp_nulls,
            "audio_samples": self.audio_samples,
            "audio_rms": None if audio_rms is None else round(audio_rms, 1),
            "audio_peak": self.audio_peak,
        }


def verdicts(r: dict) -> list[tuple[str, str]]:
    """(durum, mesaj) listesi; durum: OK | UYARI | HATA. Eşikler kaba; donanım denemesiyle ayarlanır."""
    out: list[tuple[str, str]] = []
    f = r["frames"]
    if not r["hello"]:
        out.append(("UYARI", "HELLO çerçevesi gelmedi (cihaz 5 s'de bir gönderir)"))
    else:
        missing = [k for k, v in (r["hello"].get("sensors") or {}).items() if not v and k != "mr60bha2"]
        out.append(("UYARI" if missing else "OK", f"HELLO sensörleri: eksik = {missing or 'yok'}"))
    if f["SENSORS"] == 0:
        out.append(("HATA", "SENSORS çerçevesi gelmedi"))
        return out
    if r["elapsed_s"] > 2:
        rate = f["SENSORS"] / r["elapsed_s"]
        out.append(("OK" if 3.5 <= rate <= 4.5 else "UYARI", f"SENSORS hızı {rate:.2f}/s (beklenen 4)"))
    errs = (r["checksum_errors"] or 0) + r["json_errors"] + r["seq_gaps"]
    out.append(("OK" if errs == 0 else "UYARI",
                f"checksum={r['checksum_errors']} json={r['json_errors']} seq_boşluk={r['seq_gaps']}"
                f" yeniden_başlama={r['seq_resets']}"))
    ppg = r["ppg_per_frame"]
    if ppg and ppg["max"] > 0:
        ok = abs(ppg["mean"] - EXPECTED_PPG_PER_FRAME) <= 2
        out.append(("OK" if ok else "UYARI", f"PPG örnek/çerçeve ort. {ppg['mean']:.1f} (beklenen 25)"))
        dc = r["ir_dc"]["mean"]
        out.append(("OK", f"IR DC ort. {dc:.0f} → parmak {'VAR' if dc > FINGER_IR_THRESHOLD else 'yok'}"))
    else:
        out.append(("UYARI", "PPG verisi yok (MAX30102)"))
    imu = r["imu_per_frame"]
    if imu and imu["max"] > 0:
        ok = abs(imu["mean"] - EXPECTED_IMU_PER_FRAME) <= 1.5
        out.append(("OK" if ok else "UYARI", f"IMU örnek/çerçeve ort. {imu['mean']:.1f} (beklenen ~12.5)"))
        mag = r["acc_mag_g"]["mean"]
        out.append(("OK" if 0.9 <= mag <= 1.1 else "UYARI", f"|a| ort. {mag:.3f} g (hareketsizken ~1)"))
    else:
        out.append(("UYARI", "IMU verisi yok (MPU6050)"))
    if r["temp_c"]:
        t = r["temp_c"]
        out.append(("OK" if 15 <= t["mean"] <= 42 else "UYARI",
                    f"sıcaklık {t['min']:.2f}–{t['max']:.2f} °C, okunamayan {r['temp_nulls']}"))
    else:
        out.append(("UYARI", "sıcaklık verisi yok (MAX30205)"))
    if r["audio_samples"]:
        rate = r["audio_samples"] / r["elapsed_s"] if r["elapsed_s"] > 2 else None
        msg = f"ses rms={r['audio_rms']} tepe={r['audio_peak']}"
        if rate is not None:
            msg += f", {rate:.0f} örnek/s (beklenen 16000)"
        silent = r["audio_peak"] == 0
        out.append(("UYARI" if silent else "OK", msg + (" — tamamen sessiz: L/R pini?" if silent else "")))
    else:
        out.append(("UYARI", "AUDIO çerçevesi yok (INMP441)"))
    return out


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--port", required=True, help="COM5, /dev/ttyACM0 veya socket://127.0.0.1:7000")
    p.add_argument("--baud", type=int, default=921600)
    p.add_argument("--duration", type=float, default=10.0, help="saniye")
    args = p.parse_args(argv)

    decoder = FrameDecoder()
    stats = LinkStats()
    deadline = time.monotonic() + args.duration
    try:
        with open_transport(args.port, args.baud) as ser:
            while time.monotonic() < deadline:
                data = ser.read(4096)
                if not data:
                    continue
                now = time.time()
                for frame in decoder.feed(data):
                    stats.handle(frame, now)
    except KeyboardInterrupt:
        pass
    except (EOFError, OSError) as e:
        print(f"bağlantı kapandı: {e}", file=sys.stderr)

    r = stats.report(decoder)
    print(f"{r['elapsed_s']} s, çerçeveler: {r['frames']}")
    worst = "OK"
    for status, msg in verdicts(r):
        print(f"  [{status:5}] {msg}")
        if status == "HATA" or (status == "UYARI" and worst == "OK"):
            worst = status
    return 1 if worst == "HATA" else 0


if __name__ == "__main__":
    sys.exit(main())
