"""Per-turn reply-language decision from the transcript itself.

Why: saaras:v4's language tag is per utterance and often says en-IN for
romanised Hindi, and sarvam-105b-conversations drifts to Marathi for
Devanagari input (both observed in live logs). So we decide the reply
language deterministically from script + high-frequency marker words and
tell the LLM explicitly every turn.
"""

from __future__ import annotations

import re

from language_router import normalize_lang_code, script_profile

LANG_NAMES = {
    "hi-IN": "Hindi",
    "mr-IN": "Marathi",
    "en-IN": "English",
    "ta-IN": "Tamil",
    "te-IN": "Telugu",
    "kn-IN": "Kannada",
    "bn-IN": "Bengali",
    "gu-IN": "Gujarati",
    "pa-IN": "Punjabi",
    "ml-IN": "Malayalam",
    "od-IN": "Odia",
}

LANG_SCRIPTS = {
    "hi-IN": "Devanagari",
    "mr-IN": "Devanagari",
    "ta-IN": "Tamil script",
    "te-IN": "Telugu script",
    "kn-IN": "Kannada script",
    "bn-IN": "Bengali script",
    "gu-IN": "Gujarati script",
    "pa-IN": "Gurmukhi script",
    "ml-IN": "Malayalam script",
    "od-IN": "Odia script",
}

_SCRIPT_LANG = {
    "TAMIL": "ta-IN",
    "TELUGU": "te-IN",
    "KANNADA": "kn-IN",
    "BENGALI": "bn-IN",
    "GUJARATI": "gu-IN",
    "GURMUKHI": "pa-IN",
    "MALAYALAM": "ml-IN",
    "ORIYA": "od-IN",
}

# Words that are frequent in one language and rare/absent in the other.
_MR_DEVA = {
    "आहे", "आहेत", "आहेस", "नाही", "काय", "कसा", "कशी", "कसे", "कसं", "मध्ये", "मधे", "सांग", "सांगा",
    "म्हणजे", "आणि", "मला", "तुला", "तुम्हाला", "आम्ही", "होतो", "होते", "करतो", "करते", "करायचं",
    "समजावून", "कळत", "कळलं", "झालं", "पाहिजे", "कुठे", "चा", "ची", "चे", "सोपं", "आपण", "थांबा", "थांब",
    "आता", "बघ", "बघा", "तुम्ही", "किती", "सांगू",
}
_HI_DEVA = {
    "है", "हैं", "था", "थी", "क्या", "कैसे", "कैसा", "मुझे", "मेरे", "मेरा", "में", "का", "की", "के", "को",
    "समझाओ", "समझाइए", "बताओ", "बताइए", "नहीं", "और", "यह", "ये", "वो", "वह", "होता", "होती", "करता",
    "करती", "कीजिए", "चाहिए", "क्यों", "कहाँ", "हाँ", "भी", "तो", "पर", "से",
}
_MR_LATN = {
    "aahe", "ahe", "aahet", "kay", "kasa", "kashi", "kase", "madhe", "madhye", "sang",
    "sanga", "mhanje", "ani", "aani", "mala", "tula", "tumhala", "amhi", "karto", "karte", "samjavun",
    "kalat", "pahije", "kuthe", "hoto", "hote", "cha", "chi", "che", "thamba", "thamb", "bagh",
    "bagha", "sangu", "karaycha", "kalala", "kalla", "zala", "jhala", "aata", "ata", "tumhi", "kiti",
    "sangal", "sangashil", "sangna", "amhala", "aamhala", "kon", "konta", "kontya", "hya", "tya",
    "ithe", "tithe", "mag", "parat", "punha", "nako", "hoy", "bara", "khup", "jara", "kar", "kara",
    "samjav", "samjava", "samjaun", "sangto", "sangte", "ekda", "ajun", "vichar", "mhanun",
}
_HI_LATN = {
    "hai", "hain", "tha", "thi", "kya", "kaise", "kaisa", "mujhe", "mere", "mera", "mein", "main", "ka",
    "ki", "ke", "ko", "samjhao", "samjhaao", "samjhaiye", "batao", "bataiye", "nahin", "aur", "yeh", "ye",
    "woh", "wo", "hota", "hoti", "karta", "karti", "kijiye", "chahiye", "kyun", "kyon", "kahan", "haan",
    "bhi", "toh", "se", "par", "raha", "rahi", "jao", "jaao", "ruko", "ruk", "rukiye", "thoda", "thodi",
    "abhi", "sikhao", "sikhado", "sikhaiye", "samjha", "samjhado", "batado", "bolo", "boliye", "kab",
    "kaun", "kuch", "kuchh", "yahan", "wahan", "matlab", "wala", "wali", "lekin", "agar", "phir", "fir",
    "dobara", "aap", "tum", "hum", "isko", "usko", "iska", "uska", "karo", "kariye", "dijiye",
    "dena", "hoga", "hogi", "gaya", "gayi", "liye", "saath", "bahut", "zyada", "ek", "dusra", "doosra",
    "pehla", "pehle", "baad", "kaunsa", "accha", "achha", "acha", "samajh", "samjhe", "aata",
}
# "nahi"/"aata"/"ek" etc. exist in both; shared words never decide alone.
_SHARED = {"nahi", "aata", "ek", "kar"}

# Common English words: only these (plus technical-looking words) count as
# evidence FOR English. Unknown romanised words are evidence AGAINST it.
_EN_COMMON = set("""
a an the is are was were be been am do does did done can could will would shall should may might must
what why how when where which who whom whose this that these those it its of in on at to for from by with
about into over under between and or but not no yes if then than so as please tell me explain teach
show give help i you we they he she my your our their us them again more less same different difference
example examples simple simply basic meaning means mean define definition between law laws first second
third one two three four five ten minute minutes wait stop okay ok fine thanks thank sorry right wrong
yeah hello hi hey good great nice understand understood know want need like let lets let's use used using
work works working find solve calculate derive prove state states stated say said repeat slowly fast
again bit little also just only very much many some any all each every other another next last before
after now then why because there here have has had get got make makes made go going come does doing
question answer problem formula value values number numbers equation equations theory theorem rule rules
""".split())
_EN_INTENT = set("""
what why how when where which who explain tell teach define show give help can could is are does do did
solve calculate derive prove find describe compare mean means
""".split())
_EN_SUFFIX_RE = re.compile(
    r"(tion|sion|ics|ity|ment|ance|ence|ous|ive|ism|ology|metry|ing|ness|able|ible|ize|ise|ure|ator|ity)$"
)

# Letters plus Indic vowel signs/viramas (not \\w in Python); dandas and digits excluded.
_TOKEN_RE = re.compile(r"(?:[^\W\d_]|[\u0900-\u0963\u0966-\u0DFF])+", re.UNICODE)
# Marathi markers are distinctive; Hindi ones (hai, ka) leak into everyone's code-mix.
_MR_WEIGHT = 2


def _tokens(text: str) -> list[str]:
    return [t.casefold() for t in _TOKEN_RE.findall(text or "")]


def _score(tokens: list[str], vocab: set[str]) -> int:
    return sum(1 for t in tokens if t in vocab and t not in _SHARED)


def _englishish(tok: str) -> bool:
    return tok in _EN_COMMON or bool(_EN_SUFFIX_RE.search(tok))


def detect_language_evidence(transcript: str, stt_language: str | None = None) -> str | None:
    """Language the text gives real evidence for, or None if it carries none
    (e.g. "Ohm's law.", "KCL.", "Okay."). None means: keep the previous language."""
    text = transcript or ""
    prof = script_profile(text)
    total = sum(prof.values())
    stt = normalize_lang_code(stt_language)
    if total == 0:
        return None

    # 1) A non-Devanagari Indic script decides outright.
    best_script, best_n = None, 0
    for script, lang in _SCRIPT_LANG.items():
        n = prof.get(script, 0)
        if n > best_n:
            best_script, best_n = lang, n
    if best_script and best_n >= max(2, 0.2 * total):
        return best_script

    toks = _tokens(text)
    deva = prof.get("DEVANAGARI", 0)
    mr = _MR_WEIGHT * (_score(toks, _MR_DEVA) + _score(toks, _MR_LATN))
    hi = _score(toks, _HI_DEVA) + _score(toks, _HI_LATN)

    # 2) Devanagari present: it is Hindi or Marathi; markers decide which.
    if deva >= 2:
        if mr != hi:
            return "mr-IN" if mr > hi else "hi-IN"
        return "mr-IN" if stt == "mr-IN" else "hi-IN"

    # 3) Latin only. saaras often romanises Hindi/Marathi AND tags it en-IN,
    #    so its tag is ignored here; markers first, then English evidence.
    if mr or hi:
        return "mr-IN" if mr > hi else "hi-IN"
    # Ignore short tokens and capitalised technical names (Ohm, Kirchhoff, KCL).
    content = [t for t, raw in zip(toks, _TOKEN_RE.findall(text)) if len(t) > 1 and not raw[:1].isupper() or t in _EN_COMMON]
    english = [t for t in content if _englishish(t)]
    unknown = [t for t in content if not _englishish(t)]
    if unknown and len(unknown) >= len(english):
        return "hi-IN"  # romanised Indic words we don't know: not English
    # Code-mixed speech keeps English nouns but uses the speaker's own verb:
    # "First law of motion sikhwado please". No English verb/question word +
    # an unknown romanised word => Indic.
    if unknown and not any(t in _EN_INTENT for t in english):
        return "hi-IN"
    if len(english) >= 2 or (english and not unknown):
        # One function word ("Ohm's law") is too little; "law" alone is not English intent.
        if any(t in _EN_COMMON and t not in {"law", "laws", "okay", "ok", "minute"} for t in english):
            return "en-IN"
    if stt and stt not in ("en-IN",) and stt in LANG_NAMES:
        return stt
    return None


def detect_reply_language(
    transcript: str, stt_language: str | None = None, prior: str | None = None
) -> str:
    """Return the language the tutor should answer in (BCP-47 code).

    Utterances without language evidence keep `prior` (the conversation's
    current language) instead of flipping to English."""
    ev = detect_language_evidence(transcript, stt_language)
    if ev:
        return ev
    return prior or "en-IN"


def reply_directive(lang: str) -> str:
    """Short, explicit per-turn instruction appended to the user message."""
    name = LANG_NAMES.get(lang, "Hindi")
    if lang == "en-IN":
        return "[Reply language: English. Answer only in English.]"
    script = LANG_SCRIPTS.get(lang, "Devanagari")
    return (
        f"[Reply language: {name}. Write {name} words in {script}, keep English technical terms in English. "
        f"Do not use any other Indian language.]"
    )
