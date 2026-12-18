"""Language router, keyterm cleaning, transcript filter, sleep intent, events."""

import pytest

from core import events
from core.offline_tutor import offline_reply
from core.text_utils import (
    clean_keyterms,
    is_meaningful_transcript,
    is_sleep_intent,
    strip_markdown_for_speech,
)
from language_router import (
    TTS_V4_LANGUAGES,
    needs_socket_switch,
    normalize_lang_code,
    resolve_tts_language,
)

# ------------------------------------------------------------- language router


@pytest.mark.parametrize("code", sorted(TTS_V4_LANGUAGES))
def test_supported_codes_pass_through(code):
    assert resolve_tts_language(code, "") == code


@pytest.mark.parametrize("code", ["ml-IN", "or-IN", "od-IN", "ur-IN", "ks-IN", "unknown", None, "", "xx-YY", "as-IN"])
def test_unsupported_codes_fall_back_safely(code):
    out = resolve_tts_language(code, "यह एक वाक्य है")
    assert out in TTS_V4_LANGUAGES
    assert out == "hi-IN"


def test_latin_dominant_unsupported_goes_en():
    assert resolve_tts_language("ml-IN", "What is the time complexity of Dijkstra") == "en-IN"


def test_or_normalised_to_od():
    assert normalize_lang_code("or-IN") == "od-IN"
    assert normalize_lang_code("hi") == "hi-IN"
    assert normalize_lang_code("unknown") is None


def test_script_evidence_overrides_wrong_tag():
    assert resolve_tts_language("hi-IN", "Dijkstra அல்காரிதம் எப்படி வேலை செய்கிறது") == "ta-IN"
    assert resolve_tts_language(None, "Kirchhoff నియమం ఏమిటి") == "te-IN"


def test_codemix_devanagari_latin_stays_on_socket():
    hingmarathi = "भाई, Dijkstra मध्ये priority queue कसा work करता है?"
    lang = resolve_tts_language("mr-IN", hingmarathi)
    assert lang == "mr-IN"
    assert needs_socket_switch("hi-IN", lang) is False
    assert needs_socket_switch("hi-IN", "en-IN") is False
    assert needs_socket_switch("hi-IN", "ta-IN") is True


def test_router_never_raises_on_garbage():
    assert resolve_tts_language(12345, None) == "hi-IN"  # type: ignore[arg-type]


# ------------------------------------------------------------- keyterms


def test_clean_keyterms_rules():
    raw = ["  Dijkstra ", "dijkstra", "", "   ", "KVL", "x" * 100, None, 42, "Big-O"]
    out = clean_keyterms(raw)  # type: ignore[arg-type]
    assert out[0] == "Dijkstra" and out.count("Dijkstra") == 1
    assert "dijkstra" not in out and "" not in out
    assert all(len(t) <= 64 for t in out)
    assert out == ["Dijkstra", "KVL", "x" * 64, "Big-O"]


def test_clean_keyterms_caps_at_50():
    out = clean_keyterms([f"term{i}" for i in range(80)])
    assert len(out) == 50 and out[-1] == "term49"


# ------------------------------------------------------------- transcript filter


@pytest.mark.parametrize("text", ["", "   ", "...", "?!", "।", " - ", "\n\t", "♪"])
def test_noise_transcripts_filtered(text):
    assert not is_meaningful_transcript(text)


@pytest.mark.parametrize("text", ["KVL", "क्या", "5", "हाँ", "சரி", "Dijkstra?"])
def test_real_transcripts_pass(text):
    assert is_meaningful_transcript(text)


# ------------------------------------------------------------- sleep intent


@pytest.mark.parametrize(
    "text",
    ["Bye Edi!", "okay, thank you Edi.", "sleep Edi", "Stop session", "pause eddie", "बाय एडी", "थैंक यू एडी"],
)
def test_sleep_intents(text):
    assert is_sleep_intent(text)


@pytest.mark.parametrize("text", ["edit this file", "already done", "bye bye Dijkstra", "Edi, explain KVL", "", None])
def test_not_sleep_intents(text):
    assert not is_sleep_intent(text)


# ------------------------------------------------------------- events / misc


def test_four_event_types_schema():
    k = events.keyterms_update_event(4, "circuits", ["Kirchhoff", "KVL"])
    u = events.ui_morph_event(4, {"card_type": "formula_card", "title": "KVL"})
    f = events.flush_audio_event(5)
    assert k["type"] == "keyterms_update" and k["topic"] == "circuits" and k["keyterms"] == ["Kirchhoff", "KVL"]
    assert u["type"] == "ui_morph" and u["card"]["card_type"] == "formula_card"
    assert f == {"type": "flush_audio", "turn_id": 5, "ts_ms": f["ts_ms"]}
    for ev in (k, u, f):
        assert isinstance(ev["ts_ms"], int) and ev["ts_ms"] > 1_700_000_000_000
        assert "turn_id" in ev


def test_markdown_stripped_for_speech():
    assert strip_markdown_for_speech("**KVL** says `sum` = 0\n- one\n1. two") == "KVL says sum = 0\none\ntwo"


def test_offline_tutor_topics():
    assert "KVL" in offline_reply("Kirchhoff voltage law samjhao")
    assert "Dijkstra" in offline_reply("dijkstra kaise kaam karta")
    assert "offline" in offline_reply("namaste")
