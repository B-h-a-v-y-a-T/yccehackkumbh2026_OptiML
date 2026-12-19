"""Person 2 contract defaults + Person 4 eval summary maths."""

import re

import numpy as np
import pytest

from core.metrics_log import MetricsLogger, read_records
from hooks import stem_sidecar
from scripts import latency_suite as ls

# ------------------------------------------------------------- Person 2 contract


def test_keyterm_packs_within_limits():
    assert {"algorithms", "circuits", "linear_algebra"} <= set(stem_sidecar.STEM_KEYTERM_PACKS)
    for terms in stem_sidecar.STEM_KEYTERM_PACKS.values():
        assert 0 < len(terms) <= 50
        assert all(0 < len(t) <= 64 for t in terms)
    assert 0 < len(stem_sidecar.INITIAL_KEYTERMS) <= 50


def test_system_prompt_rules():
    p = stem_sidecar.get_system_prompt()
    # Person 1 language/latency rules on top of Person 2's tutor prompt.
    assert "Reply language" in p and "native script" in p and "FIRST sentence" in p
    assert "Tutor mode" in p
    # Person 2 rules preserved (hygiene, noisy-room recovery, misconceptions).
    assert "NEVER use Markdown" in p and "NOISY-ROOM RECOVERY" in p and "MISCONCEPTION" in p
    # P2's "match the student's code-mix" rule is replaced by the per-turn tag.
    assert "Match the student's language" not in p
    assert "Marathi" not in p  # no language bias in the base prompt


@pytest.mark.parametrize(
    "text,topic",
    [
        ("Bhai, Dijkstra madhe priority queue kasa work karta hai?", "algorithms"),
        ("Kirchhoff ka KVL samjhao", "circuits"),
        ("eigenvalue nikalna hai matrix ka", "linear_algebra"),
        ("aaj mausam kaisa hai", None),
    ],
)
def test_topic_detection(text, topic):
    assert stem_sidecar.detect_topic(text) == topic


async def test_bridge_drives_keyterms_and_cards():
    from types import SimpleNamespace

    bridge = stem_sidecar.StemBrainBridge(SimpleNamespace(mode="offline"))
    calls = {"kt": [], "ev": []}

    async def update_keyterms_fn(terms, topic="custom"):
        calls["kt"].append((topic, terms))
        return terms

    async def emit_event_fn(ev):
        calls["ev"].append(ev)

    await bridge.on_final_transcript(4, "Kirchhoff KVL kya hai", "hi-IN", update_keyterms_fn, emit_event_fn)
    assert calls["kt"][0][0] == "circuits" and "KVL" in calls["kt"][0][1]
    morph = [e for e in calls["ev"] if e["type"] == "ui_morph"]
    assert morph and morph[0]["turn_id"] == 4 and "ts_ms" in morph[0]
    card = morph[0]["card"]
    assert card["card_type"] in ("formula_card", "code_highlight", "mini_plot")
    assert card.get("solved_example") and card["solved_example"]["steps"]

    # Asking for another question or easier example rotates to a fresh solved problem
    calls["ev"].clear()
    await bridge.on_final_transcript(5, "Explain with an easier example", "hi-IN", update_keyterms_fn, emit_event_fn)
    morph2 = [e for e in calls["ev"] if e["type"] == "ui_morph"]
    assert morph2 and morph2[0]["card"]["solved_example"]["problem"] != card["solved_example"]["problem"]
    assert morph2[0]["card"].get("board_layout") == "example_only"
    assert morph2[0].get("target_zone") == "right_steps"
    assert morph2[0].get("action") == "solve_example"


def test_bare_latex_wrapping_and_example_only():
    from stem_brain.visual_sidecar import _clean_pure_latex, _wants_example_only, _wrap_bare_latex_in_prose

    wrapped1 = _wrap_bare_latex_in_prose(r"Evaluate \int_{0}^{1} 2x \cos(x^2) \, dx.")
    assert wrapped1 == r"Evaluate $\int_{0}^{1} 2x \cos(x^2) \, dx$."

    wrapped2 = _wrap_bare_latex_in_prose(r"Integrate to get [\sin(u)]_{0}^{1} = \sin(1) - \sin(0).")
    assert wrapped2 == r"Integrate to get $[\sin(u)]_{0}^{1} = \sin(1) - \sin(0)$."

    # Already-delimited math must stay untouched
    existing = r"Let $u = x^2$, so $du = 2x\,dx$."
    assert _wrap_bare_latex_in_prose(existing) == existing

    assert _clean_pure_latex(r"$x^2$ where $x > 0$") == r"x^2 \text{ where } x > 0"

    assert _wants_example_only("Give me an example on integration by substitution") is True
    assert _wants_example_only(r"Evaluate \int_0^1 2x cos(x^2) dx") is True
    assert _wants_example_only("Solve another question") is True
    assert _wants_example_only("What is Kirchhoff's voltage law?") is False


# ------------------------------------------------------------- Person 4 eval


def test_percentiles():
    vals = [float(v) for v in range(1, 21)]
    assert ls.percentile(vals, 50) == 10.5
    assert ls.percentile(vals, 95) == pytest.approx(19.05, abs=0.1)
    assert ls.percentile([], 50) is None


def test_summary_and_markdown(tmp_path):
    m = MetricsLogger(tmp_path / "m.jsonl")
    for i, (ttfa, barge) in enumerate([(700, None), (650, 140), (820, None), (900, 210)]):
        m.write_turn(session_id="s", turn_id=i, mode="cloud", detected_language="hi-IN",
                     transcript="x", ttfa_ms=ttfa, barge_in_ms=barge, active_keyterms=["KVL"])
    s = ls.summarize(read_records(m.path))
    assert s["ttfa_n"] == 4 and s["barge_n"] == 2
    assert s["ttfa_p50"] == 760.0 and s["barge_max"] == 210
    md = ls.markdown_table(s, {"without": 60.0, "with": 88.0}, {"cloud_audio_bytes_sent": 0})
    assert "| TTFA p50 | 760.0 ms | < 900 ms | PASS |" in md
    assert "| Keyterm recall lift | +28.0 pts | > 0 | PASS |" in md
    assert "| Standby cloud-byte leak | 0 bytes | 0 | PASS |" in md


def test_mix_snr_hits_target():
    rng = np.random.default_rng(1)
    clean = np.sin(np.linspace(0, 400 * np.pi, 32000)).astype(np.float32) * 0.3
    noise = rng.normal(0, 0.1, 8000).astype(np.float32)
    mixed = ls.mix_snr(clean, noise, 10.0)
    added = mixed - clean
    snr = 10 * np.log10(np.mean(clean**2) / np.mean(added**2))
    assert snr == pytest.approx(10.0, abs=0.05)


def test_term_hit_normalisation():
    assert ls.term_hit("O(n log n)", "time complexity o n log n hoti hai")
    assert ls.term_hit("Big-O", "big O notation")
    assert not ls.term_hit("KVL", "KCL ka rule")


def test_leak_check_reports_zero(tmp_path, monkeypatch):
    monkeypatch.setattr(ls, "RESULTS_DIR", tmp_path)
    res = ls.run_leak([], seconds_of_noise=3.0)
    assert res["cloud_audio_bytes_sent"] == 0 and res["forwarded_bytes"] == 0 and res["frames"] > 100
