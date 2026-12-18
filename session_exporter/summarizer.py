"""Deterministic + optional LLM-enhanced voice session summarizer with barge-in cleanup."""

from __future__ import annotations

import inspect
import json
import os
import re
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from .models import (
    CodeSnippetEntry,
    ConversationHighlight,
    FormulaEntry,
    MasteryScore,
    MisconceptionRecord,
    SessionData,
    SessionSummary,
    TranscriptTurn,
    VocabularyEntry,
)

LLMEnhancer = Callable[
    [SessionData, SessionSummary],
    SessionSummary | dict[str, Any] | Awaitable[SessionSummary | dict[str, Any]],
]

_FILLER_WORDS = {
    "uh",
    "um",
    "umm",
    "hmm",
    "hm",
    "haan",
    "ha",
    "achha",
    "acha",
    "ok",
    "okay",
    "oh",
    "wait",
    "ruko",
    "ek minute",
    "sorry",
    "hello",
    "ho",
    "barobar",
}

_DANGLING_TAILS = {
    "and",
    "or",
    "but",
    "so",
    "because",
    "to",
    "of",
    "in",
    "for",
    "the",
    "a",
    "an",
    "is",
    "are",
    "that",
    "which",
    "matlab",
    "yani",
    "ki",
    "aur",
    "toh",
    "mhanje",
    "ani",
}

_DISPLAY_MATH_RE = re.compile(r"\$\$(.+?)\$\$", re.DOTALL)


def _normalize_latex_key(expr: str) -> str:
    return re.sub(r"\s+", "", expr.strip().strip("$"))


def _clean_interrupted_clause(text: str) -> str:
    """Trim trailing incomplete fragments from an interrupted utterance."""
    cleaned = re.sub(r"(\.{2,}|—|--|-)\s*$", "", text.strip()).strip()
    words = cleaned.split()
    while len(words) > 4 and words[-1].rstrip(",;:").lower() in _DANGLING_TAILS:
        words.pop()
    result = " ".join(words).rstrip(",;:- ")
    if result and result[-1] not in ".!?":
        result += "…"
    return result


def _is_noise_or_filler(text: str) -> bool:
    normalized = re.sub(r"[^\w\s]", "", text.lower()).strip()
    if not normalized:
        return True
    tokens = normalized.split()
    if len(tokens) <= 2 and all(tok in _FILLER_WORDS for tok in tokens):
        return True
    return False


def clean_turns(turns: list[TranscriptTurn]) -> tuple[list[TranscriptTurn], dict[str, int]]:
    """Deduplicate superseded turns and filter/trim mid-sentence barge-in noise.

    Rules:
    1. If multiple turns share the same ``turn_id``, only the latest version is kept.
    2. Turns whose ``superseded_by`` is set are omitted as superseded.
    3. Turns flagged ``interrupted=True`` that are short (< 5 words) or filler-only are
       dropped; longer interrupted turns are cleanly trimmed at clause boundaries.
    """
    ordered = sorted(enumerate(turns), key=lambda item: (item[1].timestamp_sec, item[0]))

    # Resolve duplicate turn_id by keeping the latest index for each turn_id
    latest_by_id: dict[str, int] = {}
    for pos, (_, turn) in enumerate(ordered):
        latest_by_id[turn.turn_id] = pos

    superseded_count = 0
    interrupted_filtered = 0
    interrupted_trimmed = 0
    cleaned: list[TranscriptTurn] = []

    for pos, (_, turn) in enumerate(ordered):
        if latest_by_id.get(turn.turn_id) != pos:
            superseded_count += 1
            continue
        if turn.superseded_by:
            superseded_count += 1
            continue

        if _is_noise_or_filler(turn.text):
            interrupted_filtered += 1
            continue

        if turn.interrupted:
            word_count = len(turn.text.split())
            has_terminal_punct = turn.text.rstrip().endswith((".", "?", "!"))
            if word_count < 5 and not has_terminal_punct:
                interrupted_filtered += 1
                continue
            trimmed_text = _clean_interrupted_clause(turn.text)
            interrupted_trimmed += 1
            cleaned.append(turn.model_copy(update={"text": trimmed_text}))
        else:
            cleaned.append(turn)

    stats = {
        "raw_turns": len(turns),
        "clean_turns": len(cleaned),
        "superseded_turns_removed": superseded_count,
        "interrupted_turns_filtered": interrupted_filtered,
        "interrupted_turns_trimmed": interrupted_trimmed,
    }
    return cleaned, stats


def _extract_topics(session: SessionData, cleaned_turns: list[TranscriptTurn]) -> list[str]:
    seen: set[str] = set()
    topics: list[str] = []

    def add(topic: str | None) -> None:
        if not topic:
            return
        t = topic.strip()
        if t and t.lower() not in seen:
            seen.add(t.lower())
            topics.append(t)

    for t in session.topics:
        add(t)
    for turn in cleaned_turns:
        add(turn.topic)
    for card in session.visual_cards:
        add(card.topic)
    for misc in session.misconceptions:
        add(misc.topic)
    for mastery in session.mastery_scores:
        add(mastery.topic)
    return topics


def _extract_formulas(
    session: SessionData, cleaned_turns: list[TranscriptTurn]
) -> list[FormulaEntry]:
    formulas: list[FormulaEntry] = []
    seen_keys: set[str] = set()

    for card in sorted(session.visual_cards, key=lambda c: c.timestamp_sec):
        if card.card_type == "formula" and card.latex:
            key = _normalize_latex_key(card.latex)
            if key and key not in seen_keys:
                seen_keys.add(key)
                formulas.append(
                    FormulaEntry(
                        title=card.title,
                        latex=card.latex.strip(),
                        highlight_variable=card.highlight_variable,
                        variables=list(card.variables),
                        intuition=card.intuition or card.description,
                        topic=card.topic,
                        timestamp_sec=card.timestamp_sec,
                    )
                )

    # Scan turns for inline $$...$$ formulas not already captured
    for turn in cleaned_turns:
        for match in _DISPLAY_MATH_RE.finditer(turn.text):
            expr = match.group(1).strip()
            key = _normalize_latex_key(expr)
            if key and key not in seen_keys:
                seen_keys.add(key)
                clean_intuition = re.sub(r"\s{2,}", " ", turn.text.replace(match.group(0), "").strip())
                formulas.append(
                    FormulaEntry(
                        title=turn.topic or "Derived Equation",
                        latex=expr,
                        intuition=clean_intuition[:200] or None,
                        topic=turn.topic,
                        timestamp_sec=turn.timestamp_sec,
                    )
                )
    return formulas


def _extract_misconceptions(session: SessionData) -> list[MisconceptionRecord]:
    records = list(session.misconceptions)
    seen = {m.initial_assumption.strip().lower() for m in records}
    for card in session.visual_cards:
        if card.misconception_alert:
            alert = card.misconception_alert.strip()
            if alert and alert.lower() not in seen:
                seen.add(alert.lower())
                records.append(
                    MisconceptionRecord(
                        topic=card.topic or card.title,
                        timestamp_sec=card.timestamp_sec,
                        initial_assumption=alert,
                        correct_concept=card.intuition
                        or card.description
                        or f"Review {card.title} carefully to avoid this pitfall.",
                    )
                )
    return records


def _extract_mastery(session: SessionData) -> list[MasteryScore]:
    by_topic: dict[str, MasteryScore] = {}
    for m in session.mastery_scores:
        by_topic[m.topic.lower()] = MasteryScore(
            topic=m.topic,
            score=m.score,
            status=m.resolved_status(),
            notes=m.notes,
        )
    for card in session.visual_cards:
        lp = card.learning_path
        if isinstance(lp, dict) and "mastery_pct" in lp:
            topic = card.topic or card.title
            if topic.lower() not in by_topic:
                route = lp.get("route")
                why = lp.get("why")
                note_parts = [f"Route: {route}" if route else None, why]
                score_obj = MasteryScore(
                    topic=topic,
                    score=lp["mastery_pct"],
                    notes="; ".join(p for p in note_parts if p) or None,
                )
                score_obj.status = score_obj.resolved_status()
                by_topic[topic.lower()] = score_obj
    return list(by_topic.values())
def _extract_code_snippets(session: SessionData) -> list[CodeSnippetEntry]:
    snippets: list[CodeSnippetEntry] = []
    for card in sorted(session.visual_cards, key=lambda c: c.timestamp_sec):
        if card.card_type == "code" and card.code:
            snippets.append(
                CodeSnippetEntry(
                    title=card.title,
                    language=(card.language or "python").lower(),
                    code=card.code.rstrip(),
                    highlight_lines=list(card.highlight_lines),
                    description=card.description or card.intuition,
                    topic=card.topic,
                    timestamp_sec=card.timestamp_sec,
                )
            )
    return snippets


def _build_vocabulary(
    session: SessionData,
    cleaned_turns: list[TranscriptTurn],
    topics: list[str],
) -> list[VocabularyEntry]:
    terms: list[str] = []
    seen: set[str] = set()

    def add_term(candidate: str) -> None:
        c = candidate.strip()
        if c and c.lower() not in seen:
            seen.add(c.lower())
            terms.append(c)

    for term in session.stem_terms:
        add_term(term)
    for card in session.visual_cards:
        for var in card.variables:
            if len(var) > 2:
                add_term(var)
        if card.card_type == "concept" and card.title:
            add_term(card.title)

    vocab: list[VocabularyEntry] = []
    for term in terms:
        definition: str | None = None
        matched_topic: str | None = None
        pattern = re.compile(rf"\b{re.escape(term)}\b", re.IGNORECASE)

        # Look in concept/formula cards first for concise definitions
        for card in session.visual_cards:
            haystack = " ".join(
                filter(None, [card.title, card.intuition, card.description, *card.key_points])
            )
            if pattern.search(haystack):
                definition = card.intuition or card.description or (
                    card.key_points[0] if card.key_points else None
                )
                matched_topic = card.topic
                if definition:
                    break

        # Fall back to the clearest tutor turn mentioning the term
        if not definition:
            for turn in cleaned_turns:
                if turn.speaker == "tutor" and pattern.search(turn.text) and not turn.interrupted:
                    sentences = re.split(r"(?<=[.!?])\s+", turn.text)
                    matching_sentences = [s for s in sentences if pattern.search(s)]
                    definition = (matching_sentences[0] if matching_sentences else turn.text)[:220]
                    matched_topic = turn.topic
                    break

        if not definition:
            definition = (
                f"Core {session.subject} concept covered during the "
                f"{matched_topic or (topics[0] if topics else 'tutoring')} discussion."
            )

        vocab.append(
            VocabularyEntry(
                term=term,
                definition=definition.strip(),
                topic=matched_topic or (topics[0] if topics else None),
            )
        )
    return vocab


def _build_takeaways(
    session: SessionData,
    cleaned_turns: list[TranscriptTurn],
    formulas: list[FormulaEntry],
) -> list[str]:
    takeaways: list[str] = []
    seen: set[str] = set()

    def add(item: str) -> None:
        clean = item.strip()
        if clean and clean.lower() not in seen:
            seen.add(clean.lower())
            takeaways.append(clean)

    for card in session.visual_cards:
        for pt in card.key_points:
            add(pt)
        if card.intuition:
            add(f"{card.title}: {card.intuition}")
        elif card.description and card.card_type in {"concept", "plot"}:
            add(f"{card.title}: {card.description}")

    card_intuitions = {c.intuition.strip().lower() for c in session.visual_cards if c.intuition}
    for formula in formulas:
        if formula.intuition and formula.intuition.strip().lower() not in card_intuitions:
            add(f"{formula.title} — {formula.intuition}")

    for misc in session.misconceptions:
        add(f"Clarified ({misc.topic or session.subject}): {misc.correct_concept}")

    # Fill from substantive non-interrupted tutor explanations if needed
    if len(takeaways) < 4:
        for turn in cleaned_turns:
            if turn.speaker == "tutor" and not turn.interrupted and len(turn.text.split()) >= 8:
                first_sentence = re.split(r"(?<=[.!?])\s+", turn.text)[0]
                add(first_sentence)
                if len(takeaways) >= 6:
                    break

    return takeaways[:8]


def _build_highlights(cleaned_turns: list[TranscriptTurn]) -> list[ConversationHighlight]:
    highlights: list[ConversationHighlight] = []
    for turn in cleaned_turns:
        # Prefer substantive turns for concise study notes
        if len(turn.text.split()) < 3:
            continue
        highlights.append(
            ConversationHighlight(
                speaker=turn.speaker,
                timestamp_sec=turn.timestamp_sec,
                text=turn.text,
                topic=turn.topic,
                was_interrupted=turn.interrupted,
            )
        )
    return highlights[:16]


def _build_revision_questions(
    topics: list[str],
    formulas: list[FormulaEntry],
    code_snippets: list[CodeSnippetEntry],
    session: SessionData,
) -> list[str]:
    questions: list[str] = []
    seen_q: set[str] = set()

    def add_q(q: str) -> None:
        clean = q.strip()
        if clean and clean.lower() not in seen_q:
            seen_q.add(clean.lower())
            questions.append(clean)

    for card in session.visual_cards:
        for fq in card.follow_ups:
            add_q(fq)

    for formula in formulas[:2]:
        var_hint = (
            f" focusing on the role of `{formula.highlight_variable}`"
            if formula.highlight_variable
            else ""
        )
        add_q(
            f"Derive or explain `{formula.title}` (`{formula.latex}`){var_hint} and state its units/assumptions."
        )

    for misc in session.misconceptions[:2]:
        add_q(
            f"Why is \"{misc.initial_assumption}\" incorrect, and how does \"{misc.correct_concept}\" resolve it?"
        )

    for snippet in code_snippets[:1]:
        add_q(
            f"Trace `{snippet.title}` ({snippet.language}) step-by-step and explain what happens at the highlighted lines."
        )

    low_mastery = sorted(session.mastery_scores, key=lambda m: m.score)
    for item in low_mastery[:2]:
        if item.score < 0.85:
            add_q(
                f"Practice two edge-case problems in **{item.topic}** (current mastery: {int(round(item.score * 100))}%) without hints."
            )

    if not questions:
        for topic in topics[:3]:
            add_q(f"Summarize the core intuition and solve one numerical example on {topic}.")

    if not questions:
        add_q("Review the session highlights and write a 3-bullet recap in your own words.")

    return questions[:5]


def _build_executive_summary(
    session: SessionData,
    topics: list[str],
    formulas: list[FormulaEntry],
    code_snippets: list[CodeSnippetEntry],
    duration_sec: float,
    stats: dict[str, Any],
) -> str:
    mins = int(duration_sec // 60)
    secs = int(round(duration_sec % 60))
    dur_str = f"{mins}m {secs}s" if mins > 0 else f"{secs}s"
    lang_str = ", ".join(session.languages) if session.languages else "English"
    topic_str = ", ".join(topics[:5]) if topics else session.subject

    parts = [
        f"This {dur_str} {lang_str} {session.subject} tutoring session on \"{session.title}\" covered {topic_str}."
    ]
    artifact_bits: list[str] = []
    if formulas:
        artifact_bits.append(f"{len(formulas)} key formula(e)")
    if code_snippets:
        artifact_bits.append(f"{len(code_snippets)} code snippet(s)")
    if session.misconceptions:
        artifact_bits.append(f"{len(session.misconceptions)} corrected misconception(s)")
    if artifact_bits:
        parts.append("The study guide captures " + ", ".join(artifact_bits) + ".")

    if session.mastery_scores:
        avg_mastery = sum(m.score for m in session.mastery_scores) / len(session.mastery_scores)
        parts.append(
            f"Overall topic mastery averaged {int(round(avg_mastery * 100))}% across {len(session.mastery_scores)} tracked topic(s)."
        )

    filtered = stats.get("interrupted_turns_filtered", 0) + stats.get("superseded_turns_removed", 0)
    if filtered > 0:
        parts.append(
            f"Barge-in cleanup removed {filtered} interrupted/superseded fragment(s) for clean academic notes."
        )

    return " ".join(parts)


def render_markdown(summary: SessionSummary) -> str:
    """Render a SessionSummary into clean, readable Markdown."""
    lines: list[str] = [
        f"# {summary.title}",
        "",
        f"- **Subject:** {summary.subject}",
        f"- **Languages:** {', '.join(summary.languages)}",
        f"- **Duration:** {summary.duration_sec:.1f}s",
        f"- **Topics:** {', '.join(summary.topics) if summary.topics else 'General STEM'}",
        "",
        "## Executive Summary",
        summary.executive_summary,
        "",
    ]

    if summary.key_takeaways:
        lines.append("## Key Concept Takeaways")
        for item in summary.key_takeaways:
            lines.append(f"- {item}")
        lines.append("")

    if summary.formula_sheet:
        lines.append("## Formulae Sheet")
        for f in summary.formula_sheet:
            lines.append(f"### {f.title}")
            lines.append(f"$$\n{f.latex}\n$$")
            if f.highlight_variable:
                lines.append(f"- **Focus Variable:** `{f.highlight_variable}`")
            if f.intuition:
                lines.append(f"- **Intuition:** {f.intuition}")
            lines.append("")

    if summary.code_snippets:
        lines.append("## Code & Algorithm Snippets")
        for snippet in summary.code_snippets:
            lines.append(f"### {snippet.title} ({snippet.language})")
            if snippet.description:
                lines.append(snippet.description)
            lines.append(f"```{snippet.language}\n{snippet.code}\n```")
            if snippet.highlight_lines:
                lines.append(
                    f"*Highlighted lines:* {', '.join(str(n) for n in snippet.highlight_lines)}"
                )
            lines.append("")

    if summary.misconceptions:
        lines.append("## Misconceptions Corrected")
        lines.append("| Topic | Initial Assumption | Correct Concept |")
        lines.append("| --- | --- | --- |")
        for m in summary.misconceptions:
            lines.append(
                f"| {m.topic or summary.subject} | {m.initial_assumption} | {m.correct_concept} |"
            )
        lines.append("")

    if summary.vocabulary:
        lines.append("## Key STEM Vocabulary")
        for v in summary.vocabulary:
            lines.append(f"- **{v.term}**: {v.definition}")
        lines.append("")

    if summary.mastery_progress:
        lines.append("## Mastery Progress")
        lines.append("| Topic | Score | Status |")
        lines.append("| --- | --- | --- |")
        for m in summary.mastery_progress:
            lines.append(f"| {m.topic} | {int(round(m.score * 100))}% | {m.resolved_status()} |")
        lines.append("")

    if summary.conversation_highlights:
        lines.append("## Conversation Highlights")
        for h in summary.conversation_highlights:
            role = "Student" if h.speaker == "student" else "Tutor"
            tag = " *(interrupted)*" if h.was_interrupted else ""
            lines.append(f"- **[{h.timestamp_sec:05.1f}s] {role}{tag}:** {h.text}")
        lines.append("")

    if summary.revision_questions:
        lines.append("## Suggested Revision Questions")
        for idx, q in enumerate(summary.revision_questions, start=1):
            lines.append(f"{idx}. {q}")
        lines.append("")

    return "\n".join(lines).strip() + "\n"


class SessionSummarizer:
    """Builds structured SessionSummary objects deterministically with optional LLM polish."""

    def __init__(
        self,
        llm_enhancer: LLMEnhancer | None = None,
        timeout_sec: float = 10.0,
    ) -> None:
        self.llm_enhancer = llm_enhancer
        self.timeout_sec = timeout_sec

    def build_deterministic(self, session: SessionData) -> SessionSummary:
        """Build a complete SessionSummary locally in < 50 ms without network calls."""
        cleaned_turns, stats = clean_turns(session.turns)
        duration_sec = session.inferred_duration_sec()
        topics = _extract_topics(session, cleaned_turns)
        formulas = _extract_formulas(session, cleaned_turns)
        code_snippets = _extract_code_snippets(session)
        misconceptions = _extract_misconceptions(session)
        mastery = _extract_mastery(session)
        vocabulary = _build_vocabulary(session, cleaned_turns, topics)
        takeaways = _build_takeaways(session, cleaned_turns, formulas)
        highlights = _build_highlights(cleaned_turns)
        revision_questions = _build_revision_questions(topics, formulas, code_snippets, session)
        exec_summary = _build_executive_summary(
            session, topics, formulas, code_snippets, duration_sec, stats
        )

        summary = SessionSummary(
            session_id=session.session_id,
            title=session.title,
            subject=session.subject,
            languages=list(session.languages or ["English"]),
            started_at=session.started_at,
            duration_sec=duration_sec,
            executive_summary=exec_summary,
            topics=topics,
            key_takeaways=takeaways,
            formula_sheet=formulas,
            code_snippets=code_snippets,
            misconceptions=misconceptions,
            vocabulary=vocabulary,
            mastery_progress=mastery,
            conversation_highlights=highlights,
            revision_questions=revision_questions,
            summarizer_mode="deterministic",
            stats=stats,
        )
        summary.markdown = render_markdown(summary)
        return summary

    def _apply_llm_patch(
        self, base: SessionSummary, patch: SessionSummary | dict[str, Any]
    ) -> SessionSummary:
        if isinstance(patch, SessionSummary):
            updated = patch.model_copy(update={"summarizer_mode": "llm_enhanced"})
        else:
            updates: dict[str, Any] = {"summarizer_mode": "llm_enhanced"}
            for field in ("executive_summary", "key_takeaways", "revision_questions"):
                if field in patch and patch[field]:
                    updates[field] = patch[field]
            updated = base.model_copy(update=updates)
        updated.markdown = render_markdown(updated)
        return updated

    def _env_llm_config(self) -> tuple[str, str, str] | None:
        api_key = os.getenv("LLM_API_KEY", "").strip()
        if not api_key:
            return None
        base_url = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        model = os.getenv("LLM_MODEL", "gpt-4o-mini").strip()
        return api_key, base_url, model

    def _build_llm_payload(self, base: SessionSummary, model: str) -> dict[str, Any]:
        prompt = (
            "Refine the following STEM tutoring session summary into crisp, accurate English/Hinglish study notes. "
            "Return strict JSON with keys: executive_summary (string), key_takeaways (list of strings), "
            "revision_questions (list of strings).\n\n"
            f"Title: {base.title}\nTopics: {', '.join(base.topics)}\n"
            f"Draft Summary: {base.executive_summary}\n"
            f"Takeaways: {json.dumps(base.key_takeaways)}\n"
            f"Highlights: {json.dumps([h.model_dump() for h in base.conversation_highlights[:8]])}"
        )
        return {
            "model": model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {
                    "role": "system",
                    "content": "You polish STEM tutoring session summaries. Respond with valid JSON only.",
                },
                {"role": "user", "content": prompt},
            ],
        }

    def _parse_llm_response(self, data: dict[str, Any]) -> dict[str, Any]:
        content = data["choices"][0]["message"]["content"]
        return json.loads(content)

    def summarize(
        self,
        session: SessionData,
        llm_enhancer: LLMEnhancer | None = None,
    ) -> SessionSummary:
        """Synchronously summarize a session with optional LLM enhancement and safe fallback."""
        base = self.build_deterministic(session)
        enhancer = llm_enhancer or self.llm_enhancer

        if enhancer is not None:
            try:
                result = enhancer(session, base)
                if inspect.isawaitable(result):
                    # Cannot await inside sync path if event loop may already run; fall back cleanly
                    close = getattr(result, "close", None)
                    if callable(close):
                        close()
                    return base
                return self._apply_llm_patch(base, result)
            except Exception:
                return base

        cfg = self._env_llm_config()
        if cfg is None:
            return base

        api_key, base_url, model = cfg
        try:
            with httpx.Client(timeout=self.timeout_sec) as client:
                resp = client.post(
                    f"{base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json=self._build_llm_payload(base, model),
                )
                resp.raise_for_status()
                patch = self._parse_llm_response(resp.json())
                return self._apply_llm_patch(base, patch)
        except Exception:
            return base

    async def asummarize(
        self,
        session: SessionData,
        llm_enhancer: LLMEnhancer | None = None,
    ) -> SessionSummary:
        """Asynchronously summarize a session, supporting sync/async callbacks and REST LLMs."""
        base = self.build_deterministic(session)
        enhancer = llm_enhancer or self.llm_enhancer

        if enhancer is not None:
            try:
                result = enhancer(session, base)
                if inspect.isawaitable(result):
                    result = await result
                return self._apply_llm_patch(base, result)
            except Exception:
                return base

        cfg = self._env_llm_config()
        if cfg is None:
            return base

        api_key, base_url, model = cfg
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.post(
                    f"{base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json=self._build_llm_payload(base, model),
                )
                resp.raise_for_status()
                patch = self._parse_llm_response(resp.json())
                return self._apply_llm_patch(base, patch)
        except Exception:
            return base
