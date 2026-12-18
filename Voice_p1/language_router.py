"""Zero-crash STT->TTS language safety router.

saaras:v4 can detect ~23 language codes; bulbul:v4-flash has v4 personas for
only 9. Anything outside that whitelist is mapped to hi-IN (or en-IN if the
reply is Latin-dominant) so TTS never returns HTTP 400.
"""

from __future__ import annotations

import unicodedata

TTS_V4_LANGUAGES: frozenset[str] = frozenset(
    {"hi-IN", "en-IN", "mr-IN", "bn-IN", "gu-IN", "kn-IN", "pa-IN", "ta-IN", "te-IN"}
)

# Languages a single Devanagari+Latin socket pronounces natively: no switch needed.
DEVANAGARI_LATIN_FAMILY: frozenset[str] = frozenset({"hi-IN", "mr-IN", "en-IN"})

_SCRIPT_TO_LANG = {
    "TAMIL": "ta-IN",
    "TELUGU": "te-IN",
    "KANNADA": "kn-IN",
    "BENGALI": "bn-IN",
    "GUJARATI": "gu-IN",
    "GURMUKHI": "pa-IN",
}


def normalize_lang_code(code: str | None) -> str | None:
    if not code:
        return None
    code = code.strip()
    if not code or code.lower() == "unknown":
        return None
    if "-" not in code and len(code) == 2:
        code = f"{code.lower()}-IN"
    lang, _, region = code.partition("-")
    code = f"{lang.lower()}-{region.upper()}"
    if code == "or-IN":
        code = "od-IN"
    return code


def script_profile(text: str) -> dict[str, int]:
    """Count letters per Unicode script name (LATIN, DEVANAGARI, TAMIL ...)."""
    counts: dict[str, int] = {}
    for ch in text:
        if not ch.isalpha():
            continue
        try:
            name = unicodedata.name(ch)
        except ValueError:
            continue
        script = name.split(" ", 1)[0]
        counts[script] = counts.get(script, 0) + 1
    return counts


def is_latin_dominant(text: str) -> bool:
    prof = script_profile(text)
    total = sum(prof.values())
    if total == 0:
        return False
    return prof.get("LATIN", 0) / total >= 0.7


def dominant_indic_script_lang(text: str) -> str | None:
    prof = script_profile(text)
    best, best_n = None, 0
    for script, lang in _SCRIPT_TO_LANG.items():
        n = prof.get(script, 0)
        if n > best_n:
            best, best_n = lang, n
    return best


def resolve_tts_language(detected_lang: str | None, transcript: str) -> str:
    """Return a bulbul:v4-flash-safe language code. Never raises."""
    try:
        code = normalize_lang_code(detected_lang)
        if code in TTS_V4_LANGUAGES:
            # Script evidence wins over a wrong tag (e.g. tag hi-IN but Tamil text).
            script_lang = dominant_indic_script_lang(transcript or "")
            if script_lang and script_lang != code and code in DEVANAGARI_LATIN_FAMILY:
                return script_lang
            return code
        script_lang = dominant_indic_script_lang(transcript or "")
        if script_lang:
            return script_lang
        if is_latin_dominant(transcript or ""):
            return "en-IN"
        return "hi-IN"
    except Exception:  # absolute safety net
        return "hi-IN"


def needs_socket_switch(current_tts_lang: str, target_lang: str) -> bool:
    """True only when moving outside the Devanagari+Latin family."""
    if current_tts_lang == target_lang:
        return False
    if current_tts_lang in DEVANAGARI_LATIN_FAMILY and target_lang in DEVANAGARI_LATIN_FAMILY:
        return False
    return True
