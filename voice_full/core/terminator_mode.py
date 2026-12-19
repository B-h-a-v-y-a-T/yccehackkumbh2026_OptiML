"""Framework-free Terminator Mode logic: 11-language "Done" detector, keyterm boost & draft buffer.

Zero Pipecat imports so every STEM guard, negation block, phonetic fallback,
11-language rule, and safety-cap calculation is 100% unit-testable in isolation.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from typing import Iterable

import config
from core.text_utils import clean_keyterms, is_meaningful_transcript

# Boosted to the front of Sarvam saaras:v4 keyterms while Terminator Mode is ON
# so 50 STEM terms never drown out "done" / vernacular terminators.
TERMINATOR_KEYTERMS: tuple[str, ...] = ("done", "I'm done", "all done", "डन", "हो गया", "झालं")

# Punctuation replaced with spaces during Unicode tokenisation (never uses `\b`,
# which breaks on Indic matras/viramas/anusvara in Python regex).
_SPLIT_PUNCT_CHARS = frozenset(".,!?:;।॥…-—–\"“”‘()[]{}/\\|")
_CLEAN_TAIL_RE = re.compile(r"[\s,;:\-—–।॥…]+$")

# Harmless trailing politeness/filler tokens stripped when checking utterance end.
_TRAILING_FILLERS: frozenset[str] = frozenset(
    {
        "ok",
        "okay",
        "ji",
        "जी",
        "hai",
        "है",
        "na",
        "ना",
        "please",
        "pls",
        "bhai",
        "yaar",
        "sir",
        "boss",
        "अच्छा",
        "ठीक",
        "हो",
    }
)

# Optional leading fillers allowed around standalone triggers (e.g. "ok done", "haan हो गया").
_LEADING_FILLERS: frozenset[str] = frozenset(
    {
        "ok",
        "okay",
        "ओके",
        "ఓకే",
        "ಓಕೆ",
        "ওকে",
        "ઓકે",
        "ਓਕੇ",
        "ഓക്കേ",
        "ଓକେ",
        "haan",
        "han",
        "haa",
        "ha",
        "हाँ",
        "हां",
        "हा",
        "अच्छा",
        "accha",
        "achha",
        "acha",
        "ठीक",
        "theek",
        "thik",
        "ji",
        "जी",
        "sir",
        "yaar",
        "bhai",
        "bas",
        "बस",
        "हो",
    }
)

# Hard negation guard across all 11 languages: if the token right before a
# candidate terminator is any of these, NEVER trigger.
_NEGATION_PREV_WORDS: frozenset[str] = frozenset(
    {
        "not",
        "isn't",
        "isnt",
        "aren't",
        "arent",
        "haven't",
        "havent",
        "don't",
        "dont",
        "didn't",
        "didnt",
        "won't",
        "wont",
        "no",
        "never",
        "nahi",
        "nahin",
        "na",
        "नहीं",
        "नही",
        "नाही",
        "இல்லை",
        "కాదు",
        "ಇಲ್ಲ",
        "না",
        "નથી",
        "ਨਹੀਂ",
        "അല്ല",
        "ନାହିଁ",
    }
)

# Tier A — unambiguous multi-word & native "finished" terminators (immediate=True).
_TIER_A_PHRASES: tuple[str, ...] = (
    # English (en-IN)
    "i'm done",
    "i am done",
    "im done",
    "all done",
    "ok done",
    "okay done",
    "done now",
    "that's all",
    "thats all",
    "that is all",
    "i'm finished",
    "i am finished",
    "over and out",
    # Hindi (hi-IN)
    "डन है",
    "ओके डन",
    "बस हो गया",
    "मेरा हो गया",
    "हो गया डन",
    "बस इतना ही",
    "हो गया सेंड करो",
    "bas ho gaya",
    "mera ho gaya",
    "bas itna hi",
    "ok ho gaya",
    "done hai",
    # Marathi (mr-IN)
    "माझं झालं",
    "माझे झाले",
    "बस झालं",
    "बस झाले",
    "झालं डन",
    "झाले डन",
    "ओके झालं",
    "mazha zhala",
    "maza zala",
    "bas zhala",
    "bas zala",
    "zhala done",
    # Tamil (ta-IN)
    "முடிஞ்சிடுச்சு",
    "முடிச்சிட்டேன்",
    "அவ்வளவுதான்",
    "ஓகே டன்",
    "mudinjiduchu",
    "mudichitten",
    "avvalavuthaan",
    "avlo dhaan",
    # Telugu (te-IN)
    "అయిపోయిందండి",
    "నేను పూర్తి చేశాను",
    "అంతే చాలు",
    "ఓకే డన్",
    "ayipoyindi done",
    "anthe chaalu",
    # Kannada (kn-IN)
    "ಮುಗಿದಿದೆ",
    "ನನ್ನದು ಆಯ್ತು",
    "ಅಷ್ಟೇ ಸಾಕು",
    "ಓಕೆ ಡನ್",
    "ashte saaku",
    "nannadu aaytu",
    # Bengali (bn-IN)
    "হয়ে গেছে",
    "হয়ে গিয়েছে",
    "আমার হয়ে গেছে",
    "ব্যাস এইটুকুই",
    "ওকে ডান",
    "hoye geche",
    "amar hoye geche",
    "bas eitukui",
    # Gujarati (gu-IN)
    "મારું થઈ ગયું",
    "બસ આટલું જ",
    "પૂરું થઈ ગયું",
    "ઓકે ડન",
    "maru thai gayu",
    "bas aatlu j",
    "puru thai gayu",
    # Punjabi (pa-IN)
    "ਮੇਰਾ ਹੋ ਗਿਆ",
    "ਬਸ ਇੰਨਾ ਹੀ",
    "ਹੋ ਗਿਆ ਜੀ",
    "ਓਕੇ ਡਨ",
    "mera ho gaya",
    "bas inna hi",
    "ho giya ji",
    # Malayalam (ml-IN)
    "എന്റെ കഴിഞ്ഞു",
    "അത്രയേ ഉള്ളൂ",
    "ഓക്കേ ഡൺ",
    "ente kazhinju",
    "athraye ullu",
    # Odia (od-IN)
    "ମୋର ହୋଇଗଲା",
    "ବସ୍ ଏତିକି",
    "ଓକେ ଡନ୍",
    "mora hoigala",
    "bas etiki",
)

# Tier B — explicit "done" loanword across all 11 scripts.
# Standalone -> immediate=True; attached -> STEM-guarded confirm window (immediate=False).
_TIER_B_DONE_TOKENS: tuple[str, ...] = (
    "done",
    "डन",
    "டன்",
    "డన్",
    "ಡನ್",
    "ডান",
    "ડન",
    "ਡਨ",
    "ഡൺ",
    "ഡൻ",
    "ଡନ୍",
)

# STEM & grammar cue words that block an attached bare Tier B "done".
_BARE_DONE_GUARD_WORDS: frozenset[str] = frozenset(
    {
        "work",
        "net",
        "total",
        "virtual",
        "mechanical",
        "electrical",
        "heat",
        "is",
        "are",
        "was",
        "were",
        "be",
        "being",
        "been",
        "get",
        "gets",
        "got",
        "getting",
        "have",
        "has",
        "had",
        "already",
        "well",
        "easily",
        "usually",
        "normally",
        "actually",
        "correctly",
        "properly",
        "manually",
        "automatically",
        "this",
        "that",
        "it",
        "something",
        "nothing",
        "anything",
        "everything",
        "what",
        "how",
        "why",
        "when",
        "where",
        "just",
        "almost",
        "half",
        "nearly",
        "barely",
    }
)

# Tier C — standalone-only vernacular "done" words & saaras:v4 phonetic near-matches.
# Matched ONLY when utterance is standalone AND has_existing_draft=True.
_TIER_C_STANDALONE_PHRASES: tuple[str, ...] = (
    # Hindi
    "हो गया",
    "हो गया है",
    "खत्म",
    "ho gaya",
    "hogaya",
    "ho gya",
    "khatam",
    # Marathi
    "झालं",
    "झाले",
    "झालंय",
    "संपलं",
    "zhala",
    "zala",
    "jhala",
    "zhale",
    "sampla",
    # Tamil
    "முடிந்தது",
    "முடிஞ்சது",
    "போதும்",
    "mudinthathu",
    "mudinjathu",
    # Telugu
    "అయిపోయింది",
    "పూర్తయింది",
    "అంతే",
    "చాలు",
    "ayipoyindi",
    "aipoyindi",
    "anthe",
    # Kannada
    "ಆಯ್ತು",
    "ಆಯಿತು",
    "ಮುಗೀತು",
    "ಮುಗಿಯಿತು",
    "ಅಷ್ಟೇ",
    "aaytu",
    "mugitu",
    "mugiyitu",
    "ashte",
    # Bengali
    "শেষ",
    "ব্যাস",
    "shesh",
    # Gujarati
    "થઈ ગયું",
    "થઇ ગયું",
    "પૂરું",
    "thai gayu",
    "thay gayu",
    # Punjabi
    "ਹੋ ਗਿਆ",
    "ਖਤਮ",
    "ho giya",
    # Malayalam
    "കഴിഞ്ഞു",
    "തീർന്നു",
    "kazhinju",
    "theernnu",
    # Odia
    "ହୋଇଗଲା",
    "ସରିଗଲା",
    "hoigala",
    "sarigala",
    # English standalone synonyms
    "finished",
    "send",
    "over",
    # Phonetic saaras:v4 near-matches for "Done"
    "dan",
    "don",
    "dun",
    "dhan",
    "dann",
    "दन",
    "धन",
    "डन्",
    "डान",
    "डॉन",
)


def _tokenize_with_spans(text: str) -> list[tuple[str, int, int]]:
    """Unicode-safe tokenizer preserving internal apostrophes (`i'm`, `that's`)."""
    out: list[tuple[str, int, int]] = []
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch.isspace() or ch in _SPLIT_PUNCT_CHARS:
            i += 1
            continue
        start = i
        while i < n and not text[i].isspace() and text[i] not in _SPLIT_PUNCT_CHARS:
            i += 1
        end = i
        # Trim outer straight/curly apostrophes while keeping internal ones.
        while start < end and text[start] in "'’":
            start += 1
        while end > start and text[end - 1] in "'’":
            end -= 1
        if start < end:
            tok = text[start:end].replace("’", "'").casefold()
            out.append((tok, start, end))
    return out


def _compile_phrase_tokens(phrases: Iterable[str]) -> list[tuple[str, tuple[str, ...]]]:
    pairs = []
    for p in phrases:
        toks = tuple(t for t, _, _ in _tokenize_with_spans(p))
        if toks:
            pairs.append((p, toks))
    # Match longest phrases first so "i'm done" / "हो गया डन" beat shorter suffixes.
    pairs.sort(key=lambda item: len(item[1]), reverse=True)
    return pairs


_TIER_A_COMPILED = _compile_phrase_tokens(_TIER_A_PHRASES)
_TIER_B_COMPILED = _compile_phrase_tokens(_TIER_B_DONE_TOKENS)
_TIER_C_COMPILED = _compile_phrase_tokens(_TIER_C_STANDALONE_PHRASES)


@dataclass
class TerminatorResult:
    matched: bool
    immediate: bool
    cleaned_text: str
    trigger: str | None = None


_STANDALONE_FILLER_OR_DONE: frozenset[str] = _LEADING_FILLERS | frozenset(_TIER_B_DONE_TOKENS)


def _is_filler_prefix(tokens: list[tuple[str, int, int]]) -> bool:
    return all(tok in _STANDALONE_FILLER_OR_DONE for tok, _, _ in tokens)


def _trailing_filler_candidates(tokens: list[tuple[str, int, int]]) -> list[list[tuple[str, int, int]]]:
    """Return token slices stripping 0, 1, 2... harmless trailing fillers (longest first),
    so 'done hai ji' matches Tier A 'done hai' (immediate=True) before bare 'done'."""
    out = [tokens]
    end = len(tokens)
    while end > 1 and tokens[end - 1][0] in _TRAILING_FILLERS:
        end -= 1
        out.append(tokens[:end])
    return out


def _match_suffix(tokens: list[tuple[str, int, int]], phrase_toks: tuple[str, ...]) -> int | None:
    plen = len(phrase_toks)
    if len(tokens) < plen:
        return None
    start = len(tokens) - plen
    if all(tokens[start + k][0] == phrase_toks[k] for k in range(plen)):
        return start
    return None


def _extract_cleaned(raw: str, tokens: list[tuple[str, int, int]], cut_idx: int) -> str:
    if cut_idx <= 0:
        return ""
    last_end = tokens[cut_idx - 1][2]
    return _CLEAN_TAIL_RE.sub("", raw[:last_end]).strip()


def extract_terminator(text: str | None, *, has_existing_draft: bool = False) -> TerminatorResult:
    """Detect an end-of-utterance Terminator Mode trigger across all 11 languages."""
    raw = (text or "").strip()
    if not raw:
        return TerminatorResult(matched=False, immediate=False, cleaned_text="", trigger=None)

    all_tokens = _tokenize_with_spans(raw)
    if not all_tokens:
        return TerminatorResult(matched=False, immediate=False, cleaned_text="", trigger=None)

    # Try every trailing-filler trim (longest first) so e.g. "done hai ji"
    # matches Tier A "done hai" (immediate=True) instead of stripping down to bare "done".
    candidates = _trailing_filler_candidates(all_tokens)

    # 1. Tier A — Unambiguous multi-word & native finished terminators (immediate=True).
    for toks in candidates:
        for phrase, p_toks in _TIER_A_COMPILED:
            cut = _match_suffix(toks, p_toks)
            if cut is None:
                continue
            prev = toks[cut - 1][0] if cut > 0 else ""
            if prev in _NEGATION_PREV_WORDS:
                return TerminatorResult(matched=False, immediate=False, cleaned_text=raw, trigger=None)
            kept = toks[:cut]
            cleaned = "" if _is_filler_prefix(kept) else _extract_cleaned(raw, toks, cut)
            return TerminatorResult(matched=True, immediate=True, cleaned_text=cleaned, trigger=phrase)

    # 2. Tier B — Explicit "Done" loanword in all 11 scripts.
    for toks in candidates:
        for phrase, p_toks in _TIER_B_COMPILED:
            cut = _match_suffix(toks, p_toks)
            if cut is None:
                continue
            prev = toks[cut - 1][0] if cut > 0 else ""
            if prev in _NEGATION_PREV_WORDS:
                return TerminatorResult(matched=False, immediate=False, cleaned_text=raw, trigger=None)
            kept = toks[:cut]
            if _is_filler_prefix(kept):
                # Standalone "Done" / "डन" / "ok done" -> immediate=True (0 ms wait!).
                return TerminatorResult(matched=True, immediate=True, cleaned_text="", trigger=phrase)
            if prev in _BARE_DONE_GUARD_WORDS:
                return TerminatorResult(matched=False, immediate=False, cleaned_text=raw, trigger=None)
            return TerminatorResult(
                matched=True,
                immediate=False,
                cleaned_text=_extract_cleaned(raw, toks, cut),
                trigger=phrase,
            )

    # 3. Tier C — Standalone-only vernacular "done" & phonetic mishearings (draft must be open).
    if has_existing_draft:
        for toks in candidates:
            for phrase, p_toks in _TIER_C_COMPILED:
                cut = _match_suffix(toks, p_toks)
                if cut is None:
                    continue
                prev = toks[cut - 1][0] if cut > 0 else ""
                if prev in _NEGATION_PREV_WORDS:
                    return TerminatorResult(matched=False, immediate=False, cleaned_text=raw, trigger=None)
                kept = toks[:cut]
                if _is_filler_prefix(kept):
                    return TerminatorResult(matched=True, immediate=True, cleaned_text="", trigger=phrase)

    return TerminatorResult(matched=False, immediate=False, cleaned_text=raw, trigger=None)


def merge_terminator_keyterms(
    terms: Iterable[str],
    enabled: bool,
    max_terms: int = config.MAX_KEYTERMS,
) -> list[str]:
    """Pin TERMINATOR_KEYTERMS to the front while Terminator Mode is ON; remove when OFF."""
    clean_base = clean_keyterms(terms, max_terms=max_terms)
    term_set = {t.casefold() for t in TERMINATOR_KEYTERMS}
    stripped = [t for t in clean_base if t.casefold() not in term_set]
    if not enabled:
        return stripped[:max_terms]
    return clean_keyterms([*TERMINATOR_KEYTERMS, *stripped], max_terms=max_terms)


@dataclass
class TerminatorDraftBuffer:
    """Accumulates finalized speech chunks across long pauses inside one turn."""

    is_open: bool = False
    chunks: list[str] = field(default_factory=list)
    opened_at: float | None = None
    warning_emitted: bool = False

    @property
    def text(self) -> str:
        return " ".join(self.chunks)

    def append(self, text: str, now: float | None = None) -> str:
        now = time.monotonic() if now is None else now
        cleaned = (text or "").strip()
        if not self.is_open:
            self.is_open = True
            self.opened_at = now
            self.warning_emitted = False
        if cleaned:
            self.chunks.append(cleaned)
        return self.text

    def has_content(self) -> bool:
        return is_meaningful_transcript(self.text)

    def elapsed(self, now: float | None = None) -> float:
        if not self.is_open or self.opened_at is None:
            return 0.0
        now = time.monotonic() if now is None else now
        return max(0.0, now - self.opened_at)

    def remaining_seconds(self, max_s: float, now: float | None = None) -> int | None:
        if not self.is_open or self.opened_at is None:
            return None
        left = max_s - self.elapsed(now)
        return max(0, int(round(left)))

    def should_warn(self, max_s: float, warn_before_s: float, now: float | None = None) -> bool:
        if not self.is_open or self.warning_emitted:
            return False
        left = max_s - self.elapsed(now)
        if left <= warn_before_s:
            self.warning_emitted = True
            return True
        return False

    def expired(self, max_s: float, now: float | None = None) -> bool:
        if not self.is_open or self.opened_at is None:
            return False
        return self.elapsed(now) >= max_s

    def commit(self) -> str:
        full = self.text
        self.clear()
        return full

    def clear(self) -> None:
        self.is_open = False
        self.chunks.clear()
        self.opened_at = None
        self.warning_emitted = False
