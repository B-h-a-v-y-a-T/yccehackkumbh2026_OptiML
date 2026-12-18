"""Barge-in socket swap: never a blocking handshake when a warm spare exists."""

import asyncio
import time

import pytest

pytest.importorskip("pipecat")

from websockets.protocol import State  # noqa: E402


class FakeWS:
    def __init__(self, name):
        self.name = name
        self.state = State.OPEN
        self.closed = False
        self.sent = []

    async def close(self):
        self.closed = True
        self.state = State.CLOSED

    async def send(self, data):
        self.sent.append(data)


def make_tts(monkeypatch):
    from sarvam_tts_warm import SarvamWarmTTSService

    tts = SarvamWarmTTSService(
        api_key="test",
        sample_rate=16000,
        settings=SarvamWarmTTSService.Settings(model="bulbul:v4-flash", voice="aparna_hi_customer", language="hi-IN"),
    )
    tasks = []

    def fake_create_task(coro, name=None):
        t = asyncio.ensure_future(coro)
        tasks.append(t)
        return t

    async def fake_cancel_task(task, timeout=None):
        task.cancel()

    async def fake_receive(report_error):
        await asyncio.sleep(3600)

    monkeypatch.setattr(tts, "create_task", fake_create_task)
    monkeypatch.setattr(tts, "cancel_task", fake_cancel_task)
    monkeypatch.setattr(tts, "_receive_task_handler", fake_receive)
    return tts, tasks


async def test_swap_uses_warm_spare_without_handshake(monkeypatch):
    tts, tasks = make_tts(monkeypatch)
    old, spare = FakeWS("old"), FakeWS("spare")
    tts._websocket = old
    tts._receive_task = asyncio.ensure_future(asyncio.sleep(3600))
    tts._spare_ws, tts._spare_born = spare, time.monotonic()
    handshakes = []

    async def no_connect():
        handshakes.append(1)

    monkeypatch.setattr(tts, "_connect_websocket", no_connect)
    monkeypatch.setattr(tts, "_warm_spare_soon", lambda: None)

    t0 = time.perf_counter()
    await tts._swap_socket()
    assert (time.perf_counter() - t0) < 0.05
    assert tts._websocket is spare and handshakes == []
    assert tts._receive_task is not None and not tts._receive_task.done()
    await asyncio.sleep(0.01)
    assert old.closed  # stale audio dies with the old socket (closed in background)
    assert tts.swaps == 1 and tts.fallback_reconnects == 0
    for t in tasks:
        t.cancel()
    tts._receive_task.cancel()


async def test_swap_falls_back_when_spare_stale(monkeypatch):
    tts, tasks = make_tts(monkeypatch)
    tts._websocket = FakeWS("old")
    stale = FakeWS("stale")
    tts._spare_ws, tts._spare_born = stale, time.monotonic() - 999
    fresh = FakeWS("fresh")

    async def connect():
        tts._websocket = fresh

    monkeypatch.setattr(tts, "_connect_websocket", connect)
    monkeypatch.setattr(tts, "_warm_spare_soon", lambda: None)
    await tts._swap_socket()
    await asyncio.sleep(0.01)
    assert tts._websocket is fresh and stale.closed and tts.fallback_reconnects == 1
    for t in tasks:
        t.cancel()
    tts._receive_task.cancel()


def test_spare_config_matches_settings(monkeypatch):
    tts, _ = make_tts(monkeypatch)
    tts._speech_sample_rate = "16000"
    cfg = tts._config_payload()
    assert cfg["speaker"] == "aparna_hi_customer" and cfg["model"] == "bulbul:v4-flash"
    assert cfg["target_language_code"] == "hi-IN" and cfg["speech_sample_rate"] == "16000"
