"""Thread-safe in-memory and disk-backed storage for recorded sessions and export artifacts."""

from __future__ import annotations

import json
import shutil
import threading
from pathlib import Path
from typing import Any

from .models import (
    AudioChunk,
    ExportBundle,
    MasteryScore,
    MisconceptionRecord,
    SessionData,
    SessionSummary,
    TranscriptTurn,
    VisualCard,
)


class SessionNotFoundError(KeyError):
    """Raised when a requested session_id does not exist in storage."""


class SessionStore:
    """Thread-safe session repository backed by memory and disk export folders."""

    def __init__(self, base_dir: str | Path = "exports") -> None:
        self.base_dir = Path(base_dir)
        self.base_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._sessions: dict[str, SessionData] = {}
        self._bundles: dict[str, ExportBundle] = {}

    def get_export_dir(self, session_id: str) -> Path:
        """Return (and ensure) the artifact directory for a session."""
        safe_id = "".join(c if c.isalnum() or c in "-_" else "_" for c in session_id)
        path = self.base_dir / safe_id
        path.mkdir(parents=True, exist_ok=True)
        return path

    def create_session(self, session: SessionData | None = None, **kwargs: Any) -> SessionData:
        """Register a new session or initialize one from keyword arguments."""
        with self._lock:
            obj = session if session is not None else SessionData(**kwargs)
            self._sessions[obj.session_id] = obj
            self.get_export_dir(obj.session_id)
            return obj

    def upsert_session(self, session: SessionData) -> SessionData:
        """Insert or replace a full SessionData object."""
        with self._lock:
            self._sessions[session.session_id] = session
            self.get_export_dir(session.session_id)
            return session

    def get_or_create_session(self, session_id: str, **defaults: Any) -> SessionData:
        """Retrieve an existing session or create a new one with session_id."""
        with self._lock:
            if session_id in self._sessions:
                return self._sessions[session_id]
            session = SessionData(session_id=session_id, **defaults)
            self._sessions[session_id] = session
            self.get_export_dir(session_id)
            return session

    def get_session(self, session_id: str) -> SessionData:
        """Return the SessionData for session_id or raise SessionNotFoundError."""
        with self._lock:
            if session_id not in self._sessions:
                raise SessionNotFoundError(f"Session '{session_id}' not found")
            return self._sessions[session_id]

    def has_session(self, session_id: str) -> bool:
        """Check whether session_id exists in memory."""
        with self._lock:
            return session_id in self._sessions

    def list_sessions(self) -> list[str]:
        """List all known session IDs."""
        with self._lock:
            return list(self._sessions.keys())

    def append_turn(self, session_id: str, turn: TranscriptTurn) -> TranscriptTurn:
        """Append a transcript turn to an existing (or auto-created) session."""
        with self._lock:
            session = self.get_or_create_session(session_id)
            session.turns.append(turn)
            if turn.topic and turn.topic not in session.topics:
                session.topics.append(turn.topic)
            if turn.language and turn.language not in session.languages:
                session.languages.append(turn.language)
            return turn

    def append_card(self, session_id: str, card: VisualCard) -> VisualCard:
        """Append a visual card to a session."""
        with self._lock:
            session = self.get_or_create_session(session_id)
            session.visual_cards.append(card)
            if card.topic and card.topic not in session.topics:
                session.topics.append(card.topic)
            return card

    def append_misconception(
        self, session_id: str, misconception: MisconceptionRecord
    ) -> MisconceptionRecord:
        """Append an intercepted misconception to a session."""
        with self._lock:
            session = self.get_or_create_session(session_id)
            session.misconceptions.append(misconception)
            if misconception.topic and misconception.topic not in session.topics:
                session.topics.append(misconception.topic)
            return misconception

    def append_audio_chunk(self, session_id: str, chunk: AudioChunk) -> None:
        """Append a timestamped audio chunk to a session."""
        with self._lock:
            session = self.get_or_create_session(session_id)
            session.audio_chunks.append(chunk)

    def set_mastery_scores(self, session_id: str, scores: list[MasteryScore]) -> None:
        """Replace or append mastery scores for a session."""
        with self._lock:
            session = self.get_or_create_session(session_id)
            by_topic = {m.topic.lower(): m for m in session.mastery_scores}
            for item in scores:
                by_topic[item.topic.lower()] = item
                if item.topic not in session.topics:
                    session.topics.append(item.topic)
            session.mastery_scores = list(by_topic.values())

    def add_stem_terms(self, session_id: str, terms: list[str]) -> None:
        """Add unique STEM terms to the session."""
        with self._lock:
            session = self.get_or_create_session(session_id)
            seen = {t.lower() for t in session.stem_terms}
            for term in terms:
                clean = term.strip()
                if clean and clean.lower() not in seen:
                    session.stem_terms.append(clean)
                    seen.add(clean.lower())

    def save_summary_files(self, session_id: str, summary: SessionSummary) -> tuple[Path, Path]:
        """Write summary.json and summary.md to the session export directory."""
        export_dir = self.get_export_dir(session_id)
        json_path = export_dir / "summary.json"
        md_path = export_dir / "summary.md"
        json_path.write_text(summary.model_dump_json(indent=2), encoding="utf-8")
        md_path.write_text(summary.markdown, encoding="utf-8")
        return json_path, md_path

    def save_bundle(self, bundle: ExportBundle) -> ExportBundle:
        """Store an ExportBundle in memory and write manifest metadata to disk."""
        with self._lock:
            self._bundles[bundle.session_id] = bundle
            export_dir = self.get_export_dir(bundle.session_id)
            manifest_path = export_dir / "bundle.json"
            manifest_path.write_text(bundle.model_dump_json(indent=2), encoding="utf-8")
            return bundle

    def get_bundle(self, session_id: str) -> ExportBundle | None:
        """Retrieve a generated ExportBundle from memory or disk if available."""
        with self._lock:
            if session_id in self._bundles:
                return self._bundles[session_id]
            manifest_path = self.get_export_dir(session_id) / "bundle.json"
            if manifest_path.exists():
                data = json.loads(manifest_path.read_text(encoding="utf-8"))
                bundle = ExportBundle.model_validate(data)
                self._bundles[session_id] = bundle
                return bundle
            return None

    def delete_session(self, session_id: str, remove_files: bool = False) -> bool:
        """Remove a session from memory and optionally delete its export directory."""
        with self._lock:
            existed = session_id in self._sessions or session_id in self._bundles
            self._sessions.pop(session_id, None)
            self._bundles.pop(session_id, None)
            if remove_files:
                safe_id = "".join(c if c.isalnum() or c in "-_" else "_" for c in session_id)
                path = self.base_dir / safe_id
                if path.exists():
                    shutil.rmtree(path, ignore_errors=True)
                    existed = True
            return existed
