"""Natural human-like multi-language neural TTS service for VaniSTEM.

Uses Microsoft Edge Neural Voices (`edge-tts`) with expressive Indian voices:
  - en-IN: en-IN-NeerjaExpressiveNeural (warm, expressive Indian English)
  - hi-IN: hi-IN-SwaraNeural (natural Hindi / Hinglish)
  - mr-IN: mr-IN-AarohiNeural (natural Marathi)
  - ta-IN: ta-IN-PallaviNeural (natural Tamil)

Includes natural pacing (-6% conversational teacher speed), thorough LaTeX-to-speech
cleanup, and automatic fallback so mixed-script STEM questions never fail synthesis.
"""

from __future__ import annotations

import hashlib
import re
from collections import OrderedDict

try:
    import edge_tts
    from edge_tts.exceptions import NoAudioReceived
except ImportError:  # pragma: no cover - optional in stripped test envs
    edge_tts = None  # type: ignore[assignment]

    class NoAudioReceived(Exception):  # type: ignore[no-redef]
        pass

VOICE_MAP: dict[str, str] = {
    "en-IN": "en-IN-NeerjaExpressiveNeural",
    "hi-IN": "hi-IN-SwaraNeural",
    "mr-IN": "mr-IN-AarohiNeural",
    "ta-IN": "ta-IN-PallaviNeural",
    "te-IN": "te-IN-ShrutiNeural",
    "bn-IN": "bn-IN-TanishaaNeural",
    "kn-IN": "kn-IN-SapnaNeural",
    "gu-IN": "gu-IN-DhwaniNeural",
    "ml-IN": "ml-IN-SobhanaNeural",
}

FALLBACK_VOICE_MAP: dict[str, str] = {
    "en-IN": "en-IN-NeerjaNeural",
    "hi-IN": "en-IN-NeerjaExpressiveNeural",
    "mr-IN": "hi-IN-SwaraNeural",
    "ta-IN": "en-IN-NeerjaExpressiveNeural",
}

_MAX_CACHE_ITEMS = 128
_AUDIO_CACHE: OrderedDict[str, bytes] = OrderedDict()

_RE_LATEX_FRAC = re.compile(r"\\d?frac\{([^{}]+)\}\{([^{}]+)\}")
_RE_LATEX_TEXT = re.compile(r"\\text\{([^{}]+)\}")
_RE_LATEX_MATRIX = re.compile(r"\\(?:begin|end)\{[a-zA-Z*]+\}")
_RE_LATEX_CMD = re.compile(r"\\([a-zA-Z]+)")
_RE_WHITESPACE = re.compile(r"\s+")
_RE_BIG_O = re.compile(r"\bO\(([^)]+)\)")


def clean_for_natural_speech(text: str) -> str:
    """Convert raw STEM text/LaTeX into natural spoken phrasing with gentle pauses."""
    s = (text or "").strip()
    if not s:
        return ""
    s = _RE_LATEX_MATRIX.sub(" ", s)
    s = s.replace("\\\\", ", ").replace("&", ", ")
    s = _RE_LATEX_TEXT.sub(r" \1 ", s)
    s = _RE_LATEX_FRAC.sub(r" \1 over \2 ", s)
    s = s.replace("\\displaystyle", "").replace("\\left", "").replace("\\right", "")
    s = s.replace("\\lim_{x \\to 0}", "limit as x approaches zero of ")
    s = s.replace("\\lim_{x \\to 2}", "limit as x approaches two of ")
    s = s.replace("\\lim_{h\\to 0}", "limit as h approaches zero of ")
    s = s.replace("\\to", " approaches ")
    s = s.replace("\\cdot", " times ").replace("\\times", " by ").replace("\\implies", ", which implies ")
    s = s.replace("\\iff", ", if and only if, ")
    s = s.replace("\\sum", " sum of ").replace("\\prod", " product of ").replace("\\int", " integral of ")
    s = s.replace("\\sin", " sine ").replace("\\cos", " cosine ").replace("\\det", " determinant of ")
    s = s.replace("\\operatorname{tr}", " trace of ").replace("\\max", " max of ")
    s = s.replace("\\lambda", " lambda ").replace("\\pi", " pi ").replace("\\tau", " tau ")
    s = s.replace("\\theta", " theta ").replace("\\Omega", " ohms ").replace("\\infty", " infinity ")
    s = _RE_LATEX_CMD.sub(r" \1 ", s)
    for sym, word in (
        ("∑", " sum of "),
        ("∏", " product of "),
        ("∫", " integral of "),
        ("∞", " infinity "),
        ("Ω", " ohms "),
        ("λ", " lambda "),
        ("π", " pi "),
        ("τ", " tau "),
        ("θ", " theta "),
        ("×", " times "),
        ("÷", " divided by "),
        ("−", " minus "),
        ("·", " times "),
        ("→", ", gives "),
        ("⇒", ", implies "),
        ("≤", " less than or equal to "),
        ("≥", " greater than or equal to "),
        ("≠", " not equal to "),
        ("°", " degrees "),
        ("½", " half "),
    ):
        s = s.replace(sym, word)
    s = s.replace("$", "").replace("`", "").replace("*", "").replace("{", " ").replace("}", " ").replace("\\", " ")
    s = s.replace("f'(x)", "f prime of x").replace("^2", " squared").replace("^3", " cubed")
    s = s.replace("^n", " to the n").replace("^", " to the power ")
    s = s.replace("_", " ")
    s = _RE_BIG_O.sub(r"order of \1", s)
    s = re.sub(
        r"(?<![,.:;!?])\s+(because|therefore|so that|which means|क्योंकि|इसलिए|म्हणून|कारण|ஏனெனில்|அதனால்)\b",
        r", \1",
        s,
    )
    s = _RE_WHITESPACE.sub(" ", s).strip()
    return s


def _pace_to_rate_str(pace: float) -> str:
    """Convert numeric pace (default 1.0 -> -6% calm teacher tempo) to edge-tts rate string."""
    effective = max(0.6, min(1.5, pace * 0.94))
    pct = round((effective - 1.0) * 100)
    return f"{pct:+d}%"


async def _stream_voice(text: str, voice: str, rate: str) -> bytes:
    if edge_tts is None:
        return b""
    communicate = edge_tts.Communicate(text, voice=voice, rate=rate)
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


async def synthesize_natural_speech(
    text: str,
    lang: str = "en-IN",
    pace: float = 1.0,
) -> bytes:
    """Synthesize natural human-like MP3 audio bytes for the given text and language."""
    spoken = clean_for_natural_speech(text)
    if not spoken:
        return b""

    voice = VOICE_MAP.get(lang, VOICE_MAP["en-IN"])
    rate = _pace_to_rate_str(pace)
    cache_key = hashlib.sha256(f"{voice}|{rate}|{spoken}".encode("utf-8")).hexdigest()

    cached = _AUDIO_CACHE.get(cache_key)
    if cached is not None:
        _AUDIO_CACHE.move_to_end(cache_key)
        return cached

    audio_bytes = b""
    try:
        audio_bytes = await _stream_voice(spoken, voice, rate)
    except NoAudioReceived:
        fallback = FALLBACK_VOICE_MAP.get(lang, "en-IN-NeerjaNeural")
        try:
            audio_bytes = await _stream_voice(spoken, fallback, rate)
        except Exception:
            audio_bytes = b""

    if audio_bytes:
        _AUDIO_CACHE[cache_key] = audio_bytes
        if len(_AUDIO_CACHE) > _MAX_CACHE_ITEMS:
            _AUDIO_CACHE.popitem(last=False)
    return audio_bytes
