"""Optional Sarvam TTS / STT for the Voice Quiz (Test Mode), mounted at /api/voice-test.

Tier 1 of the Voice Quiz audio. Without SARVAM_API_KEY every audio route answers 501
and the browser uses its own Web Speech API (Tier 2). `GET /status` lets the UI find
out with one request, so it never has to probe the audio routes and log errors.

These are plain REST calls, fully separate from the Live Studio Pipecat pipeline: they
share no service objects, sockets or frames with it, so they cannot add voice latency.
"""

from __future__ import annotations

import base64
import os
from collections import OrderedDict
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

try:  # voice_full/config.py: same model/voice choices as the live tutor
    import config as _cfg  # type: ignore
except Exception:  # pragma: no cover - router usable without the bot's config
    _cfg = None

router = APIRouter(prefix="/api/voice-test", tags=["voice-test"])

SARVAM_BASE = "https://api.sarvam.ai"
TTS_MODEL = os.getenv("VOICE_TEST_TTS_MODEL", "bulbul:v4-flash")
STT_MODEL = os.getenv("VOICE_TEST_STT_MODEL", getattr(_cfg, "STT_MODEL", "saaras:v4"))
VOICE_HI = getattr(_cfg, "TTS_VOICE", os.getenv("TTS_VOICE", "aparna_hi_customer"))
VOICE_EN = getattr(_cfg, "TTS_VOICE_EN", os.getenv("TTS_VOICE_EN", "simran_en_customer"))
MAX_AUDIO_BYTES = 2_000_000  # ~1 min of opus; a spoken answer is a few seconds

Lang = Literal["hi-IN", "mr-IN", "ta-IN", "en-IN"]

# Small server-side LRU: the same question/option is often replayed (and by many students).
_TTS_CACHE: "OrderedDict[tuple[str, str, float], bytes]" = OrderedDict()
_TTS_CACHE_MAX = 256


def _api_key() -> str:
    return os.getenv("SARVAM_API_KEY", "") or getattr(_cfg, "SARVAM_API_KEY", "") or ""


class TTSRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1200)
    lang: Lang = "hi-IN"
    pace: float = Field(default=1.0, ge=0.5, le=1.5)


@router.get("/status")
async def voice_test_status() -> dict:
    sarvam_ok = bool(_api_key())
    return {
        "tts": True,
        "stt": sarvam_ok,
        "tts_model": TTS_MODEL if sarvam_ok else "edge-neural",
        "stt_model": STT_MODEL if sarvam_ok else None,
    }


@router.post("/tts")
async def voice_test_tts(req: TTSRequest) -> Response:
    key = _api_key()
    if not key:
        from .tts_service import synthesize_natural_speech

        mp3 = await synthesize_natural_speech(req.text, lang=req.lang, pace=req.pace)
        if not mp3:
            raise HTTPException(status_code=400, detail="Empty text for TTS")
        return Response(mp3, media_type="audio/mpeg", headers={"X-TTS-Engine": "edge-neural"})
    cache_key = (req.text, req.lang, round(req.pace, 2))
    if cache_key in _TTS_CACHE:
        _TTS_CACHE.move_to_end(cache_key)
        return Response(_TTS_CACHE[cache_key], media_type="audio/wav", headers={"X-Cache": "hit"})

    import aiohttp

    payload = {
        "text": req.text,
        "target_language_code": req.lang,
        "speaker": VOICE_EN if req.lang == "en-IN" else VOICE_HI,
        "model": TTS_MODEL,
        "pace": req.pace,
        "speech_sample_rate": 22050,
        "enable_preprocessing": True,
    }
    headers = {"api-subscription-key": key, "Content-Type": "application/json"}
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=12)) as http:
            async with http.post(f"{SARVAM_BASE}/text-to-speech", json=payload, headers=headers) as r:
                if r.status != 200:
                    raise HTTPException(status_code=502, detail=f"Sarvam TTS {r.status}: {(await r.text())[:200]}")
                data = await r.json()
    except HTTPException:
        raise
    except Exception as exc:  # network / timeout: the browser falls back to Web Speech
        raise HTTPException(status_code=502, detail=f"Sarvam TTS unavailable: {exc}") from exc
    audios = data.get("audios") or []
    if not audios:
        raise HTTPException(status_code=502, detail="Sarvam TTS returned no audio")
    wav = base64.b64decode(audios[0])
    _TTS_CACHE[cache_key] = wav
    if len(_TTS_CACHE) > _TTS_CACHE_MAX:
        _TTS_CACHE.popitem(last=False)
    return Response(wav, media_type="audio/wav", headers={"X-Cache": "miss"})


@router.post("/stt")
async def voice_test_stt(request: Request, lang: str = "unknown") -> dict:
    """Body: the raw recorded answer (audio/webm, audio/wav, ...). Returns {transcript, language_code}."""
    key = _api_key()
    if not key:
        raise HTTPException(status_code=501, detail="Sarvam STT not configured; use browser speech")
    audio = await request.body()
    if not audio:
        raise HTTPException(status_code=400, detail="empty audio")
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="answer recording too long")
    mime = (request.headers.get("content-type") or "audio/webm").split(";")[0]
    ext = {"audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg", "audio/mpeg": "mp3"}.get(mime, "webm")
    try:
        from sarvamai import AsyncSarvamAI

        client = AsyncSarvamAI(api_subscription_key=key)
        res = await client.speech_to_text.transcribe(
            file=(f"answer.{ext}", audio, mime),
            model=STT_MODEL,
            language_code=lang if lang in ("hi-IN", "mr-IN", "ta-IN", "en-IN") else "unknown",
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Sarvam STT failed: {exc}") from exc
    return {"transcript": res.transcript or "", "language_code": getattr(res, "language_code", None)}
