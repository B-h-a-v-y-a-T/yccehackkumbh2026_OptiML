"""Central configuration for the Person 1 Voice Core.

Every tunable lives here and can be overridden from `.env` / environment.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # pragma: no cover - dotenv is a hard dep, but keep tests import-safe
    pass


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except ValueError:
        return default


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


ROOT = Path(__file__).resolve().parent

# ---------------------------------------------------------------- keys / mode
SARVAM_API_KEY: str = os.getenv("SARVAM_API_KEY", "")
SARVAM_PRONUNCIATION_DICT_ID: str = os.getenv("SARVAM_PRONUNCIATION_DICT_ID", "").strip()
MODE: str = os.getenv("MODE", "cloud").strip().lower()  # cloud | offline

# ---------------------------------------------------------------- audio
SAMPLE_RATE: int = 16000
CHANNELS: int = 1

# ---------------------------------------------------------------- wake word (sherpa-onnx KWS)
KWS_MODEL_DIR: Path = Path(os.getenv("KWS_MODEL_DIR", ROOT / "models" / "kws"))
KWS_KEYWORDS_FILE: Path = KWS_MODEL_DIR / "keywords.txt"
KWS_KEYWORDS_SCORE: float = _float("KWS_KEYWORDS_SCORE", 1.5)
KWS_KEYWORDS_THRESHOLD: float = _float("KWS_KEYWORDS_THRESHOLD", 0.30)
KWS_NUM_THREADS: int = _int("KWS_NUM_THREADS", 1)
COOLDOWN_MS: int = _int("COOLDOWN_MS", 800)
# Silent frames are still fed to KWS for this long after speech: the streaming
# model needs the frames AFTER the keyword to confirm it.
KWS_SILENCE_TAIL_MS: int = _int("KWS_SILENCE_TAIL_MS", 1000)
RMS_FLOOR: float = _float("RMS_FLOOR", 0.0015)  # float32 normalised; dead digital silence only
WAKE_MIN_SPEECH_RMS: float = _float("WAKE_MIN_SPEECH_RMS", 0.006)  # min recent energy to accept a hit
RING_BUFFER_SECONDS: float = 1.5
POST_WAKE_TAIL_MS: int = _int("POST_WAKE_TAIL_MS", 400)
POST_WAKE_SPEECH_RMS: float = _float("POST_WAKE_SPEECH_RMS", 0.01)
IDLE_SLEEP_SECONDS: float = _float("IDLE_SLEEP_SECONDS", 60.0)
EARCON_DIR: Path = ROOT / "assets"

# Local command spotter (sherpa-onnx, same model as the wake word) for the ACTIVE
# session: "Done" (Terminator commit) and "Bye Edi" (sleep), independent of how
# the cloud STT happens to spell them.
CMD_KWS_ENABLED: bool = _bool("CMD_KWS_ENABLED", True)
CMD_KWS_SCORE: float = _float("CMD_KWS_SCORE", 1.5)
CMD_KWS_THRESHOLD: float = _float("CMD_KWS_THRESHOLD", 0.25)
# A spotted "Done" commits only if the student then stays quiet this long
# (so "done" in the middle of a sentence never sends early).
CMD_DONE_SILENCE_S: float = _float("CMD_DONE_SILENCE_S", 0.3)

SLEEP_PHRASES: tuple[str, ...] = (
    "bye edi",
    "bye bye edi",
    "bye addy",
    "bye adi",
    "goodbye edi",
    "sleep edi",
    "stop session",
    "pause edi",
    "thank you edi",
)

# ---------------------------------------------------------------- voice lock (local speaker verification)
# ERes2Net speaker model (sherpa-onnx, CPU). Do NOT swap for CAM++ (AveragePool
# length bug) or the unpatched wespeaker ResNet34 (missing normalize metadata).
SPEAKER_MODEL_DIR: Path = Path(os.getenv("SPEAKER_MODEL_DIR", ROOT / "models" / "speaker"))
SPEAKER_MODEL_NAME: str = "3dspeaker_speech_eres2net_sv_en_voxceleb_16k.onnx"
SPEAKER_MODEL_PATH: Path = SPEAKER_MODEL_DIR / SPEAKER_MODEL_NAME
SPEAKER_NUM_THREADS: int = _int("SPEAKER_NUM_THREADS", 1)
# 0.40: browser-recorded enrollment vs WebRTC (Opus) live audio lowers same-speaker
# scores; ERes2Net different-speaker scores sit well below this.
VOICE_LOCK_THRESHOLD: float = _float("VOICE_LOCK_THRESHOLD", 0.40)  # cosine to the enrolled centroid
VOICE_LOCK_SAMPLE_S: float = _float("VOICE_LOCK_SAMPLE_S", 1.0)  # voiced audio before the first window is scored
VOICE_LOCK_WINDOW_S: float = _float("VOICE_LOCK_WINDOW_S", 1.5)  # audio per scored window (latest voiced audio)
VOICE_LOCK_HOP_S: float = _float("VOICE_LOCK_HOP_S", 0.5)  # new voiced audio between windows
VOICE_LOCK_MIN_VERIFY_S: float = _float("VOICE_LOCK_MIN_VERIFY_S", 0.55)
VOICE_LOCK_RECENT_GRACE_S: float = _float("VOICE_LOCK_RECENT_GRACE_S", 3.0)
VOICE_LOCK_WAIT_TIMEOUT_S: float = _float("VOICE_LOCK_WAIT_TIMEOUT_S", 0.8)
# Strict (default): when My Voice Only is on, a turn that could not be scored
# (timeout / embedder error) is BLOCKED instead of allowed. Fail-open let other
# people's voices through whenever scoring lagged.
VOICE_LOCK_STRICT: bool = _bool("VOICE_LOCK_STRICT", True)
VOICE_LOCK_ENROLL_MIN_RMS: float = _float("VOICE_LOCK_ENROLL_MIN_RMS", 0.008)
VOICE_LOCK_SPEECH_RMS: float = _float("VOICE_LOCK_SPEECH_RMS", 0.01)  # absolute floor for "voiced"
VOICE_LOCK_NOISE_RATIO: float = _float("VOICE_LOCK_NOISE_RATIO", 2.5)  # voiced = this x the tracked noise floor
# Live adaptation: confident matches nudge the voiceprint toward the call's
# audio channel, never further than ADAPT_MAX_DRIFT from the enrolled voice.
VOICE_LOCK_ADAPT: bool = _bool("VOICE_LOCK_ADAPT", True)
VOICE_LOCK_ADAPT_RATE: float = _float("VOICE_LOCK_ADAPT_RATE", 0.2)
VOICE_LOCK_ADAPT_MARGIN: float = _float("VOICE_LOCK_ADAPT_MARGIN", 0.05)
VOICE_LOCK_ADAPT_MIN_ANCHOR: float = _float("VOICE_LOCK_ADAPT_MIN_ANCHOR", 0.75)
VOICEPRINT_TTL_S: float = _float("VOICEPRINT_TTL_S", 1800.0)  # unattached tokens expire after 30 min

# ---------------------------------------------------------------- turn taking / VAD
# manual = local Silero VAD marks speech start/end for Sarvam (fast, default).
# vad    = Sarvam server-side VAD decides turns (measured 2 s start / 5 s end lag).
# Delay (ms) applied to audio sent to Sarvam under manual endpointing so the
# speech_start marker always arrives before the first syllable (see sarvam_stt_live).
STT_PREROLL_MS: int = _int("STT_PREROLL_MS", 450)
STT_ENDPOINTING: str = os.getenv("STT_ENDPOINTING", "manual").strip().lower()
NOISY_HALL_MIN_WORDS_MODE: bool = _bool("NOISY_HALL_MIN_WORDS_MODE", False)
TURN_STOP_TIMEOUT_S: float = _float("TURN_STOP_TIMEOUT_S", 0.3)  # resume window after VAD stop
# Safety net only. 1.5 s fired before slow STT finals (up to 2.3 s seen) and broke turns.
USER_TURN_STOP_TIMEOUT_S: float = _float("USER_TURN_STOP_TIMEOUT_S", 4.0)
VAD_THRESHOLD: float = _float("VAD_THRESHOLD", 0.7)  # Silero confidence; 0.5 fired on room chatter
VAD_MIN_SPEECH_MS: int = _int("VAD_MIN_SPEECH_MS", 120)
VAD_MIN_VOLUME: float = _float("VAD_MIN_VOLUME", 0.7)  # ignore distant/quiet voices
CONTEXT_MAX_MESSAGES: int = _int("CONTEXT_MAX_MESSAGES", 12)
# ---------------------------------------------------------------- background-noise suppressor (Person 4)
# Adaptive soft noise gate before STT + live Silero VAD tightening from the room's
# measured noise floor (fallback_eval NOISE_PROFILES / recommend_vad_params).
NOISE_SUPPRESSOR_ENABLED: bool = _bool("NOISE_SUPPRESSOR_ENABLED", True)
NOISE_GATE_ATTENUATION_DB: float = _float("NOISE_GATE_ATTENUATION_DB", 24.0)  # cut applied to background-only audio
NOISE_GATE_HANGOVER_MS: int = _int("NOISE_GATE_HANGOVER_MS", 300)  # keep gate open across short pauses
NOISE_FLOOR_WINDOW_S: float = _float("NOISE_FLOOR_WINDOW_S", 4.0)  # rolling window for the ambient estimate
NOISE_ADAPTIVE_VAD: bool = _bool("NOISE_ADAPTIVE_VAD", True)  # tighten Silero VAD in loud rooms (never loosens)
VAD_SILENCE_MS: int = _int("VAD_SILENCE_MS", 400)  # + 0.3 s resume window keeps split phrases in one turn

# ---------------------------------------------------------------- terminator ("done") mode
TERMINATOR_MODE_DEFAULT: bool = _bool("TERMINATOR_MODE_DEFAULT", False)
TERMINATOR_MAX_TURN_SECONDS: float = _float("TERMINATOR_MAX_TURN_SECONDS", 180.0)
TERMINATOR_WARN_BEFORE_SECONDS: float = _float("TERMINATOR_WARN_BEFORE_SECONDS", 15.0)
TERMINATOR_CONFIRM_S: float = _float("TERMINATOR_CONFIRM_S", 0.0)
TERMINATOR_COMMIT_FINAL_WAIT_S: float = _float("TERMINATOR_COMMIT_FINAL_WAIT_S", 0.4)

# ---------------------------------------------------------------- Sarvam models
STT_MODEL: str = "saaras:v4"
STT_MODE: str = "codemix"
STT_STREAM_TYPE: str = "fast"
# Optional context hint for saaras:v4. OFF by default: an English prompt biased
# the decoder to English/Roman script (every final came back en-IN + Latin,
# "Ha are Ohm's law aahe"), which destroys the script signal we detect on.
STT_PROMPT: str = os.getenv("STT_PROMPT", "").strip()
LLM_MODEL: str = "sarvam-105b-conversations"
LLM_TEMPERATURE: float = 0.6
LLM_MAX_TOKENS: int = _int("LLM_MAX_TOKENS", 260)
TTS_MODEL: str = "bulbul:v4-flash"
TTS_VOICE: str = os.getenv("TTS_VOICE", "aparna_hi_customer")
TTS_VOICE_EN: str = os.getenv("TTS_VOICE_EN", "simran_en_customer")
TTS_LANGUAGE: str = "hi-IN"
TTS_MIN_BUFFER_SIZE: int = 30
TTS_MAX_CHUNK_LENGTH: int = _int("TTS_MAX_CHUNK_LENGTH", 100)  # smaller first chunk -> faster first audio
TTS_STALL_TIMEOUT_S: float = _float("TTS_STALL_TIMEOUT_S", 10.0)
ENABLE_MULTI_SCRIPT_TTS_POOL: bool = _bool("ENABLE_MULTI_SCRIPT_TTS_POOL", False)
MULTI_SCRIPT_POOL_LANGS: tuple[str, ...] = ("ta-IN", "te-IN", "kn-IN")

# ---------------------------------------------------------------- keyterms
MAX_KEYTERMS: int = 50
MAX_KEYTERM_CHARS: int = 64

# ---------------------------------------------------------------- sidecar / reconnect
# Person 2 visual sidecar: Tier-2 LLM card for topics without a preset card.
# One extra small LLM call on such turns; set SIDECAR_LLM_CARDS=false to save quota.
SIDECAR_LLM_CARDS: bool = os.getenv("SIDECAR_LLM_CARDS", "true").strip().lower() in ("1", "true", "yes")
SIDECAR_CARD_LLM_TIMEOUT_S: float = _float("SIDECAR_CARD_LLM_TIMEOUT_S", 7.5)
# Outer guard on the whole sidecar. It MUST outlast the card LLM (plus its
# deterministic fallback): at 3 s it killed every Tier-2 card, so the board kept
# showing the previous question's explanation. The task is detached and is
# cancelled on barge-in, so a longer budget never delays the voice.
SIDECAR_TIMEOUT_S: float = _float("SIDECAR_TIMEOUT_S", SIDECAR_CARD_LLM_TIMEOUT_S + 1.5)
RECONNECT_BASE_DELAY_S: float = 0.25
RECONNECT_MAX_DELAY_S: float = 8.0
RECONNECT_MAX_ATTEMPTS: int = 8

# ---------------------------------------------------------------- logging
LOG_DIR: Path = ROOT / "logs"
METRICS_FILE: Path = LOG_DIR / "session_metrics.jsonl"

# ---------------------------------------------------------------- offline parachute
OFFLINE_WHISPER_MODEL: str = os.getenv("OFFLINE_WHISPER_MODEL", "tiny")
OFFLINE_PIPER_VOICE: str = os.getenv("OFFLINE_PIPER_VOICE", "")  # path to .onnx voice
