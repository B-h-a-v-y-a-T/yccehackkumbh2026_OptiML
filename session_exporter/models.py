"""Pydantic v2 data schemas for voice tutoring sessions, summaries, and exports."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator

SpeakerRole = Literal["student", "tutor"]
CardType = Literal["formula", "code", "plot", "concept"]
AudioFormat = Literal["pcm_s16le", "wav"]


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex[:10]}"


class TranscriptTurn(BaseModel):
    """A single conversational turn in the voice tutoring session."""

    turn_id: str = Field(default_factory=lambda: _new_id("turn"))
    speaker: SpeakerRole
    text: str = Field(..., min_length=1)
    timestamp_sec: float = Field(default=0.0, ge=0.0)
    end_timestamp_sec: float | None = Field(default=None, ge=0.0)
    language: str | None = None
    topic: str | None = None
    interrupted: bool = False
    superseded_by: str | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)

    @field_validator("text")
    @classmethod
    def _strip_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("TranscriptTurn.text cannot be empty or whitespace")
        return cleaned


class VisualCard(BaseModel):
    """A live STEM visual card displayed during the session (formula, code, plot, concept)."""

    card_id: str = Field(default_factory=lambda: _new_id("card"))
    card_type: CardType
    title: str
    timestamp_sec: float = Field(default=0.0, ge=0.0)
    topic: str | None = None

    # Formula fields
    latex: str | None = None
    variables: list[str] = Field(default_factory=list)
    highlight_variable: str | None = None
    intuition: str | None = None

    # Code fields
    code: str | None = None
    language: str | None = None
    highlight_lines: list[int] = Field(default_factory=list)

    # Plot / concept / stem_brain compatibility fields
    description: str | None = None
    key_points: list[str] = Field(default_factory=list)
    follow_ups: list[str] = Field(default_factory=list)
    misconception_alert: str | None = None
    learning_path: dict[str, Any] | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("card_type", mode="before")
    @classmethod
    def _normalize_card_type(cls, value: Any) -> str:
        if isinstance(value, str):
            aliases = {
                "formula_card": "formula",
                "code_highlight": "code",
                "diagram": "concept",
            }
            return aliases.get(value.strip().lower(), value.strip().lower())
        return value


class MisconceptionRecord(BaseModel):
    """An intercepted student misconception and its correction."""

    misconception_id: str = Field(default_factory=lambda: _new_id("misc"))
    topic: str | None = None
    timestamp_sec: float = Field(default=0.0, ge=0.0)
    initial_assumption: str
    correct_concept: str
    explanation: str | None = None


class MasteryScore(BaseModel):
    """Topic mastery assessment for the student."""

    topic: str
    score: float = Field(..., ge=0.0, le=1.0)
    status: str | None = None
    notes: str | None = None

    @field_validator("score", mode="before")
    @classmethod
    def _normalize_percentage(cls, value: Any) -> float:
        num = float(value)
        if 1.0 < num <= 100.0:
            return round(num / 100.0, 4)
        return num

    def resolved_status(self) -> str:
        """Return a human-readable mastery tier."""
        if self.status:
            return self.status
        if self.score >= 0.85:
            return "Mastered"
        if self.score >= 0.70:
            return "Proficient"
        if self.score >= 0.50:
            return "Developing"
        return "Needs Review"


class AudioChunk(BaseModel):
    """Timestamped audio segment from student microphone or tutor TTS."""

    model_config = ConfigDict(ser_json_bytes="base64", val_json_bytes="base64")

    speaker: SpeakerRole
    timestamp_sec: float = Field(default=0.0, ge=0.0)
    sample_rate: int = Field(default=24000, gt=0)
    channels: int = Field(default=1, ge=1, le=2)
    sample_width: int = Field(default=2, ge=1, le=4)
    audio_format: AudioFormat = "pcm_s16le"
    data: bytes


class SessionData(BaseModel):
    """Complete recorded input payload for a voice tutoring session."""

    session_id: str = Field(default_factory=lambda: _new_id("sess"))
    title: str = "STEM Voice Tutoring Session"
    student_name: str | None = None
    tutor_name: str = "Vernacular STEM AI Tutor"
    subject: str = "STEM"
    languages: list[str] = Field(default_factory=lambda: ["English"])
    started_at: datetime = Field(default_factory=_utc_now)
    duration_sec: float | None = Field(default=None, ge=0.0)
    topics: list[str] = Field(default_factory=list)
    stem_terms: list[str] = Field(default_factory=list)
    turns: list[TranscriptTurn] = Field(default_factory=list)
    visual_cards: list[VisualCard] = Field(default_factory=list)
    misconceptions: list[MisconceptionRecord] = Field(default_factory=list)
    mastery_scores: list[MasteryScore] = Field(default_factory=list)
    audio_chunks: list[AudioChunk] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)

    def inferred_duration_sec(self) -> float:
        """Estimate total session duration in seconds from explicit duration, turns, cards, or audio."""
        if self.duration_sec is not None and self.duration_sec > 0:
            return float(self.duration_sec)
        max_ts = 0.0
        for turn in self.turns:
            max_ts = max(max_ts, turn.end_timestamp_sec or (turn.timestamp_sec + 2.0))
        for card in self.visual_cards:
            max_ts = max(max_ts, card.timestamp_sec)
        for chunk in self.audio_chunks:
            if chunk.audio_format == "pcm_s16le" and chunk.sample_rate > 0:
                bytes_per_sec = chunk.sample_rate * chunk.channels * chunk.sample_width
                dur = len(chunk.data) / max(bytes_per_sec, 1)
                max_ts = max(max_ts, chunk.timestamp_sec + dur)
            else:
                max_ts = max(max_ts, chunk.timestamp_sec + 0.5)
        return round(max_ts, 2)


class FormulaEntry(BaseModel):
    """Structured formula entry for summary & PDF formula sheet."""

    title: str
    latex: str
    highlight_variable: str | None = None
    variables: list[str] = Field(default_factory=list)
    intuition: str | None = None
    topic: str | None = None
    timestamp_sec: float = 0.0


class CodeSnippetEntry(BaseModel):
    """Structured code/algorithm snippet entry."""

    title: str
    language: str = "python"
    code: str
    highlight_lines: list[int] = Field(default_factory=list)
    description: str | None = None
    topic: str | None = None
    timestamp_sec: float = 0.0


class VocabularyEntry(BaseModel):
    """Key STEM term with contextual explanation."""

    term: str
    definition: str
    topic: str | None = None


class ConversationHighlight(BaseModel):
    """Cleaned Q&A or key explanation turn for study notes."""

    speaker: SpeakerRole
    timestamp_sec: float
    text: str
    topic: str | None = None
    was_interrupted: bool = False


class SessionSummary(BaseModel):
    """Structured academic summary generated from a tutoring session."""

    session_id: str
    title: str
    subject: str = "STEM"
    languages: list[str] = Field(default_factory=lambda: ["English"])
    started_at: datetime
    generated_at: datetime = Field(default_factory=_utc_now)
    duration_sec: float = 0.0
    executive_summary: str
    topics: list[str] = Field(default_factory=list)
    key_takeaways: list[str] = Field(default_factory=list)
    formula_sheet: list[FormulaEntry] = Field(default_factory=list)
    code_snippets: list[CodeSnippetEntry] = Field(default_factory=list)
    misconceptions: list[MisconceptionRecord] = Field(default_factory=list)
    vocabulary: list[VocabularyEntry] = Field(default_factory=list)
    mastery_progress: list[MasteryScore] = Field(default_factory=list)
    conversation_highlights: list[ConversationHighlight] = Field(default_factory=list)
    revision_questions: list[str] = Field(default_factory=list)
    markdown: str = ""
    summarizer_mode: Literal["deterministic", "llm_enhanced"] = "deterministic"
    stats: dict[str, Any] = Field(default_factory=dict)


class ExportBundle(BaseModel):
    """Final export artifact manifest for a session."""

    session_id: str
    summary: SessionSummary
    mp4_path: str | None = None
    pdf_path: str | None = None
    summary_json_path: str | None = None
    summary_md_path: str | None = None
    mp4_size_bytes: int | None = None
    pdf_size_bytes: int | None = None
    audio_duration_sec: float | None = None
    created_at: datetime = Field(default_factory=_utc_now)
