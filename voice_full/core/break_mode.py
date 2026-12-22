"""Framework-free "Take a break Edi" voice pause: phrase matching and RTVI events.

Always on (independent of Calm Mode and of Walkie-Talkie "done" mode). A break
is NOT standby and NOT the end of the session: the whiteboard card, mastery
data, LLM history and teaching mode all stay in memory; tutor audio is held and
transcripts are ignored until the student resumes.
"""

from __future__ import annotations

import unicodedata
from typing import Any

from core import events
from core.text_utils import is_wake_only, normalize_for_intent

BREAK_STATE_EVENT = "session_break_state"

BREAK_PHRASES: tuple[str, ...] = (
    # English / Hinglish
    "take a break edi",
    "edi take a break",
    "pause edi",
    "edi pause",
    "break chahiye edi",
    "edi break chahiye",
    # Hindi / Marathi (Devanagari)
    "थाम्ब एडी",
    "ब्रेक घे एडी",
    "ब्रेक चाहिए एडी",
    "रुको एडी",
)

RESUME_PHRASES: tuple[str, ...] = (
    "hey edi",
    "resume edi",
    "edi resume",
    "i'm back edi",
    "im back edi",
    "chalo shuru karte hain edi",
    "चला सुरू करूया एडी",
)

# A command may carry a little extra ("okay take a break Edi please"), but a long
# sentence that merely contains the words ("can a plant take a break Edi...") is a question.
_MAX_EXTRA_WORDS = 2


def _norm_tokens(text: str) -> tuple[str, ...]:
    # NFKC first (full-width / compatibility forms), then the shared intent
    # normaliser: casefold, punctuation, and STT spellings of "Edi" ("Eddie", "एडी").
    return tuple(normalize_for_intent(unicodedata.normalize("NFKC", text or "")).split())


_BREAK_COMPILED = [(p, _norm_tokens(p)) for p in BREAK_PHRASES]
_RESUME_COMPILED = [(p, _norm_tokens(p)) for p in RESUME_PHRASES]


def _contains(tokens: tuple[str, ...], phrase: tuple[str, ...]) -> bool:
    n = len(phrase)
    return any(tokens[i : i + n] == phrase for i in range(len(tokens) - n + 1))


def _match(text: str | None, compiled: list[tuple[str, tuple[str, ...]]]) -> str | None:
    tokens = _norm_tokens(text or "")
    if not tokens:
        return None
    for phrase, p_toks in compiled:
        if p_toks and len(tokens) <= len(p_toks) + _MAX_EXTRA_WORDS and _contains(tokens, p_toks):
            return phrase
    return None


def match_break_phrase(text: str | None) -> str | None:
    """The break phrase the utterance is, or None."""
    return _match(text, _BREAK_COMPILED)


def match_resume_phrase(text: str | None) -> str | None:
    """While on break: a resume phrase, or a bare "Edi" (STT often drops the "hey")."""
    hit = _match(text, _RESUME_COMPILED)
    if hit is None and text and is_wake_only(text):
        return "edi"
    return hit


def break_state_event(turn_id: int, on_break: bool, source: str) -> dict[str, Any]:
    return {
        "type": BREAK_STATE_EVENT,
        "turn_id": turn_id,
        "ts_ms": events.now_ms(),
        "on_break": bool(on_break),
        "source": source,
    }
