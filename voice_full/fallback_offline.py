"""MODE=offline emergency parachute: 100% on-device, no API key.

Silero VAD (already in the user aggregator) + faster-whisper (int8, CPU)
+ rule-based tutor + Piper TTS (fallback: espeak-ng). Emits exactly the same
telemetry schema as cloud mode because the gate / guard / output controller
and observer are shared.

Install: pip install -r requirements-offline.txt  (and `espeak-ng` from your OS
package manager as the last-resort voice).
"""

from __future__ import annotations

import asyncio
import shutil
from typing import AsyncGenerator

from loguru import logger
from pipecat.frames.frames import (
    Frame,
    LLMContextFrame,
    LLMFullResponseEndFrame,
    LLMFullResponseStartFrame,
    LLMTextFrame,
    TTSAudioRawFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.services.tts_service import TTSService

import config
from core.offline_tutor import offline_reply
from core.session import VoiceSession


def _last_user_text(context) -> str:
    try:
        messages = context.get_messages()
    except Exception:
        messages = getattr(context, "messages", [])
    for m in reversed(messages or []):
        if not isinstance(m, dict) or m.get("role") != "user":
            continue
        content = m.get("content")
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            return " ".join(p.get("text", "") for p in content if isinstance(p, dict))
    return ""


class OfflineTutorLLM(FrameProcessor):
    """Replaces the cloud LLM: LLMContextFrame -> canned spoken STEM reply."""

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if isinstance(frame, LLMContextFrame):
            reply = offline_reply(_last_user_text(frame.context))
            await self.push_frame(LLMFullResponseStartFrame())
            await self.push_frame(LLMTextFrame(reply))
            await self.push_frame(LLMFullResponseEndFrame())
            return
        await self.push_frame(frame, direction)


class EspeakTTSService(TTSService):
    """Last-resort local voice via the espeak-ng binary (16 kHz raw PCM)."""

    def __init__(self, voice: str = "hi", **kwargs):
        super().__init__(sample_rate=config.SAMPLE_RATE, **kwargs)
        self._voice = voice
        if not shutil.which("espeak-ng"):
            logger.error("espeak-ng not found; offline TTS will be silent")

    def can_generate_metrics(self) -> bool:
        return True

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Frame | None, None]:
        proc = await asyncio.create_subprocess_exec(
            "espeak-ng", "-v", self._voice, "-s", "165", "--stdout", text,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        wav, _ = await proc.communicate()
        if len(wav) <= 44:
            yield None
            return
        # espeak-ng emits 22050 Hz WAV; TTSService resamples to self.sample_rate.
        pcm = wav[44:]
        chunk = 22050 * 2 // 10  # 100 ms
        for i in range(0, len(pcm), chunk):
            yield TTSAudioRawFrame(audio=pcm[i : i + chunk], sample_rate=22050, num_channels=1, context_id=context_id)


def build_offline_services(session: VoiceSession):
    from pipecat.services.whisper.stt import WhisperSTTService

    stt = WhisperSTTService(
        device="cpu",
        compute_type="int8",
        settings=WhisperSTTService.Settings(
            model=config.OFFLINE_WHISPER_MODEL,  # multilingual tiny / small
            language=None,
            hotwords=" ".join(session.active_keyterms) or None,
        ),
    )
    llm = OfflineTutorLLM()
    try:
        from pipecat.services.piper.tts import PiperTTSService

        voice = config.OFFLINE_PIPER_VOICE or "hi_IN-pratham-medium"
        tts = PiperTTSService(settings=PiperTTSService.Settings(voice=voice))
        logger.info(f"offline TTS: Piper ({voice})")
    except Exception as e:
        logger.warning(f"Piper unavailable ({e}); using espeak-ng")
        tts = EspeakTTSService()
    return stt, llm, tts
