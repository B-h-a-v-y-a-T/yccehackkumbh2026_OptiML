"""Calm Mode (autism accessibility, Phase 1): `set_accessibility_config` wiring.

Covers: flag parsing, Walkie-Talkie ("done") wiring into the gate, Sarvam TTS
`pace` (0.88 calm / 1.0 standard) and the live LLM system prompt refresh with
the Literal & Direct block, language-lock safety, persona coexistence, and the
legacy `set_terminator_mode` toggle.
"""

from __future__ import annotations

import re

import pytest

pytest.importorskip("pipecat")

from pipecat.frames.frames import LLMUpdateSettingsFrame, TTSUpdateSettingsFrame  # noqa: E402
from pipecat.processors.aggregators.llm_context import LLMContext  # noqa: E402
from pipecat.services.sarvam.llm import SarvamLLMService  # noqa: E402
from pipecat.services.sarvam.tts import SarvamTTSService  # noqa: E402

import config  # noqa: E402
from core import accessibility as a11y  # noqa: E402
from core.accessibility import AccessibilityConfig, build_system_prompt  # noqa: E402
from core.terminator_mode import TERMINATOR_KEYTERMS  # noqa: E402
from hooks import stem_sidecar  # noqa: E402
from stem_brain.prompts import LITERAL_DIRECT_PROMPT, PERSONALITY_PROMPTS  # noqa: E402
from turn_controller import ContextShaper, TerminatorCancelSignalFrame  # noqa: E402
from wake_word_gate import PrivacyWakeWordGate  # noqa: E402

ALL_ON = {"terminator_enabled": True, "sensory_calm_mode": True, "literal_direct_mode": True,
          "one_step_captions": True, "roadmap_enabled": True}
ALL_OFF = {k: False for k in ALL_ON}

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
# Common Romanised Hindi / Marathi words that would drift an en-IN reply.
_HINGLISH_TOKENS = {
    "haan", "nahi", "nahin", "accha", "acha", "achha", "yaar", "bhai", "kya", "kyun", "hai",
    "hain", "aap", "tum", "samjha", "samajh", "theek", "thik", "ruko", "matlab", "bas", "aur",
    "mein", "ko", "ka", "ki", "ke", "zhala", "kasa", "kay", "ahe",
}


def _hinglish_hits(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z]+", text.lower()) if w in _HINGLISH_TOKENS}


def _make_gate(session, *, cloud: bool = True):
    gate = PrivacyWakeWordGate(session, None)
    pushed: list = []

    async def capture(frame, direction=None):
        pushed.append(frame)

    gate.push_frame = capture  # type: ignore[method-assign]
    kt_calls: list[bool] = []

    async def on_set_terminator_mode(enabled: bool):
        kt_calls.append(enabled)

    gate.on_set_terminator_mode = on_set_terminator_mode
    if cloud:
        gate.tts_settings_cls = SarvamTTSService.Settings
        gate.llm_settings_cls = SarvamLLMService.Settings
        gate.base_system_prompt = stem_sidecar.get_system_prompt()
    return gate, pushed, kt_calls


def _of(pushed, cls):
    return [f for f in pushed if isinstance(f, cls)]


def _make_tts_settings():
    return SarvamTTSService.Settings(
        model="bulbul:v4-flash", voice="shubh_en_narration_gentle", language="en-IN", pace=1.0
    )


def _make_llm_settings():
    return SarvamLLMService.Settings(
        model=config.LLM_MODEL,
        temperature=config.LLM_TEMPERATURE,
        system_instruction=stem_sidecar.get_system_prompt(),
    )


# ---------------------------------------------------------------- config object
def test_config_defaults_and_partial_payload_keeps_previous():
    cfg = AccessibilityConfig()
    assert cfg.to_dict() == ALL_OFF
    assert cfg.tts_pace == 1.0

    on = AccessibilityConfig.from_payload({**ALL_ON, "action": "set_accessibility_config", "future_flag": True})
    assert on.to_dict() == ALL_ON  # unknown keys ignored
    assert on.tts_pace == a11y.CALM_TTS_PACE == 0.88

    partial = AccessibilityConfig.from_payload({"sensory_calm_mode": "false"}, previous=on)
    assert partial.to_dict() == {**ALL_ON, "sensory_calm_mode": False}
    assert partial.tts_pace == 1.0
    assert AccessibilityConfig.from_payload(None, previous=on) == on


def test_pace_within_bulbul_v4_flash_range():
    lo, hi = (0.5, 2.0)
    assert lo <= a11y.CALM_TTS_PACE < a11y.STANDARD_TTS_PACE <= hi


def test_build_system_prompt_is_idempotent():
    base = stem_sidecar.get_system_prompt()
    on = AccessibilityConfig(literal_direct_mode=True)
    once = build_system_prompt(base, on)
    assert once.count("LITERAL AND DIRECT COMMUNICATION MODE") == 1
    assert build_system_prompt(base, AccessibilityConfig()) == base.rstrip()
    # Re-toggling never stacks a second block (always rebuilt from the clean base).
    assert build_system_prompt(base, on) == once


# ---------------------------------------------------------------- gate wiring
async def test_set_accessibility_config_updates_terminator_tts_and_llm(session, sink):
    gate, pushed, kt_calls = _make_gate(session)
    assert session.terminator_mode is False

    await gate.handle_client_action("set_accessibility_config", {"action": "set_accessibility_config", **ALL_ON})

    # Walkie-Talkie: same path as the legacy toggle (keyterm boost called once).
    assert session.terminator_mode is True
    assert kt_calls == [True]
    assert session.accessibility.to_dict() == ALL_ON

    tts_frames = _of(pushed, TTSUpdateSettingsFrame)
    assert len(tts_frames) == 1 and tts_frames[0].delta.pace == 0.88
    llm_frames = _of(pushed, LLMUpdateSettingsFrame)
    assert len(llm_frames) == 1
    assert LITERAL_DIRECT_PROMPT in llm_frames[0].delta.system_instruction

    ev = sink.of("accessibility_config_update")[-1]
    assert {k: ev[k] for k in ALL_ON} == ALL_ON and ev["tts_pace"] == 0.88

    # Master OFF: everything reverts, draft cancelled, block removed, pace 1.0.
    pushed.clear()
    await gate.handle_client_action("set_accessibility_config", ALL_OFF)
    assert session.terminator_mode is False
    assert kt_calls == [True, False]
    assert _of(pushed, TerminatorCancelSignalFrame)
    assert _of(pushed, TTSUpdateSettingsFrame)[0].delta.pace == 1.0
    assert LITERAL_DIRECT_PROMPT not in _of(pushed, LLMUpdateSettingsFrame)[0].delta.system_instruction
    assert sink.of("accessibility_config_update")[-1]["tts_pace"] == 1.0


async def test_resend_same_terminator_state_keeps_open_draft(session):
    gate, pushed, kt_calls = _make_gate(session)
    await gate.handle_client_action("set_accessibility_config", ALL_ON)
    session.terminator_draft.append("photosynthesis needs")
    pushed.clear()
    # Only sensory flag changes: the open Walkie-Talkie draft must survive.
    await gate.handle_client_action("set_accessibility_config", {**ALL_ON, "sensory_calm_mode": False})
    assert session.terminator_draft.text == "photosynthesis needs"
    assert kt_calls == [True]
    assert not _of(pushed, TerminatorCancelSignalFrame)


async def test_offline_mode_skips_service_frames_but_applies_flags(session, sink):
    gate, pushed, _ = _make_gate(session, cloud=False)
    await gate.handle_client_action("set_accessibility_config", ALL_ON)
    assert session.terminator_mode is True
    assert not _of(pushed, TTSUpdateSettingsFrame) and not _of(pushed, LLMUpdateSettingsFrame)
    assert sink.of("accessibility_config_update")


async def test_frames_apply_to_real_sarvam_settings(session):
    """The pushed deltas change only pace / system prompt: voice, model, language untouched."""
    gate, pushed, _ = _make_gate(session)
    tts_settings, llm_settings = _make_tts_settings(), _make_llm_settings()
    base = llm_settings.system_instruction

    await gate.handle_client_action("set_accessibility_config", ALL_ON)
    tts_settings.apply_update(_of(pushed, TTSUpdateSettingsFrame)[-1].delta)
    llm_settings.apply_update(_of(pushed, LLMUpdateSettingsFrame)[-1].delta)
    assert tts_settings.pace == 0.88
    assert tts_settings.voice == "shubh_en_narration_gentle"  # v4 speaker ID kept
    assert tts_settings.model == "bulbul:v4-flash" and tts_settings.language == "en-IN"
    assert llm_settings.system_instruction.startswith(base.rstrip())
    assert llm_settings.system_instruction.count(LITERAL_DIRECT_PROMPT) == 1
    assert llm_settings.temperature == config.LLM_TEMPERATURE

    await gate.handle_client_action("set_accessibility_config", ALL_OFF)
    tts_settings.apply_update(_of(pushed, TTSUpdateSettingsFrame)[-1].delta)
    llm_settings.apply_update(_of(pushed, LLMUpdateSettingsFrame)[-1].delta)
    assert tts_settings.pace == 1.0
    assert llm_settings.system_instruction == base.rstrip()


async def test_live_llm_context_system_message_refreshes(session):
    """The system prompt the LLM sends as messages[0] follows the toggle live."""
    gate, pushed, _ = _make_gate(session)
    llm_settings = _make_llm_settings()
    context = LLMContext()
    context.set_messages([{"role": "user", "content": "What is Ohm's law?"}])

    def live_messages():
        return [{"role": "system", "content": llm_settings.system_instruction}, *context.get_messages()]

    assert LITERAL_DIRECT_PROMPT not in live_messages()[0]["content"]
    await gate.handle_client_action("set_accessibility_config", {**ALL_OFF, "literal_direct_mode": True})
    llm_settings.apply_update(_of(pushed, LLMUpdateSettingsFrame)[-1].delta)
    assert LITERAL_DIRECT_PROMPT in live_messages()[0]["content"]
    await gate.handle_client_action("set_accessibility_config", ALL_OFF)
    llm_settings.apply_update(_of(pushed, LLMUpdateSettingsFrame)[-1].delta)
    assert LITERAL_DIRECT_PROMPT not in live_messages()[0]["content"]


async def test_tts_service_applies_pace_delta(monkeypatch):
    """SarvamWarmTTSService stores the new pace even with no socket open yet."""
    from sarvam_tts_warm import SarvamWarmTTSService

    tts = SarvamWarmTTSService(api_key="test-key", sample_rate=16000, settings=_make_tts_settings())
    monkeypatch.setattr(tts, "_warm_spare_soon", lambda: None)
    await tts._update_settings(SarvamTTSService.Settings(pace=0.88))
    assert tts._settings.pace == 0.88
    assert tts._settings.voice == "shubh_en_narration_gentle"
    await tts._update_settings(SarvamTTSService.Settings(pace=1.0))
    assert tts._settings.pace == 1.0


# ---------------------------------------------------------------- language-lock safety
def test_literal_block_is_clean_english():
    assert LITERAL_DIRECT_PROMPT.isascii()
    assert not _DEVANAGARI_RE.search(LITERAL_DIRECT_PROMPT)
    assert _hinglish_hits(LITERAL_DIRECT_PROMPT) == set()
    # It defers to the per-turn reply-language lock instead of overriding it.
    assert "[Reply language]" in LITERAL_DIRECT_PROMPT
    for rule in ("idioms", "sarcasm", "figures of speech", "teasing", "Does that make sense?",
                 "Here is a concrete real-world example:", "Should I explain the next step, or repeat this part?"):
        assert rule in LITERAL_DIRECT_PROMPT


def test_en_in_turn_with_literal_mode_has_no_hindi_leakage(session):
    base = stem_sidecar.get_system_prompt()
    system = build_system_prompt(base, AccessibilityConfig(literal_direct_mode=True))
    added = system[len(base.rstrip()):]
    assert not _DEVANAGARI_RE.search(added) and _hinglish_hits(added) == set()

    shaper = ContextShaper(session, max_messages=8, brain=None)
    context = LLMContext()
    context.set_messages([{"role": "user", "content": "What is Ohm's law?"}])
    shaper.shape(context)
    user = context.get_messages()[-1]["content"]
    assert "[Reply language: English. Answer only in English.]" in user
    assert not _DEVANAGARI_RE.search(user)


TEACHING_MODES = [(p, False) for p in PERSONALITY_PROMPTS] + [("intuition", True)]


@pytest.mark.parametrize("personality,socratic", TEACHING_MODES)
def test_literal_mode_coexists_with_all_teaching_modes(session, personality, socratic):
    assert len(TEACHING_MODES) == 6  # 5 personalities + Socratic
    brain = stem_sidecar.StemBrainBridge(session)
    brain.controller.personality, brain.controller.socratic = personality, socratic
    hints = brain.turn_hints("Explain Ohm's law")
    system = build_system_prompt(stem_sidecar.get_system_prompt(), AccessibilityConfig(literal_direct_mode=True))

    assert system.count(LITERAL_DIRECT_PROMPT) == 1
    if personality != "intuition":
        assert PERSONALITY_PROMPTS[personality] in hints
    if socratic:
        assert "SOCRATIC MODE ON" in hints
    # The tutor hints stay untouched by Calm Mode (no extra tags, no block duplication).
    assert "LITERAL AND DIRECT" not in hints


# ---------------------------------------------------------------- backward compatibility
@pytest.mark.parametrize("action", ["set_terminator_mode", "set_turn_mode"])
async def test_legacy_terminator_toggle_still_works(session, sink, action):
    gate, pushed, kt_calls = _make_gate(session)
    await gate.handle_client_action(action, {"enabled": True})
    assert session.terminator_mode is True
    assert session.accessibility.terminator_enabled is True  # flags stay in step
    assert kt_calls == [True]
    # The legacy toggle never touches pace or the system prompt.
    assert not _of(pushed, TTSUpdateSettingsFrame) and not _of(pushed, LLMUpdateSettingsFrame)
    assert any(e.get("wake_event") == "TERMINATOR_MODE_ON" for e in sink.of("telemetry"))

    await gate.handle_client_action(action, {"enabled": False})
    assert session.terminator_mode is False
    assert session.accessibility.terminator_enabled is False
    assert _of(pushed, TerminatorCancelSignalFrame)


def test_terminator_keyterms_untouched():
    assert TERMINATOR_KEYTERMS == ("done", "I'm done", "all done", "डन", "हो गया", "झालं")
