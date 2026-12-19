"""Non-blocking morphing UI sidecar with two-tier card generation."""

from __future__ import annotations

import asyncio
import copy
import json
import logging
import math
import os
import re
import urllib.error
import urllib.request
from typing import Any

_logger = logging.getLogger(__name__)

LOCKED_CARD_TYPES = ("formula_card", "code_highlight", "mini_plot")

_ORDINAL_MAP = {
    "first": 0,
    "1st": 0,
    "pehla": 0,
    "pehle": 0,
    "second": 1,
    "2nd": 1,
    "dusra": 1,
    "dusri": 1,
    "third": 2,
    "3rd": 2,
    "teesra": 2,
    "teesri": 2,
    "fourth": 3,
    "4th": 3,
    "chautha": 3,
}

_RE_LINE_NUM = re.compile(r"\bline\s+(\d+)\b", re.IGNORECASE)
_RE_ALL_NUMS = re.compile(r"\b(\d+)\b")


def _default_follow_ups(card_type: str, title: str) -> list[str]:
    if card_type == "code_highlight":
        return [
            "Solve another question",
            "Explain with an easier example",
            "Dry run step by step",
        ]
    if card_type == "mini_plot":
        return [
            "Solve another question",
            "Explain with an easier example",
            "Real-world example batao",
        ]
    return [
        "Solve another question",
        "Explain with an easier example",
        "Exam shortcut trick dikhao",
    ]


_ANOTHER_CUES = (
    "another question",
    "another example",
    "another problem",
    "more question",
    "more questions",
    "more example",
    "more examples",
    "solve another",
    "solve one more",
    "one more",
    "next question",
    "next example",
    "different example",
    "different question",
    "aur sawal",
    "ek aur",
    "dusra sawal",
    "dusra example",
    "practice question",
)

_EASIER_CUES = (
    "easier example",
    "easy example",
    "more easy",
    "simpler example",
    "simple example",
    "easier way",
    "simpler way",
    "explain easier",
    "explain simpler",
    "make it easy",
    "asaan example",
    "asaan tarike",
    "simple words",
    "basic example",
    "beginner example",
    "simpler manner",
    "simple manner",
    "simpler terms",
    "simple terms",
    "more simply",
    "aasan",
    "saral",
    "sopya",
)


def _wants_another_question(transcript: str) -> bool:
    low = (transcript or "").lower()
    return any(c in low for c in _ANOTHER_CUES)


def _wants_easier_example(transcript: str) -> bool:
    low = (transcript or "").lower()
    return any(c in low for c in _EASIER_CUES)


_EXAMPLE_DIRECT_CUES = (
    "give an example",
    "give me an example",
    "solve an example",
    "solve a question",
    "solve question",
    "solve example",
    "show an example",
    "only example",
    "just an example",
    "example please",
    "example batao",
    "example do",
    "example samjhao",
    "sawal solve",
    "solve a problem",
    "worked example",
    "sample problem",
    "practice problem",
    "solve this",
    "evaluate ",
    "integrate ",
    "differentiate ",
    "compute ",
    "numerical",
)


def _wants_example_only(transcript: str) -> bool:
    """Return True when the student primarily asks for an example/problem to be solved."""
    low = (transcript or "").lower().strip()
    if not low:
        return False
    if _wants_another_question(low) or _wants_easier_example(low):
        return True
    if any(cue in low for cue in _EXAMPLE_DIRECT_CUES):
        return True
    asks_concept = any(
        cue in low
        for cue in (
            "what is ",
            "what are ",
            "explain ",
            "define ",
            "meaning of ",
            "intuition ",
            "theory ",
            "what does ",
        )
    )
    if asks_concept:
        return False
    return bool(re.search(r"\b(?:example|question|problem|solve|find)\b", low))


_MATH_CMD_START_RE = re.compile(
    r"(?:\[)?\\(?:ce|pu|int|iint|sum|prod|lim|d?frac|sqrt|vec|hat|bar|mathrm|text|mathbf|sin|cos|tan|log|ln|exp|left|right|rightarrow|longrightarrow|leftarrow|rightleftharpoons|leftrightharpoons|leftrightarrow|xrightarrow|xleftarrow|implies|iff|uparrow|downarrow|Delta|pi|theta|lambda|alpha|beta|gamma)(?![a-zA-Z])"
)
_RAW_JSON_CTRL_LATEX_RE = re.compile(
    r'(?<!\\)\\(?=(?:'
    r'rightleftharpoons|rightharpoondown|rightharpoonup|rightarrow|right(?![a-zA-Z])|rho(?![a-zA-Z])|'
    r'text|tfrac|times|theta|tau|tilde|tan(?![a-zA-Z])|to(?![a-zA-Z])|triangle|'
    r'frac|dfrac|forall|'
    r'beta|binom|bar(?![a-zA-Z])|begin|'
    r'nabla|neq|ne(?![a-zA-Z])|nu(?![a-zA-Z])|notin|not(?![a-zA-Z])'
    r'))'
)


def _sanitize_raw_json_latex(raw: str) -> str:
    """Protect single-escaped LaTeX/Chemistry backslashes before `json.loads()` parses them into control chars."""
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.DOTALL).strip()
    m = re.search(r"\{[\s\S]*\}", text)
    if m:
        text = m.group(0)
    # 1) Protect `\rightarrow`, `\rightleftharpoons`, `\text`, `\frac`, `\beta`, `\nabla`, etc. from JSON escape rules
    text = _RAW_JSON_CTRL_LATEX_RE.sub(r"\\\\", text)
    # 2) Double any other invalid JSON escape (`\ce`, `\int`, `\cos`, `\Delta`, `\,`)
    text = re.sub(r'(?<!\\)\\(?![\\"/bfnrtu])', r"\\\\", text)
    return text
_ENGLISH_STOP_RE = re.compile(
    r"\s+(?:and|or|to|get|gives|so|then|where|when|with|from|into|becomes|which|that|for|using|by|as|is|are|the|in|on|of)\b",
    re.IGNORECASE,
)


def _wrap_bare_latex_in_prose(text: str) -> str:
    """Wrap un-delimited LaTeX math spans in prose inside `$...$` cleanly."""
    if not text:
        return ""
    s = _fix_latex_escapes(text)
    s = re.sub(r"\\\[([\s\S]+?)\\\]", lambda m: f"${m.group(1).strip()}$", s)
    s = re.sub(r"\\\(([\s\S]+?)\\\)", lambda m: f"${m.group(1).strip()}$", s)

    # Only scan plain gaps outside `$...$`, `$$...$$`, and backticks
    parts = re.split(r"(`[^`]+`|\$\$[\s\S]+?\$\$|\$[^$\n]+\$)", s)
    rebuilt: list[str] = []
    for idx, part in enumerate(parts):
        if idx % 2 == 1:
            rebuilt.append(part)
            continue
        if "\\" not in part:
            rebuilt.append(part)
            continue

        # Replace obvious bare LaTeX spans while halting at English prose words or sentence endings
        buf: list[str] = []
        pos = 0
        while pos < len(part):
            m = _MATH_CMD_START_RE.search(part, pos)
            if not m:
                buf.append(part[pos:])
                break
            start = m.start()
            buf.append(part[pos:start])

            # Extend until sentence punctuation (`. ` / `!` / `?`), newline, or English stop word outside braces
            end = m.end()
            brace_depth = 0
            paren_depth = 0
            bracket_depth = 1 if part[start] == "[" else 0
            while end < len(part):
                ch = part[end]
                if ch == "{":
                    brace_depth += 1
                elif ch == "}" and brace_depth > 0:
                    brace_depth -= 1
                elif ch == "(":
                    paren_depth += 1
                elif ch == ")" and paren_depth > 0:
                    paren_depth -= 1
                elif ch == "[":
                    bracket_depth += 1
                elif ch == "]" and bracket_depth > 0:
                    bracket_depth -= 1

                if brace_depth == 0 and paren_depth == 0 and bracket_depth == 0:
                    if ch in "\n;!?":
                        break
                    if ch == "." and (end + 1 >= len(part) or not part[end + 1].isdigit()):
                        break
                    stop_m = _ENGLISH_STOP_RE.match(part, end)
                    if stop_m:
                        break
                end += 1

            expr = part[start:end].strip().rstrip(", ")
            tail_ws = part[start:end][len(expr) :] if len(expr) < end - start else ""
            if expr.startswith("[") and "]" not in expr:
                buf.append("[")
                expr = expr[1:].lstrip()
            buf.append(f"${expr}$" + tail_ws)
            pos = end

        rebuilt.append("".join(buf))
    return "".join(rebuilt)


def _normalize_classroom_fields(card: dict[str, Any]) -> tuple[str, dict[str, Any] | None]:
    raw_cb = card.get("concept_breakdown")
    concept_breakdown = _wrap_bare_latex_in_prose(raw_cb) if isinstance(raw_cb, str) and raw_cb.strip() else ""

    raw_ex = card.get("solved_example")
    solved_example: dict[str, Any] | None = None
    if isinstance(raw_ex, dict):
        prob = raw_ex.get("problem")
        ans = raw_ex.get("answer")
        steps_raw = raw_ex.get("steps")
        diff_raw = raw_ex.get("difficulty")
        if (
            isinstance(prob, str)
            and prob.strip()
            and isinstance(ans, str)
            and ans.strip()
            and isinstance(steps_raw, list)
        ):
            steps = [_wrap_bare_latex_in_prose(str(s)) for s in steps_raw if isinstance(s, (str, int, float)) and str(s).strip()][:6]
            if steps:
                difficulty = diff_raw if diff_raw in ("easy", "medium", "hard") else "medium"
                solved_example = {
                    "problem": _wrap_bare_latex_in_prose(prob),
                    "steps": steps,
                    "answer": _wrap_bare_latex_in_prose(ans),
                    "difficulty": difficulty,
                }
    return concept_breakdown, solved_example


def _normalize_optional_fields(
    card: dict[str, Any],
    card_type: str,
    title: str,
) -> tuple[list[str], dict[str, str] | None]:
    raw_follow_ups = card.get("follow_ups")
    if raw_follow_ups is None:
        follow_ups = _default_follow_ups(card_type, title)
    elif isinstance(raw_follow_ups, list) and all(isinstance(x, str) for x in raw_follow_ups):
        follow_ups = [x.strip() for x in raw_follow_ups if x.strip()][:3]
        if not follow_ups:
            follow_ups = _default_follow_ups(card_type, title)
    else:
        raise ValueError("card 'follow_ups' must be list[str]")

    raw_alert = card.get("misconception_alert")
    if raw_alert is None:
        misconception_alert = None
    elif (
        isinstance(raw_alert, dict)
        and isinstance(raw_alert.get("claimed"), str)
        and isinstance(raw_alert.get("correction"), str)
    ):
        misconception_alert = {
            "claimed": raw_alert["claimed"].strip(),
            "correction": raw_alert["correction"].strip(),
        }
    else:
        raise ValueError("card 'misconception_alert' must be None or {'claimed': str, 'correction': str}")

    return follow_ups, misconception_alert


def _fix_latex_escapes(text: str) -> str:
    """Restore accidental single-escaped JSON control chars like `\text`, `\times`, `\theta`, `\frac`, `\right`, `\nu`."""
    if not text:
        return ""
    s = (
        text.replace("\t", r"\t")
        .replace("\f", r"\f")
        .replace("\b", r"\b")
    )
    s = re.sub(r"\r(?=[a-zA-Z])", r"\\r", s)
    s = re.sub(r"\n(?=(?:abla|eq(?![a-zA-Z])|u(?![a-zA-Z])|ot(?![a-zA-Z])))", r"\\n", s)
    return s.strip()


def _clean_pure_latex(text: str) -> str:
    """Normalize top-level `latex` field so it stays pure KaTeX (no stray `$` delimiters)."""
    s = _fix_latex_escapes(text)
    if "$" not in s:
        return s
    parts = re.split(r"(\$[^$]+\$)", s)
    out: list[str] = []
    for p in parts:
        if not p:
            continue
        if p.startswith("$") and p.endswith("$") and len(p) > 2:
            out.append(p[1:-1].strip())
        elif p.strip():
            out.append(rf"\text{{ {p.strip()} }}")
    return " ".join(out).strip()


def _clean_plain_title(title: str) -> str:
    """Strip inline LaTeX/$ wrappers if an LLM puts equations into the plain-text card title."""
    t = _fix_latex_escapes(title)
    t = re.sub(r"\$[^$]*\$", "", t)
    t = re.sub(r"\s*[:\-–|]+\s*$", "", t).strip()
    return t or _fix_latex_escapes(title).replace("$", "").strip()


def validate_card(card: dict[str, Any]) -> dict[str, Any]:
    """Strictly validate and normalize a card against the 3 locked UI schemas."""
    if not isinstance(card, dict):
        raise ValueError("Card payload must be a dict")

    card_type = card.get("card_type")
    if card_type == "formula_card":
        title = card.get("title")
        latex = card.get("latex")
        highlight_term = card.get("highlight_term")
        note = card.get("note", "")
        if not isinstance(title, str) or not title.strip():
            raise ValueError("formula_card requires non-empty string 'title'")
        if not isinstance(latex, str) or not latex.strip():
            raise ValueError("formula_card requires non-empty string 'latex'")
        if highlight_term is not None and not isinstance(highlight_term, str):
            raise ValueError("formula_card 'highlight_term' must be str or None")
        if not isinstance(note, str):
            raise ValueError("formula_card 'note' must be str")
        clean_title = _clean_plain_title(title)
        follow_ups, misconception_alert = _normalize_optional_fields(card, card_type, clean_title)
        concept_breakdown, solved_example = _normalize_classroom_fields(card)
        board_layout = "example_only" if card.get("board_layout") == "example_only" else "lesson"
        return {
            "card_type": "formula_card",
            "title": clean_title,
            "latex": _clean_pure_latex(latex),
            "highlight_term": _fix_latex_escapes(highlight_term) if isinstance(highlight_term, str) and highlight_term.strip() else None,
            "note": _wrap_bare_latex_in_prose(note),
            "concept_breakdown": concept_breakdown,
            "solved_example": solved_example,
            "follow_ups": follow_ups,
            "misconception_alert": misconception_alert,
            "board_layout": board_layout,
        }

    if card_type == "code_highlight":
        title = card.get("title")
        language = card.get("language")
        code = card.get("code")
        highlight_lines = card.get("highlight_lines", [])
        if not isinstance(title, str) or not title.strip():
            raise ValueError("code_highlight requires non-empty string 'title'")
        if not isinstance(language, str) or not language.strip():
            raise ValueError("code_highlight requires non-empty string 'language'")
        if not isinstance(code, list) or not code or not all(isinstance(line, str) for line in code):
            raise ValueError("code_highlight 'code' must be a non-empty list[str]")
        if not isinstance(highlight_lines, list) or not all(
            isinstance(n, int) and not isinstance(n, bool) for n in highlight_lines
        ):
            raise ValueError("code_highlight 'highlight_lines' must be list[int]")
        valid_lines = [n for n in highlight_lines if 1 <= n <= len(code)]
        follow_ups, misconception_alert = _normalize_optional_fields(card, card_type, title)
        concept_breakdown, solved_example = _normalize_classroom_fields(card)
        board_layout = "example_only" if card.get("board_layout") == "example_only" else "lesson"
        return {
            "card_type": "code_highlight",
            "title": title.strip(),
            "language": language.strip(),
            "code": list(code),
            "highlight_lines": valid_lines,
            "concept_breakdown": concept_breakdown,
            "solved_example": solved_example,
            "follow_ups": follow_ups,
            "misconception_alert": misconception_alert,
            "board_layout": board_layout,
        }

    if card_type == "mini_plot":
        title = card.get("title")
        plot_kind = card.get("plot_kind")
        series = card.get("series")
        x_label = card.get("x_label")
        y_label = card.get("y_label")
        params = card.get("params", {})
        if not isinstance(title, str) or not title.strip():
            raise ValueError("mini_plot requires non-empty string 'title'")
        if not isinstance(plot_kind, str) or not plot_kind.strip():
            raise ValueError("mini_plot requires non-empty string 'plot_kind'")
        if not isinstance(series, list) or not series or not all(isinstance(s, dict) for s in series):
            raise ValueError("mini_plot 'series' must be a non-empty list[dict]")
        if not isinstance(x_label, str) or not isinstance(y_label, str):
            raise ValueError("mini_plot 'x_label' and 'y_label' must be str")
        if not isinstance(params, dict):
            raise ValueError("mini_plot 'params' must be dict")
        follow_ups, misconception_alert = _normalize_optional_fields(card, card_type, title)
        concept_breakdown, solved_example = _normalize_classroom_fields(card)
        board_layout = "example_only" if card.get("board_layout") == "example_only" else "lesson"
        return {
            "card_type": "mini_plot",
            "title": title.strip(),
            "plot_kind": plot_kind.strip(),
            "series": copy.deepcopy(series),
            "x_label": x_label.strip(),
            "y_label": y_label.strip(),
            "params": copy.deepcopy(params),
            "concept_breakdown": concept_breakdown,
            "solved_example": solved_example,
            "follow_ups": follow_ups,
            "misconception_alert": misconception_alert,
            "board_layout": board_layout,
        }

    raise ValueError(f"Unsupported card_type: {card_type!r}")


def _build_sine_series(amplitude: float, frequency: float) -> list[dict[str, Any]]:
    points = [
        {"x": round(x, 2), "y": round(amplitude * math.sin(frequency * x), 3)}
        for x in [i * 0.5 for i in range(0, 13)]
    ]
    return [{"name": f"A={amplitude:g}, f={frequency:g}", "points": points}]


def _build_bigo_series(max_n: int = 16) -> list[dict[str, Any]]:
    ns = [2, 4, 8, max_n]
    return [
        {
            "name": "O(n log n)",
            "points": [{"x": n, "y": round(n * math.log2(n), 2)} for n in ns],
        },
        {
            "name": "O(n^2)",
            "points": [{"x": n, "y": n * n} for n in ns],
        },
    ]


class VisualSidecar:
    """Async two-tier visual card generator with in-place voice-steered mutations."""

    def __init__(self, llm_timeout_s: float = 6.5, offline_mode: bool = False) -> None:
        self.llm_timeout_s = llm_timeout_s
        self.offline_mode = offline_mode
        self.current_card: dict[str, Any] | None = None
        self.recent_problems: list[str] = []
        self.variant_index: int = 0
        # Set by the controller for follow-ups that name no topic of their own.
        self.prior_question: str | None = None
        # Topic the board currently shows (set by the controller), so the voice is
        # only ever pointed at a board that belongs to the conversation's topic.
        self.card_topic: str | None = None
        # The standalone question the board currently answers (reported by the card
        # LLM), used as context for the next message.
        self.board_question: str | None = None
        self.last_skipped: bool = False

    def _remember(self, validated: dict[str, Any]) -> dict[str, Any]:
        self.current_card = validated
        ex = validated.get("solved_example")
        if isinstance(ex, dict) and ex.get("problem"):
            prob = str(ex["problem"])
            if prob not in self.recent_problems:
                self.recent_problems.append(prob)
                if len(self.recent_problems) > 6:
                    self.recent_problems.pop(0)
        return copy.deepcopy(validated)

    async def generate_card(
        self,
        transcript: str,
        topic: str = "general_stem",
    ) -> dict[str, Any] | None:
        """Generate or mutate a validated visual card without blocking voice.

        Returns None when nothing on-topic can be shown (the board is left as is
        rather than filled with canned content that does not answer the student).
        """
        # Tier 1m: Instant misconception interception presets (< 5 ms).
        misconception = self._try_misconception_preset(transcript)
        if misconception is not None:
            return self._remember(validate_card(misconception))

        # Tier 1a: In-place voice-steered mutation of the active card (< 5 ms).
        mutated = self._try_in_place_mutation(transcript)
        if mutated is not None:
            return self._remember(validate_card(mutated))

        wants_variant = _wants_another_question(transcript) or _wants_easier_example(transcript)
        example_only = _wants_example_only(transcript)

        def _finalize(raw_card: dict[str, Any]) -> dict[str, Any]:
            if example_only and raw_card.get("solved_example"):
                raw_card = {**raw_card, "board_layout": "example_only"}
            return self._remember(validate_card(raw_card))

        # Tier 1b: canned preset cards fire on a bare keyword ("frequency" -> a sine
        # wave, "priority queue" -> Dijkstra) whatever was actually asked. With the
        # card LLM available every question is answered by it; presets are only for
        # offline mode (and, via the fallback, when the LLM call fails).
        if not wants_variant and not self.llm_available:
            preset = self._try_preset_fast_path(transcript)
            if preset is not None:
                return _finalize(preset)

        # Tier 2: the card LLM answers this exact question (+ strict fallback).
        card = await self._tier2_unseen_topic(transcript, topic)
        return _finalize(card) if card is not None else None

    @property
    def llm_available(self) -> bool:
        return not self.offline_mode and bool(os.getenv("SARVAM_API_KEY", "").strip())

    def _try_in_place_mutation(self, transcript: str) -> dict[str, Any] | None:
        if self.current_card is None:
            return None

        text = transcript.lower()
        card = copy.deepcopy(self.current_card)
        ctype = card["card_type"]

        if ctype == "code_highlight" and "highlight" in text or (
            ctype == "code_highlight" and _RE_LINE_NUM.search(text)
        ):
            line_matches = [int(m) for m in _RE_LINE_NUM.findall(text)]
            if not line_matches and "line" in text:
                line_matches = [int(m) for m in _RE_ALL_NUMS.findall(text)]
            if not line_matches:
                for word, idx in _ORDINAL_MAP.items():
                    if word in text and "line" in text:
                        line_matches.append(idx + 1)
                        break
            if line_matches:
                max_line = len(card["code"])
                valid = [n for n in line_matches if 1 <= n <= max_line]
                if valid:
                    card["highlight_lines"] = valid
                    return card

        if ctype == "formula_card" and ("highlight" in text or "focus" in text):
            terms = [
                part.strip()
                for part in re.split(r"[+\-=]", card["latex"])
                if part.strip()
            ]
            for word, idx in _ORDINAL_MAP.items():
                if word in text and idx < len(terms):
                    card["highlight_term"] = terms[idx]
                    return card
            # Check if a specific token from the formula is mentioned.
            for term in terms:
                if term.lower() in text:
                    card["highlight_term"] = term
                    return card

        if ctype == "mini_plot" and any(
            kw in text for kw in ("amplitude", "frequency", "double", "half", "badhao", "kam")
        ):
            params = dict(card.get("params", {}))
            if card["plot_kind"] == "sine_wave":
                amp = float(params.get("amplitude", 1.0))
                freq = float(params.get("frequency", 1.0))
                factor = 2.0 if ("double" in text or "badhao" in text) else (0.5 if ("half" in text or "kam" in text) else 1.0)
                if "amplitude" in text and factor != 1.0:
                    amp = round(amp * factor, 3)
                if "frequency" in text and factor != 1.0:
                    freq = round(freq * factor, 3)
                if (amp, freq) == (float(params.get("amplitude", 1.0)), float(params.get("frequency", 1.0))):
                    return None  # nothing to change: a new question, not a tweak of this plot
                params["amplitude"] = amp
                params["frequency"] = freq
                card["params"] = params
                card["series"] = _build_sine_series(amp, freq)
                return card

            if card["plot_kind"] == "bigo_comparison" and any(
                kw in text for kw in ("graph", "plot", "input", " n ", "size", "badhao", "kam")
            ):
                max_n = int(params.get("max_n", 16))
                if "double" in text or "badhao" in text:
                    max_n = min(128, max_n * 2)
                elif "half" in text or "kam" in text:
                    max_n = max(8, max_n // 2)
                params["max_n"] = max_n
                card["params"] = params
                card["series"] = _build_bigo_series(max_n)
                return card

        return None

    def _try_misconception_preset(self, transcript: str) -> dict[str, Any] | None:
        text = transcript.lower()

        if "derivative" in text and ("x^3/3" in text or "x^3 / 3" in text or "x3/3" in text):
            return {
                "card_type": "formula_card",
                "title": "Differentiation vs Integration of x^2",
                "latex": r"\frac{d}{dx}(x^2) = 2x \quad \text{vs.} \quad \int x^2\,dx = \frac{x^3}{3} + C",
                "highlight_term": "2x",
                "note": "Power rule for derivative multiplies and reduces power; integral increases power and divides.",
                "concept_breakdown": "Derivative finds slope (rate of change) by multiplying by the old power and subtracting 1. Integration reverses it to find area by adding 1 to the power and dividing.",
                "solved_example": {
                    "problem": "Compare $\\frac{d}{dx}(x^2)$ and $\\int x^2\\,dx$ at $x = 3$.",
                    "steps": [
                        "Derivative: bring exponent $2$ down -> $\\frac{d}{dx}(x^2) = 2x$. At $x=3$, slope $= 2(3) = 6$.",
                        "Integral: increase exponent from $2$ to $3$ and divide -> $\\int x^2\\,dx = \\frac{x^3}{3} + C$.",
                        "Area from $x=0$ to $3$: $\\frac{3^3}{3} - 0 = 9$.",
                    ],
                    "answer": "Derivative at $x=3$ is $6$; definite integral from $0$ to $3$ is $9$.",
                    "difficulty": "easy",
                },
                "follow_ups": [
                    "Solve another question",
                    "Explain with an easier example",
                    "x^3 ka derivative kya hoga?",
                ],
                "misconception_alert": {
                    "claimed": "derivative of x^2 is x^3/3",
                    "correction": "Differentiation of x^2 is 2x; x^3/3 + C is the integral of x^2.",
                },
            }

        if "dijkstra" in text and "negative" in text and ("weight" in text or "edge" in text):
            return {
                "card_type": "code_highlight",
                "title": "Dijkstra Greedy Assumption (No Negative Weights)",
                "language": "python",
                "code": [
                    "pq = [(0, src)]",
                    "while pq:",
                    "    dist, u = heapq.heappop(pq)",
                    "    if dist > best[u]: continue  # Assumes popped dist is final!",
                    "    for v, w in adj[u]:",
                    "        if dist + w < best[v]:",
                    "            best[v] = dist + w",
                    "            heapq.heappush(pq, (best[v], v))",
                ],
                "highlight_lines": [3, 4],
                "concept_breakdown": "Min-heap always pops the globally smallest known distance. If a later negative edge reduces that distance, Dijkstra misses it because the node was already finalized.",
                "solved_example": {
                    "problem": "Find shortest path from $A$ to $B$ with edges $A\\to B$ (weight $2$), $A\\to C$ ($5$), $C\\to B$ ($-4$).",
                    "steps": [
                        "Heap starts with $(0, A)$. Relax neighbors: $B$ gets $2$, $C$ gets $5$.",
                        "Dijkstra greedily pops $B$ ($d=2$) first and marks $B$ settled before visiting $C$.",
                        "Later from $C$ ($d=5$), edge $C\\to B$ ($-4$) gives $5 + (-4) = 1 < 2$, proving Dijkstra's settled distance $2$ was wrong!",
                    ],
                    "answer": "True shortest distance $A\\to C\\to B$ is $1$, but Dijkstra returned $2$.",
                    "difficulty": "medium",
                },
                "follow_ups": [
                    "Solve another question",
                    "Explain with an easier example",
                    "Bellman-Ford kaise fix karta hai?",
                ],
                "misconception_alert": {
                    "claimed": "Dijkstra works with negative edge weights",
                    "correction": "Dijkstra assumes popped distances are final; negative edges break this—use Bellman-Ford.",
                },
            }

        return None

    def _try_preset_fast_path(self, transcript: str) -> dict[str, Any] | None:
        text = transcript.lower()

        if "dijkstra" in text or "priority queue" in text:
            return {
                "card_type": "code_highlight",
                "title": "Dijkstra's Shortest Path (Min-Heap)",
                "language": "python",
                "code": [
                    "pq = [(0, src)]",
                    "while pq:",
                    "    dist, u = heapq.heappop(pq)",
                    "    if dist > best[u]: continue",
                    "    for v, w in adj[u]:",
                    "        if dist + w < best[v]:",
                    "            best[v] = dist + w",
                    "            heapq.heappush(pq, (best[v], v))",
                ],
                "highlight_lines": [1, 3],
                "concept_breakdown": "Like a GPS finding the fastest highway: a min-heap always picks the closest unvisited city first so we never waste time exploring longer detours before shorter ones.",
                "solved_example": {
                    "problem": "Find shortest distances from node $A$ when edges are $A\\to B (4)$, $A\\to C (1)$, and $C\\to B (2)$.",
                    "steps": [
                        "Start with $best[A]=0$, heap $[(0, A)]$. Pop $A$: $best[B]=4$, $best[C]=1$. Heap: $[(1, C), (4, B)]$.",
                        "Min-heap pops smallest $(1, C)$ next! Relax $C\\to B$: $1 + 2 = 3 < 4$.",
                        "Update $best[B] = 3$ and push $(3, B)$. Pop $(3, B)$ and ignore stale $(4, B)$.",
                    ],
                    "answer": "$best[A]=0$, $best[C]=1$, $best[B]=3$ (via $A\\to C\\to B$).",
                    "difficulty": "medium",
                },
                "follow_ups": [
                    "Solve another question",
                    "Explain with an easier example",
                    "Time complexity kaise nikali?",
                ],
            }

        if any(k in text for k in ("big-o", "big o", "time complexity", "n log n", "n^2")):
            return {
                "card_type": "mini_plot",
                "title": "Time Complexity: O(n log n) vs O(n^2)",
                "plot_kind": "bigo_comparison",
                "series": _build_bigo_series(16),
                "x_label": "Input Size (n)",
                "y_label": "Operations",
                "params": {"max_n": 16},
                "concept_breakdown": "$O(n^2)$ pairs every element against every other element (nested loops), so doubling input multiplies work by $4\\times$. Divide-and-conquer $O(n \\log n)$ splits inputs in half at each level.",
                "solved_example": {
                    "problem": "Compare operations at $n = 1{,}024$ for Bubble Sort $O(n^2)$ vs Merge Sort $O(n \\log_2 n)$.",
                    "steps": [
                        "Compute $\\log_2(1024) = 10$ levels of splitting in Merge Sort.",
                        "Merge Sort steps $\\approx n \\cdot \\log_2 n = 1024 \\times 10 = 10{,}240$ operations.",
                        "Bubble Sort steps $\\approx n^2 = 1024 \\times 1024 = 1{,}048{,}576$ operations.",
                    ],
                    "answer": "Merge Sort is over $100\\times$ faster at $n=1{,}024$ ($10{,}240$ vs $1{,}048{,}576$).",
                    "difficulty": "easy",
                },
            }

        if "kirchhoff" in text or "kvl" in text or "voltage law" in text:
            return {
                "card_type": "formula_card",
                "title": "Kirchhoff's Voltage Law (KVL)",
                "latex": r"\sum V_{loop} = V_{source} - I R_1 - I R_2 = 0",
                "highlight_term": "V_{source}",
                "note": "Sum of all voltage rises and drops around a closed loop equals zero.",
                "concept_breakdown": "Energy conservation in circuits: walking around a closed loop brings you back to the exact same electric potential, so battery voltage pushed in equals total resistor drops.",
                "solved_example": {
                    "problem": "A $12\\text{ V}$ battery feeds two series resistors $R_1 = 2\\,\\Omega$ and $R_2 = 4\\,\\Omega$. Find loop current $I$ and voltage drop $V_2$.",
                    "steps": [
                        "Apply KVL around the closed loop: $+12 - I(2) - I(4) = 0$.",
                        "Combine resistors: $12 - 6I = 0 \\implies I = \\frac{12}{6} = 2\\text{ A}$.",
                        "Voltage drop across $R_2$: $V_2 = I \\cdot R_2 = 2 \\times 4 = 8\\text{ V}$ (check: $4\\text{ V} + 8\\text{ V} = 12\\text{ V}$).",
                    ],
                    "answer": "Current $I = 2\\text{ A}$, $V_1 = 4\\text{ V}$, $V_2 = 8\\text{ V}$.",
                    "difficulty": "easy",
                },
            }

        if "eigenvalue" in text or "eigenvector" in text:
            return {
                "card_type": "formula_card",
                "title": "Eigenvalue & Eigenvector Equation",
                "latex": r"A \mathbf{v} = \lambda \mathbf{v}",
                "highlight_term": r"\lambda \mathbf{v}",
                "note": "Matrix A only scales eigenvector v by scalar eigenvalue lambda.",
                "concept_breakdown": "Most vectors rotate when multiplied by a matrix $A$. Eigenvectors are special directions that stay on their exact same line and only stretch or shrink by factor $\\lambda$.",
                "solved_example": {
                    "problem": "Find the eigenvalues of $A = \\begin{pmatrix} 3 & 0 \\\\ 0 & 5 \\end{pmatrix}$ and verify for $\\mathbf{v} = \\begin{pmatrix} 1 \\\\ 0 \\end{pmatrix}$.",
                    "steps": [
                        "Solve $\\det(A - \\lambda I) = (3 - \\lambda)(5 - \\lambda) = 0 \\implies \\lambda_1 = 3, \\lambda_2 = 5$.",
                        "Multiply $A\\mathbf{v} = \\begin{pmatrix} 3 & 0 \\\\ 0 & 5 \\end{pmatrix}\\begin{pmatrix} 1 \\\\ 0 \\end{pmatrix} = \\begin{pmatrix} 3 \\\\ 0 \\end{pmatrix} = 3\\mathbf{v}$.",
                    ],
                    "answer": "Eigenvalues are $\\lambda_1 = 3, \\lambda_2 = 5$; vector $(1,0)^T$ scales by $3$.",
                    "difficulty": "easy",
                },
            }

        if any(k in text for k in ("sine", "shm", "simple harmonic", "amplitude", "frequency")):
            return {
                "card_type": "mini_plot",
                "title": "Sine Wave: y = A sin(f * x)",
                "plot_kind": "sine_wave",
                "series": _build_sine_series(1.0, 1.0),
                "x_label": "Phase (rad)",
                "y_label": "Amplitude",
                "params": {"amplitude": 1.0, "frequency": 1.0},
                "concept_breakdown": "In Simple Harmonic Motion, amplitude $A$ controls peak height while angular frequency $\\omega$ (or $f$) controls how tightly oscillations pack per unit time.",
                "solved_example": {
                    "problem": "A wave is $y(x) = 4\\sin(2x)$. Find its maximum height and value at $x = \\frac{\\pi}{4}$.",
                    "steps": [
                        "Read amplitude directly: $A = 4$ (so wave oscillates between $-4$ and $+4$).",
                        "Plug $x = \\frac{\\pi}{4}$: $y = 4\\sin\\left(2 \\cdot \\frac{\\pi}{4}\\right) = 4\\sin\\left(\\frac{\\pi}{2}\\right)$.",
                        "Since $\\sin(\\frac{\\pi}{2}) = 1$, $y = 4 \\times 1 = 4$.",
                    ],
                    "answer": "Peak amplitude is $4$, and $y(\\pi/4) = 4$.",
                    "difficulty": "easy",
                },
            }

        return None

    async def _tier2_unseen_topic(self, transcript: str, topic: str) -> dict[str, Any] | None:
        if self.offline_mode:
            return self._deterministic_fallback_card(transcript, topic)

        api_key = os.getenv("SARVAM_API_KEY", "").strip()
        if api_key:
            # One retry: a failed card used to leave the PREVIOUS question's board up.
            for attempt in (1, 2):
                try:
                    llm_card = await asyncio.wait_for(
                        asyncio.to_thread(self._call_sarvam_card_sync, api_key, transcript, topic),
                        timeout=self.llm_timeout_s,
                    )
                    if isinstance(llm_card, dict) and llm_card.get("skip") is True:
                        # The card LLM judged it not a question (noise / mis-hearing).
                        self.last_skipped = True
                        return None
                    for_q = llm_card.get("for_question") if isinstance(llm_card, dict) else None
                    card = validate_card(llm_card)
                    self.board_question = (
                        str(for_q).strip()[:300] if isinstance(for_q, str) and for_q.strip() else transcript
                    )
                    return card
                except asyncio.CancelledError:
                    raise
                except Exception as exc:  # [integration] log & fall back cleanly
                    _logger.warning(
                        "VisualSidecar Tier-2 LLM/validation failed (attempt %d, topic=%s, query=%r): %s",
                        attempt, topic, transcript[:80], exc,
                    )

        # LLM failed twice: a card that names this exact concept, else a plain card
        # titled with the question being discussed, so the board never keeps
        # showing a different question than the one the voice is answering.
        if not api_key:
            return self._deterministic_fallback_card(transcript, topic)
        card = self._try_preset_fast_path(transcript) or self._deterministic_fallback_card(transcript, topic, strict=True)
        if card is not None:
            self.board_question = transcript
            return card
        question = self.prior_question if self.prior_question and len(transcript.split()) < 8 else transcript
        title = re.sub(r"[^\w\s\-'?]", " ", question).strip()
        title = " ".join(title.split()[:8]) or "Your question"
        self.board_question = question
        return {
            "card_type": "formula_card",
            "title": title,
            "latex": r"\text{" + re.sub(r"[{}\\$^_%&#~]", " ", title) + r"}",
            "highlight_term": None,
            "note": "Listen to the tutor's explanation; the detailed board could not be prepared this time.",
            "concept_breakdown": "",
            "solved_example": None,
        }

    def _call_sarvam_card_sync(
        self,
        api_key: str,
        transcript: str,
        topic: str,
    ) -> dict[str, Any]:
        url = os.getenv("SARVAM_API_URL", "https://api.sarvam.ai/v1/chat/completions")
        model = os.getenv("SARVAM_MODEL", "sarvam-105b")
        system_prompt = (
            "You are preparing a rich Classroom Whiteboard card for a STEM professor teaching an Indian student "
            "across Physics, Chemistry, Biology, Mathematics, and Computer Science.\n"
            "Return ONLY valid JSON matching one of:\n"
            '1) {"card_type":"formula_card","title":str,"latex":str,"highlight_term":str|null,"note":str,"concept_breakdown":str,"solved_example":{"problem":str,"steps":[str],"answer":str,"difficulty":"easy"|"medium"|"hard"},"follow_ups":[str]}\n'
            '2) {"card_type":"code_highlight","title":str,"language":str,"code":[str],"highlight_lines":[int],"concept_breakdown":str,"solved_example":{"problem":str,"steps":[str],"answer":str,"difficulty":"easy"|"medium"|"hard"},"follow_ups":[str]}\n'
            '3) {"card_type":"mini_plot","title":str,"plot_kind":str,"series":[{"name":str,"points":[{"x":num,"y":num}]}],"x_label":str,"y_label":str,"params":dict,"concept_breakdown":str,"solved_example":{"problem":str,"steps":[str],"answer":str,"difficulty":"easy"|"medium"|"hard"},"follow_ups":[str]}\n'
            "Rules:\n"
            "- Answer ONLY the student's current query directly. Do NOT carry over unrelated prior topics.\n"
            "- 'title' must be crisp plain text (NO $ or LaTeX inside 'title').\n"
            "- 'latex' must be valid KaTeX math ONLY (NEVER put $ delimiters inside 'latex'; use \\\\text{...} for words).\n"
            "- For Chemistry: write balanced chemical equations, rate/equilibrium laws, or IUPAC formulas in 'latex' using standard KaTeX like `6\\\\text{CO}_2 + 6\\\\text{H}_2\\\\text{O} \\\\rightarrow \\\\text{C}_6\\\\text{H}_{12}\\\\text{O}_6 + 6\\\\text{O}_2`, `\\\\text{N}_2 + 3\\\\text{H}_2 \\\\rightleftharpoons 2\\\\text{NH}_3`, `\\\\Delta H < 0` (avoid fragile bare commands without double-escaped JSON backslashes). Put stoichiometry, pH, molarity, or step-by-step reaction mechanisms in `solved_example`.\n"
            "- For Biology: NEVER invent fake math formulas. Use 'latex' for the Core Biological Principle, Pathway Summary, or Key Ratio (e.g., `\\\\text{DNA} \\\\xrightarrow{\\\\text{Transcription}} \\\\text{mRNA} \\\\xrightarrow{\\\\text{Translation}} \\\\text{Protein}`, `\\\\text{Mitosis: } 2n \\\\rightarrow 2n + 2n`, or `\\\\text{Phenotypic Ratio} = 3 : 1`), put structure-function intuition in `concept_breakdown`, and put step-by-step stages, physiological pathways, or Punnett cross steps in `solved_example`.\n"
            "- In JSON strings, ALWAYS double-escape EVERY LaTeX backslash (`\\\\frac`, `\\\\text{net}`, `\\\\rightarrow`, `\\\\rightleftharpoons`, `\\\\int_{0}^{1}`).\n"
            "- Wrap EVERY mathematical or chemical expression inside `$...$` in `steps`, `problem`, `answer`, `note`, and `concept_breakdown`.\n"
            "- ALWAYS include a clear `concept_breakdown` and a COMPLETE, concrete step-by-step `solved_example` (`problem`, 3-6 `steps`, `answer`). NEVER write placeholder steps like 'Simplify to obtain the final numeric value'.\n"
            "- If asked for another question or an easier example, solve a brand-new problem.\n"
            "- Include 3 helpful follow_ups such as 'Solve another question' and 'Explain with an easier example'.\n"
            "- ALWAYS include \"for_question\": the complete standalone question this card answers "
            "(resolve follow-ups like 'samajh nahi aaya' into the actual question, e.g. 'Explain integration in simpler words').\n"
            "CONVERSATION RULES (you are given the previous question and the current whiteboard):\n"
            "- If the student's message is a NEW question (names a concept, even briefly like 'Dijkstra.' or 'What is velocity'), "
            "make the card for THAT question only; ignore the previous topic.\n"
            "- If it is a follow-up about the previous question (did not understand, explain again, simpler, why, another or "
            "easier example, 'iska example do'), make the card on the SAME concept as the previous question, adapted as asked.\n"
            "- If it is not a question at all (noise, a single unclear word, 'okay', 'hmm', a mis-heard fragment), return exactly "
            "{\"skip\": true}.\n"
            "- NEVER invent a topic the student did not ask about."
        )
        wants_another = _wants_another_question(transcript)
        wants_easier = _wants_easier_example(transcript)
        wants_ex_only = _wants_example_only(transcript)
        if wants_another or wants_easier or wants_ex_only:
            prior_title = (self.current_card or {}).get("title") or "none"
            prior_probs = " | ".join(self.recent_problems[-4:]) if self.recent_problems else "none"
            user_msg = (
                f"Active topic: {topic}\n"
                f"Current whiteboard title: {prior_title}\n"
                f"Previously solved (DO NOT repeat if asking for another): {prior_probs if (wants_another or wants_easier) else 'none'}\n"
                f"Student asked ONLY for a complete solved example/problem: {'YES (put complete problem, full concrete computation steps with NO skipped/vague step, and exact evaluated final answer in solved_example)' if wants_ex_only else 'no'}\n"
                f"Student wants another problem: {'YES' if wants_another else 'no'}\n"
                f"Student wants easier example: {'YES (use super-simple beginner numbers)' if wants_easier else 'no'}\n"
                f"Student query: {transcript}"
            )
        elif self.prior_question:
            prior_title = (self.current_card or {}).get("title") or "none"
            user_msg = (
                f"Previous question: {self.prior_question}\n"
                f"Current whiteboard title: {prior_title}\n"
                "Decide whether the message below is a NEW question, a follow-up on the previous question, "
                "or not a question (skip), per the CONVERSATION RULES. If it is a follow-up, stay on the SAME "
                "concept; do NOT switch to another subject.\n"
                f"Student message: {transcript}"
            )
        else:
            user_msg = f"Student message: {transcript}\n(First question of the conversation.)"
        payload = json.dumps(
            {
                "model": model,
                "temperature": 0.25 if (wants_another or wants_easier) else 0.15,
                "max_tokens": 950,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_msg},
                ],
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
                "api-subscription-key": api_key,  # [integration] header Sarvam/Pipecat use
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=self.llm_timeout_s) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        content = (body["choices"][0]["message"].get("content") or "").strip()  # [integration] null-safe
        sanitized = _sanitize_raw_json_latex(content)
        return json.loads(sanitized)

    def _deterministic_fallback_card(self, transcript: str, topic: str, strict: bool = False) -> dict[str, Any] | None:
        """Offline cards. strict=True (the online LLM failed): only cards matching a
        concept named in the transcript; topic-wide / placeholder cards -> None."""
        lower = transcript.lower()
        if "bayes" in lower:
            return {
                "card_type": "formula_card",
                "title": "Bayes' Theorem",
                "latex": r"P(A|B) = \frac{P(B|A) \cdot P(A)}{P(B)}",
                "highlight_term": "P(B|A)",
                "note": "Posterior probability updates prior belief P(A) using likelihood P(B|A).",
                "concept_breakdown": "Bayes' theorem updates our starting probability $P(A)$ after we observe new evidence $B$, scaling by how likely that evidence is when $A$ is true.",
                "solved_example": {
                    "problem": "A test is $90\\%$ accurate ($P(+|\\text{flu})=0.9$), $10\\%$ false positive ($P(+|\\text{ok})=0.1$), and $1\\%$ of people have flu. Find $P(\\text{flu}|+)$.",
                    "steps": [
                        "Numerator: $P(+|\\text{flu})P(\\text{flu}) = 0.9 \\times 0.01 = 0.009$.",
                        "Total positive probability: $P(+) = 0.009 + 0.1 \\times 0.99 = 0.108$.",
                        "Divide: $P(\\text{flu}|+) = \\frac{0.009}{0.108} \\approx 0.0833$.",
                    ],
                    "answer": "$P(\\text{flu}|+) \\approx 8.3\\%$.",
                    "difficulty": "medium",
                },
            }

        if any(k in lower for k in ("sn1", "sn2", "nucleophilic", "carbocation")):
            return {
                "card_type": "formula_card",
                "title": "SN1 vs SN2 Nucleophilic Substitution",
                "latex": r"\text{SN1: Rate} = k[\text{R-X}] \quad | \quad \text{SN2: Rate} = k[\text{R-X}][\text{Nu}^-]",
                "highlight_term": r"[\text{R-X}]",
                "note": "SN1 is a 2-step carbocation pathway (racemization); SN2 is a 1-step backside attack (inversion).",
                "concept_breakdown": "In SN1, leaving group exits first to form a planar carbocation, so 3° substrates react fastest and polar protic solvents stabilize ions. In SN2, nucleophile attacks from 180° opposite side in one step, favoring less-hindered 1° substrates and giving Walden inversion.",
                "solved_example": {
                    "problem": "Compare reaction of $(R)\\text{-2-bromobutane}$ with $\\text{OH}^-$ (SN2) vs solvolysis in $\\text{H}_2\\text{O}$ (SN1) for $(CH_3)_3C\\text{Br}$.",
                    "steps": [
                        "For $(R)\\text{-2-bromobutane} + \\text{OH}^-$ in acetone: strong nucleophile attacks 180° opposite $-\\text{Br}$ in one concerted transition state.",
                        "Result: $100\\%$ Walden inversion to $(S)\\text{-butan-2-ol}$ with $\\text{Rate} = k[\\text{R-Br}][\\text{OH}^-]$.",
                        "For $(CH_3)_3C\\text{Br}$ ($3^\\circ$) in $\\text{H}_2\\text{O}$: steric bulk blocks backside attack; $\\text{Br}^-$ leaves first to give planar $(CH_3)_3C^+$ carbocation.",
                        "Water attacks top and bottom equally, giving racemic $(CH_3)_3C\\text{-OH}$ with $\\text{Rate} = k[(CH_3)_3C\\text{Br}]$.",
                    ],
                    "answer": "SN2 flips configuration (inversion, $1^\\circ > 2^\\circ$); SN1 scrambles it (racemization, $3^\\circ > 2^\\circ$).",
                    "difficulty": "medium",
                },
            }

        if any(k in lower for k in ("chatelier", "equilibrium", "haber")):
            return self._offline_classroom_variants("chemistry", _wants_easier_example(lower))[1]

        if any(k in lower for k in ("ph ", " ph", "hcl", "naoh", "pka", "buffer", "molarity")) or (topic == "chemistry" and not strict):
            return self._offline_classroom_variants("chemistry", _wants_easier_example(lower))[0]

        if any(k in lower for k in ("mitosis", "meiosis", "photosynthesis", "mendel", "monohybrid", "punnett", "dna", "transcription")) or (topic == "biology" and not strict):
            for v in self._offline_classroom_variants("biology", _wants_easier_example(lower)):
                if ("mitosis" in lower or "meiosis" in lower) and "mitosis" in v["title"].lower():
                    return v
                if ("photosynthesis" in lower or "calvin" in lower) and "photosynthesis" in v["title"].lower():
                    return v
                if ("mendel" in lower or "monohybrid" in lower or "punnett" in lower) and "mendel" in v["title"].lower():
                    return v
            return self._offline_classroom_variants("biology", _wants_easier_example(lower))[0]

        if strict:
            return None
        # Classroom follow-up / example-only rotation when offline.
        if _wants_another_question(lower) or _wants_easier_example(lower) or _wants_example_only(lower):
            variants = self._offline_classroom_variants(topic, _wants_easier_example(lower))
            if variants:
                pick = variants[self.variant_index % len(variants)]
                self.variant_index += 1
                return pick

        # A follow-up with no topic of its own keeps the current board rather than
        # a placeholder card titled with the student's sentence.
        if self.prior_question and self.current_card is not None:
            return copy.deepcopy(self.current_card)
        if topic == "calculus":
            return self._offline_classroom_variants(topic, False)[0]

        clean_title = re.sub(r"[^A-Za-z0-9\s\-']", " ", transcript).strip()
        short_title = " ".join(clean_title.split()[:6]) or f"{topic.replace('_', ' ').title()} Concept"
        return {
            "card_type": "formula_card",
            "title": short_title,
            "latex": r"\text{Concept: } " + short_title.replace("_", " "),
            "highlight_term": None,
            "note": f"Classroom walkthrough for {topic.replace('_', ' ')}.",
            "concept_breakdown": f"Visual classroom board summary for {topic.replace('_', ' ')}.",
            "solved_example": None,
        }

    def _offline_classroom_variants(self, topic: str, easier: bool) -> list[dict[str, Any]]:
        """Rotating classroom solved examples when offline/fallback handles 'solve another' / 'easier example'."""
        if topic == "circuits":
            return [
                {
                    "card_type": "formula_card",
                    "title": "KVL & Series Circuit · Easy Classroom Example" if easier else "KVL Practice · Two-Resistor Drop",
                    "latex": r"V_{\text{battery}} = V_1 + V_2 = I R_1 + I R_2",
                    "highlight_term": "V_1 + V_2",
                    "note": "Think of battery voltage like water pressure split smoothly across two narrow pipes.",
                    "concept_breakdown": "If two bulbs are in one single loop on a $10\\text{ V}$ battery, the voltage drops across both bulbs MUST add back up to $10\\text{ V}$.",
                    "solved_example": {
                        "problem": "A $10\\text{ V}$ battery powers a $3\\,\\Omega$ and a $2\\,\\Omega$ resistor in series. Find current $I$ and each drop.",
                        "steps": [
                            "Total resistance: $R_{\\text{eq}} = 3 + 2 = 5\\,\\Omega$.",
                            "Current: $I = \\frac{V}{R_{\\text{eq}}} = \\frac{10}{5} = 2\\text{ A}$.",
                            "Drops: $V_1 = 2 \\times 3 = 6\\text{ V}$ and $V_2 = 2 \\times 2 = 4\\text{ V}$ ($6+4=10\\text{ V}$).",
                        ],
                        "answer": "$I = 2\\text{ A}$, $V_1 = 6\\text{ V}$, $V_2 = 4\\text{ V}$.",
                        "difficulty": "easy",
                    },
                },
                {
                    "card_type": "formula_card",
                    "title": "KVL Practice · Closed Mesh with Two Sources",
                    "latex": r"18 - 6 - I(2 + 4) = 0",
                    "highlight_term": "18 - 6",
                    "note": "Opposing batteries subtract; resistors always drop potential in the direction of current.",
                    "concept_breakdown": "When two batteries face opposite ways in a loop, the stronger battery pushes current and the weaker battery resists like a $-V_2$ drop.",
                    "solved_example": {
                        "problem": "A loop has $+18\\text{ V}$ source, an opposing $6\\text{ V}$ battery, and resistors $2\\,\\Omega$ and $4\\,\\Omega$. Find loop current $I$.",
                        "steps": [
                            "Write KVL around the loop: $+18 - 6 - 2I - 4I = 0$.",
                            "Simplify: $12 - 6I = 0 \\implies I = \\frac{12}{6} = 2\\text{ A}$.",
                        ],
                        "answer": "Clockwise current $I = 2\\text{ A}$.",
                        "difficulty": "medium",
                    },
                },
            ]
        if topic == "algorithms":
            return [
                {
                    "card_type": "code_highlight",
                    "title": "Dijkstra · Super Simple 3-City Analogy" if easier else "Dijkstra Practice · 4-Node Relaxation Trace",
                    "language": "python",
                    "code": [
                        "# Start at Home (0 min)",
                        "# Bus Stop = 2 min direct | Metro = 10 min direct",
                        "# Shortcut: Bus Stop -> Metro = 3 min",
                        "best['Home'] = 0",
                        "best['Bus'] = 2          # Popped first from min-heap!",
                        "best['Metro'] = min(10, 2 + 3)  # Relaxed to 5 min",
                    ],
                    "highlight_lines": [5, 6],
                    "concept_breakdown": "Just like commuting: reach the nearest stop first ($2$ min), then check if going through that stop reaches the Metro faster ($2 + 3 = 5$ min) than going direct ($10$ min)!",
                    "solved_example": {
                        "problem": "Fastest travel time from Home to Metro: Home $\\to$ Bus ($2$ min), Home $\\to$ Metro ($10$ min), Bus $\\to$ Metro ($3$ min).",
                        "steps": [
                            "Initially: Bus $= 2$, Metro $= 10$. Pick closest unvisited stop: Bus ($2$).",
                            "From Bus, check path to Metro: $2 + 3 = 5$ min.",
                            "Since $5 < 10$, update best[Metro] $= 5$ min.",
                        ],
                        "answer": "Shortest path Home $\\to$ Bus $\\to$ Metro $= 5$ minutes.",
                        "difficulty": "easy",
                    },
                },
            ]
        if topic == "linear_algebra":
            return [
                {
                    "card_type": "formula_card",
                    "title": "Eigenvalues · Simple Trace & Determinant Shortcut",
                    "latex": r"\lambda_1 + \lambda_2 = \operatorname{tr}(A), \quad \lambda_1 \cdot \lambda_2 = \det(A)",
                    "highlight_term": r"\operatorname{tr}(A)",
                    "note": "Sum of diagonal entries equals sum of eigenvalues; determinant equals their product.",
                    "concept_breakdown": "Instead of expanding a messy polynomial every time, find two numbers whose sum is the trace (diagonal sum) and product is the determinant!",
                    "solved_example": {
                        "problem": "Find eigenvalues of $A = \\begin{pmatrix} 4 & 1 \\\\ 2 & 3 \\end{pmatrix}$ without factoring $\\det(A-\\lambda I)$ from scratch.",
                        "steps": [
                            "Trace: $\\lambda_1 + \\lambda_2 = 4 + 3 = 7$.",
                            "Determinant: $\\lambda_1 \\cdot \\lambda_2 = (4)(3) - (1)(2) = 10$.",
                            "Two numbers summing to $7$ with product $10$ are $5$ and $2$.",
                        ],
                        "answer": "$\\lambda_1 = 5, \\lambda_2 = 2$.",
                        "difficulty": "easy",
                    },
                },
            ]
        if topic == "physics":
            return [
                {
                    "card_type": "formula_card",
                    "title": "Newton's Second Law of Motion",
                    "latex": r"\vec{F}_{\text{net}} = m\vec{a}",
                    "highlight_term": r"m\vec{a}",
                    "note": "Net force equals mass times acceleration.",
                    "concept_breakdown": "A bigger net force gives a bigger acceleration; a heavier body accelerates less for the same force.",
                    "solved_example": {
                        "problem": "A net force of $10\\text{ N}$ acts on a $2\\text{ kg}$ block. Find its acceleration.",
                        "steps": [
                            "Write the law: $F_{\\text{net}} = m a$.",
                            "Rearrange for acceleration: $a = \\frac{F_{\\text{net}}}{m}$.",
                            "Substitute: $a = \\frac{10}{2} = 5$.",
                        ],
                        "answer": "$a = 5\\text{ m/s}^2$.",
                        "difficulty": "easy",
                    },
                },
            ]
        if topic == "calculus":  # (was shared with physics: physics questions got an integration card)
            return [
                {
                    "card_type": "formula_card",
                    "title": "Integration by Substitution",
                    "latex": r"\int f(g(x))\,g'(x)\,dx = \int f(u)\,du",
                    "highlight_term": r"g'(x)\,dx",
                    "note": "Spot an inner function $u = g(x)$ whose derivative appears right beside it.",
                    "concept_breakdown": "Chain rule in reverse: substitute $u = g(x)$ and $du = g'(x)\\,dx$ to simplify both the integrand and the limits.",
                    "solved_example": {
                        "problem": "Evaluate $\\int_{0}^{1} 2x \\cos(x^2)\\,dx$.",
                        "steps": [
                            "Let $u = x^2$, so $du = 2x\\,dx$.",
                            "Change bounds: at $x = 0$, $u = 0^2 = 0$; at $x = 1$, $u = 1^2 = 1$.",
                            "Rewrite as $\\int_{0}^{1} \\cos(u)\\,du$.",
                            "Integrate: $[\\sin(u)]_{0}^{1} = \\sin(1) - \\sin(0) = \\sin(1) - 0 = \\sin(1)$.",
                        ],
                        "answer": "$\\sin(1) \\approx 0.8415$.",
                        "difficulty": "easy",
                    },
                },
            ]
        if topic == "chemistry":
            return [
                {
                    "card_type": "formula_card",
                    "title": "pH of Strong Acid & Aqueous Equilibrium",
                    "latex": r"\text{pH} = -\log_{10}[\text{H}^+]",
                    "highlight_term": r"[\text{H}^+]",
                    "note": "Every $10\\times$ dilution of hydrogen ion concentration increases $\\text{pH}$ by $1$ unit.",
                    "concept_breakdown": "Strong acids like $\\text{HCl}$ ionize $100\\%$ in water: $\\text{HCl}(aq) \\rightarrow \\text{H}^+(aq) + \\text{Cl}^-(aq)$. Taking $-\\log_{10}$ turns tiny exponential molarities ($10^{-3}\\text{ M}$) into clean numbers ($3$).",
                    "solved_example": {
                        "problem": "Calculate the $\\text{pH}$ of a $0.001\\text{ M}$ $\\text{HCl}$ solution at $25^\\circ\\text{C}$.",
                        "steps": [
                            "$\\text{HCl}$ dissociates completely: $[\\text{H}^+] = 0.001\\text{ M} = 10^{-3}\\text{ M}$.",
                            "Apply formula: $\\text{pH} = -\\log_{10}(10^{-3})$.",
                            "Evaluate log: $\\text{pH} = -(-3) = 3$.",
                        ],
                        "answer": "$\\text{pH} = 3$ (strongly acidic).",
                        "difficulty": "easy",
                    },
                },
                {
                    "card_type": "formula_card",
                    "title": "Le Chatelier Principle · Haber Process",
                    "latex": r"\text{N}_2(g) + 3\text{H}_2(g) \rightleftharpoons 2\text{NH}_3(g), \quad \Delta H = -92.4\text{ kJ}",
                    "highlight_term": r"\rightleftharpoons",
                    "note": "Reversible systems shift to oppose any pressure, temperature, or concentration stress.",
                    "concept_breakdown": "In ammonia synthesis, reactants have $4$ gas moles while products have $2$. High pressure pushes toward fewer moles ($\\text{NH}_3$), while moderate cooling favors the exothermic forward step.",
                    "solved_example": {
                        "problem": "Predict how $\\text{NH}_3$ yield changes when (a) pressure increases, (b) temperature drops, and (c) $\\text{N}_2$ is added.",
                        "steps": [
                            "Pressure $\\uparrow$: gas moles go $4 \\rightarrow 2$, so equilibrium shifts right toward fewer moles (more $\\text{NH}_3$).",
                            "Temperature $\\downarrow$: forward reaction is exothermic ($\\Delta H < 0$), so cooling shifts equilibrium right to release heat.",
                            "Add $\\text{N}_2$: excess reactant drives forward consumption until a new equilibrium ratio forms.",
                        ],
                        "answer": "High pressure, lower temperature, and added $\\text{N}_2$ all increase $\\text{NH}_3$ yield.",
                        "difficulty": "medium",
                    },
                },
            ]
        if topic == "biology":
            return [
                {
                    "card_type": "formula_card",
                    "title": "Mitosis vs Meiosis Cell Division",
                    "latex": r"\text{Mitosis: } 2n \rightarrow 2n + 2n \quad | \quad \text{Meiosis: } 2n \rightarrow 4 \times n",
                    "highlight_term": r"4 \times n",
                    "note": "Mitosis preserves diploid chromosome count ($2n$) for growth; meiosis halves it ($n$) for gametes.",
                    "concept_breakdown": "Structure follows purpose: somatic repair needs exact diploid copies (one division, no crossing over), while sexual reproduction needs haploid gametes with genetic shuffling via pachytene crossing over.",
                    "solved_example": {
                        "problem": "Compare a human diploid cell ($2n = 46$) undergoing Mitosis vs Meiosis.",
                        "steps": [
                            "Interphase S-phase duplicates DNA in both ($46$ chromosomes become $92$ sister chromatids).",
                            "Mitosis undergoes $1$ division (Prophase, Metaphase, Anaphase, Telophase) -> $2$ identical daughter cells, each $2n = 46$.",
                            "Meiosis I separates homologous pairs after crossing over; Meiosis II splits sister chromatids -> $4$ genetically varied gametes, each $n = 23$.",
                        ],
                        "answer": "Mitosis: $2$ identical cells ($2n=46$); Meiosis: $4$ unique gametes ($n=23$).",
                        "difficulty": "easy",
                    },
                },
                {
                    "card_type": "formula_card",
                    "title": "Photosynthesis · Light & Dark Reactions",
                    "latex": r"6\text{CO}_2 + 6\text{H}_2\text{O} \xrightarrow{\text{Light, Chlorophyll}} \text{C}_6\text{H}_{12}\text{O}_6 + 6\text{O}_2",
                    "highlight_term": r"\text{Light, Chlorophyll}",
                    "note": "Light reaction (thylakoid) charges energy carriers $\\text{ATP}$ + $\\text{NADPH}$; Calvin cycle (stroma) builds glucose.",
                    "concept_breakdown": "Think of a two-part factory inside chloroplasts: solar panels in thylakoid membranes split water to release $\\text{O}_2$ and fill $\\text{ATP}$/$\\text{NADPH}$ batteries; the stroma uses those batteries to fix $\\text{CO}_2$ into sugar.",
                    "solved_example": {
                        "problem": "Trace how $1\\text{ glucose}$ molecule forms across Light Reaction and Calvin Cycle.",
                        "steps": [
                            "Light reaction (Thylakoid): chlorophyll absorbs photons, photolysis splits $\\text{H}_2\\text{O} \\rightarrow \\frac{1}{2}\\text{O}_2 + 2\\text{H}^+ + 2e^-$, making $\\text{ATP}$ and $\\text{NADPH}$.",
                            "Carbon fixation (Stroma): RuBisCO attaches $\\text{CO}_2$ to $5\\text{-C}$ $\\text{RuBP}$ -> two $3\\text{-C}$ $\\text{3-PGA}$ molecules.",
                            "Reduction & Regeneration: $\\text{ATP}$ and $\\text{NADPH}$ reduce $\\text{3-PGA}$ to $\\text{G3P}$; two $\\text{G3P}$ ($6$ carbons) form glucose while the rest regenerates $\\text{RuBP}$.",
                        ],
                        "answer": "Light reaction supplies $\\text{O}_2 + \\text{ATP} + \\text{NADPH}$; Calvin cycle fixes $6\\text{ CO}_2$ into $\\text{C}_6\\text{H}_{12}\\text{O}_6$.",
                        "difficulty": "medium",
                    },
                },
                {
                    "card_type": "formula_card",
                    "title": "Mendel Monohybrid Cross (3:1 Ratio)",
                    "latex": r"\text{F}_1: Tt \times Tt \rightarrow 1\,TT : 2\,Tt : 1\,tt \quad (\text{Phenotype } 3 : 1)",
                    "highlight_term": r"3 : 1",
                    "note": "Recessive trait reappears cleanly in $25\\%$ of $\\text{F}_2$ offspring by Law of Segregation.",
                    "concept_breakdown": "Each hybrid parent ($Tt$) makes $50\\%$ $T$ and $50\\%$ $t$ gametes during meiosis. Because dominant allele $T$ masks $t$ whenever present, three out of four Punnett boxes show the tall phenotype.",
                    "solved_example": {
                        "problem": "Cross pure tall pea ($TT$) with pure dwarf ($tt$), then self-cross $\\text{F}_1$ ($Tt \\times Tt$). Find $\\text{F}_2$ ratios.",
                        "steps": [
                            "$\\text{P}$ gametes: $T$ from tall, $t$ from dwarf -> all $\\text{F}_1$ plants are heterozygous tall ($Tt$).",
                            "Self-cross $Tt \\times Tt$: each parent produces gametes $T$ ($0.5$) and $t$ ($0.5$).",
                            "Punnett grid outcomes: $TT$ (tall, $1/4$), $Tt$ (tall, $1/4$), $tT$ (tall, $1/4$), $tt$ (dwarf, $1/4$).",
                        ],
                        "answer": "Genotypic ratio $1\\,TT : 2\\,Tt : 1\\,tt$; Phenotypic ratio $3\\text{ Tall} : 1\\text{ Dwarf}$.",
                        "difficulty": "easy",
                    },
                },
            ]
        return []
