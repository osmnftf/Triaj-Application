"""Kayıt soyutlaması.

`Storage` arayüzü collector, simülatör ve analiz tarafından kullanılır. `SQLiteStorage`
GEÇİCİDİR: asıl DB şemasının sahibi B'dir (PostgreSQL planlanıyor, DBMS hoca cevabına
bağlı). Şema değişirse yalnızca bu dosyadaki uygulama değişmeli, çağıranlar değil.

Kişisel veri tutulmaz: denek yalnızca anonim kodla (örn. S001) saklanır.
"""

from __future__ import annotations

import json
import re
import sqlite3
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

SUBJECT_CODE_RE = re.compile(r"^S\d{3}$")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def validate_subject_code(code: str) -> str:
    if not SUBJECT_CODE_RE.match(code):
        raise ValueError(
            f"subject code must be anonymous like 'S001', got {code!r} (gerçek isim kullanmayın)"
        )
    return code


@dataclass
class Session:
    id: int
    subject_code: str
    consent: bool
    started_at: str
    ended_at: str | None
    notes: str
    source: str
    device_info: dict
    audio_path: str | None


@dataclass
class SensorFrameRow:
    t_ms: int
    host_ts: float
    payload: dict


@dataclass
class ReferenceMeasurement:
    id: int
    session_id: int
    metric: str
    value: float
    unit: str
    device: str
    measured_at: str
    notes: str


class Storage(ABC):
    @abstractmethod
    def create_session(self, subject_code: str, consent: bool, notes: str = "", source: str = "hardware") -> int: ...

    @abstractmethod
    def set_device_info(self, session_id: int, info: dict) -> None: ...

    @abstractmethod
    def set_audio_path(self, session_id: int, path: str) -> None: ...

    @abstractmethod
    def end_session(self, session_id: int) -> None: ...

    @abstractmethod
    def add_sensor_frame(self, session_id: int, t_ms: int, host_ts: float, payload: dict) -> None: ...

    @abstractmethod
    def add_radar_chunk(self, session_id: int, host_ts: float, data: bytes) -> None: ...

    @abstractmethod
    def add_reference(self, session_id: int, metric: str, value: float, unit: str, device: str, notes: str = "") -> int: ...

    @abstractmethod
    def get_session(self, session_id: int) -> Session | None: ...

    @abstractmethod
    def list_sessions(self) -> list[Session]: ...

    @abstractmethod
    def iter_sensor_frames(self, session_id: int) -> Iterator[SensorFrameRow]: ...

    @abstractmethod
    def list_references(self, session_id: int) -> list[ReferenceMeasurement]: ...

    @abstractmethod
    def flush(self) -> None: ...

    @abstractmethod
    def close(self) -> None: ...

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


_SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_code TEXT NOT NULL,
    consent      INTEGER NOT NULL CHECK (consent = 1),
    started_at   TEXT NOT NULL,
    ended_at     TEXT,
    notes        TEXT NOT NULL DEFAULT '',
    source       TEXT NOT NULL DEFAULT 'hardware' CHECK (source IN ('hardware', 'simulator', 'synthetic')),
    device_info  TEXT NOT NULL DEFAULT '{}',
    audio_path   TEXT
);
CREATE TABLE IF NOT EXISTS sensor_frames (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    t_ms       INTEGER NOT NULL,
    host_ts    REAL NOT NULL,
    payload    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sensor_frames_session ON sensor_frames(session_id, t_ms);
CREATE TABLE IF NOT EXISTS radar_chunks (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    host_ts    REAL NOT NULL,
    data       BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS reference_measurements (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    metric      TEXT NOT NULL CHECK (metric IN ('heart_rate', 'spo2', 'respiration_rate', 'temperature')),
    value       REAL NOT NULL,
    unit        TEXT NOT NULL,
    device      TEXT NOT NULL,
    measured_at TEXT NOT NULL,
    notes       TEXT NOT NULL DEFAULT ''
);
"""


class SQLiteStorage(Storage):
    def __init__(self, path: str | Path, commit_every: int = 50) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path))
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(_SCHEMA)
        self.commit_every = commit_every
        self._pending = 0

    def _maybe_commit(self) -> None:
        self._pending += 1
        if self._pending >= self.commit_every:
            self.flush()

    def create_session(self, subject_code: str, consent: bool, notes: str = "", source: str = "hardware") -> int:
        if not consent:
            raise PermissionError("session requires consent")
        validate_subject_code(subject_code)
        cur = self.conn.execute(
            "INSERT INTO sessions (subject_code, consent, started_at, notes, source) VALUES (?, 1, ?, ?, ?)",
            (subject_code, utc_now(), notes, source),
        )
        self.conn.commit()
        return int(cur.lastrowid)

    def set_device_info(self, session_id: int, info: dict) -> None:
        self.conn.execute("UPDATE sessions SET device_info = ? WHERE id = ?", (json.dumps(info), session_id))
        self.conn.commit()

    def set_audio_path(self, session_id: int, path: str) -> None:
        self.conn.execute("UPDATE sessions SET audio_path = ? WHERE id = ?", (path, session_id))
        self.conn.commit()

    def end_session(self, session_id: int) -> None:
        self.conn.execute("UPDATE sessions SET ended_at = ? WHERE id = ?", (utc_now(), session_id))
        self.flush()

    def add_sensor_frame(self, session_id: int, t_ms: int, host_ts: float, payload: dict) -> None:
        self.conn.execute(
            "INSERT INTO sensor_frames (session_id, t_ms, host_ts, payload) VALUES (?, ?, ?, ?)",
            (session_id, int(t_ms), host_ts, json.dumps(payload, separators=(",", ":"))),
        )
        self._maybe_commit()

    def add_radar_chunk(self, session_id: int, host_ts: float, data: bytes) -> None:
        self.conn.execute(
            "INSERT INTO radar_chunks (session_id, host_ts, data) VALUES (?, ?, ?)", (session_id, host_ts, data)
        )
        self._maybe_commit()

    def add_reference(self, session_id: int, metric: str, value: float, unit: str, device: str, notes: str = "") -> int:
        if self.get_session(session_id) is None:
            raise KeyError(f"session {session_id} not found")
        cur = self.conn.execute(
            "INSERT INTO reference_measurements (session_id, metric, value, unit, device, measured_at, notes)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (session_id, metric, value, unit, device, utc_now(), notes),
        )
        self.conn.commit()
        return int(cur.lastrowid)

    @staticmethod
    def _row_to_session(r) -> Session:
        return Session(
            id=r[0], subject_code=r[1], consent=bool(r[2]), started_at=r[3], ended_at=r[4],
            notes=r[5], source=r[6], device_info=json.loads(r[7] or "{}"), audio_path=r[8],
        )

    _SESSION_COLS = "id, subject_code, consent, started_at, ended_at, notes, source, device_info, audio_path"

    def get_session(self, session_id: int) -> Session | None:
        r = self.conn.execute(f"SELECT {self._SESSION_COLS} FROM sessions WHERE id = ?", (session_id,)).fetchone()
        return self._row_to_session(r) if r else None

    def list_sessions(self) -> list[Session]:
        rows = self.conn.execute(f"SELECT {self._SESSION_COLS} FROM sessions ORDER BY id").fetchall()
        return [self._row_to_session(r) for r in rows]

    def iter_sensor_frames(self, session_id: int) -> Iterator[SensorFrameRow]:
        cur = self.conn.execute(
            "SELECT t_ms, host_ts, payload FROM sensor_frames WHERE session_id = ? ORDER BY t_ms, id", (session_id,)
        )
        for t_ms, host_ts, payload in cur:
            yield SensorFrameRow(t_ms, host_ts, json.loads(payload))

    def list_references(self, session_id: int) -> list[ReferenceMeasurement]:
        rows = self.conn.execute(
            "SELECT id, session_id, metric, value, unit, device, measured_at, notes"
            " FROM reference_measurements WHERE session_id = ? ORDER BY id",
            (session_id,),
        ).fetchall()
        return [ReferenceMeasurement(*r) for r in rows]

    def flush(self) -> None:
        self.conn.commit()
        self._pending = 0

    def close(self) -> None:
        self.flush()
        self.conn.close()
