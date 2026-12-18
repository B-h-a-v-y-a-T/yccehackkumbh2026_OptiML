"""STEM Brain package for Person 2 (prompts, keyterms, and visual sidecar)."""

from stem_brain.keyterms import (
    DEFAULT_HYBRID_PACK,
    DOMAIN_PACKS,
    MAX_KEYTERMS,
    MAX_TERM_LENGTH,
    KeytermManager,
)
from stem_brain.prompts import (
    STEM_TUTOR_SYSTEM_PROMPT,
    build_tutor_messages,
    sanitize_for_tts,
)

__all__ = [
    "DEFAULT_HYBRID_PACK",
    "DOMAIN_PACKS",
    "KeytermManager",
    "MAX_KEYTERMS",
    "MAX_TERM_LENGTH",
    "STEM_TUTOR_SYSTEM_PROMPT",
    "build_tutor_messages",
    "sanitize_for_tts",
]
