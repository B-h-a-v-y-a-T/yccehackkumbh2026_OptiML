"""Dynamic STEM keyterm engine for Sarvam saaras:v4 speech recognition."""

from __future__ import annotations

import difflib
import re
from typing import Iterable

MAX_KEYTERMS = 50
MAX_TERM_LENGTH = 64
GENERAL_TOPIC = "general_stem"

DOMAIN_PACKS: dict[str, list[str]] = {
    "algorithms": [
        "Dijkstra",
        "priority queue",
        "min-heap",
        "max-heap",
        "binary search",
        "dynamic programming",
        "memoization",
        "tabulation",
        "recursion",
        "backtracking",
        "breadth-first search",
        "depth-first search",
        "BFS",
        "DFS",
        "topological sort",
        "shortest path",
        "Bellman-Ford",
        "Floyd-Warshall",
        "Kruskal",
        "Prim's algorithm",
        "minimum spanning tree",
        "union-find",
        "disjoint set",
        "binary search tree",
        "AVL tree",
        "trie",
        "segment tree",
        "Fenwick tree",
        "hash map",
        "hash collision",
        "Big-O",
        "time complexity",
        "space complexity",
        "asymptotic",
        "amortized",
        "greedy algorithm",
        "divide and conquer",
        "merge sort",
        "quick sort",
        "heap sort",
        "sliding window",
        "two pointers",
        "directed acyclic graph",
        "DAG",
        "adjacency list",
        "adjacency matrix",
        "knapsack",
        "longest common subsequence",
    ],
    "circuits": [
        "Kirchhoff's voltage law",
        "Kirchhoff's current law",
        "KVL",
        "KCL",
        "Ohm's law",
        "Thevenin",
        "Norton",
        "superposition theorem",
        "nodal analysis",
        "mesh analysis",
        "resistor",
        "capacitor",
        "inductor",
        "impedance",
        "reactance",
        "admittance",
        "resonance",
        "phasor",
        "RC circuit",
        "RL circuit",
        "RLC circuit",
        "time constant",
        "operational amplifier",
        "op-amp",
        "inverting amplifier",
        "non-inverting amplifier",
        "diode",
        "Zener diode",
        "BJT",
        "MOSFET",
        "transistor",
        "gate-source voltage",
        "threshold voltage",
        "Wheatstone bridge",
        "voltage divider",
        "current divider",
        "power factor",
        "RMS value",
        "rectifier",
        "half-wave rectifier",
        "full-wave rectifier",
        "low-pass filter",
        "high-pass filter",
        "band-pass filter",
        "cutoff frequency",
        "bandwidth",
        "gain-bandwidth product",
    ],
    "linear_algebra": [
        "eigenvalue",
        "eigenvector",
        "determinant",
        "matrix multiplication",
        "transpose",
        "inverse matrix",
        "singular matrix",
        "rank",
        "null space",
        "kernel",
        "column space",
        "row space",
        "vector space",
        "subspace",
        "linear independence",
        "basis",
        "span",
        "dimension",
        "dot product",
        "cross product",
        "inner product",
        "outer product",
        "orthogonal",
        "orthonormal",
        "Gram-Schmidt",
        "projection",
        "SVD",
        "singular value decomposition",
        "LU decomposition",
        "QR decomposition",
        "Gaussian elimination",
        "row echelon form",
        "characteristic polynomial",
        "trace",
        "diagonalization",
        "symmetric matrix",
        "positive definite",
        "identity matrix",
        "linear transformation",
        "Jacobian",
        "Hessian",
        "norm",
        "L2 norm",
        "condition number",
        "least squares",
    ],
    # Mathematics beyond linear algebra. Without this domain every calculus
    # question ("integration", "integral of x sin x") was general_stem, so a
    # maths conversation had no topic to stay on and drifted to other subjects.
    "calculus": [
        "integration",
        "integral",
        "definite integral",
        "indefinite integral",
        "integration by parts",
        "integration by substitution",
        "partial fractions",
        "antiderivative",
        "constant of integration",
        "area under the curve",
        "derivative",
        "differentiation",
        "chain rule",
        "product rule",
        "quotient rule",
        "power rule",
        "implicit differentiation",
        "partial derivative",
        "second derivative",
        "limit",
        "L'Hopital's rule",
        "continuity",
        "differentiability",
        "maxima and minima",
        "critical point",
        "inflection point",
        "differential equation",
        "Taylor series",
        "Maclaurin series",
        "convergence",
        "logarithm",
        "exponential function",
        "natural log",
        "trigonometric identity",
        "sine",
        "cosine",
        "tangent",
        "inverse trigonometric",
        "fundamental theorem of calculus",
        "Riemann sum",
        "quadratic equation",
        "polynomial",
        "probability",
        "Bayes' theorem",
        "permutation",
        "combination",
    ],
    "physics": [
        "Newton's second law",
        "momentum",
        "impulse",
        "torque",
        "angular momentum",
        "angular velocity",
        "moment of inertia",
        "centripetal force",
        "simple harmonic motion",
        "SHM",
        "amplitude",
        "frequency",
        "wavelength",
        "phase difference",
        "Doppler effect",
        "resonance",
        "thermodynamics",
        "entropy",
        "enthalpy",
        "Carnot cycle",
        "ideal gas law",
        "Coulomb's law",
        "electric field",
        "electric potential",
        "Gauss's law",
        "magnetic flux",
        "Faraday's law",
        "Lenz's law",
        "electromagnetic induction",
        "Lorentz force",
        "refraction",
        "Snell's law",
        "diffraction",
        "interference",
        "polarization",
        "photoelectric effect",
        "work function",
        "de Broglie wavelength",
        "kinetic energy",
        "potential energy",
        "conservation of energy",
        "projectile motion",
        "friction",
        "escape velocity",
    ],
    "os_networking": [
        "mutex",
        "semaphore",
        "deadlock",
        "starvation",
        "race condition",
        "critical section",
        "context switch",
        "process",
        "thread",
        "multithreading",
        "CPU scheduling",
        "round-robin",
        "virtual memory",
        "paging",
        "segmentation",
        "page fault",
        "TLB",
        "thrashing",
        "system call",
        "kernel mode",
        "user mode",
        "interrupt",
        "IPC",
        "TCP",
        "UDP",
        "three-way handshake",
        "congestion control",
        "flow control",
        "sliding window",
        "IP address",
        "subnetting",
        "CIDR",
        "DNS",
        "ARP",
        "DHCP",
        "HTTP",
        "HTTPS",
        "TLS",
        "socket",
        "OSI model",
        "transport layer",
        "network layer",
        "packet loss",
        "latency",
        "throughput",
        "firewall",
        "NAT",
    ],
    "chemistry": [
        "stoichiometry",
        "molarity",
        "molality",
        "mole concept",
        "limiting reagent",
        "enthalpy",
        "entropy",
        "Gibbs free energy",
        "Le Chatelier",
        "equilibrium constant",
        "Haber process",
        "buffer solution",
        "Henderson-Hasselbalch",
        "pH scale",
        "pKa",
        "Arrhenius equation",
        "activation energy",
        "rate law",
        "half-life",
        "Nernst equation",
        "electrolysis",
        "hybridization",
        "VSEPR theory",
        "periodic trends",
        "electronegativity",
        "ionization enthalpy",
        "coordination compound",
        "ligand",
        "crystal field theory",
        "IUPAC nomenclature",
        "isomerism",
        "chirality",
        "enantiomer",
        "resonance",
        "inductive effect",
        "hyperconjugation",
        "carbocation",
        "electrophile",
        "nucleophile",
        "SN1",
        "SN2",
        "E1",
        "E2",
        "Markovnikov",
        "ozonolysis",
        "aldol condensation",
        "oxidation",
        "reduction",
    ],
    "biology": [
        "cell cycle",
        "mitosis",
        "meiosis",
        "prophase",
        "metaphase",
        "anaphase",
        "telophase",
        "crossing over",
        "photosynthesis",
        "chloroplast",
        "chlorophyll",
        "thylakoid",
        "light reaction",
        "Calvin cycle",
        "RuBisCO",
        "cellular respiration",
        "glycolysis",
        "Krebs cycle",
        "oxidative phosphorylation",
        "mitochondria",
        "ATP",
        "osmosis",
        "homeostasis",
        "DNA replication",
        "transcription",
        "translation",
        "central dogma",
        "ribosome",
        "mRNA",
        "tRNA",
        "Okazaki fragments",
        "Mendelian genetics",
        "monohybrid cross",
        "dihybrid cross",
        "Punnett square",
        "allele",
        "genotype",
        "phenotype",
        "homozygous",
        "heterozygous",
        "codon",
        "mutation",
        "enzyme",
        "nephron",
        "synapse",
        "action potential",
        "alveoli",
        "CRISPR",
    ],
}

DEFAULT_HYBRID_PACK: list[str] = [
    "Dijkstra",
    "priority queue",
    "binary search",
    "dynamic programming",
    "Big-O",
    "time complexity",
    "recursion",
    "Kirchhoff's voltage law",
    "Kirchhoff's current law",
    "Ohm's law",
    "impedance",
    "capacitor",
    "MOSFET",
    "eigenvalue",
    "eigenvector",
    "determinant",
    "matrix",
    "Newton's second law",
    "momentum",
    "simple harmonic motion",
    "entropy",
    "Faraday's law",
    "mutex",
    "semaphore",
    "deadlock",
    "TCP",
    "DNS",
    "derivative",
    "integral",
    "stoichiometry",
    "molarity",
    "Gibbs free energy",
    "Le Chatelier",
    "pH",
    "hybridization",
    "SN1",
    "SN2",
    "electrophile",
    "nucleophile",
    "mitosis",
    "meiosis",
    "photosynthesis",
    "Calvin cycle",
    "glycolysis",
    "ATP",
    "DNA replication",
    "transcription",
    "monohybrid cross",
    "allele",
    "Punnett square",
]

_TOPIC_KEYWORDS: dict[str, set[str]] = {
    "algorithms": {
        "dijkstra", "priority", "heap", "bfs", "dfs", "dp", "dynamic", "memoization",
        "recursion", "tree", "trie", "graph", "dag", "sort", "search", "complexity",
        "big-o", "knapsack", "topological", "kruskal", "prim", "bellman", "floyd",
        "algorithm", "hash", "backtracking", "subsequence",
    },
    "circuits": {
        "kirchhoff", "kvl", "kcl", "voltage", "current", "ohm", "resistor", "resistance",
        "capacitor", "capacitance", "inductor", "inductance", "impedance", "reactance",
        "thevenin", "norton", "op-amp", "amplifier", "diode", "mosfet", "bjt",
        "transistor", "rlc", "rc", "phasor", "rectifier", "wheatstone", "circuit",
    },
    "linear_algebra": {
        "eigenvalue", "eigenvector", "eigen", "determinant", "matrix", "matrices",
        "transpose", "inverse", "rank", "nullspace", "kernel", "vector", "subspace",
        "basis", "span", "dot", "orthogonal", "orthonormal", "svd",
        "gaussian", "diagonalization", "jacobian", "hessian", "linear",
    },
    "calculus": {
        "calculus", "integration", "integrate", "integral", "integrals", "antiderivative",
        "derivative", "derivatives", "differentiation", "differentiate", "differential",
        "limit", "limits", "hopital", "continuity", "differentiability", "maxima", "minima",
        "taylor", "maclaurin", "riemann", "logarithm", "log", "exponential", "trigonometry",
        "trigonometric", "sin", "cos", "tan", "sec", "cosec", "cot", "polynomial",
        "quadratic", "probability", "bayes", "permutation", "permutations", "combinations",
        "maths", "math", "mathematics", "dx", "dy", "integrand", "parts", "substitution",
        "pythagoras", "geometry", "triangle", "algebra", "statistics", "variance",
        "progression", "arithmetic", "geometric", "binomial", "trigonometric",
    },
    "physics": {
        "newton", "momentum", "impulse", "torque", "inertia", "centripetal", "shm",
        "harmonic", "amplitude", "frequency", "wavelength", "doppler", "thermodynamics",
        "entropy", "carnot", "coulomb", "gauss", "faraday", "lenz",
        "lorentz", "refraction", "snell", "diffraction", "photoelectric", "kinetic",
        "potential", "projectile", "friction", "physics",
        "motion", "velocity", "acceleration", "speed", "displacement", "kinematics",
        "gravity", "gravitation", "gravitational", "force", "forces", "mass", "weight",
        "energy", "hooke", "spring", "pendulum", "oscillation", "oscillations", "wave", "waves",
        "bernoulli", "archimedes", "buoyancy", "pressure", "fluid", "viscosity", "density",
        "optics", "lens", "mirror", "magnet", "magnetism", "magnetic", "relativity",
        "quantum", "nuclear", "radioactivity", "heat", "temperature", "thermal", "collision",
    },
    "os_networking": {
        "mutex", "semaphore", "deadlock", "starvation", "race", "context",
        "thread", "scheduling", "round-robin", "paging", "segmentation", "tlb",
        "thrashing", "syscall", "kernel", "interrupt", "tcp", "udp", "handshake",
        "congestion", "subnet", "cidr", "dns", "arp", "dhcp", "http", "https",
        "tls", "socket", "osi", "packet", "nat", "operating", "network",
    },
    "chemistry": {
        "chemistry", "chemical", "stoichiometry", "molarity", "molality", "molar", "mole",
        "enthalpy", "gibbs", "chatelier", "equilibrium", "haber", "buffer",
        "henderson", "hasselbalch", "ph", "pka", "poh", "acid", "base", "hcl", "naoh",
        "h2so4", "arrhenius", "activation", "kinetics", "nernst", "electrochemistry",
        "electrolysis", "hybridization", "vsepr", "periodic", "electronegativity",
        "ionization", "ligand", "coordination", "iupac", "isomer", "isomerism",
        "chirality", "enantiomer", "resonance", "inductive", "hyperconjugation",
        "carbocation", "electrophile", "nucleophile", "sn1", "sn2", "markovnikov",
        "esterification", "oxidation", "reduction", "redox",
        "organic", "inorganic", "titration", "reagent", "hydroxide", "chloride",
    },
    "biology": {
        "biology", "botany", "zoology", "cell", "mitosis", "meiosis", "prophase",
        "metaphase", "anaphase", "telophase", "photosynthesis", "chloroplast",
        "chlorophyll", "thylakoid", "stroma", "calvin", "rubisco", "respiration",
        "glycolysis", "krebs", "phosphorylation", "mitochondria", "atp", "nadph",
        "osmosis", "homeostasis", "dna", "rna", "mrna", "trna", "replication",
        "transcription", "translation", "dogma", "ribosome", "okazaki", "mendel",
        "mendelian", "monohybrid", "dihybrid", "punnett", "allele", "genotype",
        "phenotype", "homozygous", "heterozygous", "genetics", "chromosome",
        "codon", "mutation", "enzyme", "nephron", "synapse", "neuron", "alveoli",
        "xylem", "phloem", "transpiration", "ecology", "biotechnology", "crispr",
    },
}

_STOPWORDS: set[str] = {
    # English
    "the", "and", "for", "with", "that", "this", "from", "what", "when", "where",
    "which", "why", "how", "who", "are", "was", "were", "will", "would", "could",
    "should", "can", "explain", "show", "highlight", "focus", "short", "please",
    "tell", "about", "like", "just",
    "into", "than", "then", "them", "they", "have", "has", "had", "not", "but",
    # Hinglish / Hindi (romanized)
    "bhai", "yaar", "acha", "arre", "sir", "madam", "ma'am", "maam", "kya",
    "kyun", "kyu", "kaise", "kaisa", "kaisi", "yeh",
    "kab", "kahan", "kaun", "mein", "main", "mai", "hai", "hain", "tha", "the",
    "karo", "karna", "karta", "karti", "samjhao", "samjha", "batao", "bata",
    "bolo", "bol", "dekho", "aur", "ya", "par", "pe", "se", "ko", "ka", "ki", "ke",
    "ek", "do", "teen", "ab", "abhi", "thoda", "zyada", "lagta", "lagti", "hota",
    "hoti", "chahiye", "puch", "rahe", "raha", "rahi", "wala", "wali", "wale",
    # Marathi-English (romanized)
    "ahe", "aahe", "mala", "tula", "kasa", "kashi", "kase", "kay", "kaay", "mhanje",
    "sanga", "sang", "pan", "ani", "madhe", "var", "cha", "chi", "che", "na", "ho",
    "nahi", "kar", "kara", "hoto", "hote",
}

_RE_CAMEL_CASE = re.compile(r"\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+\b")
_RE_ACRONYM = re.compile(r"\b[A-Z][A-Z0-9]{1,7}\b")
_RE_HYPHENATED = re.compile(r"\b[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+\b")
_RE_CAP_PHRASE = re.compile(r"\b[A-Z][a-zA-Z0-9']*(?:\s+[A-Z][a-zA-Z0-9']*){1,3}\b")
_RE_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9'-]*")


def normalize_and_cap_keyterms(
    terms: Iterable[str],
    max_terms: int = MAX_KEYTERMS,
    max_len: int = MAX_TERM_LENGTH,
) -> list[str]:
    """Deduplicate (case-insensitive), cap term length <= 64, and cap list <= 50."""
    result: list[str] = []
    seen: set[str] = set()
    for raw in terms:
        cleaned = re.sub(r"\s+", " ", raw.strip())
        if not cleaned:
            continue
        if len(cleaned) > max_len:
            cleaned = cleaned[:max_len].rstrip()
        if not cleaned:
            continue
        key = cleaned.lower()
        if key in seen:
            continue
        seen.add(key)
        result.append(cleaned)
        if len(result) >= max_terms:
            break
    return result


class KeytermManager:
    """Tracks active STEM topic and dynamically manages <= 50 Saaras keyterms."""

    def __init__(self) -> None:
        self.active_topic: str = GENERAL_TOPIC
        self.dynamic_terms: list[str] = []
        self.active_keyterms: list[str] = normalize_and_cap_keyterms(DEFAULT_HYBRID_PACK)

    def detect_topic(self, transcript: str) -> str:
        """Detect the closest STEM domain via keyword + fuzzy matching."""
        if not transcript or not transcript.strip():
            return GENERAL_TOPIC

        lower_text = transcript.lower()
        tokens: list[str] = []
        for tok in _RE_WORD.findall(lower_text):
            # "newton's" / "hooke's" must match "newton" / "hooke".
            if tok.endswith("'s"):
                tok = tok[:-2]
            tok = tok.strip("'")
            if len(tok) >= 2 and tok not in _STOPWORDS:
                tokens.append(tok)
                if "-" in tok:
                    tokens.extend(part for part in tok.split("-") if len(part) >= 2)
        if not tokens:
            return GENERAL_TOPIC

        scores: dict[str, float] = {domain: 0.0 for domain in DOMAIN_PACKS}

        for domain, keywords in _TOPIC_KEYWORDS.items():
            for tok in tokens:
                if tok in keywords:
                    scores[domain] += 2.0
                elif len(tok) >= 5:
                    # Fuzzy match handles noisy STT misspellings (e.g. "dijksta", "kirchoff").
                    close = difflib.get_close_matches(tok, keywords, n=1, cutoff=0.90)
                    if close:
                        scores[domain] += 1.5

            # Boost for multi-word pack phrases appearing directly in transcript.
            for term in DOMAIN_PACKS[domain]:
                if (" " in term or "-" in term) and term.lower() in lower_text:
                    scores[domain] += 2.5

        best_domain, best_score = max(scores.items(), key=lambda item: item[1])
        if best_score < 1.5:
            return GENERAL_TOPIC
        return best_domain

    def extract_dynamic_terms(self, transcript: str) -> list[str]:
        """Extract CamelCase, acronyms, hyphenated terms, and English STEM nouns."""
        if not transcript or not transcript.strip():
            return []

        candidates: list[str] = []
        candidates.extend(_RE_CAMEL_CASE.findall(transcript))
        candidates.extend(_RE_ACRONYM.findall(transcript))
        candidates.extend(_RE_HYPHENATED.findall(transcript))
        for phrase in _RE_CAP_PHRASE.findall(transcript):
            words = phrase.split()
            while words and words[0].lower() in _STOPWORDS:
                words.pop(0)
            while words and words[-1].lower() in _STOPWORDS:
                words.pop()
            if len(words) >= 2:
                candidates.append(" ".join(words))
            elif len(words) == 1 and words[0].lower() not in _STOPWORDS:
                candidates.append(words[0])

        # Also pick up standalone English technical words (capitalized or long non-stopwords).
        for tok in _RE_WORD.findall(transcript):
            low = tok.lower()
            if low in _STOPWORDS or len(tok) < 4:
                continue
            if tok[0].isupper() or any(ch.isdigit() for ch in tok) or len(tok) >= 7:
                candidates.append(tok)

        return normalize_and_cap_keyterms(candidates)

    def update_for_turn(self, transcript: str) -> dict | None:
        """Update active topic/keyterms for a turn; return payload only if changed."""
        detected_topic = self.detect_topic(transcript)
        # Keep active domain sticky on short follow-ups that have no domain keywords.
        effective_topic = (
            self.active_topic
            if detected_topic == GENERAL_TOPIC and self.active_topic != GENERAL_TOPIC
            else detected_topic
        )
        extracted = self.extract_dynamic_terms(transcript)

        topic_changed = effective_topic != self.active_topic
        base_pack = (
            DOMAIN_PACKS[effective_topic]
            if effective_topic in DOMAIN_PACKS
            else DEFAULT_HYBRID_PACK
        )
        base_lower = {term.lower() for term in base_pack}
        novel_extracted = [term for term in extracted if term.lower() not in base_lower]

        if topic_changed:
            self.active_topic = effective_topic
            self.dynamic_terms = list(novel_extracted)
        else:
            # Merge only genuinely new dynamic terms not already in the base pack.
            self.dynamic_terms = normalize_and_cap_keyterms(
                [*novel_extracted, *self.dynamic_terms]
            )

        # Prioritize newly extracted/dynamic terms ahead of the base pack so they
        # are never pushed out by the 50-term cap.
        new_keyterms = normalize_and_cap_keyterms([*self.dynamic_terms, *base_pack])

        if not topic_changed and new_keyterms == self.active_keyterms:
            return None

        self.active_keyterms = new_keyterms
        return {
            "topic": self.active_topic,
            "keyterms": list(self.active_keyterms),
            "changed": True,
        }
