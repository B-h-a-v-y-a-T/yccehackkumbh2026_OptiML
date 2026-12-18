"""turn_id fencing, barge-in timing, stale-audio drop, sidecar isolation, JSONL."""

import asyncio
import json

import pytest

import config
from core import events
from core.metrics_log import RECORD_FIELDS, read_records


async def speak_turn(session, text="Dijkstra kya hai", lang="hi-IN", t=0.0):
    await session.on_user_started_speaking(now=t)
    await session.on_final_transcript(text, lang)
    await session.on_user_stopped_speaking(now=t + 1.0)


async def test_turn_id_increments_on_speech_start(session):
    assert session.turn_id == 0
    await session.on_user_started_speaking()
    await session.on_user_started_speaking()
    assert session.turn_id == 2


async def test_no_flush_when_bot_silent(session, sink):
    barge = await session.on_user_started_speaking()
    assert barge is False
    assert sink.of("flush_audio") == []
    assert session.vad_state == events.VAD_SPEAKING


async def test_barge_in_emits_flush_and_measures_cutoff(session, sink):
    await speak_turn(session, t=0.0)
    assert session.allow_tts_audio()
    await session.on_tts_audio(now=1.7)
    await session.on_bot_started_speaking()

    barge = await session.on_user_started_speaking(now=5.000)
    assert barge is True
    flush = sink.of("flush_audio")
    assert len(flush) == 1 and flush[0]["turn_id"] == 2 and "ts_ms" in flush[0]
    assert session.vad_state == events.VAD_BARGE_IN
    assert not session.allow_tts_audio()  # stale turn audio fenced immediately

    ms = await session.on_bot_stopped_speaking(now=5.148)
    assert ms == pytest.approx(148.0, abs=0.2)
    assert session.last_barge_in_ms == ms
    assert session.telemetry()["barge_in_ms"] == ms


async def test_close_barge_in_on_interruption_reaching_output(session):
    await speak_turn(session)
    await session.on_bot_started_speaking()
    await session.on_user_started_speaking(now=10.0)
    assert session.barge_in_pending
    assert await session.close_barge_in(now=10.09) == pytest.approx(90.0, abs=0.2)
    # A later BotStopped must not double count.
    assert await session.on_bot_stopped_speaking(now=10.4) is None
    assert session.last_barge_in_ms == pytest.approx(90.0, abs=0.2)


async def test_stale_audio_blocked_until_new_turn_ends(session):
    await speak_turn(session)
    await session.on_bot_started_speaking()
    await session.on_user_started_speaking(now=3.0)  # barge-in -> turn 2
    for _ in range(5):
        assert session.allow_tts_audio() is False  # in-flight turn-1 audio dropped
    await session.on_user_stopped_speaking(now=4.0)
    assert session.allow_tts_audio() is True  # turn-2 response may play


async def test_rapid_triple_interruption_serializes(session, sink):
    await speak_turn(session)
    await session.on_bot_started_speaking()
    await session.on_user_started_speaking(now=1.00)
    await session.on_user_started_speaking(now=1.05)
    await session.on_user_started_speaking(now=1.10)
    assert session.turn_id == 4
    # Every flush carries a strictly increasing turn_id.
    ids = [e["turn_id"] for e in sink.of("flush_audio")]
    assert ids == sorted(ids) and len(set(ids)) == len(ids)
    assert not session.allow_tts_audio()
    # Cutoff measured from the FIRST interruption of the burst.
    ms = await session.on_bot_stopped_speaking(now=1.20)
    assert ms == pytest.approx(200.0, abs=0.2)


async def test_ttfa_measured_once_per_turn(session):
    await speak_turn(session, t=0.0)  # speech_end at t=1.0
    assert await session.on_tts_audio(now=1.712) == pytest.approx(712.0, abs=0.2)
    assert await session.on_tts_audio(now=1.9) is None  # only first frame counts
    assert session.telemetry()["ttfa_ms"] == pytest.approx(712.0, abs=0.2)


async def test_ttfa_not_counted_for_interrupted_turn(session):
    await speak_turn(session, t=0.0)
    await session.on_user_started_speaking(now=1.2)  # user continues before audio
    assert await session.on_tts_audio(now=1.5) is None


async def test_report_ttfa_from_observer(session, sink):
    await speak_turn(session)
    await session.report_ttfa(655.44)
    assert session.last_ttfa_ms == 655.4
    assert sink.of("telemetry")[-1]["ttfa_ms"] == 655.4


async def test_sidecar_cancelled_on_new_turn(session):
    started = asyncio.Event()
    cancelled = asyncio.Event()

    async def slow_sidecar():
        started.set()
        try:
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            cancelled.set()
            raise

    task = session.launch_sidecar(slow_sidecar)
    await started.wait()
    await session.on_user_started_speaking()
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    assert cancelled.is_set() and task.cancelled()


async def test_sidecar_timeout_and_errors_are_contained(session, monkeypatch):
    monkeypatch.setattr(config, "SIDECAR_TIMEOUT_S", 0.05)

    async def hang():
        await asyncio.sleep(5)

    async def boom():
        raise ValueError("person 2 bug")

    t1 = session.launch_sidecar(hang)
    await asyncio.wait_for(t1, 1.0)  # completes (timeout swallowed), no raise
    t2 = session.launch_sidecar(boom)
    await asyncio.wait_for(t2, 1.0)
    assert t1.exception() is None and t2.exception() is None


async def test_sidecar_never_blocks_voice_path(session, monkeypatch):
    monkeypatch.setattr(config, "SIDECAR_TIMEOUT_S", 2.0)

    async def hang():
        await asyncio.sleep(5)

    loop = asyncio.get_running_loop()
    t0 = loop.time()
    session.launch_sidecar(hang)
    await speak_turn(session)
    assert loop.time() - t0 < 0.05  # voice path did not wait on the sidecar
    session.cancel_sidecar()


async def test_jsonl_written_for_completed_and_interrupted_turns(session):
    # Turn 1 completes naturally.
    await speak_turn(session, "KVL samjhao", "hi-IN", t=0.0)
    await session.on_tts_audio(now=1.7)
    await session.on_bot_started_speaking()
    await session.on_bot_stopped_speaking(now=3.0)
    # Turn 2 is interrupted mid-answer.
    await speak_turn(session, "Dijkstra madhe priority queue", "mr-IN", t=4.0)
    await session.on_tts_audio(now=5.6)
    await session.on_bot_started_speaking()
    await session.on_user_started_speaking(now=6.0)
    await session.on_bot_stopped_speaking(now=6.15)

    recs = read_records(session.metrics.path)
    assert [r["turn_id"] for r in recs] == [1, 2]
    for r in recs:
        assert set(RECORD_FIELDS) <= set(r)
        assert r["session_id"] == session.session_id and r["mode"] == "cloud"
    assert recs[0]["ttfa_ms"] == pytest.approx(700.0, abs=0.2) and recs[0]["barge_in_ms"] is None
    assert recs[1]["detected_language"] == "mr-IN"
    assert recs[1]["barge_in_ms"] == pytest.approx(150.0, abs=0.2)
    assert recs[1]["interrupted"] is True
    json.dumps(recs)  # serialisable


async def test_telemetry_schema(session):
    ev = session.telemetry()
    for key in (
        "type", "turn_id", "ts_ms", "session_state", "mode", "vad_state", "ttfa_ms",
        "barge_in_ms", "detected_language", "partial_transcript", "final_transcript",
        "cloud_audio_bytes_sent", "active_keyterm_count",
    ):
        assert key in ev
    assert ev["type"] == "telemetry" and ev["session_state"] == "PRIVACY_STANDBY"


async def test_emitter_failure_never_breaks_turns(session):
    async def broken(_):
        raise ConnectionError("datachannel gone")

    session.set_emitter(broken)
    await speak_turn(session)
    await session.on_bot_started_speaking()
    assert await session.on_user_started_speaking() is True


async def test_reset_for_standby_clears_fences(session):
    await speak_turn(session)
    session.reset_for_standby()
    assert not session.allow_tts_audio()
    assert session.vad_state == events.VAD_IDLE
