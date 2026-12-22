"""Phase 2 autism accessibility: "Take a break Edi", one-step captions, Next Step.

* Break works with Calm Mode OFF and with Walkie-Talkie ("done") ON, without "done".
* It interrupts the tutor, clears a half-spoken draft, blocks room speech, and
  keeps LLM history, whiteboard card and teaching mode; resumes by voice or UI.
* one_step_captions adds the 1-2 sentence rule to the live system prompt (clean English).
* CaptionTap streams per-turn captions, finalizes, and halts on InterruptionFrame.
* next_step_request reaches the real LLMUserAggregator immediately in "done" mode.
"""

from __future__ import annotations

import re

import pytest

pytest.importorskip("pipecat")

from pipecat.frames.frames import (  # noqa: E402
    BotStoppedSpeakingFrame,
    InterimTranscriptionFrame,
    InterruptionFrame,
    LLMContextFrame,
    LLMMessagesAppendFrame,
    LLMUpdateSettingsFrame,
    TranscriptionFrame,
    TTSTextFrame,
)
from pipecat.processors.aggregators.llm_context import LLMContext  # noqa: E402
from pipecat.processors.aggregators.llm_response_universal import (  # noqa: E402
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from pipecat.processors.frame_processor import FrameDirection  # noqa: E402
from pipecat.services.sarvam.llm import SarvamLLMService  # noqa: E402
from pipecat.services.sarvam.tts import SarvamTTSService  # noqa: E402

from core import events  # noqa: E402
from core.accessibility import NEXT_STEP_TEXT, AccessibilityConfig, build_system_prompt  # noqa: E402
from core.break_mode import match_break_phrase, match_resume_phrase  # noqa: E402
from core.session import VoiceSession  # noqa: E402
from hooks import stem_sidecar  # noqa: E402
from stem_brain.prompts import LITERAL_DIRECT_PROMPT, ONE_STEP_PROMPT  # noqa: E402
from turn_controller import CaptionTap, ContextShaper, TranscriptGuard  # noqa: E402
from wake_word_gate import PrivacyWakeWordGate  # noqa: E402

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_HINGLISH = {"haan", "nahi", "accha", "acha", "yaar", "bhai", "kya", "hai", "aap", "samjha", "theek", "ruko", "aur", "mein"}


def _final(text: str) -> TranscriptionFrame:
    return TranscriptionFrame(text=text, user_id="", timestamp="")


def _rig(session: VoiceSession, *, brain=None):
    """Gate + guard wired like bot.py, with pushes and interruptions captured."""
    gate = PrivacyWakeWordGate(session, None)
    gate_pushed: list = []
    interruptions: list[str] = []

    async def gate_push(frame, direction=FrameDirection.DOWNSTREAM):
        gate_pushed.append(frame)
        # The gate's control frames travel downstream into the guard, as in the pipeline.
        if direction == FrameDirection.DOWNSTREAM:
            await guard.process_frame(frame, direction)

    async def gate_interrupt():
        interruptions.append("gate")

    gate.push_frame = gate_push  # type: ignore[method-assign]
    gate.broadcast_interruption = gate_interrupt  # type: ignore[method-assign]

    async def noop_sleep(_):
        pass

    async def noop_kt(terms):
        return terms

    guard = TranscriptGuard(
        session,
        go_to_sleep=noop_sleep,
        update_keyterms=noop_kt,
        brain=brain or stem_sidecar.StemBrainBridge(session),
        enter_break=gate.enter_break,
        exit_break=gate.exit_break,
    )
    guard_pushed: list = []

    async def guard_push(frame, direction=FrameDirection.DOWNSTREAM):
        guard_pushed.append(frame)

    async def guard_interrupt():
        interruptions.append("guard")

    guard.push_frame = guard_push  # type: ignore[method-assign]
    guard.broadcast_interruption = guard_interrupt  # type: ignore[method-assign]
    return gate, guard, gate_pushed, guard_pushed, interruptions


def _break_events(sink):
    return [e["on_break"] for e in sink.of("session_break_state")]


# ---------------------------------------------------------------- phrase matching
@pytest.mark.parametrize(
    "text",
    ["Take a break, Edi.", "take a break eddie", "Edi, take a break!", "Okay pause Edi", "Edi pause.",
     "Break chahiye Edi", "Edi break chahiye", "थाम्ब एडी", "ब्रेक घे एडी", "ब्रेक चाहिए एडी।", "रुको एडी",
     "ＴＡＫＥ Ａ ＢＲＥＡＫ ＥＤＩ"],
)
def test_break_phrases_match(text):
    assert match_break_phrase(text) is not None


@pytest.mark.parametrize(
    "text",
    ["What is a break in a circuit?", "Can a plant take a break edi from photosynthesis at night",
     "pause the video", "take a break", "Ohm's law samjhao"],
)
def test_non_break_utterances_ignored(text):
    assert match_break_phrase(text) is None


@pytest.mark.parametrize(
    "text", ["Hey Edi.", "Edi.", "Resume Edi", "Edi resume", "I'm back, Edi!", "im back edi",
             "Chalo shuru karte hain Edi", "चला सुरू करूया एडी"],
)
def test_resume_phrases_match(text):
    assert match_resume_phrase(text) is not None


def test_resume_ignores_room_speech():
    assert match_resume_phrase("so what is ohm's law") is None
    assert match_resume_phrase("hello") is None


# ---------------------------------------------------------------- break: always on, works in "done" mode
async def test_break_in_done_mode_with_calm_off_interrupts_and_clears_draft(session, sink):
    session.terminator_mode = True  # Walkie-Talkie ON, Calm Mode master OFF (accessibility defaults)
    assert session.accessibility.sensory_calm_mode is False
    gate, guard, gate_pushed, guard_pushed, interruptions = _rig(session)
    session.session_state = events.ACTIVE_SESSION
    session._bot_speaking = True  # tutor mid-answer

    await guard.process_frame(_final("mujhe resonance samjhao"), FrameDirection.DOWNSTREAM)
    assert session.terminator_draft.has_content()

    # No "done" needed: the break phrase is acted on at once.
    await guard.process_frame(_final("Take a break, Edi."), FrameDirection.DOWNSTREAM)
    assert session.on_break is True
    assert "gate" in interruptions  # tutor TTS cut off
    assert not session.terminator_draft.is_open and session.terminator_draft.text == ""
    assert session.allow_tts_audio() is False  # no tutor audio while on break
    assert _break_events(sink) == [True]
    assert not any(isinstance(f, LLMMessagesAppendFrame) for f in guard_pushed)


async def test_break_in_standard_mode_and_ui_trigger(session, sink):
    gate, guard, *_ = _rig(session)
    session.session_state = events.ACTIVE_SESSION
    await guard.process_frame(_final("रुको एडी"), FrameDirection.DOWNSTREAM)
    assert session.on_break and _break_events(sink) == [True]
    await gate.handle_client_action("resume_from_break", {})
    await gate.handle_client_action("trigger_break", {})
    assert session.on_break and _break_events(sink) == [True, False, True]


async def test_room_speech_blocked_during_break(session, sink):
    session.terminator_mode = True
    gate, guard, _, guard_pushed, _ = _rig(session)
    session.session_state = events.ACTIVE_SESSION
    await gate.enter_break(triggered_by="ui")
    guard_pushed.clear()

    await guard.process_frame(InterimTranscriptionFrame(text="so what is", user_id="", timestamp=""), FrameDirection.DOWNSTREAM)
    await guard.process_frame(_final("so what is ohm's law"), FrameDirection.DOWNSTREAM)
    await guard.process_frame(_final("Done."), FrameDirection.DOWNSTREAM)
    assert session.on_break is True
    assert guard_pushed == []
    assert not session.terminator_draft.is_open
    assert session.partial_transcript == ""


async def test_break_preserves_context_whiteboard_and_mode(session, sink):
    brain = stem_sidecar.StemBrainBridge(session)
    brain.controller.personality, brain.controller.socratic = "analogy", True
    card = {"title": "Ohm's law", "card_type": "formula_card"}
    brain.controller.visual_sidecar.current_card = card
    context = LLMContext()
    history = [{"role": "user", "content": "What is Ohm's law?"}, {"role": "assistant", "content": "V equals I R."}]
    context.set_messages(list(history))
    gate, guard, *_ = _rig(session, brain=brain)
    session.session_state = events.ACTIVE_SESSION
    turn_before = session.turn_id

    await guard.process_frame(_final("take a break edi"), FrameDirection.DOWNSTREAM)
    await guard.process_frame(_final("Hey Edi"), FrameDirection.DOWNSTREAM)

    assert session.on_break is False
    assert context.get_messages() == history
    assert brain.controller.visual_sidecar.current_card is card
    assert (brain.controller.personality, brain.controller.socratic) == ("analogy", True)
    assert session.turn_id == turn_before  # no turn was opened by the break or the resume
    assert session.session_state == events.ACTIVE_SESSION


async def test_resume_by_voice_and_by_ui_from_standby(session, sink):
    gate, guard, *_ = _rig(session)
    session.session_state = events.ACTIVE_SESSION
    await gate.enter_break(triggered_by="ui")
    await guard.process_frame(_final("I'm back, Edi!"), FrameDirection.DOWNSTREAM)
    assert session.on_break is False and _break_events(sink) == [True, False]

    # A long break idled into privacy standby: the Resume button wakes the session.
    await gate.enter_break(triggered_by="ui")
    gate.engine.sleep(reason="idle_timeout")
    assert session.session_state == events.PRIVACY_STANDBY
    await gate.handle_client_action("resume_from_break", {})
    assert session.on_break is False
    assert session.session_state == events.ACTIVE_SESSION
    assert _break_events(sink)[-1] is False


async def test_local_wake_word_resumes_break(session, sink):
    gate, *_ = _rig(session)
    session.on_break = True
    await gate._on_wake("EDI")
    assert session.on_break is False and _break_events(sink) == [False]


# ---------------------------------------------------------------- one-step prompt
def test_one_step_prompt_is_clean_english():
    assert ONE_STEP_PROMPT.isascii()
    assert not _DEVANAGARI_RE.search(ONE_STEP_PROMPT)
    assert {w for w in re.findall(r"[a-z]+", ONE_STEP_PROMPT.lower()) if w in _HINGLISH} == set()
    assert "ONLY ONE small step" in ONE_STEP_PROMPT and "at most 2 short spoken sentences" in ONE_STEP_PROMPT
    assert "[Reply language]" in ONE_STEP_PROMPT


async def test_one_step_toggle_refreshes_live_system_prompt(session):
    gate, *_ = _rig(session)
    gate.tts_settings_cls = SarvamTTSService.Settings
    gate.llm_settings_cls = SarvamLLMService.Settings
    gate.base_system_prompt = stem_sidecar.get_system_prompt()
    pushed: list = []

    async def capture(frame, direction=None):
        pushed.append(frame)

    gate.push_frame = capture  # type: ignore[method-assign]
    settings = SarvamLLMService.Settings(system_instruction=stem_sidecar.get_system_prompt())

    def live_system():
        return [{"role": "system", "content": settings.system_instruction}][0]["content"]

    await gate.handle_client_action("set_accessibility_config", {"one_step_captions": True})
    settings.apply_update([f for f in pushed if isinstance(f, LLMUpdateSettingsFrame)][-1].delta)
    assert live_system().count(ONE_STEP_PROMPT) == 1
    assert session.accessibility.one_step_captions is True

    await gate.handle_client_action("set_accessibility_config", {"literal_direct_mode": True})
    settings.apply_update([f for f in pushed if isinstance(f, LLMUpdateSettingsFrame)][-1].delta)
    assert ONE_STEP_PROMPT in live_system() and LITERAL_DIRECT_PROMPT in live_system()

    await gate.handle_client_action("set_accessibility_config", {"one_step_captions": False, "literal_direct_mode": False})
    settings.apply_update([f for f in pushed if isinstance(f, LLMUpdateSettingsFrame)][-1].delta)
    assert ONE_STEP_PROMPT not in live_system()


def test_one_step_en_in_turn_has_no_hindi_leakage(session):
    base = stem_sidecar.get_system_prompt()
    added = build_system_prompt(base, AccessibilityConfig(one_step_captions=True, literal_direct_mode=True))[len(base.rstrip()):]
    assert not _DEVANAGARI_RE.search(added)
    assert {w for w in re.findall(r"[a-z]+", added.lower()) if w in _HINGLISH} == set()
    shaper = ContextShaper(session, max_messages=8, brain=None)
    ctx = LLMContext()
    ctx.set_messages([{"role": "user", "content": "Explain the derivative."}])
    shaper.shape(ctx)
    assert "[Reply language: English. Answer only in English.]" in ctx.get_messages()[-1]["content"]


# ---------------------------------------------------------------- caption tap
def _tap(session):
    tap = CaptionTap(session)
    forwarded: list = []

    async def capture(frame, direction=FrameDirection.DOWNSTREAM):
        forwarded.append(frame)

    tap.push_frame = capture  # type: ignore[method-assign]
    return tap, forwarded


async def test_captions_stream_per_turn_and_finalize(session, sink):
    tap, forwarded = _tap(session)
    await session.on_user_started_speaking()
    turn = session.turn_id
    a = TTSTextFrame("First, the derivative measures change.", text_type="sentence")
    b = TTSTextFrame("It is the slope at one point.", text_type="sentence")
    await tap.process_frame(a, FrameDirection.DOWNSTREAM)
    await tap.process_frame(b, FrameDirection.DOWNSTREAM)
    await tap.process_frame(BotStoppedSpeakingFrame(), FrameDirection.DOWNSTREAM)

    caps = sink.of("tutor_caption")
    assert [c["is_final"] for c in caps] == [False, False, True]
    assert all(c["turn_id"] == turn for c in caps)
    assert caps[0]["text"] == "First, the derivative measures change."
    assert caps[-1]["text"] == "First, the derivative measures change. It is the slope at one point."
    assert forwarded[:2] == [a, b]  # every frame passes straight through

    # The next turn starts a fresh caption.
    await session.on_user_started_speaking()
    await tap.process_frame(TTSTextFrame("Next, take the limit.", text_type="sentence"), FrameDirection.DOWNSTREAM)
    last = sink.of("tutor_caption")[-1]
    assert last["turn_id"] == session.turn_id != turn and last["text"] == "Next, take the limit."


async def test_captions_halt_on_interruption(session, sink):
    tap, forwarded = _tap(session)
    await tap.process_frame(TTSTextFrame("The derivative is", text_type="sentence"), FrameDirection.DOWNSTREAM)
    intr = InterruptionFrame()
    await tap.process_frame(intr, FrameDirection.DOWNSTREAM)
    final = sink.of("tutor_caption")[-1]
    assert final["is_final"] is True and final.get("interrupted") is True
    assert intr in forwarded  # SystemFrame forwarded, never held
    n = len(sink.of("tutor_caption"))
    await tap.process_frame(BotStoppedSpeakingFrame(), FrameDirection.DOWNSTREAM)
    assert len(sink.of("tutor_caption")) == n  # nothing more printed for the cut-off text


async def test_caption_emit_failure_never_blocks_frames(session):
    tap, forwarded = _tap(session)

    async def boom(_ev):
        raise RuntimeError("data channel closed")

    session.set_emitter(boom)
    f = TTSTextFrame("Hello.", text_type="sentence")
    await tap.process_frame(f, FrameDirection.DOWNSTREAM)
    assert forwarded == [f]


# ---------------------------------------------------------------- Next Step
async def test_next_step_reaches_real_user_agg_in_done_mode():
    s = VoiceSession(terminator_mode=True)
    s.detected_language = "hi-IN"
    ctx = LLMContext()
    user_agg, _ = LLMContextAggregatorPair(ctx, user_params=LLMUserAggregatorParams())
    out_frames: list = []

    async def capture_agg_push(frame, direction=FrameDirection.DOWNSTREAM):
        out_frames.append(frame)

    user_agg.push_frame = capture_agg_push  # type: ignore[method-assign]
    gate, guard, *_ = _rig(s)
    s.session_state = events.ACTIVE_SESSION

    async def pipe_to_agg(frame, direction=FrameDirection.DOWNSTREAM):
        if direction == FrameDirection.DOWNSTREAM:
            await user_agg.process_frame(frame, direction)

    guard.push_frame = pipe_to_agg  # type: ignore[method-assign]

    # A half-spoken draft is open and no "done" was said.
    await guard.process_frame(_final("aur iska graph"), FrameDirection.DOWNSTREAM)
    assert not any(isinstance(f, LLMContextFrame) for f in out_frames)

    await gate.handle_client_action("next_step_request", {})
    ctx_frames = [f for f in out_frames if isinstance(f, LLMContextFrame)]
    assert len(ctx_frames) == 1
    assert ctx_frames[0].context.get_messages()[-1]["content"] == NEXT_STEP_TEXT
    assert not s.terminator_draft.is_open  # the open draft was discarded, not merged
    # The conversation language is kept for the reply (pinned for ContextShaper).
    shaper = ContextShaper(s, brain=None)
    assert shaper.turn_language(NEXT_STEP_TEXT) == "hi-IN"
    assert s.pinned_reply_language is None  # one-shot


async def test_next_step_interrupts_speaking_tutor(session):
    gate, guard, _, guard_pushed, interruptions = _rig(session)
    session.session_state = events.ACTIVE_SESSION
    session.detected_language = "en-IN"
    await session.on_user_started_speaking()
    await session.on_user_stopped_speaking()
    session._bot_speaking = True
    assert session.busy

    await gate.handle_client_action("next_step_request", {})
    assert "guard" in interruptions
    appends = [f for f in guard_pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1 and appends[0].messages[-1]["content"] == NEXT_STEP_TEXT


async def test_next_step_while_on_break_resumes_first(session, sink):
    gate, guard, _, guard_pushed, _ = _rig(session)
    session.session_state = events.ACTIVE_SESSION
    await gate.enter_break(triggered_by="ui")
    await gate.handle_client_action("next_step_request", {})
    assert session.on_break is False
    assert any(isinstance(f, LLMMessagesAppendFrame) for f in guard_pushed)
