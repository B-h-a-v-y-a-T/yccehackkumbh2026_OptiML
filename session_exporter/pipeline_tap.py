"""Zero-latency passive voice pipeline tap and duck-typed Pipecat FrameProcessor adapter."""

from __future__ import annotations

import asyncio
import queue
import time
from collections.abc import Callable
from typing import Any
from uuid import uuid4

from .models import (
    AudioChunk,
    ExportBundle,
    MasteryScore,
    MisconceptionRecord,
    SpeakerRole,
    TranscriptTurn,
    VisualCard,
)
from .service import SessionExportService

try:
    from pipecat.processors.frame_processor import FrameProcessor as _PipecatFrameProcessor

    PIPECAT_AVAILABLE = True
except ImportError:  # pragma: no cover - verified via standalone mode too
    _PipecatFrameProcessor = None
    PIPECAT_AVAILABLE = False

_STUDENT_AUDIO_FRAMES = {"InputAudioRawFrame", "UserAudioRawFrame"}
_TUTOR_AUDIO_FRAMES = {"TTSAudioRawFrame", "OutputAudioRawFrame", "SpeechOutputAudioRawFrame"}
_STUDENT_TEXT_FRAMES = {"TranscriptionFrame", "TranscriptionFinalizedFrame", "FinalizedTranscriptionFrame"}
_TUTOR_TEXT_FRAMES = {"TTSTextFrame", "LLMTextFrame", "TextFrame"}
_TUTOR_FLUSH_FRAMES = {"LLMFullResponseEndFrame", "TTSStoppedFrame", "EndFrame", "CancelFrame"}
_INTERRUPTION_FRAMES = {"InterruptionFrame", "UserStartedSpeakingFrame"}


class _StandaloneFrameProcessor:
    """Minimal duck-typed fallback FrameProcessor used when pipecat-ai is not installed."""

    def __init__(self, *, name: str | None = None, downstream: Any = None, **_: Any) -> None:
        self.name = name or self.__class__.__name__
        self._downstream = downstream
        self.pushed_frames: list[tuple[Any, Any]] = []

    async def push_frame(self, frame: Any, direction: Any = None) -> None:
        self.pushed_frames.append((frame, direction))
        if self._downstream is not None:
            await self._downstream.process_frame(frame, direction)

    async def process_frame(self, frame: Any, direction: Any = None) -> None:
        await self.push_frame(frame, direction)


class VoicePipelineTap:
    """Non-blocking, zero-latency passive observer for real-time voice tutoring pipelines.

    All ``on_*`` and ``observe_frame_nowait`` methods enqueue events into an in-memory
    lock-free ``SimpleQueue`` in O(1) time without touching disk, encoders, or locks.
    """

    def __init__(
        self,
        service: SessionExportService,
        session_id: str | None = None,
        *,
        title: str = "STEM Voice Tutoring Session",
        subject: str = "STEM",
        languages: list[str] | None = None,
        drain_interval_sec: float = 0.05,
    ) -> None:
        self.service = service
        self.session_id = session_id or f"sess_{uuid4().hex[:10]}"
        self.service.store.get_or_create_session(
            self.session_id,
            title=title,
            subject=subject,
            languages=languages or ["English"],
        )
        self._queue: queue.SimpleQueue[tuple[str, Any]] = queue.SimpleQueue()
        self._t0 = time.monotonic()
        self._drain_interval_sec = drain_interval_sec
        self._running = False
        self._worker_task: asyncio.Task[None] | None = None

        # Incremental tutor text accumulator for streaming LLM/TTS frames
        self._tutor_buf: list[str] = []
        self._tutor_buf_ts: float | None = None
        self._tutor_buf_source: str | None = None

    def elapsed_sec(self) -> float:
        """Seconds elapsed since tap creation."""
        return round(max(0.0, time.monotonic() - self._t0), 3)

    def reset_clock(self) -> None:
        """Reset the relative session clock to now (e.g., on StartFrame)."""
        self._t0 = time.monotonic()

    # ------------------------------------------------------------------
    # Zero-latency non-blocking ingestion hooks (O(1) queue push)
    # ------------------------------------------------------------------

    def on_audio(
        self,
        speaker: SpeakerRole,
        data: bytes,
        *,
        sample_rate: int = 24000,
        channels: int = 1,
        sample_width: int = 2,
        audio_format: str = "pcm_s16le",
        timestamp_sec: float | None = None,
    ) -> None:
        """Non-blocking audio chunk capture."""
        if not data:
            return
        ts = self.elapsed_sec() if timestamp_sec is None else float(timestamp_sec)
        self._queue.put_nowait(
            (
                "audio",
                AudioChunk(
                    speaker=speaker,
                    timestamp_sec=ts,
                    sample_rate=sample_rate,
                    channels=channels,
                    sample_width=sample_width,
                    audio_format=audio_format,  # type: ignore[arg-type]
                    data=data,
                ),
            )
        )

    def on_turn(
        self,
        speaker: SpeakerRole,
        text: str,
        *,
        timestamp_sec: float | None = None,
        topic: str | None = None,
        language: str | None = None,
        interrupted: bool = False,
        turn_id: str | None = None,
        superseded_by: str | None = None,
    ) -> None:
        """Non-blocking transcript turn capture."""
        if not text or not text.strip():
            return
        ts = self.elapsed_sec() if timestamp_sec is None else float(timestamp_sec)
        kwargs: dict[str, Any] = {
            "speaker": speaker,
            "text": text,
            "timestamp_sec": ts,
            "topic": topic,
            "language": language,
            "interrupted": interrupted,
            "superseded_by": superseded_by,
        }
        if turn_id is not None:
            kwargs["turn_id"] = turn_id
        self._queue.put_nowait(("turn", TranscriptTurn(**kwargs)))

    def on_visual_card(self, card: VisualCard | dict[str, Any]) -> None:
        """Non-blocking visual card capture."""
        obj = card if isinstance(card, VisualCard) else VisualCard.model_validate(card)
        self._queue.put_nowait(("card", obj))

    def on_misconception(self, misconception: MisconceptionRecord | dict[str, Any]) -> None:
        """Non-blocking misconception capture."""
        obj = (
            misconception
            if isinstance(misconception, MisconceptionRecord)
            else MisconceptionRecord.model_validate(misconception)
        )
        self._queue.put_nowait(("misconception", obj))

    def on_mastery(self, scores: list[MasteryScore | dict[str, Any]]) -> None:
        """Non-blocking mastery score capture."""
        parsed = [
            s if isinstance(s, MasteryScore) else MasteryScore.model_validate(s) for s in scores
        ]
        self._queue.put_nowait(("mastery", parsed))

    def on_interruption(self, timestamp_sec: float | None = None) -> None:
        """Flush any active tutor utterance buffer and flag it as interrupted."""
        self._flush_tutor_buffer(interrupted=True, fallback_ts=timestamp_sec)

    def _flush_tutor_buffer(
        self, *, interrupted: bool = False, fallback_ts: float | None = None
    ) -> None:
        if not self._tutor_buf:
            return
        joined = "".join(self._tutor_buf).strip()
        ts = self._tutor_buf_ts if self._tutor_buf_ts is not None else (fallback_ts or self.elapsed_sec())
        self._tutor_buf.clear()
        self._tutor_buf_ts = None
        self._tutor_buf_source = None
        if joined:
            self.on_turn("tutor", joined, timestamp_sec=ts, interrupted=interrupted)

    def observe_frame_nowait(self, frame: Any, direction: Any = None) -> None:
        """Duck-typed Pipecat frame observer. Synchronous, O(1), zero-await overhead."""
        frame_name = type(frame).__name__

        if frame_name == "StartFrame":
            self.reset_clock()
            return

        if frame_name in _INTERRUPTION_FRAMES:
            self._flush_tutor_buffer(interrupted=True)
            return

        if frame_name in _TUTOR_FLUSH_FRAMES:
            self._flush_tutor_buffer(interrupted=False)
            return

        if frame_name in _STUDENT_AUDIO_FRAMES:
            audio = getattr(frame, "audio", b"")
            if audio:
                self.on_audio(
                    "student",
                    audio,
                    sample_rate=int(getattr(frame, "sample_rate", 16000)),
                    channels=int(getattr(frame, "num_channels", 1)),
                )
            return

        if frame_name in _TUTOR_AUDIO_FRAMES:
            audio = getattr(frame, "audio", b"")
            if audio:
                self.on_audio(
                    "tutor",
                    audio,
                    sample_rate=int(getattr(frame, "sample_rate", 24000)),
                    channels=int(getattr(frame, "num_channels", 1)),
                )
            return

        if frame_name == "AudioRawFrame":
            audio = getattr(frame, "audio", b"")
            if audio:
                explicit_speaker = getattr(frame, "speaker", None)
                if explicit_speaker in ("student", "tutor"):
                    speaker: SpeakerRole = explicit_speaker
                elif direction is not None and "upstream" in str(direction).lower():
                    speaker = "student"
                else:
                    speaker = "tutor"
                self.on_audio(
                    speaker,
                    audio,
                    sample_rate=int(getattr(frame, "sample_rate", 24000)),
                    channels=int(getattr(frame, "num_channels", 1)),
                )
            return

        if frame_name in _STUDENT_TEXT_FRAMES:
            # Flush pending tutor speech before recording student turn
            self._flush_tutor_buffer(interrupted=False)
            text = getattr(frame, "text", "")
            if text:
                lang = getattr(frame, "language", None)
                self.on_turn(
                    "student",
                    text,
                    language=str(lang) if lang is not None else None,
                )
            return

        if frame_name in _TUTOR_TEXT_FRAMES:
            text = getattr(frame, "text", "")
            if not text:
                return
            # Avoid double-capturing if both LLMTextFrame and TTSTextFrame flow past the same tap
            if self._tutor_buf_source is None:
                self._tutor_buf_source = frame_name
            elif self._tutor_buf_source != frame_name:
                return
            if self._tutor_buf_ts is None:
                self._tutor_buf_ts = self.elapsed_sec()
            self._tutor_buf.append(text)

    # ------------------------------------------------------------------
    # Background draining & finalization
    # ------------------------------------------------------------------

    def flush(self) -> int:
        """Synchronously drain all queued events into SessionExportService storage."""
        self._flush_tutor_buffer(interrupted=False)
        processed = 0
        while True:
            try:
                kind, payload = self._queue.get_nowait()
            except queue.Empty:
                break
            if kind == "audio":
                self.service.record_audio(self.session_id, payload)
            elif kind == "turn":
                self.service.record_turn(self.session_id, payload)
            elif kind == "card":
                self.service.record_visual_card(self.session_id, payload)
            elif kind == "misconception":
                self.service.record_misconception(self.session_id, payload)
            elif kind == "mastery":
                self.service.record_mastery(self.session_id, payload)
            processed += 1
        return processed

    async def _drain_loop(self) -> None:
        while self._running:
            # Drain without flushing partial tutor text buffer mid-sentence
            while True:
                try:
                    kind, payload = self._queue.get_nowait()
                except queue.Empty:
                    break
                if kind == "audio":
                    self.service.record_audio(self.session_id, payload)
                elif kind == "turn":
                    self.service.record_turn(self.session_id, payload)
                elif kind == "card":
                    self.service.record_visual_card(self.session_id, payload)
                elif kind == "misconception":
                    self.service.record_misconception(self.session_id, payload)
                elif kind == "mastery":
                    self.service.record_mastery(self.session_id, payload)
            await asyncio.sleep(self._drain_interval_sec)

    async def start(self) -> None:
        """Start the asynchronous background drain loop."""
        if self._running:
            return
        self._running = True
        self._worker_task = asyncio.create_task(self._drain_loop())

    async def stop(self) -> int:
        """Stop the background drain loop and flush any remaining events."""
        self._running = False
        if self._worker_task is not None:
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass
            self._worker_task = None
        return self.flush()

    def finalize(
        self,
        *,
        include_mp4: bool = True,
        include_pdf: bool = True,
    ) -> ExportBundle:
        """Flush buffered events and synchronously export MP4 + PDF bundle."""
        self.flush()
        return self.service.export(
            self.session_id,
            include_mp4=include_mp4,
            include_pdf=include_pdf,
        )

    async def afinalize(
        self,
        *,
        include_mp4: bool = True,
        include_pdf: bool = True,
    ) -> ExportBundle:
        """Stop background drainer, flush events, and asynchronously export MP4 + PDF."""
        await self.stop()
        return await self.service.aexport(
            self.session_id,
            include_mp4=include_mp4,
            include_pdf=include_pdf,
        )

    def as_pipecat_processor(
        self,
        *,
        name: str = "SessionExporterTap",
        force_standalone: bool = False,
        downstream: Any = None,
    ) -> Any:
        """Create a Pipecat-compatible FrameProcessor (or standalone duck-typed adapter)."""
        return create_pipecat_processor(
            tap=self,
            name=name,
            force_standalone=force_standalone,
            downstream=downstream,
        )


def create_pipecat_processor(
    tap: VoicePipelineTap,
    *,
    name: str = "SessionExporterTap",
    force_standalone: bool = False,
    downstream: Any = None,
) -> Any:
    """Instantiate either a real Pipecat FrameProcessor subclass or standalone duck-typed processor."""
    if PIPECAT_AVAILABLE and not force_standalone and _PipecatFrameProcessor is not None:

        class _LivePipecatTapProcessor(_PipecatFrameProcessor):
            def __init__(self, tap_ref: VoicePipelineTap, proc_name: str) -> None:
                super().__init__(name=proc_name)
                self._tap = tap_ref

            async def process_frame(self, frame: Any, direction: Any) -> None:
                await super().process_frame(frame, direction)
                self._tap.observe_frame_nowait(frame, direction)
                await self.push_frame(frame, direction)

        return _LivePipecatTapProcessor(tap, name)

    class _DuckTypedPipecatTapProcessor(_StandaloneFrameProcessor):
        def __init__(
            self,
            tap_ref: VoicePipelineTap,
            proc_name: str,
            next_proc: Any = None,
        ) -> None:
            super().__init__(name=proc_name, downstream=next_proc)
            self._tap = tap_ref

        async def process_frame(self, frame: Any, direction: Any = None) -> None:
            self._tap.observe_frame_nowait(frame, direction)
            await self.push_frame(frame, direction)

    return _DuckTypedPipecatTapProcessor(tap, name, next_proc=downstream)


PipecatTapProcessor = create_pipecat_processor
