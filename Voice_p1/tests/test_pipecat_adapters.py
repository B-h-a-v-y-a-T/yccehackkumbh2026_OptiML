"""Pipecat-level adapter tests. Skipped automatically when pipecat isn't installed."""

import json

import pytest

pipecat = pytest.importorskip("pipecat")

from pipecat.frames.frames import InputAudioRawFrame, STTUpdateSettingsFrame  # noqa: E402

from core import events  # noqa: E402
from tests.conftest import ScriptedSpotter, pcm_noise, pcm_tone  # noqa: E402


class FakeWS:
    def __init__(self):
        self.sent = []
        self.closed = False

    async def send(self, data):
        self.sent.append(json.loads(data))

    async def close(self):
        self.closed = True


def make_stt():
    from sarvam_stt_live import SarvamLiveKeytermSTTService

    return SarvamLiveKeytermSTTService(
        api_key="test",
        endpointing="vad",
        sample_rate=16000,
        settings=SarvamLiveKeytermSTTService.Settings(
            model="saaras:v4", language=None, mode="codemix", stream_type="fast", keyterms=["KVL"]
        ),
    )


async def test_live_keyterm_update_uses_open_socket_without_reconnect(monkeypatch):
    stt = make_stt()
    ws = FakeWS()
    stt._websocket = ws
    monkeypatch.setattr(stt, "_is_websocket_open", lambda: True)
    reconnects = []
    monkeypatch.setattr(stt, "_connect_websocket", lambda *a, **k: reconnects.append(1))

    applied = await stt.update_keyterms_live([" Dijkstra ", "dijkstra", "Big-O"] + [f"t{i}" for i in range(60)])
    assert len(applied) == 50 and applied[0] == "Dijkstra"
    assert ws.sent[-1] == {"event": "config.update", "keyterms": applied}
    assert not ws.closed and reconnects == []
    assert stt._settings.keyterms == applied  # preserved for any reconnect
    assert stt._query_params()["keyterms"] == json.dumps(applied)


async def test_keyterm_update_while_socket_down_is_cached(monkeypatch):
    stt = make_stt()
    monkeypatch.setattr(stt, "_is_websocket_open", lambda: False)
    applied = await stt.update_keyterms_live(["Thevenin"])
    assert applied == ["Thevenin"] and stt.active_keyterms == ["Thevenin"]


def test_keyterm_only_update_frame_detected():
    from sarvam_stt_live import SarvamLiveKeytermSTTService

    f = STTUpdateSettingsFrame(settings={"keyterms": ["KCL"]})
    assert SarvamLiveKeytermSTTService._extract_keyterms_only(f) == ["KCL"]
    g = STTUpdateSettingsFrame(settings={"keyterms": ["KCL"], "model": "saaras:v4"})
    assert SarvamLiveKeytermSTTService._extract_keyterms_only(g) is None


def test_settings_reject_top_level_kwargs():
    from sarvam_stt_live import SarvamLiveKeytermSTTService

    with pytest.raises(TypeError):
        SarvamLiveKeytermSTTService(api_key="x", model="saaras:v4")


async def test_gate_blocks_audio_frames_in_standby(session):
    try:
        from pipecat.tests.utils import run_test
    except ImportError:
        pytest.skip("pipecat.tests.utils not available in this build")
    from wake_word_gate import PrivacyWakeWordGate

    gate = PrivacyWakeWordGate(session, ScriptedSpotter())
    frames = [InputAudioRawFrame(audio=pcm_noise(20, amp=0.4, seed=i), sample_rate=16000, num_channels=1) for i in range(50)]
    down, _ = await run_test(gate, frames_to_send=frames, expected_down_frames=None)
    assert not any(isinstance(f, InputAudioRawFrame) for f in down)
    assert session.cloud_audio_bytes_sent == 0
    assert session.session_state == events.PRIVACY_STANDBY


async def test_gate_forwards_after_wake(session):
    try:
        from pipecat.tests.utils import run_test
    except ImportError:
        pytest.skip("pipecat.tests.utils not available in this build")
    from wake_word_gate import PrivacyWakeWordGate

    gate = PrivacyWakeWordGate(session, ScriptedSpotter(fire_on={5}))
    frames = [InputAudioRawFrame(audio=pcm_tone(20, amp=0.3), sample_rate=16000, num_channels=1) for _ in range(30)]
    down, _ = await run_test(gate, frames_to_send=frames, expected_down_frames=None)
    assert session.session_state == events.ACTIVE_SESSION
    assert sum(isinstance(f, InputAudioRawFrame) for f in down) >= 25
