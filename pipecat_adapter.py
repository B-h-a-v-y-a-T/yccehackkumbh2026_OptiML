"""Thin Pipecat FrameProcessor adapter for Person 1's voice pipeline."""

from __future__ import annotations

import asyncio
from enum import Enum
from typing import Any

from stem_brain.controller import StemBrainController
from stem_brain.keyterms import DEFAULT_HYBRID_PACK, normalize_and_cap_keyterms
from stem_brain.prompts import STEM_TUTOR_SYSTEM_PROMPT

try:
    from pipecat.frames.frames import (
        Frame,
        TranscriptionFrame,
        UserStartedSpeakingFrame,
    )
    from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
    from pipecat.processors.frameworks.rtvi import RTVIServerMessageFrame

    PIPECAT_AVAILABLE = True
except ImportError:  # pragma: no cover - standalone fallback when pipecat-ai is absent
    PIPECAT_AVAILABLE = False

    class FrameDirection(Enum):
        DOWNSTREAM = 1
        UPSTREAM = 2

    class Frame:
        """Minimal Frame shim for standalone testing without pipecat-ai."""

    class UserStartedSpeakingFrame(Frame):
        """Minimal UserStartedSpeakingFrame shim."""

    class TranscriptionFrame(Frame):
        """Minimal TranscriptionFrame shim."""

        def __init__(self, text: str, user_id: str = "student", timestamp: str = "") -> None:
            self.text = text
            self.user_id = user_id
            self.timestamp = timestamp

    class RTVIServerMessageFrame(Frame):
        """Minimal RTVIServerMessageFrame shim."""

        def __init__(self, data: dict[str, Any]) -> None:
            self.data = data

    class FrameProcessor:
        """Minimal FrameProcessor shim for standalone testing without pipecat-ai."""

        def __init__(self, **kwargs: Any) -> None:
            self._next: FrameProcessor | None = None

        def link(self, processor: FrameProcessor) -> FrameProcessor:
            self._next = processor
            return processor

        async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
            pass

        async def push_frame(
            self,
            frame: Frame,
            direction: FrameDirection = FrameDirection.DOWNSTREAM,
        ) -> None:
            if self._next is not None and direction == FrameDirection.DOWNSTREAM:
                await self._next.process_frame(frame, direction)


def get_initial_keyterms() -> list[str]:
    """Return the 50-term hybrid STEM pack for SarvamRealtimeSTTService init."""
    return normalize_and_cap_keyterms(DEFAULT_HYBRID_PACK)


def create_stem_tutor_llm_settings() -> str:
    """Return STEM_TUTOR_SYSTEM_PROMPT ready for Person 1's SarvamLLMService."""
    return STEM_TUTOR_SYSTEM_PROMPT


class StemSidecarProcessor(FrameProcessor):
    """Non-blocking Pipecat FrameProcessor wrapping StemBrainController."""

    def __init__(
        self,
        controller: StemBrainController | None = None,
        stt_service: Any = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self.controller = controller or StemBrainController()
        self.stt_service = stt_service
        self._is_user_speaking = False
        self._reconnect_task: asyncio.Task[None] | None = None

    def get_initial_keyterms(self) -> list[str]:
        """Return initial 50-term hybrid STEM pack for SarvamRealtimeSTTService."""
        return get_initial_keyterms()

    def get_tutor_messages(
        self,
        transcript: str,
        is_noisy_ambiguous: bool = False,
    ) -> list[dict[str, str]]:
        """Build mode-aware LLM messages for the current turn."""
        return self.controller.build_tutor_messages_for_turn(
            transcript,
            is_noisy_ambiguous=is_noisy_ambiguous,
        )

    def export_lecture_notes(
        self,
        session_title: str = "STEM Voice Session Notes",
    ) -> str:
        """Export structured Markdown lecture notes for the current session."""
        return self.controller.export_lecture_notes(session_title=session_title)

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)

        if isinstance(frame, UserStartedSpeakingFrame):
            self._is_user_speaking = True
            self._cancel_pending_reconnect()
            await self.controller.on_user_started_speaking()
            await self.push_frame(frame, direction)
            return

        if isinstance(frame, TranscriptionFrame):
            self._is_user_speaking = False
            # Forward TranscriptionFrame immediately (0 ms added delay to LLM).
            await self.push_frame(frame, direction)
            asyncio.create_task(
                self.controller.on_final_transcript(frame.text, self._emit_rtvi),
                name="stem_sidecar_transcript_dispatch",
            )
            return

        await self.push_frame(frame, direction)

    def _cancel_pending_reconnect(self) -> None:
        if self._reconnect_task is not None and not self._reconnect_task.done():
            self._reconnect_task.cancel()
        self._reconnect_task = None

    def _schedule_idle_stt_reconnect(self) -> None:
        """Schedule a non-blocking STT reconnect only at idle turn boundaries."""
        if self.stt_service is None:
            return
        self._cancel_pending_reconnect()

        async def _reconnect_when_idle() -> None:
            try:
                # Yield once so any immediate frame processing completes first.
                await asyncio.sleep(0)
                if self._is_user_speaking:
                    return
                reconnect_fn = getattr(self.stt_service, "reconnect", None)
                if callable(reconnect_fn):
                    result = reconnect_fn()
                    if asyncio.iscoroutine(result):
                        await result
            except asyncio.CancelledError:
                return

        self._reconnect_task = asyncio.create_task(
            _reconnect_when_idle(),
            name="sarvam_stt_idle_reconnect",
        )

    async def _emit_rtvi(self, payload: dict[str, Any]) -> None:
        if payload.get("type") == "keyterms_update" and self.stt_service is not None:
            self.stt_service._keyterms = list(payload["keyterms"])
            self._schedule_idle_stt_reconnect()

        await self.push_frame(
            RTVIServerMessageFrame(data=payload),
            FrameDirection.DOWNSTREAM,
        )
