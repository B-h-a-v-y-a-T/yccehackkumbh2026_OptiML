"""Voice Lock (local speaker verification): engine, RAM store, collector,
consent-gated enroll API and the TranscriptGuard decision gate."""

import asyncio
import base64

import numpy as np
import pytest

import config
from core.voice_lock import (
    VOICEPRINTS,
    VerificationResult,
    VoiceLockCollector,
    VoiceLockEngine,
    VoiceprintStore,
    check_clip_quality,
    cosine_similarity,
    decode_pcm16_b64,
    l2_normalize,
)

SR = 16000
DIM = 8


def unit(*vals):
    v = np.zeros(DIM, dtype=np.float32)
    v[: len(vals)] = vals
    return l2_normalize(v)


SPEAKER_A = unit(1.0)  # the enrolled student
SPEAKER_A2 = unit(0.95, 0.31)  # same student, another take (cos ~0.95)
SPEAKER_B = unit(0.2, 0.98)  # bystander (cos ~0.2 to A)


def voice(seconds, amp=0.3, freq=220.0):
    """Speaker identity is encoded in the tone frequency for the scripted embedder."""
    t = np.arange(int(seconds * SR)) / SR
    return (np.sin(2 * np.pi * freq * t) * amp).astype(np.float32)


def dominant_freq(samples):
    spec = np.abs(np.fft.rfft(samples))
    return np.fft.rfftfreq(len(samples), 1 / SR)[int(np.argmax(spec))]


class ScriptedEmbedder:
    """Deterministic stand-in for sherpa-onnx: 220 Hz = student, 440 Hz = bystander,
    330 Hz = student (second take). Counts calls."""

    def __init__(self):
        self.calls = 0

    def extract(self, samples, sample_rate=16000):
        self.calls += 1
        f = dominant_freq(samples)
        if abs(f - 220) < 30:
            return SPEAKER_A.copy()
        if abs(f - 330) < 30:
            return SPEAKER_A2.copy()
        return SPEAKER_B.copy()


def enrolled_engine():
    eng = VoiceLockEngine(ScriptedEmbedder(), threshold=0.48)
    eng.enroll_clips([voice(3.0, freq=220), voice(3.0, freq=330)])
    eng.embedder.calls = 0
    return eng


# ---------------------------------------------------------------- engine
def test_enroll_averages_two_clips_and_normalizes():
    eng = VoiceLockEngine(ScriptedEmbedder())
    info = eng.enroll_clips([voice(3.0, freq=220), voice(3.0, freq=330)])
    expected = l2_normalize(SPEAKER_A + SPEAKER_A2)
    assert np.allclose(eng.enrolled_embedding, expected, atol=1e-5)
    assert abs(np.linalg.norm(eng.enrolled_embedding) - 1.0) < 1e-5
    assert info["enrolled"] and info["clips_used"] == 2 and info["dim"] == DIM
    assert info["self_similarity"] > 0.9 and "warning" not in info
    assert eng.enabled and eng.is_active_lock


def test_enroll_warns_on_inconsistent_clips():
    eng = VoiceLockEngine(ScriptedEmbedder())
    info = eng.enroll_clips([voice(3.0, freq=220), voice(3.0, freq=440)])
    assert info["self_similarity"] < 0.40 and "warning" in info


@pytest.mark.parametrize(
    "clip, msg",
    [(np.zeros(3 * SR, dtype=np.float32), "quiet"), (voice(1.0), "short"), (voice(11.0), "long")],
)
def test_enroll_rejects_bad_clips(clip, msg):
    eng = VoiceLockEngine(ScriptedEmbedder())
    ok, why = check_clip_quality(clip)
    assert not ok and msg in why
    with pytest.raises(ValueError):
        eng.enroll_clips([voice(3.0), clip])
    assert not eng.enrolled and not eng.enabled


def test_enroll_requires_one_to_three_clips():
    eng = VoiceLockEngine(ScriptedEmbedder())
    with pytest.raises(ValueError):
        eng.enroll_clips([])
    with pytest.raises(ValueError):
        eng.enroll_clips([voice(2.0)] * 4)


def test_same_speaker_passes_and_updates_last_verified():
    eng = enrolled_engine()
    r = eng.verify(voice(1.0, freq=220), now=100.0)
    assert r.allowed and r.reason == "matched" and r.score >= 0.48
    assert eng.last_verified_at == 100.0 and eng.last_verified is True and eng.blocked_count == 0


def test_different_speaker_blocked_and_counted():
    eng = enrolled_engine()
    r = eng.verify(voice(1.0, freq=440), now=100.0)
    assert not r.allowed and r.reason == "speaker_mismatch" and r.score < 0.48
    assert eng.blocked_count == 1 and eng.last_verified is False and eng.last_verified_at == 0.0
    eng.verify(voice(1.0, freq=440), now=101.0)
    assert eng.blocked_count == 2


def test_short_utterance_after_recent_match_uses_grace():
    eng = enrolled_engine()
    assert eng.verify(voice(1.0, freq=220), now=100.0).allowed
    calls = eng.embedder.calls
    r = eng.verify(voice(0.2, freq=440), now=102.0)  # too short to embed, right after the owner
    assert r.allowed and r.reason == "short_grace" and eng.embedder.calls == calls


def test_scorable_short_bystander_blocked_even_right_after_owner():
    eng = enrolled_engine()
    assert eng.verify(voice(1.0, freq=220), now=100.0).allowed
    r = eng.verify(voice(0.4, freq=440), now=101.0)  # someone else: "haan, aur?"
    assert not r.allowed and r.reason == "speaker_mismatch"


def test_short_utterance_without_recent_match_is_checked():
    eng = enrolled_engine()
    r = eng.verify(voice(0.4, freq=440), now=100.0)
    assert not r.allowed and r.reason == "speaker_mismatch"
    r = eng.verify(voice(0.2, freq=440), now=100.0)
    assert not r.allowed and r.reason == "unverified_short_blocked"  # strict: no free pass


def test_too_short_allowed_when_not_strict(monkeypatch):
    monkeypatch.setattr(config, "VOICE_LOCK_STRICT", False)
    eng = enrolled_engine()
    r = eng.verify(voice(0.2, freq=440), now=100.0)
    assert r.allowed and r.reason == "too_short"


def test_grace_expires():
    eng = enrolled_engine()
    eng.verify(voice(1.0, freq=220), now=100.0)
    r = eng.verify(voice(0.4, freq=440), now=100.0 + config.VOICE_LOCK_RECENT_GRACE_S + 1)
    assert not r.allowed


def test_all_voices_mode_allows_everyone_without_embedding():
    eng = enrolled_engine()
    assert eng.set_enabled(False) is False
    r = eng.verify(voice(1.0, freq=440))
    assert r.allowed and r.reason == "all_voices_mode" and eng.embedder.calls == 0
    assert eng.set_enabled(True) is True and eng.is_active_lock


def test_lock_cannot_be_enabled_without_voiceprint():
    eng = VoiceLockEngine(ScriptedEmbedder())
    assert eng.set_enabled(True) is False and not eng.is_active_lock


def test_clear_erases_embedding():
    eng = enrolled_engine()
    vec = eng.enrolled_embedding
    eng.verify(voice(1.0, freq=440))
    eng.clear()
    assert eng.enrolled_embedding is None and not eng.enabled
    assert not vec.any()  # zeroed in place, not just dropped
    assert eng.blocked_count == 0 and eng.last_score is None


def test_cosine_and_pcm_decode():
    assert cosine_similarity(SPEAKER_A, SPEAKER_A) == pytest.approx(1.0)
    assert -1.0 <= cosine_similarity(SPEAKER_A, -SPEAKER_A) <= -0.99
    pcm = (voice(0.5) * 32767).astype("<i2").tobytes()
    out = decode_pcm16_b64(base64.b64encode(pcm).decode())
    assert out.dtype == np.float32 and len(out) == SR // 2
    with pytest.raises(ValueError):
        decode_pcm16_b64("not base64!!")


# ---------------------------------------------------------------- RAM store
def test_store_ttl_and_delete():
    store = VoiceprintStore()
    t_old = store.put(SPEAKER_A, 0.9, now=0.0)
    t_new = store.put(SPEAKER_A, 0.9, now=1000.0)
    t_live = store.put(SPEAKER_A, 0.9, now=0.0)
    store.mark_attached(t_live)
    assert len({t_old, t_new, t_live}) == 3 and len(t_old) >= 20
    assert store.prune_expired(ttl_s=1800, now=2000.0) == 1
    assert t_old not in store and t_new in store and t_live in store  # attached tokens live with the call
    vec = store.get(t_new)[0]
    assert store.delete(t_new) and not vec.any() and t_new not in store
    assert store.delete(t_new) is False and store.get(None) is None


# ---------------------------------------------------------------- collector
CHUNK = int(0.02 * SR)


def feed_speech(col, clip, now, level=0.2):
    for i in range(0, len(clip), CHUNK):
        col.feed(clip[i : i + CHUNK], level, now=now)
        now += 0.02
    return now


async def feed_speech_live(col, clip, now, level=0.2):
    """Like a real call: chunks arrive over time, so worker threads can finish."""
    for i in range(0, len(clip), CHUNK):
        col.feed(clip[i : i + CHUNK], level, now=now)
        now += 0.02
        await asyncio.sleep(0.004)
    return now


def feed_noise(col, seconds, now, level=0.012):
    noise = (np.random.default_rng(0).normal(0, level, int(seconds * SR))).astype(np.float32)
    for i in range(0, len(noise), CHUNK):
        col.feed(noise[i : i + CHUNK], level, now=now)
        now += 0.02
    return now


def make_collector(eng):
    return VoiceLockCollector(eng, sample_s=1.0, window_s=1.5, hop_s=0.5, speech_rms=0.01, noise_ratio=2.5)


async def settle():
    for _ in range(50):
        await asyncio.sleep(0.005)


async def test_collector_scores_windows_while_speaking():
    eng = enrolled_engine()
    col = make_collector(eng)
    now = feed_noise(col, 1.0, 0.0)
    await feed_speech_live(col, voice(2.5, freq=440), now)
    assert len(col._windows) >= 3  # several windows scored mid-utterance, not one
    await settle()
    res = await col.result_for_final(timeout=1.0)
    assert not res.allowed and res.reason == "speaker_mismatch"
    assert eng.blocked_count == 1  # one decision per turn, not per window


async def test_each_turn_is_judged_on_its_own_audio_despite_constant_noise():
    """Regression: room noise above the old fixed RMS gate merged the whole
    session into one utterance and every final reused one stale score."""
    eng = enrolled_engine()
    col = make_collector(eng)
    now = feed_noise(col, 2.0, 0.0)
    now = feed_speech(col, voice(2.0, freq=440), now)  # bystander
    await settle()
    r1 = await col.result_for_final(timeout=1.0, now=now)
    now = feed_noise(col, 1.0, now)
    now = feed_speech(col, voice(2.0, freq=220), now)  # enrolled student
    await settle()
    r2 = await col.result_for_final(timeout=1.0, now=now)
    assert not r1.allowed and r2.allowed and r2.reason == "matched"
    assert r1.score != r2.score


async def test_noise_alone_is_not_scored():
    eng = enrolled_engine()
    col = make_collector(eng)
    feed_noise(col, 5.0, 0.0)
    assert not col._windows and eng.embedder.calls == 0
    res = await col.result_for_final()
    assert not res.allowed and res.reason == "unverified_short_blocked"


async def test_collector_short_turn_scored_on_final():
    eng = enrolled_engine()
    col = make_collector(eng)
    feed_speech(col, voice(0.7, freq=220), 0.0)
    assert not col._windows  # below the 1.0 s first-window size
    res = await col.result_for_final(timeout=1.0)
    assert res.allowed and res.reason == "matched"


async def test_collector_idle_in_all_voices_mode():
    eng = enrolled_engine()
    eng.set_enabled(False)
    col = make_collector(eng)
    feed_speech(col, voice(2.0, freq=440), 0.0)
    assert not col._windows and eng.embedder.calls == 0
    assert (await col.result_for_final()).reason == "all_voices_mode"


def test_adaptation_moves_toward_live_voice_but_stays_anchored():
    eng = VoiceLockEngine(ScriptedEmbedder(), threshold=0.40)
    eng.attach(SPEAKER_A)
    live = unit(0.8, 0.6)  # same student through the call channel (cos 0.8)
    for _ in range(30):
        eng.decide([(cosine_similarity(live, eng.enrolled_embedding), live)], 1.5)
    assert eng.adapted_updates > 0
    assert cosine_similarity(eng.enrolled_embedding, live) > 0.8  # moved toward the call channel
    assert cosine_similarity(eng.enrolled_embedding, SPEAKER_A) >= config.VOICE_LOCK_ADAPT_MIN_ANCHOR - 1e-6


def test_blocked_voice_never_adapts_profile():
    eng = VoiceLockEngine(ScriptedEmbedder(), threshold=0.40)
    eng.attach(SPEAKER_A)
    before = eng.enrolled_embedding.copy()
    eng.decide([(cosine_similarity(SPEAKER_B, SPEAKER_A), SPEAKER_B)], 1.5)
    assert np.array_equal(before, eng.enrolled_embedding) and eng.adapted_updates == 0


def test_enrollment_trims_silence():
    from core.voice_lock import trim_silence

    clip = np.concatenate([np.zeros(SR, dtype=np.float32), voice(2.0), np.zeros(SR, dtype=np.float32)])
    out = trim_silence(clip)
    assert 1.9 * SR <= len(out) <= 2.2 * SR


# ---------------------------------------------------------------- session + telemetry
def test_telemetry_carries_voice_lock_fields_additively(session):
    ev = session.telemetry()
    for k in ("turn_id", "session_state", "ttfa_ms", "cloud_audio_bytes_sent", "active_keyterm_count"):
        assert k in ev
    assert ev["voice_lock_enabled"] is False and ev["voiceprint_enrolled"] is False
    assert ev["speaker_score"] is None and ev["speaker_blocked_count"] == 0


def test_session_attach_and_clear_voiceprint(session):
    session.voice_lock.embedder = ScriptedEmbedder()
    token = VOICEPRINTS.put(SPEAKER_A, 0.9)
    assert session.attach_voiceprint(token) and session.voice_lock.is_active_lock
    assert session.telemetry()["voice_lock_enabled"] is True
    session.clear_voiceprint()
    assert token not in VOICEPRINTS and not session.voice_lock.enrolled
    assert session.voiceprint_token is None
    assert not session.attach_voiceprint("nope")


# ---------------------------------------------------------------- RTVI actions
async def test_gate_voice_lock_actions(session, sink):
    pytest.importorskip("pipecat")
    from wake_word_gate import PrivacyWakeWordGate

    session.voice_lock.embedder = ScriptedEmbedder()
    gate = PrivacyWakeWordGate(session, None)
    token = VOICEPRINTS.put(SPEAKER_A, 0.9)
    await gate.handle_client_action("attach_voiceprint", {"token": token})
    assert session.voice_lock.is_active_lock
    await gate.handle_client_action("set_voice_lock", {"enabled": False})
    assert not session.voice_lock.is_active_lock and session.voice_lock.enrolled
    await gate.handle_client_action("set_voice_lock", {"enabled": True})
    assert session.voice_lock.is_active_lock
    await gate.handle_client_action("clear_voiceprint", {})
    assert not session.voice_lock.enrolled and token not in VOICEPRINTS
    wakes = [e.get("wake_event") for e in sink.of("telemetry") if e.get("wake_event")]
    assert wakes == ["VOICEPRINT_ATTACHED", "VOICE_LOCK_OFF", "VOICE_LOCK_ON", "VOICEPRINT_DELETED"]
    await gate.handle_client_action("set_voice_lock", {"enabled": True})
    assert sink.of("telemetry")[-1]["wake_event"] == "VOICE_LOCK_UNAVAILABLE"


# ---------------------------------------------------------------- HTTP API
def _b64(clip):
    return base64.b64encode((clip * 32767).astype("<i2").tobytes()).decode()


def _repo_files():
    skip = {".venv", "__pycache__", ".pytest_cache"}
    return {
        (str(p), p.stat().st_mtime_ns)
        for p in config.ROOT.rglob("*")
        if p.is_file() and not skip.intersection(p.parts)
    }


@pytest.fixture
def api(monkeypatch):
    pytest.importorskip("pipecat")
    import httpx

    import bot

    monkeypatch.setitem(bot._EMBEDDER, "e", ScriptedEmbedder())
    transport = httpx.ASGITransport(app=bot.app)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


async def test_enroll_requires_explicit_consent(api):
    clips = [_b64(voice(3.0, freq=220)), _b64(voice(3.0, freq=330))]
    async with api as c:
        for consent in (False, None, "true", 1):
            body = {"sample_rate": 16000, "clips_pcm16_b64": clips}
            if consent is not None:
                body["consent"] = consent
            r = await c.post("/api/voiceprint/enroll", json=body)
            assert r.status_code == 400, consent


async def test_enroll_test_clear_roundtrip_writes_nothing_to_disk(api):
    before = _repo_files()
    n0 = len(VOICEPRINTS)
    clips = [_b64(voice(3.0, freq=220)), _b64(voice(3.0, freq=330))]
    async with api as c:
        r = await c.post("/api/voiceprint/enroll", json={"consent": True, "sample_rate": 16000, "clips_pcm16_b64": clips})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["enrolled"] and body["clips_used"] == 2 and body["self_similarity"] > 0.9
        token = body["token"]
        assert token in VOICEPRINTS and len(VOICEPRINTS) == n0 + 1

        r = await c.post("/api/voiceprint/test", json={"token": token, "sample_rate": 16000, "clip_pcm16_b64": _b64(voice(2.0, freq=220))})
        assert r.status_code == 200 and r.json()["matched"] is True
        r = await c.post("/api/voiceprint/test", json={"token": token, "sample_rate": 16000, "clip_pcm16_b64": _b64(voice(2.0, freq=440))})
        assert r.json()["matched"] is False and r.json()["threshold"] == config.VOICE_LOCK_THRESHOLD

        r = await c.post("/api/voiceprint/clear", json={"token": token})
        assert r.status_code == 200 and r.json()["existed"] is True
        assert token not in VOICEPRINTS
        r = await c.post("/api/voiceprint/test", json={"token": token, "sample_rate": 16000, "clip_pcm16_b64": _b64(voice(2.0))})
        assert r.status_code == 404
    assert _repo_files() == before


async def test_enroll_rejects_bad_audio(api):
    async with api as c:
        r = await c.post("/api/voiceprint/enroll", json={"consent": True, "sample_rate": 16000, "clips_pcm16_b64": [_b64(voice(0.5))]})
        assert r.status_code == 400 and "short" in r.json()["detail"]
        r = await c.post("/api/voiceprint/enroll", json={"consent": True, "sample_rate": 48000, "clips_pcm16_b64": [_b64(voice(3.0))]})
        assert r.status_code == 400


async def test_enroll_without_model_is_503(monkeypatch):
    pytest.importorskip("pipecat")
    import httpx

    import bot

    monkeypatch.setitem(bot._EMBEDDER, "e", None)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=bot.app), base_url="http://test") as c:
        r = await c.post("/api/voiceprint/enroll", json={"consent": True, "sample_rate": 16000, "clips_pcm16_b64": [_b64(voice(3.0))]})
        assert r.status_code == 503


# ---------------------------------------------------------------- TranscriptGuard gate
class FixedCollector:
    def __init__(self, result):
        self.result = result
        self.calls = 0

    async def result_for_final(self, timeout=None):
        self.calls += 1
        return self.result


def _guard(session):
    from turn_controller import TranscriptGuard

    async def go_to_sleep(reason):
        session.slept = reason

    async def update_keyterms(terms):
        return terms

    session.mode = "offline"
    return TranscriptGuard(session, go_to_sleep=go_to_sleep, update_keyterms=update_keyterms)


def _lock_session(session, result):
    session.voice_lock.embedder = ScriptedEmbedder()
    session.voice_lock.attach(SPEAKER_A)
    session.voice_collector = FixedCollector(result)


async def _run_guard(session, text):
    from pipecat.frames.frames import TranscriptionFrame
    from pipecat.tests.utils import run_test

    guard = _guard(session)
    down, _ = await run_test(guard, frames_to_send=[TranscriptionFrame(text, user_id="s", timestamp="")])
    return guard, [f.text for f in down if isinstance(f, TranscriptionFrame)]


async def test_guard_drops_blocked_speaker(session, sink):
    pytest.importorskip("pipecat")
    _lock_session(session, VerificationResult(False, 0.21, "speaker_mismatch", 1.0))
    await session.on_user_started_speaking()
    guard, texts = await _run_guard(session, "Ohm's law kya hai?")
    assert texts == [] and guard.voice_blocked_transcripts == 1
    assert any(e.get("wake_event") == "VOICE_BLOCKED" for e in sink.of("telemetry"))
    # No answer is coming: the turn must not leave a response pending.
    await session.on_user_stopped_speaking()
    assert not session.response_pending
    assert session.vad_state == "IDLE" and session.partial_transcript == ""


async def test_guard_blocked_speaker_cannot_put_edi_to_sleep(session):
    pytest.importorskip("pipecat")
    _lock_session(session, VerificationResult(False, 0.1, "speaker_mismatch", 1.0))
    _, texts = await _run_guard(session, "bye Edi")
    assert texts == [] and not hasattr(session, "slept")


async def test_guard_forwards_enrolled_speaker(session):
    pytest.importorskip("pipecat")
    _lock_session(session, VerificationResult(True, 0.82, "matched", 1.0))
    await session.on_user_started_speaking()
    _, texts = await _run_guard(session, "Ohm's law kya hai?")
    assert texts == ["Ohm's law kya hai?"]


async def test_guard_skips_check_in_all_voices_mode(session):
    pytest.importorskip("pipecat")
    blocked = FixedCollector(VerificationResult(False, 0.1, "speaker_mismatch", 1.0))
    _lock_session(session, blocked.result)
    session.voice_collector = blocked
    session.voice_lock.set_enabled(False)
    _, texts = await _run_guard(session, "Ohm's law kya hai?")
    assert texts == ["Ohm's law kya hai?"] and blocked.calls == 0


async def test_blocked_final_does_not_cancel_students_pending_answer(session):
    await session.on_user_started_speaking()
    session.mark_turn_allowed()  # student's question accepted this turn
    await session.on_user_stopped_speaking()
    session.mark_turn_blocked()  # bystander mutters afterwards, same turn
    assert session.response_pending


async def test_clear_endpoint_wipes_live_session(api, session):
    """Regression: run_bot registers each live session; that must work for the
    (unhashable) VoiceSession dataclass, and /clear must reach it."""
    import bot

    session.voice_lock.embedder = ScriptedEmbedder()
    token = VOICEPRINTS.put(SPEAKER_A, 0.9)
    bot._LIVE_SESSIONS[session.session_id] = session
    try:
        assert session.attach_voiceprint(token)
        async with api as c:
            r = await c.post("/api/voiceprint/clear", json={"token": token})
        assert r.status_code == 200
        assert not session.voice_lock.enrolled and session.voiceprint_token is None
    finally:
        bot._LIVE_SESSIONS.pop(session.session_id, None)
