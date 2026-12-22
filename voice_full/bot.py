"""Edi voice tutor: Person 1 Voice Core entry point.

Run:  python bot.py -t webrtc        then open http://localhost:7860/edi
(Pipecat's prebuilt client at http://localhost:7860/client also works.)

Pipeline:
  transport.input -> PrivacyWakeWordGate -> STT -> TranscriptGuard
    -> user_aggregator -> LLM -> TTS -> OutputController -> transport.output
    -> CaptionTap -> assistant_aggregator
"""

from __future__ import annotations

import asyncio
import os
import weakref
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from loguru import logger

load_dotenv(override=True)

from fastapi import HTTPException  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
from pydantic import BaseModel  # noqa: E402
from pipecat.audio.vad.silero import SileroVADAnalyzer  # noqa: E402
from pipecat.audio.vad.vad_analyzer import VADParams  # noqa: E402
from pipecat.pipeline.pipeline import Pipeline  # noqa: E402
from pipecat.pipeline.worker import PipelineWorker  # noqa: E402
from pipecat.processors.aggregators.llm_context import LLMContext  # noqa: E402
from pipecat.processors.aggregators.llm_response_universal import (  # noqa: E402
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from pipecat.runner.run import app  # noqa: E402
from pipecat.runner.types import RunnerArguments  # noqa: E402
from pipecat.runner.utils import create_transport  # noqa: E402
from pipecat.turns.user_start import (  # noqa: E402
    ExternalUserTurnStartStrategy,
    MinWordsUserTurnStartStrategy,
    VADUserTurnStartStrategy,
)
from pipecat.turns.user_stop import (  # noqa: E402
    ExternalUserTurnStopStrategy,
    SpeechTimeoutUserTurnStopStrategy,
)
from pipecat.turns.user_turn_strategies import UserTurnStrategies  # noqa: E402
from pipecat.workers.runner import WorkerRunner  # noqa: E402

import config  # noqa: E402
from core import events  # noqa: E402
from core import voice_lock as vl  # noqa: E402
from core.session import VoiceSession  # noqa: E402
from core.terminator_mode import merge_terminator_keyterms  # noqa: E402
from noise_suppressor import BackgroundNoiseSuppressor  # noqa: E402
from hooks import stem_sidecar  # noqa: E402
from turn_controller import (  # noqa: E402
    AdaptiveUserTurnStopStrategy,
    CaptionTap,
    ContextShaper,
    GuardedUserTurnStartStrategy,
    LatencyObserver,
    OutputController,
    TranscriptGuard,
)  # noqa: E402
from wake_word_gate import PrivacyWakeWordGate  # noqa: E402

HERE = Path(__file__).resolve().parent
_requested_mode = {"mode": config.MODE}


@app.get("/edi", include_in_schema=False)
async def edi_test_client():
    return FileResponse(HERE / "test_client.html")


try:
    from learning_db.learning_routes import mount_learning_routes

    mount_learning_routes(app)
    logger.info("Adaptive learning_db mounted at /api/learning")
except Exception as _learn_exc:
    logger.warning(f"learning_db routes not mounted: {_learn_exc}")

# ---------------------------------------------------------------- Voice Lock API
# Enrollment happens over plain HTTP before (or during) the call. Only the
# L2-normalised speaker vector is kept, in RAM, under an ephemeral token; the
# raw PCM is dropped as soon as the vector exists. Nothing is written to disk.
_EMBEDDER: dict[str, Any] = {}  # {"e": SherpaSpeakerEmbedder | None}, loaded once
# session_id -> session. VoiceSession is an (unhashable) dataclass, so key by id.
_LIVE_SESSIONS: "weakref.WeakValueDictionary[str, VoiceSession]" = weakref.WeakValueDictionary()


def get_embedder():
    if "e" not in _EMBEDDER:
        _EMBEDDER["e"] = vl.load_embedder()
    return _EMBEDDER["e"]


class EnrollRequest(BaseModel):
    consent: Any = None  # must be exactly JSON `true`
    sample_rate: int = config.SAMPLE_RATE
    clips_pcm16_b64: list[str] = []


class VoiceTestRequest(BaseModel):
    token: str = ""
    sample_rate: int = config.SAMPLE_RATE
    clip_pcm16_b64: str = ""


class ClearRequest(BaseModel):
    token: str = ""


def _require_embedder():
    emb = get_embedder()
    if emb is None:
        raise HTTPException(503, "Voice Lock model not installed. Run `python setup_models.py`.")
    return emb


def _check_rate(sample_rate: int) -> None:
    if sample_rate != config.SAMPLE_RATE:
        raise HTTPException(400, f"sample_rate must be {config.SAMPLE_RATE}")


@app.get("/api/voiceprint/status", include_in_schema=False)
async def voiceprint_status():
    return {"available": get_embedder() is not None, "threshold": config.VOICE_LOCK_THRESHOLD}


@app.post("/api/voiceprint/enroll", include_in_schema=False)
async def voiceprint_enroll(req: EnrollRequest):
    if req.consent is not True:
        raise HTTPException(400, "Explicit consent (consent: true) is required to create a voiceprint.")
    _check_rate(req.sample_rate)
    emb = _require_embedder()
    vl.VOICEPRINTS.prune_expired(config.VOICEPRINT_TTL_S)

    def _enroll(b64_clips: list[str]):
        clips = [vl.decode_pcm16_b64(c) for c in b64_clips]
        try:
            return vl.compute_voiceprint(emb, clips, req.sample_rate)
        finally:
            for c in clips:
                c.fill(0.0)  # raw PCM gone right after the vector exists
            clips.clear()

    try:
        centroid, info = await asyncio.to_thread(_enroll, req.clips_pcm16_b64)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    finally:
        req.clips_pcm16_b64 = []
    token = vl.VOICEPRINTS.put(centroid, info["self_similarity"])
    centroid.fill(0.0)
    logger.info(f"voice lock: voiceprint enrolled in RAM ({info['clips_used']} clips, self-sim {info['self_similarity']})")
    return {"token": token, **info}


@app.post("/api/voiceprint/test", include_in_schema=False)
async def voiceprint_test(req: VoiceTestRequest):
    _check_rate(req.sample_rate)
    emb = _require_embedder()
    item = vl.VOICEPRINTS.get(req.token)
    if item is None:
        raise HTTPException(404, "Voiceprint not found (expired or deleted). Please enroll again.")

    def _score(b64: str) -> float:
        clip = vl.decode_pcm16_b64(b64, max_seconds=5.0)
        try:
            if len(clip) < int(0.5 * req.sample_rate):
                raise ValueError("Test clip too short. Speak for about 2 seconds.")
            return vl.cosine_similarity(emb.extract(clip, req.sample_rate), item[0])
        finally:
            clip.fill(0.0)

    try:
        score = round(await asyncio.to_thread(_score, req.clip_pcm16_b64), 3)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    thr = config.VOICE_LOCK_THRESHOLD
    return {"score": score, "threshold": thr, "matched": score >= thr}


@app.post("/api/voiceprint/clear", include_in_schema=False)
async def voiceprint_clear(req: ClearRequest):
    for s in list(_LIVE_SESSIONS.values()):
        if req.token and s.voiceprint_token == req.token:
            s.clear_voiceprint()
            await s.emit_telemetry(wake_event="VOICEPRINT_DELETED")
    deleted = vl.VOICEPRINTS.delete(req.token)
    vl.VOICEPRINTS.prune_expired(config.VOICEPRINT_TTL_S)
    return {"cleared": True, "existed": deleted}


def build_spotter():
    try:
        from core.wake_engine import SherpaKeywordSpotter

        spotter = SherpaKeywordSpotter()
        logger.info("sherpa-onnx KWS loaded (local, CPU): say 'Edi'")
        return spotter
    except Exception as e:
        logger.error(f"KWS unavailable ({e}); wake only via force_wake. Run `python setup_models.py`.")
        return None


def build_turn_strategies(mode: str = "cloud", session: VoiceSession | None = None) -> UserTurnStrategies:
    """Local Silero VAD drives turns (offline, and cloud with STT_ENDPOINTING=manual).

    Measured on venue-class Wi-Fi, Sarvam's server VAD lagged ~2 s on speech
    start and ~5 s on speech end, so the default lets the pipeline endpoint
    locally and Sarvam finalises the instant speech_end is sent.
    """
    stop_timeout = config.TURN_STOP_TIMEOUT_S
    if mode == "offline" or config.STT_ENDPOINTING == "manual":
        if config.NOISY_HALL_MIN_WORDS_MODE:
            start = [MinWordsUserTurnStartStrategy(min_words=2, use_interim=True)]
        elif session is not None:
            start = [GuardedUserTurnStartStrategy(session)]
        else:
            start = [VADUserTurnStartStrategy()]
        normal_stop = SpeechTimeoutUserTurnStopStrategy(user_speech_timeout=stop_timeout)
    else:
        # STT_ENDPOINTING=vad: Sarvam server VAD proposes the turn boundaries.
        if config.NOISY_HALL_MIN_WORDS_MODE:
            start = [MinWordsUserTurnStartStrategy(min_words=2, use_interim=True)]
        elif os.getenv("BARGE_IN_START", "external").lower() == "local_vad":
            start = [VADUserTurnStartStrategy()]
        else:
            start = [ExternalUserTurnStartStrategy(enable_interruptions=True)]
        normal_stop = ExternalUserTurnStopStrategy(timeout=stop_timeout)

    if session is not None:
        return UserTurnStrategies(start=start, stop=[AdaptiveUserTurnStopStrategy(session, normal_stop)])
    return UserTurnStrategies(start=start, stop=[normal_stop])


def build_cloud_services(session: VoiceSession):
    from pipecat.services.sarvam.llm import SarvamLLMService
    from sarvam_tts_warm import SarvamWarmTTSService as SarvamTTSService

    from sarvam_stt_live import SarvamLiveKeytermSTTService

    if not config.SARVAM_API_KEY:
        raise RuntimeError("SARVAM_API_KEY missing in .env (or run with MODE=offline)")

    async def on_stt_event(kind: str, payload: dict):
        await session.emit_telemetry(error=kind, error_detail=payload)

    initial = session.set_active_keyterms(stem_sidecar.INITIAL_KEYTERMS)
    stt = SarvamLiveKeytermSTTService(
        api_key=config.SARVAM_API_KEY,
        endpointing=config.STT_ENDPOINTING,
        sample_rate=config.SAMPLE_RATE,
        on_event=on_stt_event,
        session=session,
        settings=SarvamLiveKeytermSTTService.Settings(
            model=config.STT_MODEL,  # "saaras:v4" (never "-realtime")
            language=None,  # per-turn auto language ID
            mode=config.STT_MODE,  # codemix: native script + Latin STEM terms
            stream_type=config.STT_STREAM_TYPE,  # fast
            keyterms=initial,
            prompt=config.STT_PROMPT or None,
            threshold=config.VAD_THRESHOLD,
            min_speech_duration_ms=config.VAD_MIN_SPEECH_MS,
            silence_duration_ms=config.VAD_SILENCE_MS,
        ),
    )

    llm = SarvamLLMService(
        api_key=config.SARVAM_API_KEY,
        settings=SarvamLLMService.Settings(
            model=config.LLM_MODEL,  # sarvam-105b-conversations -> /v1, no reasoning_effort
            temperature=config.LLM_TEMPERATURE,
            max_tokens=config.LLM_MAX_TOKENS,
            system_instruction=stem_sidecar.get_system_prompt(),
        ),
    )

    tts_settings = dict(
        model=config.TTS_MODEL,
        voice=config.TTS_VOICE,
        language=config.TTS_LANGUAGE,
        min_buffer_size=config.TTS_MIN_BUFFER_SIZE,
        max_chunk_length=config.TTS_MAX_CHUNK_LENGTH,
    )
    dict_id = os.getenv("SARVAM_PRONUNCIATION_DICT_ID", "").strip()
    if dict_id and os.getenv("SARVAM_PRONUNCIATION_DICT_VERIFIED", "").lower() == "true":
        tts_settings["dict_id"] = dict_id
    elif dict_id:
        logger.warning("SARVAM_PRONUNCIATION_DICT_ID set but not verified; run setup_pronunciation_dict.py --verify")
    tts = SarvamTTSService(
        api_key=config.SARVAM_API_KEY,
        sample_rate=config.SAMPLE_RATE,
        # Pipecat drops a reply's audio after 3 s of silence from the server.
        # Sarvam (free tier) was observed stalling ~8 s mid-reply, so the rest
        # of the answer was discarded. Sarvam signals the real end of audio, so
        # a longer stall window costs nothing on normal turns.
        stop_frame_timeout_s=config.TTS_STALL_TIMEOUT_S,
        settings=SarvamTTSService.Settings(**tts_settings),
        # Person 2's scrubber: no Markdown / LaTeX / code symbols reach the voice.
        text_transforms=[("*", stem_sidecar.tts_sanitize_transform)],
    )
    return stt, llm, tts


def tts_voice_for_lang(lang: str) -> str | None:
    """Voice for non-Devanagari routing: TTS_VOICE_TA_IN=..., TTS_VOICE_TE_IN=..., etc."""
    return os.getenv(f"TTS_VOICE_{lang.replace('-', '_').upper()}") or None


async def run_bot(transport, runner_args: RunnerArguments):
    mode = _requested_mode["mode"]
    session = VoiceSession(mode=mode)
    session.voice_lock.embedder = get_embedder()  # None -> All Voices only
    _LIVE_SESSIONS[session.session_id] = session
    vl.VOICEPRINTS.prune_expired(config.VOICEPRINT_TTL_S)
    logger.info(f"session {session.session_id} starting in MODE={mode}")

    from core.command_spotter import build_command_spotter

    gate = PrivacyWakeWordGate(session, build_spotter(), command_spotter=build_command_spotter())
    output = OutputController(session)

    if mode == "offline":
        from fallback_offline import build_offline_services

        stt, llm, tts = build_offline_services(session)
        update_keyterms = _keyterms_noop(session)
    else:
        stt, llm, tts = build_cloud_services(session)
        update_keyterms = stt.update_keyterms_live
        # Calm Mode (set_accessibility_config): live TTS pace + system prompt refresh.
        gate.tts_settings_cls = type(tts).Settings
        gate.llm_settings_cls = type(llm).Settings
        gate.base_system_prompt = stem_sidecar.get_system_prompt()

    brain = stem_sidecar.StemBrainBridge(session)  # Person 2 STEM brain, one per session
    gate.roadmap_event_fn = brain.roadmap_event  # Calm Mode roadmap state on flag change
    guard = TranscriptGuard(
        session,
        go_to_sleep=gate.go_to_sleep,
        update_keyterms=update_keyterms,
        tts_voice_for_lang=tts_voice_for_lang,
        brain=brain,
        request_speech_end=getattr(stt, "force_speech_end", None),
        # "Take a break Edi": always on, owned by the gate (interrupt + state + events).
        enter_break=gate.enter_break,
        exit_break=gate.exit_break,
    )
    captions = CaptionTap(session)  # live tutor captions (after transport.output = in sync)

    context = LLMContext()
    shaper = ContextShaper(session, max_messages=config.CONTEXT_MAX_MESSAGES, brain=brain)
    vad = SileroVADAnalyzer(
        params=VADParams(
            confidence=config.VAD_THRESHOLD,
            start_secs=config.VAD_MIN_SPEECH_MS / 1000,
            stop_secs=config.VAD_SILENCE_MS / 1000,
            min_volume=config.VAD_MIN_VOLUME,
        )
    )
    # Person 4 background-noise suppressor: soft gate + live VAD tightening.
    suppressor = BackgroundNoiseSuppressor(session, vad_analyzer=vad)
    user_agg, assistant_agg = LLMContextAggregatorPair(
        context,
        user_params=LLMUserAggregatorParams(
            vad_analyzer=vad,
            user_turn_strategies=build_turn_strategies(mode, session),
            # Default 5 s: a noise turn whose transcript we drop would hold the
            # floor that long. 1.5 s closes it quickly.
            user_turn_stop_timeout=config.USER_TURN_STOP_TIMEOUT_S,
        ),
    )

    pipeline = Pipeline(
        [transport.input(), gate, suppressor, stt, guard, user_agg, shaper, llm, tts, output, transport.output(), captions, assistant_agg]
    )
    worker = PipelineWorker(
        pipeline,
        idle_timeout_secs=runner_args.pipeline_idle_timeout_secs,
        observers=[LatencyObserver(session, output)],
    )

    async def on_set_mode(new_mode: str):
        _requested_mode["mode"] = new_mode
        logger.warning(f"set_mode={new_mode}: takes effect on next connection (reload the client)")
        await session.emit_telemetry(wake_event=f"MODE_PENDING_{new_mode.upper()}")

    gate.on_set_mode = on_set_mode

    async def on_set_terminator_mode(enabled: bool):
        if enabled:
            # Close any stale Standard Mode turn already open in user_agg so
            # Pipecat's watchdog never fires _maybe_recover_empty_user_turn.
            ctrl = getattr(user_agg, "_user_turn_controller", None)
            if ctrl is not None and getattr(ctrl, "_user_turn", False):
                ctrl._user_turn = False
                ctrl._user_turn_start_decisions.clear()
                ctrl._user_turn_stop_decisions.clear()
                ctrl._user_turn_stop_timeout_event.set()
            await user_agg.reset()
        base = session.base_keyterms or session.active_keyterms
        target = merge_terminator_keyterms(base, enabled=enabled)
        applied = await update_keyterms(target)
        session.active_keyterms = merge_terminator_keyterms(applied, enabled=enabled)
        await session.emit(events.keyterms_update_event(session.turn_id, "terminator", session.active_keyterms))

    gate.on_set_terminator_mode = on_set_terminator_mode

    async def on_export_notes():
        await session.emit(events.lecture_notes_event(session.turn_id, brain.export_lecture_notes()))

    gate.on_export_notes = on_export_notes

    async def on_follow_up(text: str):
        # STEMina follow-up chips / starter buttons: a typed question is a full turn.
        if not session.is_active:
            await gate.force_wake()
        if session.busy:
            # Same as a spoken barge-in: open the new turn first (fence + flush_audio
            # + barge-in timer), cut the answer, and let the InterruptionFrame clear
            # the pipeline before the new question is queued behind it.
            await session.on_user_started_speaking()
            await gate.broadcast_interruption()
            await asyncio.sleep(0.15)
            await guard.inject_text_turn(text, turn_started=True)
        else:
            await guard.inject_text_turn(text)

    gate.on_follow_up = on_follow_up

    async def remediation_keyterms(terms: list[str], topic: str) -> list[str]:
        # apply_remediation_context passes (terms, topic); the STT updater takes (terms).
        applied = await update_keyterms(terms)
        session.set_active_keyterms(applied)
        await session.emit(events.keyterms_update_event(session.turn_id, topic, applied))
        return applied

    async def on_apply_remediation(payload: dict, speak_first: bool):
        # Test Mode -> "Explain in simple words". One-off: no DB access here, and the
        # per-turn path only reads the static rule the bridge keeps in memory.
        applied = await brain.apply_remediation_context(
            payload, update_keyterms_fn=remediation_keyterms, emit_event_fn=session.emit
        )
        logger.info(f"apply_remediation topic={applied['topic']!r} personality={applied['personality']} socratic={applied['socratic']}")
        starter = str(payload.get("starter_prompt") or "").strip()
        if speak_first and starter:
            await on_follow_up(starter[:500])

    async def on_clear_remediation():
        if brain.remediation_active:
            logger.info(f"clear_remediation topic={brain.remediation_topic!r}")
        ev = brain.clear_remediation_context()
        if ev is not None:
            await session.emit(ev)

    gate.on_apply_remediation = on_apply_remediation
    gate.on_clear_remediation = on_clear_remediation

    @worker.rtvi.event_handler("on_client_message")
    async def _on_client_message(rtvi, msg):
        # RTVIClientMessageFrame is also handled inside the gate; this covers
        # transports where the frame does not traverse the gate.
        logger.debug(f"client message {msg.type}: {msg.data}")

    @transport.event_handler("on_client_disconnected")
    async def _on_disconnected(transport, client):
        logger.info("client disconnected")
        session.clear_voiceprint()  # voiceprint never outlives the call
        _LIVE_SESSIONS.pop(session.session_id, None)
        _save_lecture_notes(session, brain)
        await runner.cancel()

    runner = WorkerRunner(handle_sigint=runner_args.handle_sigint)
    await runner.add_workers(worker)
    await runner.run()


def _save_lecture_notes(session: VoiceSession, brain) -> None:
    """Person 2 lecture notes for the session, kept on disk after disconnect."""
    try:
        if not brain.controller.session_log:
            return
        path = config.LOG_DIR / f"lecture_notes_{session.session_id}.md"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(brain.export_lecture_notes(), encoding="utf-8")
        logger.info(f"lecture notes saved: {path}")
    except Exception as e:
        logger.warning(f"could not save lecture notes: {e}")


def _keyterms_noop(session: VoiceSession):
    async def _update(terms: list[str]) -> list[str]:
        return session.set_active_keyterms(terms)

    return _update


async def bot(runner_args: RunnerArguments):
    transport = await create_transport(runner_args)
    await run_bot(transport, runner_args)


if __name__ == "__main__":
    from pipecat.runner.run import main

    main()
