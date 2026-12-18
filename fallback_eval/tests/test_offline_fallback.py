"""Tests for fallback_eval.offline_fallback."""

from __future__ import annotations

import sys
import threading
import time
import types
from pathlib import Path

import pytest

from fallback_eval.offline_fallback import (
    OfflineModeSwitch,
    OfflineTutorPipeline,
    create_offline_stack,
    rescue_stem_terms,
    run_with_cloud_fallback,
)
from fallback_eval.telemetry_logger import read_turns


def test_mode_switch_and_auto_cloud_failover(tmp_path: Path) -> None:
    switch = OfflineModeSwitch(initial_offline=False)
    assert switch.mode == "cloud"
    assert switch.toggle() == "offline"
    assert switch.set_offline(False) == "cloud"

    pipeline = OfflineTutorPipeline(telemetry_path=tmp_path / "failover.jsonl")

    def failing_cloud() -> None:
        raise TimeoutError("Sarvam API timed out")

    mode_used, result = run_with_cloud_fallback(
        failing_cloud,
        pipeline,
        switch=switch,
        hint_transcript="deck extra algorithm mein negative edge weights kyun nahi chalte",
        topic="algorithms",
    )
    assert mode_used == "offline"
    assert switch.is_offline is True
    assert "Dijkstra" in result.transcript
    assert result.ttfa_ms < 900.0
    assert result.audio_bytes_total > 0
    assert result.ui_card["card_type"] in {"formula_card", "code_highlight", "mini_plot"}

    logged = read_turns(tmp_path / "failover.jsonl")
    assert len(logged) == 1
    assert logged[0]["mode"] == "offline"


def test_barge_in_cutoff_under_300ms_and_zero_bleed(tmp_path: Path) -> None:
    pipeline = OfflineTutorPipeline(telemetry_path=tmp_path / "barge.jsonl")
    chunks_after_barge: list[bytes] = []
    barge_triggered = False

    for idx, chunk in enumerate(pipeline.synthesize_pcm16_chunks("Kirchhoff circuit explanation"), start=1):
        chunks_after_barge.append(chunk)
        if idx == 3:
            cutoff_ms = pipeline.trigger_barge_in()
            barge_triggered = True
            assert cutoff_ms < 300.0

    assert barge_triggered is True
    assert len(chunks_after_barge) == 3

    # Also test full turn with concurrent thread barge-in interruption.
    result_holder: dict[str, object] = {}

    def run_slow_turn() -> None:
        result_holder["res"] = pipeline.run_turn(
            hint_transcript="Thevenin theorem explain karo",
            topic="circuits",
            chunk_delay_s=0.015,
        )

    t = threading.Thread(target=run_slow_turn)
    t.start()
    time.sleep(0.05)
    cutoff = pipeline.trigger_barge_in()
    t.join(timeout=2.0)
    assert not t.is_alive()
    assert cutoff < 300.0


def test_rescue_stem_terms_normalizes_phonetics() -> None:
    noisy = "i can value aur kirk off ke saath the evening theorem"
    cleaned = rescue_stem_terms(noisy)
    assert "eigenvalue" in cleaned
    assert "Kirchhoff" in cleaned
    assert "Thevenin" in cleaned


def test_create_offline_stack_lazy_import_and_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    # 1) Without pipecat installed, create_offline_stack raises a clear ImportError.
    for mod in list(sys.modules):
        if mod == "pipecat" or mod.startswith("pipecat."):
            monkeypatch.delitem(sys.modules, mod, raising=False)

    with pytest.raises(ImportError, match="requirements-offline.txt"):
        create_offline_stack(keyterms=["Dijkstra", "Kirchhoff"])

    # 2) With pipecat services available, verify exact Settings & parameters.
    recorded: dict[str, object] = {}

    class _FakeBase:
        def __init__(self, **kwargs: object) -> None:
            recorded[self.__class__.__name__] = kwargs

    class WhisperSTTService(_FakeBase):
        class Settings:
            def __init__(self, **kwargs: object) -> None:
                self.kwargs = kwargs

    class OLLamaLLMService(_FakeBase):
        class Settings:
            def __init__(self, **kwargs: object) -> None:
                self.kwargs = kwargs

    class PiperTTSService(_FakeBase):
        class Settings:
            def __init__(self, **kwargs: object) -> None:
                self.kwargs = kwargs

    pipecat_pkg = types.ModuleType("pipecat")
    services_pkg = types.ModuleType("pipecat.services")
    whisper_pkg = types.ModuleType("pipecat.services.whisper")
    whisper_stt = types.ModuleType("pipecat.services.whisper.stt")
    whisper_stt.WhisperSTTService = WhisperSTTService  # type: ignore[attr-defined]
    ollama_pkg = types.ModuleType("pipecat.services.ollama")
    ollama_llm = types.ModuleType("pipecat.services.ollama.llm")
    ollama_llm.OLLamaLLMService = OLLamaLLMService  # type: ignore[attr-defined]
    piper_pkg = types.ModuleType("pipecat.services.piper")
    piper_tts = types.ModuleType("pipecat.services.piper.tts")
    piper_tts.PiperTTSService = PiperTTSService  # type: ignore[attr-defined]

    for name, mod in (
        ("pipecat", pipecat_pkg),
        ("pipecat.services", services_pkg),
        ("pipecat.services.whisper", whisper_pkg),
        ("pipecat.services.whisper.stt", whisper_stt),
        ("pipecat.services.ollama", ollama_pkg),
        ("pipecat.services.ollama.llm", ollama_llm),
        ("pipecat.services.piper", piper_pkg),
        ("pipecat.services.piper.tts", piper_tts),
    ):
        monkeypatch.setitem(sys.modules, name, mod)

    stack = create_offline_stack(
        keyterms=["Dijkstra", "Kirchhoff"],
        system_prompt="Be brief.",
    )
    assert set(stack.keys()) == {"stt", "llm", "tts"}
    stt_kwargs = recorded["WhisperSTTService"]
    assert stt_kwargs["device"] == "cpu"  # type: ignore[index]
    assert stt_kwargs["compute_type"] == "int8"  # type: ignore[index]
    assert stt_kwargs["trailing_silence_secs"] == 0.3  # type: ignore[index]
    assert stt_kwargs["settings"].kwargs["hotwords"] == "Dijkstra Kirchhoff"  # type: ignore[index]

    llm_kwargs = recorded["OLLamaLLMService"]
    assert llm_kwargs["settings"].kwargs["system_instruction"] == "Be brief."  # type: ignore[index]
    tts_kwargs = recorded["PiperTTSService"]
    assert tts_kwargs["download_dir"] == Path("fallback_eval/.cache/piper")  # type: ignore[index]
