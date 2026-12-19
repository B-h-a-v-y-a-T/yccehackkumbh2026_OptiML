"""Transcript hygiene: keyterm cleaning, noise-transcript filter, sleep intent."""

from __future__ import annotations

import re
import unicodedata
from typing import Iterable

import config


def clean_keyterms(
    terms: Iterable[str] | None,
    max_terms: int = config.MAX_KEYTERMS,
    max_chars: int = config.MAX_KEYTERM_CHARS,
) -> list[str]:
    """Strip, drop empties, truncate to max_chars, case-insensitive dedupe, cap count."""
    out: list[str] = []
    seen: set[str] = set()
    for raw in terms or []:
        if not isinstance(raw, str):
            continue
        term = " ".join(raw.split())[:max_chars].strip()
        if not term:
            continue
        key = term.casefold()
        if key in seen:
            continue
        seen.add(key)
        out.append(term)
        if len(out) >= max_terms:
            break
    return out


def is_meaningful_transcript(text: str | None) -> bool:
    """False for empty, whitespace-only, or punctuation/symbol-only transcripts."""
    if not text:
        return False
    for ch in text:
        cat = unicodedata.category(ch)
        # Letters (L*), numbers (N*) and combining marks (M*: Indic matras) count as content.
        if cat[0] in ("L", "N"):
            return True
    return False


# Keep word chars AND every Indic-block char (vowel signs/viramas are not \w in Python); drop dandas.
_PUNCT_RE = re.compile(r"[^\w\s\u0900-\u0DFF]|[\u0964\u0965]", re.UNICODE)

# Devanagari spellings STT may emit for the sleep phrases in codemix mode.
_DEVANAGARI_ALIASES = {
    "एडी": "edi",
    "ईडी": "edi",
    "बाय": "bye",
    "थैंक यू": "thank you",
    "थैंक्यू": "thank you",
    "स्लीप": "sleep",
    "पॉज़": "pause",
    "पॉज": "pause",
    "स्टॉप सेशन": "stop session",
}


def normalize_for_intent(text: str) -> str:
    t = text.casefold()
    for k, v in _DEVANAGARI_ALIASES.items():
        t = t.replace(k, v)
    t = _PUNCT_RE.sub(" ", t)
    t = t.replace("eddie", "edi").replace("eddy", "edi").replace("edy", "edi")
    words = []
    for w in t.split():
        # STT spellings of "Edi" ("by AD", "bye Addy", "bye I D") and of "bye".
        if w in _EDI_SPELLINGS:
            w = "edi"
        elif w in ("by", "bai", "buy", "बाय") and (not words or words[-1] in ("bye", "ok", "okay")):
            w = "bye"  # only utterance-initial: "by AD." yes, "Dijkstra by Edi" no
        words.append(w)
    t = " ".join(words)
    t = t.replace("good bye", "goodbye").replace("i d", "edi").replace("a d", "edi")
    return " ".join(t.split())


_EDI_SPELLINGS = frozenset({"ad", "adi", "addy", "ady", "aidy", "addie", "edie", "idi", "id", "ed", "edhi", "एडी", "ईडी", "एडि", "आईडी"})
# A whole utterance that is just a goodbye ends the session too.
_BARE_GOODBYES = frozenset({"bye", "bye bye", "goodbye", "ok bye", "okay bye", "bye now", "thank you bye", "thanks bye"})


def is_sleep_intent(text: str | None, phrases: Iterable[str] = config.SLEEP_PHRASES) -> bool:
    if not text:
        return False
    norm_text = normalize_for_intent(text)
    if norm_text in _BARE_GOODBYES:
        return True
    norm = f" {norm_text} "
    return any(f" {p} " in norm for p in phrases)


def strip_markdown_for_speech(text: str) -> str:
    """Last-line defence if the LLM ever emits Markdown symbols."""
    text = re.sub(r"[*#`_~]+", "", text)
    text = re.sub(r"^\s*[-•]\s+", "", text, flags=re.MULTILINE)
    text = re.sub(r"^\s*\d+[.)]\s+", "", text, flags=re.MULTILINE)
    text = text.replace("$", "")
    return text


# ---------------------------------------------------------------- noise / backchannel / wake-only
# Live logs showed "Edi" said mid-session transcribed as "I ID", "I AD", "Eddie",
# and room chatter/backchannels like "Hello", "haan" each starting a new turn.
_WAKE_ONLY_RE = re.compile(
    r"^\s*(hey\s+|hi\s+|हे\s+)?(edi|eddie|eddy|edie|ed|i\s*id|i\s*ad|i\s*d|a\s*d|ady|adi|aidi|एडी|ईडी|एडि|आईडी)\s*$",
    re.IGNORECASE,
)
_WAKE_PREFIX_RE = re.compile(
    r"^\s*(hey\s+|hi\s+|हे\s+|हाय\s+)?(edi|eddie|eddy|edie|i\s*id|i\s*ad|एडी|ईडी|एडि)\b[\s,.!।:-]*",
    re.IGNORECASE,
)
_FILLERS = {
    "hello", "hi", "hey", "haan", "han", "haa", "ha", "hmm", "hm", "hmmm", "umm", "um", "uh", "ok", "okay",
    "achha", "acha", "accha", "theek", "thik", "hai", "yes", "yeah", "ya", "haanji", "ji", "oh", "ah", "right",
    "हाँ", "हां", "हा", "अच्छा", "ठीक", "है", "जी", "हम्म", "ओके", "हेलो", "हो", "बरं", "thank", "you", "thanks",
}


def strip_wake_prefix(text: str) -> str:
    """'Eddie, मुझे linear algebra समझाओ' -> 'मुझे linear algebra समझाओ'."""
    return _WAKE_PREFIX_RE.sub("", text or "", count=1)


def is_wake_only(text: str | None) -> bool:
    if not text:
        return False
    return bool(_WAKE_ONLY_RE.match(_PUNCT_RE.sub(" ", text)))


def is_filler_only(text: str | None) -> bool:
    """True when every word is a backchannel / greeting (no actual question)."""
    if not text:
        return True
    words = _PUNCT_RE.sub(" ", text.casefold()).split()
    return bool(words) and all(w in _FILLERS for w in words)
