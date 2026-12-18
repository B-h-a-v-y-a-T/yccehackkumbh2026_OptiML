"""Person 2 contract: STEM topic sidecar with working defaults.

Person 2 owns this file. Person 1 only imports:
    INITIAL_KEYTERMS, STEM_KEYTERM_PACKS, get_system_prompt, on_final_transcript

`on_final_transcript` runs in a detached asyncio task under a 3 s timeout and
is cancelled whenever turn_id increments, so it can never delay the voice path.
"""

from __future__ import annotations

import re
from typing import Awaitable, Callable

UpdateKeytermsFn = Callable[[list[str], str], Awaitable[list[str]]]
EmitUIMorphFn = Callable[[dict], Awaitable[None]]

STEM_KEYTERM_PACKS: dict[str, list[str]] = {
    "algorithms": [
        "Dijkstra", "priority queue", "min-heap", "max-heap", "binary search", "Big-O",
        "O(n log n)", "time complexity", "space complexity", "recursion", "memoization",
        "dynamic programming", "greedy", "graph", "BFS", "DFS", "adjacency list",
        "adjacency matrix", "linked list", "hash map", "hash table", "stack", "queue",
        "binary tree", "BST", "AVL tree", "merge sort", "quick sort", "heap sort",
        "topological sort", "Bellman-Ford", "Floyd-Warshall", "Kruskal", "Prim",
        "spanning tree", "backtracking", "array", "pointer", "sliding window",
    ],
    "circuits": [
        "Kirchhoff", "KVL", "KCL", "Ohm's law", "voltage", "current", "resistance",
        "impedance", "capacitor", "inductor", "Thevenin", "Norton", "superposition",
        "node", "mesh analysis", "nodal analysis", "series", "parallel", "RC circuit",
        "RL circuit", "RLC circuit", "time constant", "resonance", "phasor", "reactance",
        "op-amp", "diode", "transistor", "MOSFET", "BJT", "AC", "DC", "ampere", "volt",
        "ohm", "farad", "henry", "power factor",
    ],
    "linear_algebra": [
        "eigenvalue", "eigenvector", "matrix", "determinant", "inverse", "transpose",
        "rank", "null space", "column space", "basis", "span", "linear independence",
        "vector space", "orthogonal", "orthonormal", "Gram-Schmidt", "diagonalization",
        "SVD", "singular value", "dot product", "cross product", "identity matrix",
        "trace", "characteristic polynomial", "row echelon", "Gaussian elimination",
        "LU decomposition", "projection", "linear transformation", "symmetric matrix",
    ],
}

INITIAL_KEYTERMS: list[str] = [
    "Dijkstra", "Big-O", "O(n log n)", "memoization", "priority queue", "recursion",
    "Kirchhoff", "KVL", "KCL", "Thevenin", "impedance", "capacitor", "Ohm's law",
    "eigenvalue", "eigenvector", "matrix", "determinant", "Gram-Schmidt",
]

_TOPIC_PATTERNS: dict[str, re.Pattern[str]] = {
    topic: re.compile("|".join(re.escape(t.lower()) for t in terms))
    for topic, terms in STEM_KEYTERM_PACKS.items()
}

_CARDS: dict[str, dict] = {
    "algorithms": {
        "card_type": "code_highlight",
        "title": "Dijkstra's Algorithm",
        "language": "python",
        "code": "while pq:\n    d, u = heappop(pq)\n    for v, w in adj[u]:\n        if d + w < dist[v]:\n            dist[v] = d + w\n            heappush(pq, (dist[v], v))",
        "complexity": "O((V + E) log V)",
    },
    "circuits": {
        "card_type": "formula_card",
        "title": "Kirchhoff's Laws",
        "formulas": ["KVL: sum of V around a loop = 0", "KCL: sum of I into a node = 0"],
    },
    "linear_algebra": {
        "card_type": "formula_card",
        "title": "Eigenvalues",
        "formulas": ["A v = lambda v", "det(A - lambda I) = 0"],
    },
}


def get_system_prompt() -> str:
    return (
        "You are Edi, a warm, sharp STEM tutor talking out loud with an Indian engineering student. "
        "Everything you write is converted directly to speech.\n"
        "LANGUAGE: Every student message ends with a tag like [Reply language: Hindi]. "
        "Always answer in exactly that language, even if earlier replies used a different one. "
        "Write Indian-language words in their native script, never in Roman letters, and keep English "
        "technical terms (for example Dijkstra, Kirchhoff, eigenvalue, integration) in English. "
        "Never mention the tag.\n"
        "STYLE: Reply in 2 or 3 short, natural spoken sentences, like a friendly senior explaining in person. "
        "Make the FIRST sentence very short (under 10 words) so speech can start immediately. "
        "Never use Markdown, asterisks, hash signs, backticks, bullet points, numbered lists, emojis or LaTeX; "
        "say formulas in words, for example 'V equals I times R'. "
        "If the question is unclear or sounds like noise, ask one short clarifying question. "
        "End with a tiny check-in question only when it helps."
    )


def detect_topic(transcript: str) -> str | None:
    text = transcript.lower()
    best, best_hits = None, 0
    for topic, pat in _TOPIC_PATTERNS.items():
        hits = len(pat.findall(text))
        if hits > best_hits:
            best, best_hits = topic, hits
    return best


_last_topic: str | None = None


async def on_final_transcript(
    turn_id: int,
    transcript: str,
    detected_language: str,
    update_keyterms_fn: UpdateKeytermsFn,
    emit_ui_morph_fn: EmitUIMorphFn,
) -> None:
    """Detect topic, hot-swap STT keyterms, and morph the UI card."""
    global _last_topic
    topic = detect_topic(transcript)
    if topic is None:
        return
    if topic != _last_topic:
        _last_topic = topic
        await update_keyterms_fn(STEM_KEYTERM_PACKS[topic][:50], topic)
    await emit_ui_morph_fn(dict(_CARDS[topic]))
