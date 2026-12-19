"""Thin Pipecat FrameProcessor adapter for Person 1's voice pipeline."""

from __future__ import annotations

import asyncio
from enum import Enum
from typing import Any

from stem_brain.controller import StemBrainController
from stem_brain.keyterms import DEFAULT_HYBRID_PACK, normalize_and_cap_keyterms
from stem_brain.prompts import STEM_TUTOR_SYSTEM_PROMPT
from stem_brain.syllabus_guardrail import GuardrailResult, SyllabusGuardrail, get_syllabus_guardrail

try:
    from pipecat.frames.frames import (
        Frame,
        LLMMessagesAppendFrame,
        TTSSpeakFrame,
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

        def __init__(self, text: str, user_id: str = "student", timestamp: str = "", language: str = "en-IN") -> None:
            self.text = text
            self.user_id = user_id
            self.timestamp = timestamp
            self.language = language

    class TTSSpeakFrame(Frame):
        """Minimal TTSSpeakFrame shim for direct TTS refusal without LLM."""

        def __init__(self, text: str) -> None:
            self.text = text

    class LLMMessagesAppendFrame(Frame):
        """Minimal LLMMessagesAppendFrame shim."""

        def __init__(self, messages: list[dict[str, str]], run_llm: bool = True) -> None:
            self.messages = messages
            self.run_llm = run_llm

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


_FALLBACK_SYLLABUS_INSTRUCTION = (
    "\n\nSTEM SYLLABUS GUARDRAIL: Enthusiastically answer all valid questions across Physics, "
    "Chemistry (Physical, Organic, Inorganic), Biology (Botany, Zoology, Cell Bio, Genetics, Physiology, Ecology), "
    "Mathematics, and Computer Science & Engineering, even when phrased casually in Hinglish, Marathi-English, or Tamil-English. "
    "ONLY decline genuinely non-academic/off-topic queries (movies, sports, politics, gossip, entertainment) "
    "and ask concisely for a relevant STEM question."
)


def create_stem_tutor_llm_settings() -> str:
    """Return STEM_TUTOR_SYSTEM_PROMPT + syllabus safety instruction for SarvamLLMService."""
    return STEM_TUTOR_SYSTEM_PROMPT + _FALLBACK_SYLLABUS_INSTRUCTION


class SyllabusGuardrailProcessor(FrameProcessor):
    """Standalone pre-LLM syllabus guardrail processor (< 30 ms).

    Sits directly before the user context aggregator:
      * OUT_OF_CONTEXT -> drops TranscriptionFrame (saves LLM TTFA), emits
        `guardrail_update`, and pushes TTSSpeakFrame directly downstream.
      * IN_CONTEXT / BORDERLINE -> emits `guardrail_update`, attaches grounded
        snippet as a non-running context message (keeping system prompt static),
        and forwards TranscriptionFrame.
    """

    def __init__(
        self,
        guardrail: SyllabusGuardrail | None = None,
        controller: StemBrainController | None = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self.guardrail = guardrail or get_syllabus_guardrail(preload=False)
        self.controller = controller
        self._turn_id = 0

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if not isinstance(frame, TranscriptionFrame):
            await self.push_frame(frame, direction)
            return

        self._turn_id = self.controller.current_turn_id if self.controller else (self._turn_id + 1)
        active_topic = self.controller.keyterm_manager.active_topic if self.controller else None
        lang = str(getattr(frame, "language", None) or "en-IN")

        res = await asyncio.to_thread(self.guardrail.evaluate, frame.text, active_topic, lang)
        await self.push_frame(
            RTVIServerMessageFrame(
                data={
                    "type": "guardrail_update",
                    "turn_id": self._turn_id,
                    "decision": res.decision,
                    "score": res.score,
                    "source": res.source,
                    "latency_ms": res.latency_ms,
                    "query": res.query,
                }
            ),
            FrameDirection.DOWNSTREAM,
        )

        if res.decision == "OUT_OF_CONTEXT":
            if self.controller is not None:
                await self.controller._cancel_active_task()
            await self.push_frame(TTSSpeakFrame(text=res.refusal_text), FrameDirection.DOWNSTREAM)
            return

        if res.decision in ("IN_CONTEXT", "BORDERLINE"):
            note = res.grounded_context() if res.decision == "IN_CONTEXT" else (
                "[Syllabus Check]: Borderline query; answer only if relevant to NCERT/ExamBench STEM academics, otherwise state it is out of context."
            )
            if note:
                await self.push_frame(
                    LLMMessagesAppendFrame(messages=[{"role": "system", "content": note}], run_llm=False),
                    FrameDirection.DOWNSTREAM,
                )

        await self.push_frame(frame, direction)


class StemSidecarProcessor(FrameProcessor):
    """Non-blocking Pipecat FrameProcessor wrapping StemBrainController + SyllabusGuardrail."""

    def __init__(
        self,
        controller: StemBrainController | None = None,
        stt_service: Any = None,
        guardrail: SyllabusGuardrail | None = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self.controller = controller or StemBrainController()
        self.stt_service = stt_service
        self.guardrail = guardrail
        self._is_user_speaking = False
        self._reconnect_task: asyncio.Task[None] | None = None
        self.last_guardrail: GuardrailResult | None = None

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
            guard = self.guardrail
            if guard is not None:
                lang = str(getattr(frame, "language", None) or "en-IN")
                res = await asyncio.to_thread(
                    guard.evaluate,
                    frame.text,
                    self.controller.keyterm_manager.active_topic,
                    lang,
                )
                self.last_guardrail = res
                await self._emit_rtvi(
                    {
                        "type": "guardrail_update",
                        "turn_id": self.controller.current_turn_id,
                        "decision": res.decision,
                        "score": res.score,
                        "source": res.source,
                        "latency_ms": res.latency_ms,
                        "query": res.query,
                    }
                )
                if res.decision == "OUT_OF_CONTEXT":
                    await self.controller._cancel_active_task()
                    await self.push_frame(TTSSpeakFrame(text=res.refusal_text), FrameDirection.DOWNSTREAM)
                    return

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
