"""Two-state privacy engine: zero-leak proof, wake guards, one-shot carry, sleep."""

import config
from core import events
from core.wake_engine import RingBuffer, WakeEngine, pcm16_to_float32, rms
from tests.conftest import ScriptedSpotter, pcm_noise, pcm_silence, pcm_tone


def feed(engine, pcm: bytes, frame_ms=20, t0=100.0):
    step = int(16000 * frame_ms / 1000) * 2
    out = []
    t = t0
    for i in range(0, len(pcm), step):
        out.append(engine.process(pcm[i : i + step], now=t))
        t += frame_ms / 1000
    return out


def test_starts_in_standby(session):
    assert session.session_state == events.PRIVACY_STANDBY
    assert session.cloud_audio_bytes_sent == 0


def test_zero_leak_in_standby_under_loud_noise(session):
    engine = WakeEngine(session, ScriptedSpotter())  # never fires
    results = feed(engine, pcm_noise(10_000, amp=0.4) + pcm_tone(5_000, amp=0.8))
    assert all(r.forward == [] for r in results)
    assert session.cloud_audio_bytes_sent == 0
    assert session.session_state == events.PRIVACY_STANDBY


def test_zero_leak_without_any_spotter(session):
    engine = WakeEngine(session, None)  # KWS failed to load
    results = feed(engine, pcm_noise(3_000, amp=0.5))
    assert all(not r.forward for r in results)
    assert session.cloud_audio_bytes_sent == 0


def test_rms_floor_skips_kws_on_digital_silence(session):
    spotter = ScriptedSpotter()
    engine = WakeEngine(session, spotter)
    feed(engine, pcm_silence(1_000))
    assert spotter.calls == 0
    assert engine.kws_frames_skipped == 50
    feed(engine, pcm_tone(200, amp=0.05))
    assert spotter.calls == 10  # soft speech still reaches KWS


def test_wake_flips_state_and_starts_forwarding(session):
    spotter = ScriptedSpotter(fire_on={10})
    engine = WakeEngine(session, spotter)
    res = feed(engine, pcm_tone(400, amp=0.3))
    woke = [r for r in res if r.woke]
    assert len(woke) == 1 and woke[0].keyword == "EDI"
    assert session.session_state == events.ACTIVE_SESSION
    assert session.session_epoch == 1
    assert spotter.resets == 1  # KWS paused/reset on wake
    calls_at_wake = spotter.calls
    # Subsequent audio is forwarded live and KWS is no longer fed (0% CPU).
    after = feed(engine, pcm_tone(200, amp=0.3), t0=200)
    assert all(len(r.forward) == 1 for r in after)
    assert spotter.calls == calls_at_wake
    assert session.cloud_audio_bytes_sent > 0


def test_one_shot_carry_forwards_post_trigger_speech(session):
    engine = WakeEngine(session, ScriptedSpotter(fire_on={30}))
    res = feed(engine, pcm_tone(600, amp=0.3))
    woke = next(r for r in res if r.woke)
    carried = sum(len(c) for c in woke.forward)
    assert carried == int(16000 * config.POST_WAKE_TAIL_MS / 1000) * 2
    assert session.cloud_audio_bytes_sent == carried  # carry counted exactly


def test_edi_then_pause_carries_nothing(session):
    # Loud "Edi" (15 frames), then a quiet room (above RMS floor so KWS still
    # runs); the KWS hit lands 200 ms into the pause, as real KWS latency does.
    engine = WakeEngine(session, ScriptedSpotter(fire_on={25}))
    pcm = pcm_tone(300, amp=0.3) + pcm_tone(500, amp=0.004)
    res = feed(engine, pcm)
    idx = next(i for i, r in enumerate(res) if r.woke)
    assert res[idx].forward == []
    # Only the live frames AFTER the wake were streamed; nothing pre-wake leaked.
    assert session.cloud_audio_bytes_sent == (len(res) - idx - 1) * 640
    assert session.session_state == events.ACTIVE_SESSION


def test_low_energy_hit_rejected(session):
    engine = WakeEngine(session, ScriptedSpotter(fire_on={5}))
    res = feed(engine, pcm_tone(400, amp=0.003))  # above floor, below wake energy
    assert any(r.rejected == "low_energy" for r in res)
    assert session.session_state == events.PRIVACY_STANDBY
    assert engine.false_triggers_rejected == 1


def test_cooldown_blocks_rapid_retrigger(session):
    engine = WakeEngine(session, ScriptedSpotter(fire_on={5, 12}))
    feed(engine, pcm_tone(200, amp=0.3), t0=10.0)
    assert session.session_state == events.ACTIVE_SESSION
    engine.sleep()
    # Second hit 0.3 s after the first wake: inside the 800 ms cooldown.
    res = feed(engine, pcm_tone(200, amp=0.3), t0=10.2)
    assert any(r.rejected == "cooldown" for r in res)
    assert session.session_state == events.PRIVACY_STANDBY


def test_kws_exception_never_crashes_or_leaks(session):
    engine = WakeEngine(session, ScriptedSpotter(raise_on={1, 2, 3}))
    res = feed(engine, pcm_tone(200, amp=0.3))
    assert all(not r.forward for r in res)
    assert session.cloud_audio_bytes_sent == 0


def test_force_wake_has_no_carry(session):
    engine = WakeEngine(session, ScriptedSpotter())
    feed(engine, pcm_tone(500, amp=0.3))
    res = engine.wake("FORCE_WAKE")
    assert res.woke and res.forward == []
    assert session.session_state == events.ACTIVE_SESSION
    assert engine.wake("FORCE_WAKE").woke is False  # idempotent


def test_sleep_reengages_hard_block(session):
    spotter = ScriptedSpotter(fire_on={3})
    engine = WakeEngine(session, spotter)
    feed(engine, pcm_tone(200, amp=0.3))
    assert session.is_active
    sent = session.cloud_audio_bytes_sent
    assert engine.sleep() is True
    assert engine.ring.size_bytes == 0
    res = feed(engine, pcm_noise(2_000, amp=0.4), t0=500)
    assert all(not r.forward for r in res)
    assert session.cloud_audio_bytes_sent == sent  # stopped increasing
    assert engine.sleep() is False


def test_idle_timeout(session, monkeypatch):
    monkeypatch.setattr(config, "IDLE_SLEEP_SECONDS", 60.0)
    engine = WakeEngine(session, None)
    engine.wake("FORCE_WAKE", now=1000.0)
    assert not engine.idle_expired(now=1059.0)
    assert engine.idle_expired(now=1060.5)


def test_idle_timer_paused_while_bot_speaks(session, monkeypatch):
    monkeypatch.setattr(config, "IDLE_SLEEP_SECONDS", 60.0)
    engine = WakeEngine(session, None)
    engine.wake("FORCE_WAKE", now=0.0)
    session._bot_speaking = True
    assert not engine.idle_expired(now=100.0)
    session._bot_speaking = False
    assert not engine.idle_expired(now=150.0)  # timer restarted at t=100
    assert engine.idle_expired(now=161.0)


def test_ring_buffer_is_capped_at_1_5_seconds():
    ring = RingBuffer(1.5)
    for _ in range(200):
        ring.push(bytes(640), 0.0)  # 20 ms each -> 4 s pushed
    assert ring.size_bytes <= int(1.5 * 16000) * 2
    assert ring.size_bytes >= int(1.5 * 16000) * 2 - 640


def test_pcm_helpers():
    x = pcm16_to_float32(pcm_tone(100, amp=0.5))
    assert x.dtype.name == "float32" and abs(x.max() - 0.5) < 0.01
    assert rms(pcm16_to_float32(pcm_silence(50))) == 0.0


def test_idle_sleep_without_question_logs_false_trigger(session, monkeypatch):
    from core.metrics_log import read_records

    engine = WakeEngine(session, None)
    engine.wake("FORCE_WAKE", now=0.0)
    engine.sleep(reason="idle_timeout")
    recs = read_records(session.metrics.path)
    assert len(recs) == 1 and recs[0]["false_trigger_flag"] is True


async def test_idle_sleep_after_real_question_is_not_false_trigger(session):
    from core.metrics_log import read_records

    engine = WakeEngine(session, None)
    engine.wake("FORCE_WAKE", now=0.0)
    await session.on_final_transcript("KVL kya hai", "hi-IN")
    engine.sleep(reason="idle_timeout")
    assert not any(r["false_trigger_flag"] for r in read_records(session.metrics.path))
