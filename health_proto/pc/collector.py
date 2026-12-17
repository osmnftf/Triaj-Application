"""Seri çerçeve toplayıcı: ESP32 (veya simülatör) akışını çözer ve kaydeder.

Örnekler:
    python pc/collector.py --port COM5 --subject S001 --consent --notes "ilk deneme"
    python pc/collector.py --port socket://127.0.0.1:7000 --subject S001 --consent --source simulator

`--port` bir seri port adı ya da pyserial URL'si olabilir (socket://host:port simülatör içindir).
`--consent` olmadan oturum başlatılmaz (CLAUDE.md kuralı; kaldırmayın).
"""

from __future__ import annotations

import argparse
import sys
import time
import wave
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pc.frames import Frame, FrameDecoder, FrameType  # noqa: E402
from pc.storage import SQLiteStorage, Storage, validate_subject_code  # noqa: E402

DEFAULT_AUDIO_FS = 16000


class Collector:
    """Çözülmüş çerçeveleri bir oturuma yazar. Taşıma katmanından bağımsızdır (test edilebilir)."""

    def __init__(self, storage: Storage, session_id: int, subject_code: str, audio_dir: Path | None) -> None:
        self.storage = storage
        self.session_id = session_id
        self.subject_code = subject_code
        self.audio_dir = audio_dir
        self.audio_fs = DEFAULT_AUDIO_FS
        self._wav: wave.Wave_write | None = None
        self.counts = {t: 0 for t in FrameType}
        self.json_errors = 0

    def handle(self, frame: Frame, host_ts: float | None = None) -> None:
        host_ts = time.time() if host_ts is None else host_ts
        ftype = FrameType(frame.type)
        self.counts[ftype] += 1
        if ftype in (FrameType.HELLO, FrameType.SENSORS):
            try:
                obj = frame.json()
            except (UnicodeDecodeError, ValueError):
                self.json_errors += 1
                return
            if ftype == FrameType.HELLO:
                self.audio_fs = int(obj.get("audio_fs", DEFAULT_AUDIO_FS))
                self.storage.set_device_info(self.session_id, obj)
            else:
                self.storage.add_sensor_frame(self.session_id, int(obj.get("t", 0)), host_ts, obj)
        elif ftype == FrameType.AUDIO:
            self._write_audio(frame.payload)
        elif ftype == FrameType.RADAR:
            self.storage.add_radar_chunk(self.session_id, host_ts, frame.payload)

    def _write_audio(self, pcm: bytes) -> None:
        if self.audio_dir is None:
            return
        if self._wav is None:
            self.audio_dir.mkdir(parents=True, exist_ok=True)
            path = self.audio_dir / f"{self.subject_code}_s{self.session_id:04d}.wav"
            self._wav = wave.open(str(path), "wb")
            self._wav.setnchannels(1)
            self._wav.setsampwidth(2)
            self._wav.setframerate(self.audio_fs)
            self.storage.set_audio_path(self.session_id, str(path))
        self._wav.writeframes(pcm[: len(pcm) & ~1])

    def close(self) -> None:
        if self._wav is not None:
            self._wav.close()
            self._wav = None
        self.storage.end_session(self.session_id)


class _SocketTransport:
    """socket://host:port için. pyserial'ın socket okuyucusu bağlantı kapanınca o çağrıda
    tamponladığı baytları atıyor (son çerçeve kayboluyordu); recv kısmi veriyi hemen döndürür."""

    def __init__(self, url: str, timeout: float) -> None:
        import socket

        host, _, port = url[len("socket://"):].rpartition(":")
        self.sock = socket.create_connection((host, int(port)), timeout=5)
        self.sock.settimeout(timeout)
        self.closed = False

    def read(self, n: int) -> bytes:
        import socket

        if self.closed:
            raise EOFError("socket disconnected")
        try:
            data = self.sock.recv(n)
        except socket.timeout:
            return b""
        if not data:
            self.closed = True
        return data

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.sock.close()


def open_transport(port: str, baud: int, timeout: float = 0.2):
    if port.startswith("socket://"):
        return _SocketTransport(port, timeout)
    import serial  # pyserial; testlerde gerekmesin diye burada

    return serial.serial_for_url(port, baudrate=baud, timeout=timeout)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--port", required=True, help="COM5, /dev/ttyACM0 veya socket://127.0.0.1:7000")
    p.add_argument("--baud", type=int, default=921600)
    p.add_argument("--subject", required=True, help="anonim denek kodu, örn. S001")
    p.add_argument("--consent", action="store_true", help="denek bilgilendirildi ve kabul etti")
    p.add_argument("--notes", default="")
    p.add_argument("--source", choices=["hardware", "simulator", "synthetic"], default="hardware")
    p.add_argument("--db", default="data/health.db")
    p.add_argument("--audio-dir", default="data/audio")
    p.add_argument("--no-audio", action="store_true", help="ses kaydı onayı yoksa: AUDIO çerçeveleri yazılmaz")
    p.add_argument("--duration", type=float, default=0, help="saniye; 0 = Ctrl+C'ye kadar")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not args.consent:
        print("HATA: --consent verilmeden oturum başlatılmaz.", file=sys.stderr)
        return 2
    try:
        validate_subject_code(args.subject)
    except ValueError as e:
        print(f"HATA: {e}", file=sys.stderr)
        return 2

    storage = SQLiteStorage(args.db)
    session_id = storage.create_session(args.subject, consent=True, notes=args.notes, source=args.source)
    audio_dir = None if args.no_audio else Path(args.audio_dir)
    collector = Collector(storage, session_id, args.subject, audio_dir)
    decoder = FrameDecoder()
    print(f"oturum {session_id} başladı ({args.subject}), port={args.port}")

    deadline = time.monotonic() + args.duration if args.duration > 0 else None
    last_report = time.monotonic()
    try:
        with open_transport(args.port, args.baud) as ser:
            while deadline is None or time.monotonic() < deadline:
                data = ser.read(4096)
                if not data:
                    continue
                now = time.time()
                for frame in decoder.feed(data):
                    collector.handle(frame, now)
                if time.monotonic() - last_report > 5:
                    last_report = time.monotonic()
                    c = collector.counts
                    print(
                        f"  sensors={c[FrameType.SENSORS]} audio={c[FrameType.AUDIO]} radar={c[FrameType.RADAR]}"
                        f" checksum_err={decoder.checksum_errors} skipped={decoder.bytes_skipped}"
                    )
    except KeyboardInterrupt:
        pass
    except (EOFError, OSError) as e:  # serial.SerialException bir OSError'dır
        print(f"bağlantı kapandı: {e}", file=sys.stderr)
    finally:
        collector.close()
        storage.close()
    print(f"oturum {session_id} kapandı: {dict((t.name, n) for t, n in collector.counts.items())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
