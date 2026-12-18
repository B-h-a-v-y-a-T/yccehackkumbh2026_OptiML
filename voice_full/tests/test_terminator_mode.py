"""Unit tests for Hold-in-TranscriptGuard, Atomic-Commit Terminator ("Done") Mode."""

from __future__ import annotations

import asyncio
import time

import pytest
from pipecat.frames.frames import (
    InterimTranscriptionFrame,
    LLMContextFrame,
    LLMMessagesAppendFrame,
    TranscriptionFrame,
    VADUserStartedSpeakingFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.frame_processor import FrameDirection
from pipecat.turns.user_stop import BaseUserTurnStopStrategy

import config
from core import events
from core.session import VoiceSession
from core.terminator_mode import (
    TERMINATOR_KEYTERMS,
    TerminatorDraftBuffer,
    extract_terminator,
    merge_terminator_keyterms,
)
from core.wake_engine import WakeEngine
from pipecat.processors.aggregators.llm_response_universal import (
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from turn_controller import (
    AdaptiveUserTurnStopStrategy,
    ContextShaper,
    GuardedUserTurnStartStrategy,
    TerminatorCancelSignalFrame,
    TerminatorCommitSignalFrame,
    TranscriptGuard,
)


class _FakeBrain:
    def __init__(self):
        self.calls: list[tuple[str, str]] = []

    def apply_mode_command(self, tid, text):
        self.calls.append(("mode", text))
        return None

    async def on_final_transcript(self, tid, text, lang, update_kt, emit):
        self.calls.append(("card", text))

    def turn_hints(self, text):
        return ""


def _make_guard(session: VoiceSession, **kwargs):
    brain = kwargs.pop("brain", _FakeBrain())

    async def noop_sleep(_):
        pass

    async def noop_kt(terms):
        return terms

    guard = TranscriptGuard(session, go_to_sleep=noop_sleep, update_keyterms=noop_kt, brain=brain, **kwargs)
    pushed: list[tuple[object, FrameDirection]] = []
    interruptions: list[str] = []

    async def fake_push(frame, direction=FrameDirection.DOWNSTREAM):
        pushed.append((frame, direction))

    async def fake_interrupt():
        interruptions.append("interrupted")

    guard.push_frame = fake_push  # type: ignore[method-assign]
    guard.broadcast_interruption = fake_interrupt  # type: ignore[method-assign]
    return guard, brain, pushed, interruptions


# ---------------------------------------------------------------- 1. Extractor rules (11 languages)
@pytest.mark.parametrize(
    "text,has_draft",
    [
        ("work done by a force", True),
        ("work done by the system", True),
        ("work done", True),
        ("how is this done?", True),
        ("how is this done", True),
        ("what is done in Dijkstra?", True),
        ("I'm not done", True),
        ("i am not done", True),
        ("abhi nahi done", True),
        ("not done", True),
        ("is it done", True),
        ("already done", True),
        ("net work done", True),
        ("well done", True),
        ("nothing done", True),
        ("I haven't done", True),
        ("voltage double ho gaya", True),
        ("अरे नहीं डन", True),
        ("अभी नहीं डन", True),
        ("नहीं हुआ", True),
        ("नाही झालं", True),
        ("dan", False),
        ("धन", False),
        ("हो गया", False),
        ("झालं", False),
        ("", True),
        ("...", True),
    ],
)
def test_extract_terminator_false_positives_blocked(text, has_draft):
    res = extract_terminator(text, has_existing_draft=has_draft)
    assert not res.matched, f"Expected no match for {text!r} (draft={has_draft}), got {res}"


@pytest.mark.parametrize(
    "text,expected_cleaned",
    [
        ("Kirchhoff ka voltage law samjhao, done.", "Kirchhoff ka voltage law samjhao"),
        ("KVL kya hai done", "KVL kya hai"),
        ("Dijkstra समझाओ डन।", "Dijkstra समझाओ"),
        ("मुझे resonance समझाओ डन।", "मुझे resonance समझाओ"),
        ("Explain KVL done na", "Explain KVL"),
    ],
)
def test_extract_terminator_attached_confirm_triggers(text, expected_cleaned):
    res = extract_terminator(text, has_existing_draft=False)
    assert res.matched is True
    assert res.immediate is False
    assert res.cleaned_text == expected_cleaned


@pytest.mark.parametrize(
    "text,expected_cleaned,has_draft",
    [
        # English (en-IN)
        ("Done", "", False),
        ("done!", "", True),
        ("Done. Done.", "", True),
        ("Dijkstra samjhao, I'm done", "Dijkstra samjhao", False),
        ("Explain KVL, all done", "Explain KVL", False),
        ("That's all", "", True),
        ("i'm finished", "", True),
        ("over and out", "", True),
        ("ok done", "", True),
        ("okay done!", "", True),
        ("done now", "", True),
        # Hindi (hi-IN)
        ("डन।", "", False),
        ("मुझे resonance समझाओ done hai ji", "मुझे resonance समझाओ", False),
        ("ओके डन", "", True),
        ("हो गया डन", "", True),
        ("डन है", "", True),
        ("बस हो गया", "", True),
        ("मेरा हो गया", "", True),
        ("बस इतना ही", "", True),
        ("bas ho gaya", "", True),
        ("हो गया", "", True),
        ("ho gaya", "", True),
        # Marathi (mr-IN)
        ("माझं झालं", "", True),
        ("बस झालं", "", True),
        ("झालं डन।", "", True),
        ("ओके झालं", "", True),
        ("mazha zhala", "", True),
        ("झालं", "", True),
        ("zhala", "", True),
        # Tamil (ta-IN)
        ("முடிஞ்சிடுச்சு", "", True),
        ("முடிச்சிட்டேன்", "", True),
        ("அவ்வளவுதான்", "", True),
        ("ஓகே டன்", "", True),
        ("mudinjiduchu", "", True),
        ("டன்", "", True),
        ("முடிந்தது", "", True),
        # Telugu (te-IN)
        ("అయిపోయిందండి", "", True),
        ("అంతే చాలు", "", True),
        ("ఓకే డన్", "", True),
        ("అయిపోయింది", "", True),
        ("ayipoyindi", "", True),
        # Kannada (kn-IN)
        ("ಮುಗಿದಿದೆ", "", True),
        ("ನನ್ನದು ಆಯ್ತು", "", True),
        ("ಅಷ್ಟೇ ಸಾಕು", "", True),
        ("ಓಕೆ ಡನ್", "", True),
        ("ಆಯ್ತು", "", True),
        ("aaytu", "", True),
        # Bengali (bn-IN)
        ("হয়ে গেছে", "", True),
        ("ব্যাস এইটুকুই", "", True),
        ("ওকে ডান", "", True),
        ("hoye geche", "", True),
        ("শেষ", "", True),
        # Gujarati (gu-IN)
        ("મારું થઈ ગયું", "", True),
        ("બસ આટલું જ", "", True),
        ("ઓકે ડન", "", True),
        ("થઈ ગયું", "", True),
        ("thai gayu", "", True),
        # Punjabi (pa-IN)
        ("ਮੇਰਾ ਹੋ ਗਿਆ", "", True),
        ("ਬਸ ਇੰਨਾ ਹੀ", "", True),
        ("ਹੋ ਗਿਆ ਜੀ", "", True),
        ("ਓਕੇ ਡਨ", "", True),
        ("ਹੋ ਗਿਆ", "", True),
        ("ho giya", "", True),
        # Malayalam (ml-IN)
        ("എന്റെ കഴിഞ്ഞു", "", True),
        ("അത്രയേ ഉള്ളൂ", "", True),
        ("ഓക്കേ ഡൺ", "", True),
        ("കഴിഞ്ഞു", "", True),
        ("kazhinju", "", True),
        # Odia (od-IN)
        ("ମୋର ହୋଇଗଲା", "", True),
        ("ବସ୍ ଏତିକି", "", True),
        ("ଓକେ ଡନ୍", "", True),
        ("ହୋଇଗଲା", "", True),
        ("hoigala", "", True),
        # Phonetic saaras:v4 near-matches (standalone with draft open)
        ("dan", "", True),
        ("धन", "", True),
        ("don", "", True),
        ("dun", "", True),
        ("डान", "", True),
    ],
)
def test_extract_terminator_11_languages_immediate(text, expected_cleaned, has_draft):
    res = extract_terminator(text, has_existing_draft=has_draft)
    assert res.matched is True, f"Expected match for {text!r} (draft={has_draft})"
    assert res.immediate is True, f"Expected immediate=True for {text!r}, got {res}"
    assert res.cleaned_text == expected_cleaned


def test_vad_min_speech_ms_tuned_for_short_done():
    assert config.VAD_MIN_SPEECH_MS <= 120


def test_keyterm_boost_on_and_off_respects_cap():
    base = [f"term_{i}" for i in range(50)]
    boosted = merge_terminator_keyterms(base, enabled=True)
    assert len(boosted) == config.MAX_KEYTERMS
    for kt in TERMINATOR_KEYTERMS:
        assert kt in boosted
    assert boosted[0] == "done"

    restored = merge_terminator_keyterms(boosted, enabled=False)
    for kt in TERMINATOR_KEYTERMS:
        assert kt not in restored


# ---------------------------------------------------------------- 2. Draft buffer
def test_draft_buffer_lifecycle_and_timers():
    buf = TerminatorDraftBuffer()
    assert not buf.is_open
    assert not buf.has_content()
    assert buf.remaining_seconds(180.0, now=10.0) is None

    buf.append("Kirchhoff ka", now=100.0)
    assert buf.is_open
    assert buf.text == "Kirchhoff ka"
    assert buf.has_content()
    assert buf.remaining_seconds(180.0, now=120.0) == 160
    assert not buf.should_warn(180.0, 15.0, now=264.0)
    assert buf.should_warn(180.0, 15.0, now=265.0)
    assert not buf.should_warn(180.0, 15.0, now=270.0)
    assert not buf.expired(180.0, now=279.9)
    assert buf.expired(180.0, now=280.0)

    full = buf.commit()
    assert full == "Kirchhoff ka"
    assert not buf.is_open
    assert buf.text == ""
    assert not buf.warning_emitted


# ---------------------------------------------------------------- 3. Hold-in-TranscriptGuard flow
@pytest.mark.asyncio
async def test_hold_in_guard_swallows_chunks_and_never_sleeps():
    s = VoiceSession(terminator_mode=True)
    we = WakeEngine(s, spotter=None)
    we.wake(now=0.0)
    guard, brain, pushed, _ = _make_guard(s, confirm_s=0.1, max_turn_s=10.0, warn_before_s=2.0)

    # Chunk 1 with upstream VAD start/stop forwarded to STT.
    await guard.process_frame(VADUserStartedSpeakingFrame(), FrameDirection.UPSTREAM)
    assert s.vad_speaking is True
    assert s.vad_state == events.VAD_SPEAKING
    assert isinstance(pushed[-1][0], VADUserStartedSpeakingFrame)
    assert pushed[-1][1] == FrameDirection.UPSTREAM

    await guard.process_frame(VADUserStoppedSpeakingFrame(), FrameDirection.UPSTREAM)
    assert s.vad_speaking is False
    assert s.vad_state == events.VAD_IDLE

    await guard.process_frame(
        InterimTranscriptionFrame(text="Kirchhoff", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await guard.process_frame(
        TranscriptionFrame(text="Kirchhoff's", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    # Chunk 2 after a long pause (idle_expired must stay False).
    assert we.idle_expired(now=90.0) is False
    await guard.process_frame(
        TranscriptionFrame(text="voltage law samjhao", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )

    # ZERO downstream frames reached user_agg, sidecar NOT run yet, turn_id untouched!
    downstream = [f for f, d in pushed if d == FrameDirection.DOWNSTREAM]
    assert downstream == []
    assert brain.calls == []
    assert s.turn_id == 0
    assert s.terminator_draft.text == "Kirchhoff's voltage law samjhao"
    assert s.terminator_turn_open is True

    # Immediate spoken terminator commits atomically via LLMMessagesAppendFrame.
    await guard.process_frame(
        TranscriptionFrame(text="I'm done", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.02)
    appends = [f for f, d in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages == [{"role": "user", "content": "Kirchhoff's voltage law samjhao"}]
    assert appends[0].run_llm is True
    assert s.turn_id == 1
    assert s.terminator_draft.is_open is False
    assert s.response_pending is True
    assert ("mode", "Kirchhoff's voltage law samjhao") in brain.calls
    assert ("card", "Kirchhoff's voltage law samjhao") in brain.calls


# ---------------------------------------------------------------- 4. GuardedStart & AdaptiveStop strategies
class _FakeNormalStop(BaseUserTurnStopStrategy):
    def __init__(self):
        super().__init__()
        self.frames = []
        self.started = 0
        self.stopped = 0

    async def handle_user_turn_started(self):
        self.started += 1

    async def handle_user_turn_stopped(self):
        self.stopped += 1

    async def process_frame(self, frame):
        self.frames.append(frame)

    async def fire_stop(self):
        await self.report_user_turn_stopped(enable_user_speaking_frames=True, confirms_speculation=False)


@pytest.mark.asyncio
async def test_strategies_inert_when_on_and_forward_events_when_off():
    s = VoiceSession(terminator_mode=True)
    start = GuardedUserTurnStartStrategy(s)
    starts = []

    @start.event_handler("on_user_turn_started")
    async def on_start(strat, params):
        starts.append(params)

    await start.process_frame(VADUserStartedSpeakingFrame())
    await start.process_frame(TranscriptionFrame(text="hello world", user_id="", timestamp=""))
    assert starts == []

    # Turn OFF: AdaptiveUserTurnStopStrategy forwards normal_strategy events 1:1.
    s.terminator_mode = False
    normal = _FakeNormalStop()
    adaptive = AdaptiveUserTurnStopStrategy(s, normal)
    stops = []

    @adaptive.event_handler("on_user_turn_stopped")
    async def on_stop(strat, params):
        stops.append(params)

    await adaptive.handle_user_turn_started()
    assert normal.started == 1
    await adaptive.process_frame(VADUserStoppedSpeakingFrame())
    assert len(normal.frames) == 1
    await normal.fire_stop()
    assert len(stops) == 1
    assert stops[0].enable_user_speaking_frames is True


# ---------------------------------------------------------------- 5. Confirm cancel, manual commit, cancel
@pytest.mark.asyncio
async def test_bare_done_confirm_window_and_cancellation():
    s = VoiceSession(terminator_mode=True)
    guard, _, pushed, _ = _make_guard(s, confirm_s=0.12, max_turn_s=10.0, warn_before_s=2.0)

    await guard.process_frame(
        TranscriptionFrame(text="Explain KVL, done", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.04)
    # New speech before 0.12 s cancels the pending commit.
    await guard.process_frame(
        InterimTranscriptionFrame(text="and KCL too", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.14)
    assert not any(isinstance(f, LLMMessagesAppendFrame) for f, _ in pushed)
    assert s.terminator_draft.text == "Explain KVL"

    # Second bare "done" undisturbed commits cleanly.
    await guard.process_frame(
        TranscriptionFrame(text="and KCL too, done.", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.18)
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "Explain KVL and KCL too"


@pytest.mark.asyncio
async def test_manual_commit_zero_wait_final_arrival_and_timeout_fallback():
    s = VoiceSession(terminator_mode=True)
    speech_end_calls = 0

    async def req_end():
        nonlocal speech_end_calls
        speech_end_calls += 1

    guard, _, pushed, _ = _make_guard(
        s, request_speech_end=req_end, commit_final_wait_s=0.10, max_turn_s=10.0
    )

    # Case A: silent & no partial -> 0 ms immediate commit.
    s.terminator_draft.append("KVL explain")
    s.vad_speaking = False
    s.partial_transcript = ""
    t0 = time.perf_counter()
    await guard.process_frame(TerminatorCommitSignalFrame(reason="manual_button"), FrameDirection.DOWNSTREAM)
    assert (time.perf_counter() - t0) < 0.05
    assert speech_end_calls == 0
    assert len([f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]) == 1

    # Case B: speaking + partial -> signals speech_end, commits instantly when final lands.
    pushed.clear()
    s.terminator_draft.append("Kirchhoff")
    s.vad_speaking = True
    s.partial_transcript = "and nodal"
    await guard.process_frame(TerminatorCommitSignalFrame(reason="manual_button"), FrameDirection.DOWNSTREAM)
    await asyncio.sleep(0.01)
    assert speech_end_calls == 1
    assert not any(isinstance(f, LLMMessagesAppendFrame) for f, _ in pushed)
    await guard.process_frame(
        TranscriptionFrame(text="and nodal analysis", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.03)
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "Kirchhoff and nodal analysis"

    # Case C: timeout with partial -> appends cleaned partial & commits.
    pushed.clear()
    s.terminator_draft.append("Ohm")
    s.vad_speaking = False
    s.partial_transcript = "voltage law, done."
    await guard.process_frame(TerminatorCommitSignalFrame(reason="manual_button"), FrameDirection.DOWNSTREAM)
    await asyncio.sleep(0.18)
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "Ohm voltage law"


@pytest.mark.asyncio
async def test_safety_timeout_warns_ticks_and_commits():
    s = VoiceSession(terminator_mode=True)
    emitted = []

    async def cap(ev):
        emitted.append(ev)

    s.set_emitter(cap)
    guard, _, pushed, _ = _make_guard(s, max_turn_s=0.14, warn_before_s=0.07)

    await guard.process_frame(
        TranscriptionFrame(text="Ohm's law", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.24)
    assert any(e.get("wake_event") == "TERMINATOR_WARNING" for e in emitted)
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "Ohm's law"


@pytest.mark.asyncio
async def test_cancel_clears_draft_without_llm():
    s = VoiceSession(terminator_mode=True)
    guard, _, pushed, _ = _make_guard(s, max_turn_s=10.0)
    await guard.process_frame(
        TranscriptionFrame(text="half sentence", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await guard.process_frame(TerminatorCancelSignalFrame(), FrameDirection.DOWNSTREAM)
    assert s.terminator_draft.text == ""
    assert s.partial_transcript == ""
    assert not any(isinstance(f, LLMMessagesAppendFrame) for f, _ in pushed)


# ---------------------------------------------------------------- 6. Barge-in & ContextShaper
@pytest.mark.asyncio
async def test_barge_in_cuts_bot_and_reuses_turn_id_on_commit():
    s = VoiceSession(terminator_mode=True)
    emitted = []

    async def cap(ev):
        emitted.append(ev)

    s.set_emitter(cap)
    guard, _, pushed, interruptions = _make_guard(s, max_turn_s=10.0)
    await s.on_bot_started_speaking()
    assert s.turn_id == 0

    await guard.process_frame(VADUserStartedSpeakingFrame(), FrameDirection.UPSTREAM)
    assert interruptions == ["interrupted"]
    assert any(e["type"] == "flush_audio" for e in emitted)
    assert s.turn_id == 1

    # Simulate bot stopped, then interrupting student finishes with "I'm done".
    await s.on_bot_stopped_speaking()
    await guard.process_frame(
        TranscriptionFrame(text="wait explain KCL, I'm done", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    assert s.turn_id == 1  # reused barge-in turn_id!
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "wait explain KCL"


def test_context_shaper_terminator_directive():
    s = VoiceSession(terminator_mode=True)
    shaper = ContextShaper(s)
    ctx = LLMContext(
        messages=[
            {"role": "user", "content": "old question\n[Reply language: en-IN]\n[Terminator mode: old tag]"},
            {"role": "assistant", "content": "old answer"},
            {"role": "user", "content": "explain Ohm's law"},
        ]
    )
    shaper.shape(ctx)
    msgs = ctx.get_messages()
    assert "[Terminator mode:" not in msgs[0]["content"]
    assert "[Terminator mode:" in msgs[-1]["content"]

    s.terminator_mode = False
    ctx2 = LLMContext(messages=[{"role": "user", "content": "explain KVL"}])
    shaper.shape(ctx2)
    assert "[Terminator mode:" not in ctx2.get_messages()[-1]["content"]


# ---------------------------------------------------------------- 7. Real Pipecat LLMUserAggregator integration
@pytest.mark.asyncio
@pytest.mark.parametrize("terminator_chunk", ["डन", "Done.", "हो गया", "झालं"])
async def test_real_user_agg_integration_standalone_terminators(terminator_chunk):
    s = VoiceSession(terminator_mode=True)
    ctx = LLMContext()
    user_agg, _ = LLMContextAggregatorPair(
        ctx,
        user_params=LLMUserAggregatorParams(),
    )
    out_frames = []

    async def capture_agg_push(frame, direction=FrameDirection.DOWNSTREAM):
        out_frames.append(frame)

    user_agg.push_frame = capture_agg_push  # type: ignore[method-assign]
    guard, _, pushed, _ = _make_guard(s, confirm_s=0.1, max_turn_s=10.0)

    async def pipe_to_agg(frame, direction=FrameDirection.DOWNSTREAM):
        pushed.append((frame, direction))
        if direction == FrameDirection.DOWNSTREAM:
            await user_agg.process_frame(frame, direction)

    guard.push_frame = pipe_to_agg  # type: ignore[method-assign]

    await guard.process_frame(
        TranscriptionFrame(text="मुझे resonance समझाओ", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    assert not any(isinstance(f, LLMContextFrame) for f in out_frames)

    await guard.process_frame(
        TranscriptionFrame(text=terminator_chunk, user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    ctx_frames = [f for f in out_frames if isinstance(f, LLMContextFrame)]
    assert len(ctx_frames) == 1
    assert ctx_frames[0].context.get_messages()[-1]["content"] == "मुझे resonance समझाओ"


@pytest.mark.asyncio
async def test_stray_trailing_interim_does_not_cancel_confirm_timer():
    s = VoiceSession(terminator_mode=True)
    guard, _, pushed, _ = _make_guard(s, confirm_s=0.12, max_turn_s=10.0)

    await guard.process_frame(
        TranscriptionFrame(text="मुझे resonance समझाओ, done", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.05)
    # Stray repeat interim of "done" must NOT cancel the confirm timer!
    await guard.process_frame(
        InterimTranscriptionFrame(text="done", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    await asyncio.sleep(0.15)
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "मुझे resonance समझाओ"


@pytest.mark.asyncio
async def test_voice_lock_bypassed_for_short_standalone_done_when_draft_open():
    s = VoiceSession(terminator_mode=True)
    guard, _, pushed, _ = _make_guard(s, confirm_s=0.1, max_turn_s=10.0)
    speaker_checks = 0

    async def fake_speaker_allowed(raw: str) -> bool:
        nonlocal speaker_checks
        speaker_checks += 1
        return speaker_checks == 1  # allow draft chunk, reject short 2nd clip

    guard._speaker_allowed = fake_speaker_allowed  # type: ignore[method-assign]

    await guard.process_frame(
        TranscriptionFrame(text="Explain resonance", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    assert s.terminator_draft.text == "Explain resonance"

    # Short standalone "Done" bypasses voice lock and commits immediately!
    await guard.process_frame(
        TranscriptionFrame(text="Done", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    assert speaker_checks == 1
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "Explain resonance"


@pytest.mark.asyncio
async def test_attached_done_commits_immediately_and_blocks_post_done_noise():
    assert config.TERMINATOR_CONFIRM_S == 0.0
    s = VoiceSession(terminator_mode=True)
    emitted = []

    async def cap(ev):
        emitted.append(ev)

    s.set_emitter(cap)
    guard, _, pushed, _ = _make_guard(s, max_turn_s=10.0)

    # Attached "done." commits with 0 ms wait using production default confirm_s=0.0.
    await guard.process_frame(
        TranscriptionFrame(text="First law of kinematics, done.", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    appends = [f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]
    assert len(appends) == 1
    assert appends[0].messages[0]["content"] == "First law of kinematics"
    assert any(e.get("wake_event") == "TERMINATOR_COMMITTED" for e in emitted)
    assert s.response_pending is True

    # Stray room chatter right after "Done" while agent is executing must NOT open a new draft.
    await guard.process_frame(
        TranscriptionFrame(text="background noise chatter", user_id="", timestamp=""),
        FrameDirection.DOWNSTREAM,
    )
    assert s.terminator_draft.is_open is False
    assert len([f for f, _ in pushed if isinstance(f, LLMMessagesAppendFrame)]) == 1
