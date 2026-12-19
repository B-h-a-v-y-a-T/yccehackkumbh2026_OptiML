"""Regression tests built from the live-session logs (language drift, noise turns)."""

import pytest

from core.lang_detect import detect_reply_language, reply_directive
from core.text_utils import is_filler_only, is_wake_only, strip_wake_prefix

# ------------------------------------------------------------- reply language (real transcripts from logs)


@pytest.mark.parametrize(
    "text,stt,expected",
    [
        ("मुझे integration के basic concept समझाओ।", "hi-IN", "hi-IN"),
        ("Kirchhoff का voltage law समझाऊँ?", "hi-IN", "hi-IN"),
        ("Kyun nahi aa raha hai?", "en-IN", "hi-IN"),
        ("Voltage Law Samjhao?", "en-IN", "hi-IN"),
        ("Teach me Newton's three laws of motion.", "en-IN", "en-IN"),
        ("What is an eigenvalue?", None, "en-IN"),
        ("Dijkstra algorithm kasa kaam karta?", "en-IN", "mr-IN"),
        ("Dijkstra मध्ये priority queue कसा काम करतो?", "mr-IN", "mr-IN"),
        ("मला KVL समजावून सांग", "hi-IN", "mr-IN"),
        ("Bhai, Dijkstra madhe priority queue kasa work karta hai?", "en-IN", "mr-IN"),
        ("Dijkstra அல்காரிதம் எப்படி வேலை செய்கிறது", "hi-IN", "ta-IN"),
        ("Kirchhoff నియమం ఏమిటి", None, "te-IN"),
        ("ಐಗನ್ ವ್ಯಾಲ್ಯೂ ಎಂದರೇನು", None, "kn-IN"),
        ("KCL.", "en-IN", "en-IN"),
    ],
)
def test_reply_language(text, stt, expected):
    assert detect_reply_language(text, stt) == expected


def test_reply_directive_text():
    assert "Hindi" in reply_directive("hi-IN") and "Devanagari" in reply_directive("hi-IN")
    assert "Marathi" in reply_directive("mr-IN")
    assert "English" in reply_directive("en-IN")
    assert "Tamil script" in reply_directive("ta-IN")


# ------------------------------------------------------------- noise turns seen in logs


@pytest.mark.parametrize("t", ["I ID.", "I AD.", "Eddie!", "एडी", "Hey Edi", "edi"])
def test_wake_only_dropped(t):
    assert is_wake_only(t)


@pytest.mark.parametrize("t", ["Edi explain KVL", "KCL.", "Ohm's law"])
def test_not_wake_only(t):
    assert not is_wake_only(t)


@pytest.mark.parametrize("t", ["Hello.", "haan", "हाँ जी", "अच्छा।", "okay okay", "Thank you", "hmm"])
def test_fillers(t):
    assert is_filler_only(t)


@pytest.mark.parametrize("t", ["KCL.", "Kyun nahi aa raha hai?", "Hello, KVL kya hai?"])
def test_not_fillers(t):
    assert not is_filler_only(t)


def test_strip_wake_prefix():
    assert strip_wake_prefix("Eddie, मुझे linear algebra समझाओ please.") == "मुझे linear algebra समझाओ please."
    assert strip_wake_prefix("Edi KVL kya hai") == "KVL kya hai"
    assert strip_wake_prefix("Editing is fun") == "Editing is fun"


# ------------------------------------------------------------- pipecat-level pieces

pipecat = pytest.importorskip("pipecat")


class FakeContext:
    def __init__(self, msgs):
        self.msgs = msgs

    def get_messages(self):
        return list(self.msgs)

    def set_messages(self, msgs):
        self.msgs = msgs


def test_context_shaper_merges_trims_and_tags(session):
    from turn_controller import ContextShaper

    session.detected_language = "hi-IN"
    ctx = FakeContext(
        [
            {"role": "user", "content": "Teach me Newton's laws\n[Reply language: English. Answer only in English.]"},
            {"role": "assistant", "content": "Newton चे तीन laws..."},
            {"role": "user", "content": "Yeh bahut sensitive hai voice."},
            {"role": "user", "content": "मुझे integration समझाओ"},
        ]
    )
    ContextShaper(session, max_messages=8).shape(ctx)
    users = [m for m in ctx.msgs if m["role"] == "user"]
    assert len(ctx.msgs) == 3  # interrupted question superseded by the newest one
    assert "[Reply language" not in users[0]["content"]  # old tag removed
    assert users[-1]["content"].startswith("मुझे integration समझाओ")
    assert "sensitive" not in users[-1]["content"]
    assert users[-1]["content"].rstrip().endswith("Do not use any other Indian language.]")
    assert "Hindi" in users[-1]["content"]


def test_context_shaper_merges_short_fragment_and_strips_tags_with_brackets(session):
    from turn_controller import ContextShaper

    session.detected_language = "en-IN"
    ctx = FakeContext(
        [
            {"role": "user", "content": "Solve it\n[Reply language: English.]\n[Tutor mode: board \\left[ x \\right] done]"},
            {"role": "assistant", "content": "Sure..."},
            {"role": "user", "content": "Newton's second"},
            {"role": "user", "content": "law with example"},
        ]
    )
    ContextShaper(session, max_messages=8).shape(ctx)
    assert ctx.msgs[0]["content"] == "Solve it"  # tags cut even when they contain "]"
    assert ctx.msgs[-1]["content"].startswith("Newton's second law with example")


def test_context_shaper_trim_never_starts_with_assistant(session):
    from turn_controller import ContextShaper

    msgs = []
    for i in range(10):
        msgs += [{"role": "user", "content": f"q{i}"}, {"role": "assistant", "content": f"a{i}"}]
    msgs.append({"role": "user", "content": "last"})
    ctx = FakeContext(msgs)
    ContextShaper(session, max_messages=6).shape(ctx)
    assert len(ctx.msgs) <= 6 and ctx.msgs[0]["role"] == "user"
    assert ctx.msgs[-1]["content"].startswith("last")


class _Recorder:
    def __init__(self, strat):
        self.started = 0
        self.resets = 0

        async def on_started(*a, **k):
            self.started += 1

        async def on_reset(*a, **k):
            self.resets += 1

        strat.report_user_turn_started = on_started
        strat.trigger_reset_aggregation = on_reset


async def test_guarded_start_defers_while_answer_pending(session):
    from pipecat.frames.frames import InterimTranscriptionFrame, TranscriptionFrame, VADUserStartedSpeakingFrame

    from turn_controller import GuardedUserTurnStartStrategy

    strat = GuardedUserTurnStartStrategy(session)
    rec = _Recorder(strat)
    # Idle: VAD starts the turn immediately.
    await strat.process_frame(VADUserStartedSpeakingFrame())
    assert rec.started == 1
    # Question asked -> answer pending.
    await session.on_user_started_speaking(now=0.0)
    await session.on_user_stopped_speaking()
    assert session.response_pending
    await strat.process_frame(VADUserStartedSpeakingFrame())  # cough / chatter
    assert rec.started == 1
    await strat.process_frame(TranscriptionFrame("Hello.", "u", "t"))
    assert rec.started == 1 and rec.resets == 1
    await strat.process_frame(InterimTranscriptionFrame("wait, actually KCL", "u", "t"))
    assert rec.started == 2  # real words do interrupt


async def test_guarded_start_fast_barge_in_while_bot_speaks(session):
    from pipecat.frames.frames import VADUserStartedSpeakingFrame

    from turn_controller import GuardedUserTurnStartStrategy

    strat = GuardedUserTurnStartStrategy(session)
    rec = _Recorder(strat)
    await session.on_user_started_speaking(now=0.0)
    await session.on_user_stopped_speaking()
    await session.report_ttfa(600)
    await session.on_bot_started_speaking()
    await strat.process_frame(VADUserStartedSpeakingFrame())
    assert rec.started == 1  # VAD barge-in, no transcript wait


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Thamba thamba 2 minute thamba.", "mr-IN"),
        ("आता Newton's first law of motion सांगा.", "mr-IN"),
        ("Mujhe doosre law mein dikkat aa rahi hai.", "hi-IN"),
        ("Dynamics ka 3rd law.", "hi-IN"),
    ],
)
def test_reply_language_from_second_session(text, expected):
    assert detect_reply_language(text, "en-IN") == expected


# ------------------------------------------------------------- session 3 (romanised + en-IN tags)
@pytest.mark.parametrize(
    "text,expected",
    [
        ("Thobhi jao, thobhi jao, thobhi jao, ek minute thobhi jao.", "hi-IN"),
        ("First law of motion sikhwadone please.", "hi-IN"),
        ("Ha are Ohm's law aahe.", "mr-IN"),
        ("First law of thermodynamics.", "en-IN"),
        ("What is an eigenvalue?", "en-IN"),
    ],
)
def test_romanised_transcripts_tagged_en(text, expected):
    assert detect_reply_language(text, "en-IN") == expected


@pytest.mark.parametrize("fragment", ["Ohm's law.", "Okay.", "KCL.", "Kirchhoff."])
def test_fragments_keep_conversation_language(fragment):
    assert detect_reply_language(fragment, "en-IN", prior="mr-IN") == "mr-IN"
    assert detect_reply_language(fragment, "en-IN", prior="hi-IN") == "hi-IN"


def test_shaper_uses_whole_turn_and_newest_evidence():
    from types import SimpleNamespace

    from turn_controller import ContextShaper

    sess = SimpleNamespace(final_transcript="Ohm's law.", detected_language="en-IN")
    shaper = ContextShaper(sess)
    # newest final has no evidence -> merged turn decides (Marathi marker earlier in the turn)
    assert shaper.turn_language("Ha are Ohm's law aahe. Ohm's law.") == "mr-IN"
    # next turn is just a term -> keeps Marathi instead of flipping to English
    sess.final_transcript = "KCL."
    assert shaper.turn_language("KCL.") == "mr-IN"
    # explicit switch to English is honoured immediately
    sess.final_transcript = "Explain Thevenin theorem in English please."
    assert shaper.turn_language("Explain Thevenin theorem in English please.") == "en-IN"
