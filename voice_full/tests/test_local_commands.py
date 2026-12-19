"""Local "Done" / "Bye Edi" commands and spoken-sleep text matching."""

from __future__ import annotations

import asyncio

import pytest

import config
from core import events
from core.command_spotter import command_for_keyword
from core.session import VoiceSession
from core.text_utils import is_sleep_intent


@pytest.mark.parametrize(
    "text",
    ["Bye Edi", "by AD.", "Bye.", "bye bye eddie", "Good bye Addy!", "Goodbye.", "Okay bye Edi", "Bye, I D.", "stop session"],
)
def test_sleep_phrases_and_stt_misspellings(text):
    assert is_sleep_intent(text)


@pytest.mark.parametrize(
    "text",
    ["Explain Bayes theorem", "by the way edi", "Dijkstra by Edi", "I will buy a book", "Tell me what happens by addition"],
)
def test_sleep_false_positives(text):
    assert not is_sleep_intent(text)


def test_command_for_keyword():
    assert command_for_keyword("DONE") == "DONE"
    assert command_for_keyword("ALL_DONE") == "DONE"
    assert command_for_keyword("BYE_EIGHTY") == "SLEEP"
    assert command_for_keyword("BYE_ADDY") == "SLEEP"
    assert command_for_keyword("BYE") == "BYE_HINT"  # alone it also fires on "Bayes"
    assert command_for_keyword("BYE_BYE") == "BYE_HINT"
    assert command_for_keyword("SOMETHING") is None


class _Pushed:
    def __init__(self):
        self.frames = []


def _gate(monkeypatch):
    from wake_word_gate import PrivacyWakeWordGate

    session = VoiceSession()
    session.session_state = events.ACTIVE_SESSION
    gate = PrivacyWakeWordGate(session, None, command_spotter=object())
    pushed = _Pushed()

    async def push_frame(frame, direction=None):
        pushed.frames.append(frame)

    slept = []

    async def go_to_sleep(reason):
        slept.append(reason)

    monkeypatch.setattr(gate, "push_frame", push_frame)
    monkeypatch.setattr(gate, "go_to_sleep", go_to_sleep)
    monkeypatch.setattr(gate, "create_task", lambda coro, name=None: asyncio.ensure_future(coro))
    monkeypatch.setattr(config, "CMD_DONE_SILENCE_S", 0.1)
    return gate, session, pushed, slept


@pytest.mark.asyncio
async def test_spoken_done_commits_after_silence(monkeypatch):
    from turn_controller import TerminatorCommitSignalFrame

    gate, session, pushed, _ = _gate(monkeypatch)
    session.terminator_mode = True
    session.terminator_draft.append("explain resonance in benzene")
    session.vad_speaking = True  # the word "Done" itself
    await gate._on_local_command("DONE")
    await asyncio.sleep(0.1)
    session.vad_speaking = False
    await asyncio.sleep(0.3)
    assert any(isinstance(f, TerminatorCommitSignalFrame) and f.reason == "spoken_done" for f in pushed.frames)


@pytest.mark.asyncio
async def test_done_inside_sentence_does_not_commit(monkeypatch):
    gate, session, pushed, _ = _gate(monkeypatch)
    session.terminator_mode = True
    session.terminator_draft.append("I have")
    session.vad_speaking = True
    await gate._on_local_command("DONE")
    await asyncio.sleep(0.07)
    session.vad_speaking = False  # tiny pause
    await asyncio.sleep(0.06)
    session.vad_speaking = True  # "...the homework, now explain"
    await asyncio.sleep(0.3)
    assert pushed.frames == []


@pytest.mark.asyncio
async def test_done_ignored_without_draft_or_outside_terminator(monkeypatch):
    gate, session, pushed, _ = _gate(monkeypatch)
    await gate._on_local_command("DONE")  # terminator off
    session.terminator_mode = True
    await gate._on_local_command("DONE")  # empty draft
    await asyncio.sleep(0.3)
    assert pushed.frames == []


@pytest.mark.asyncio
async def test_spoken_bye_edi_sleeps_only_when_standalone(monkeypatch):
    import time

    gate, session, _, slept = _gate(monkeypatch)
    session.vad_started_at = time.monotonic() - 0.8  # short "Bye Edi"
    await gate._on_local_command("SLEEP")
    await asyncio.sleep(0.3)
    assert slept == ["sleep_intent"]

    slept.clear()
    session.vad_started_at = time.monotonic() - 4.0  # "... divide it by eighty"
    await gate._on_local_command("SLEEP")
    await asyncio.sleep(0.3)
    assert slept == []
