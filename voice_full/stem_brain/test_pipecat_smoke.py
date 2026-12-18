"""Async smoke test for StemSidecarProcessor using Pipecat (or shim) frames."""

from __future__ import annotations

import asyncio
import time
from typing import Any

from stem_brain.controller import StemBrainController
from stem_brain.keyterms import MAX_KEYTERMS, MAX_TERM_LENGTH
from stem_brain.pipecat_adapter import (
    PIPECAT_AVAILABLE,
    Frame,
    FrameDirection,
    FrameProcessor,
    RTVIServerMessageFrame,
    StemSidecarProcessor,
    TranscriptionFrame,
    UserStartedSpeakingFrame,
    create_stem_tutor_llm_settings,
    get_initial_keyterms,
)
from stem_brain.visual_sidecar import VisualSidecar, validate_card

import pytest

# [integration] These two tests call process_frame() directly on an unstarted
# processor. That works with the standalone shim, but real Pipecat (1.19 here)
# only delivers frames inside a started pipeline, so nothing reaches the
# collector. The integrated app does not use StemSidecarProcessor (see
# hooks/stem_sidecar.py); the same guarantees are tested for real in
# tests/test_stem_brain_integration.py.
pytestmark = pytest.mark.skipif(
    PIPECAT_AVAILABLE, reason="shim-only test; real-Pipecat coverage in tests/test_stem_brain_integration.py"
)


class _DownstreamCollector(FrameProcessor):
    """Lightweight mock downstream processor collecting pushed frames."""

    def __init__(self) -> None:
        super().__init__()
        self.frames: list[tuple[float, Frame]] = []

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        self.frames.append((time.perf_counter(), frame))


class _DelayedSidecar(VisualSidecar):
    """Simulates a slow sidecar to verify non-blocking TranscriptionFrame forwarding."""

    def __init__(self, delay_s: float = 0.20) -> None:
        super().__init__()
        self.delay_s = delay_s

    async def generate_card(
        self,
        transcript: str,
        topic: str = "general_stem",
    ) -> dict[str, Any]:
        await asyncio.sleep(self.delay_s)
        return await super().generate_card(transcript, topic=topic)


class _DummySTTService:
    def __init__(self, keyterms: list[str]) -> None:
        self._keyterms = list(keyterms)
        self.reconnect_calls = 0

    async def reconnect(self) -> None:
        self.reconnect_calls += 1


async def test_nonblocking_forwarding_and_rtvi_emission() -> None:
    """Verify <5 ms TranscriptionFrame forwarding and matching RTVI turn_id frames."""
    init_terms = get_initial_keyterms()
    assert 1 <= len(init_terms) <= MAX_KEYTERMS
    assert all(len(t) <= MAX_TERM_LENGTH for t in init_terms)
    assert "Markdown" in create_stem_tutor_llm_settings()

    stt = _DummySTTService(init_terms)
    controller = StemBrainController(visual_sidecar=_DelayedSidecar(delay_s=0.12))
    sidecar_proc = StemSidecarProcessor(controller=controller, stt_service=stt)
    collector = _DownstreamCollector()
    sidecar_proc.link(collector)

    await sidecar_proc.process_frame(UserStartedSpeakingFrame(), FrameDirection.DOWNSTREAM)

    t0 = time.perf_counter()
    await sidecar_proc.process_frame(
        TranscriptionFrame("Bhai Dijkstra mein priority queue kyun lagta hai?", user_id="student", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert elapsed_ms < 5.0, f"TranscriptionFrame forwarding took {elapsed_ms:.2f} ms (>= 5 ms)"

    # TranscriptionFrame must already be in collector before the 120 ms sidecar finishes.
    tx_frames = [f for _, f in collector.frames if isinstance(f, TranscriptionFrame)]
    assert len(tx_frames) == 1

    # Wait for background sidecar + idle STT reconnect.
    await asyncio.sleep(0.20)

    rtvi_frames = [f for _, f in collector.frames if isinstance(f, RTVIServerMessageFrame)]
    types = [f.data["type"] for f in rtvi_frames]
    assert "keyterms_update" in types
    assert "ui_morph" in types

    for frame in rtvi_frames:
        assert frame.data["turn_id"] == 1
        if frame.data["type"] == "ui_morph":
            validate_card(frame.data["card"])

    assert "Dijkstra" in stt._keyterms
    assert stt.reconnect_calls == 1


async def test_barge_in_suppresses_stale_rtvi() -> None:
    """Verify second UserStartedSpeakingFrame suppresses stale turn_id=1 RTVI frames."""
    controller = StemBrainController(visual_sidecar=_DelayedSidecar(delay_s=0.25))
    sidecar_proc = StemSidecarProcessor(controller=controller)
    collector = _DownstreamCollector()
    sidecar_proc.link(collector)

    await sidecar_proc.process_frame(UserStartedSpeakingFrame(), FrameDirection.DOWNSTREAM)
    await sidecar_proc.process_frame(
        TranscriptionFrame("Kirchhoff's voltage law samjhao", user_id="student", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )

    # Interrupt mid-flight after 40 ms.
    await asyncio.sleep(0.04)
    await sidecar_proc.process_frame(UserStartedSpeakingFrame(), FrameDirection.DOWNSTREAM)

    # Wait past the 250 ms sidecar delay.
    await asyncio.sleep(0.30)

    stale_ui = [
        f
        for _, f in collector.frames
        if isinstance(f, RTVIServerMessageFrame)
        and f.data.get("type") == "ui_morph"
        and f.data.get("turn_id") == 1
    ]
    assert stale_ui == [], f"Found stale ui_morph after barge-in: {stale_ui}"


async def run_all() -> None:
    await test_nonblocking_forwarding_and_rtvi_emission()
    await test_barge_in_suppresses_stale_rtvi()
    mode = "pipecat-ai" if PIPECAT_AVAILABLE else "standalone-shim"
    print(f"ALL PART 3 SMOKE TESTS PASSED ({mode})")


if __name__ == "__main__":
    asyncio.run(run_all())
