"""Non-blocking morphing UI sidecar with two-tier card generation."""

from __future__ import annotations

import asyncio
import copy
import json
import math
import os
import re
import urllib.error
import urllib.request
from typing import Any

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
            "Dry run example dikhao",
            "Time complexity kaise nikali?",
            "Line 4 highlight karo",
        ]
    if card_type == "mini_plot":
        return [
            "Amplitude double karo",
            "Frequency double karo",
            "Real-world example batao",
        ]
    return [
        "Second term highlight karo",
        "Real-world analogy batao",
        "Exam shortcut trick dikhao",
    ]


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
        follow_ups, misconception_alert = _normalize_optional_fields(card, card_type, title)
        return {
            "card_type": "formula_card",
            "title": title.strip(),
            "latex": latex.strip(),
            "highlight_term": highlight_term.strip() if isinstance(highlight_term, str) and highlight_term.strip() else None,
            "note": note.strip(),
            "follow_ups": follow_ups,
            "misconception_alert": misconception_alert,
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
        return {
            "card_type": "code_highlight",
            "title": title.strip(),
            "language": language.strip(),
            "code": list(code),
            "highlight_lines": valid_lines,
            "follow_ups": follow_ups,
            "misconception_alert": misconception_alert,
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
        return {
            "card_type": "mini_plot",
            "title": title.strip(),
            "plot_kind": plot_kind.strip(),
            "series": copy.deepcopy(series),
            "x_label": x_label.strip(),
            "y_label": y_label.strip(),
            "params": copy.deepcopy(params),
            "follow_ups": follow_ups,
            "misconception_alert": misconception_alert,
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

    def __init__(self, llm_timeout_s: float = 2.5, offline_mode: bool = False) -> None:
        self.llm_timeout_s = llm_timeout_s
        self.offline_mode = offline_mode
        self.current_card: dict[str, Any] | None = None

    async def generate_card(
        self,
        transcript: str,
        topic: str = "general_stem",
    ) -> dict[str, Any]:
        """Generate or mutate a validated visual card without blocking voice."""
        # Tier 1m: Instant misconception interception presets (< 5 ms).
        misconception = self._try_misconception_preset(transcript)
        if misconception is not None:
            self.current_card = validate_card(misconception)
            return copy.deepcopy(self.current_card)

        # Tier 1a: In-place voice-steered mutation of the active card (< 5 ms).
        mutated = self._try_in_place_mutation(transcript)
        if mutated is not None:
            self.current_card = validate_card(mutated)
            return copy.deepcopy(self.current_card)

        # Tier 1b: Instant preset fast-path (< 5 ms).
        preset = self._try_preset_fast_path(transcript)
        if preset is not None:
            self.current_card = validate_card(preset)
            return copy.deepcopy(self.current_card)

        # Tier 2: Unseen-topic async LLM call with deterministic offline fallback.
        card = await self._tier2_unseen_topic(transcript, topic)
        self.current_card = validate_card(card)
        return copy.deepcopy(self.current_card)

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
                params["amplitude"] = amp
                params["frequency"] = freq
                card["params"] = params
                card["series"] = _build_sine_series(amp, freq)
                return card

            if card["plot_kind"] == "bigo_comparison":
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
                "follow_ups": [
                    "Power rule phir se dikhao",
                    "x^3 ka derivative kya hoga?",
                    "Integration aur area ka link?",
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
                "follow_ups": [
                    "Bellman-Ford kaise fix karta hai?",
                    "Negative cycle pe kya hoga?",
                    "Line 6 highlight karo",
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
                "follow_ups": [
                    "Negative weights pe kya hoga?",
                    "Time complexity kaise nikali?",
                    "Line 4 highlight karo",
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
            }

        if "kirchhoff" in text or "kvl" in text or "voltage law" in text:
            return {
                "card_type": "formula_card",
                "title": "Kirchhoff's Voltage Law (KVL)",
                "latex": r"\sum V_{loop} = V_{source} - I R_1 - I R_2 = 0",
                "highlight_term": "V_{source}",
                "note": "Sum of all voltage rises and drops around a closed loop equals zero.",
            }

        if "eigenvalue" in text or "eigenvector" in text:
            return {
                "card_type": "formula_card",
                "title": "Eigenvalue & Eigenvector Equation",
                "latex": r"A \mathbf{v} = \lambda \mathbf{v}",
                "highlight_term": r"\lambda \mathbf{v}",
                "note": "Matrix A only scales eigenvector v by scalar eigenvalue lambda.",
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
            }

        return None

    async def _tier2_unseen_topic(self, transcript: str, topic: str) -> dict[str, Any]:
        if self.offline_mode:
            return self._deterministic_fallback_card(transcript, topic)

        api_key = os.getenv("SARVAM_API_KEY", "").strip()
        if api_key:
            try:
                llm_card = await asyncio.wait_for(
                    asyncio.to_thread(self._call_sarvam_card_sync, api_key, transcript, topic),
                    timeout=self.llm_timeout_s,
                )
                return validate_card(llm_card)
            except asyncio.CancelledError:
                raise
            except Exception:  # [integration] any bad/empty LLM reply -> deterministic card
                pass

        return self._deterministic_fallback_card(transcript, topic)

    def _call_sarvam_card_sync(
        self,
        api_key: str,
        transcript: str,
        topic: str,
    ) -> dict[str, Any]:
        url = os.getenv("SARVAM_API_URL", "https://api.sarvam.ai/v1/chat/completions")
        model = os.getenv("SARVAM_MODEL", "sarvam-105b")
        system_prompt = (
            "Return ONLY valid JSON for one visual card matching one of:\n"
            '1) {"card_type":"formula_card","title":str,"latex":str,"highlight_term":str|null,"note":str}\n'
            '2) {"card_type":"code_highlight","title":str,"language":str,"code":[str],"highlight_lines":[int]}\n'
            '3) {"card_type":"mini_plot","title":str,"plot_kind":str,"series":[dict],"x_label":str,"y_label":str,"params":dict}'
        )
        payload = json.dumps(
            {
                "model": model,
                "temperature": 0.1,
                "max_tokens": 350,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": f"Topic: {topic}\nStudent query: {transcript}"},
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
        if content.startswith("```"):
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content, flags=re.DOTALL).strip()
        return json.loads(content)

    def _deterministic_fallback_card(self, transcript: str, topic: str) -> dict[str, Any]:
        lower = transcript.lower()
        if "bayes" in lower:
            return {
                "card_type": "formula_card",
                "title": "Bayes' Theorem",
                "latex": r"P(A|B) = \frac{P(B|A) \cdot P(A)}{P(B)}",
                "highlight_term": "P(B|A)",
                "note": "Posterior probability updates prior belief P(A) using likelihood P(B|A).",
            }

        clean_title = re.sub(r"[^A-Za-z0-9\s\-']", " ", transcript).strip()
        short_title = " ".join(clean_title.split()[:6]) or f"{topic.replace('_', ' ').title()} Concept"
        return {
            "card_type": "formula_card",
            "title": short_title,
            "latex": r"\text{Key Concept: } " + short_title.replace("_", " "),
            "highlight_term": None,
            "note": f"Visual summary for {topic.replace('_', ' ')}.",
        }
