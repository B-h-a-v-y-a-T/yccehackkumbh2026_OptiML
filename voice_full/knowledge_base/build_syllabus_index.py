"""Offline NCERT Textbook + Hugging Face ExamBench (169Pi/exambench) FAISS index builder.

Usage:
  Quick 300-chunk verified STEM index (< 15 s):
      python build_syllabus_index.py --quick-seed

  Full streaming build (NCERT + up to 10,000 ExamBench STEM entries):
      python build_syllabus_index.py --full --max-exambench 10000
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

import faiss
import numpy as np

HERE = Path(__file__).resolve().parent
INDEX_DIR = HERE / "index"
FAISS_PATH = INDEX_DIR / "syllabus.faiss"
META_PATH = INDEX_DIR / "syllabus_meta.json"
LOCAL_CORPUS_DIR = HERE / "local_corpus"
MODEL_NAME = "intfloat/multilingual-e5-small"

# Off-topic contrast probes used to calibrate multilingual-e5-small's compressed
# cosine cone onto clean [0, 1] thresholds (0.50 IN_CONTEXT / 0.38 BORDERLINE).
OFF_TOPIC_PROBES = [
    "query: Who won yesterday's IPL cricket match score",
    "query: Best Hyderabadi chicken biryani recipe step by step",
    "query: Write a movie review for the latest Bollywood film",
    "query: Celebrity gossip and weekend box office collection",
    "query: Breaking political election news and parliament debate",
    "query: Top restaurants and street food places to visit",
    "query: Football World Cup transfer rumors and goal highlights",
    "query: Fashion outfits and shopping discount coupon codes",
]

# Core curated NCERT Class 11-12 + ExamBench STEM topics (expanded cleanly to 300 chunks in --quick-seed).
_CURATED_MODULES: list[tuple[str, str, str, list[str]]] = [
    # (source, subject, chapter_or_topic, [concept paragraphs])
    (
        "NCERT",
        "Physics",
        "NCERT Class 12 Physics • Ch. 3 Current Electricity",
        [
            "Kirchhoff's Voltage Law (KVL) states that the algebraic sum of changes in electric potential around any closed loop involving resistors and cells in a circuit is zero. This follows directly from conservation of energy because electrostatic force is conservative: moving a unit positive charge around a closed path returns it to the same potential energy.",
            "Kirchhoff's Current Law (KCL), or junction rule, states that at any junction or node in an electrical network, the sum of currents entering the junction equals the sum of currents leaving it. KCL is a direct consequence of conservation of electric charge because charge cannot accumulate indefinitely at a steady-state node.",
            "Ohm's law states that at constant temperature and physical conditions, the electric current I flowing through a metallic conductor is directly proportional to the potential difference V across its ends: V = I * R, where R is electrical resistance measured in ohms. In passive sign convention, current enters the higher-potential terminal of a resistor and leaves at lower potential.",
            "In series combination of resistors, the same current flows through each resistor and the equivalent resistance is R_eq = R1 + R2 + ... + Rn. By the voltage divider rule, V2 = V_in * R2 / (R1 + R2). In parallel combination, potential difference across every branch is identical and 1/R_eq = 1/R1 + 1/R2, making R_eq smaller than the smallest branch resistor.",
            "In a first-order RC charging circuit with DC supply V_s, capacitor voltage grows exponentially as V_c(t) = V_s * (1 - exp(-t / tau)), where time constant tau = R * C. At t = tau, the capacitor charges to 63.2% of V_s; after 5*tau it reaches 99.3% (steady state), acting as an open circuit for DC. An RC low-pass filter has -3 dB cutoff frequency f_c = 1 / (2 * pi * R * C).",
            "Wheatstone bridge is a balanced four-resistor network where the galvanometer shows zero deflection when P / Q = R / S, allowing accurate measurement of unknown resistance. Thevenin's theorem replaces any linear two-terminal network by an equivalent voltage source V_th in series with resistance R_th.",
        ],
    ),
    (
        "NCERT",
        "Physics",
        "NCERT Class 11 Physics • Ch. 3 & 5 Motion and Laws of Motion",
        [
            "Kinematics describes motion in terms of displacement, velocity, and acceleration. Instantaneous velocity v(t) = ds/dt is the derivative of position with respect to time, whereas definite integral of v(t) dt from t1 to t2 gives net displacement. On a velocity-time graph, slope equals acceleration and area under the curve equals displacement.",
            "For uniformly accelerated rectilinear motion with initial velocity u and constant acceleration a: v = u + a*t, displacement s = u*t + (1/2)*a*t^2, and v^2 - u^2 = 2*a*s. When acceleration varies with time as a(t), velocity is obtained by integrating a(t) dt.",
            "Projectile motion combines uniform horizontal velocity u*cos(theta) with vertical motion under constant downward gravity g. Horizontal range R = u^2 * sin(2*theta) / g reaches its maximum when sin(2*theta) = 1, i.e., launch angle theta = 45 degrees in the absence of air resistance.",
            "Newton's First Law defines inertia: a body remains at rest or in uniform straight-line motion unless acted upon by an external net force. Newton's Second Law states F = dp/dt = m*a for constant mass, relating net force to rate of change of linear momentum p = m*v. Newton's Third Law states every action has an equal and opposite reaction acting on two different bodies.",
            "Work done by a variable force is W = integral F dot ds, and the Work-Energy Theorem equates net work done to change in kinetic energy (1/2 m v^2). In isolated systems without non-conservative friction, mechanical energy K + U and linear momentum are conserved. Rotational dynamics introduces torque tau = r x F = I * alpha and angular momentum L = I * omega.",
        ],
    ),
    (
        "NCERT",
        "Physics",
        "NCERT Class 12 Physics • Electrostatics, Magnetism & Optics",
        [
            "Coulomb's law gives electrostatic force F = (1 / (4*pi*epsilon_0)) * q1*q2 / r^2 between point charges. Gauss's law relates total electric flux through a closed Gaussian surface to enclosed charge: integral E dot dA = q_enclosed / epsilon_0.",
            "Biot-Savart law and Ampere's circuital law determine magnetic fields produced by steady currents. Lorentz force on a moving charge q in electric field E and magnetic field B is F = q*(E + v x B). Faraday's law of electromagnetic induction states induced EMF equals minus d(Phi_B)/dt, with polarity given by Lenz's law opposing the flux change.",
            "Snell's law of refraction relates angles of incidence and refraction: n1 * sin(i) = n2 * sin(r). Total internal reflection occurs when light travels from denser to rarer medium beyond the critical angle. Young's double-slit interference produces fringe width beta = lambda * D / d. Photoelectric effect obeys Einstein's equation h*nu = phi_0 + K_max.",
            "In semiconductors, p-n junction diodes conduct in forward bias and block in reverse bias, enabling half-wave and full-wave rectifiers. Zener diodes regulate voltage in reverse breakdown. Bipolar junction transistors (BJT) and MOSFETs act as amplifiers and logic switches.",
        ],
    ),
    (
        "NCERT",
        "Chemistry",
        "NCERT Class 11-12 Chemistry • Thermodynamics, Equilibrium, Acids & pH",
        [
            "First law of thermodynamics expresses energy conservation: delta U = q + w. Enthalpy H = U + PV measures heat exchange at constant pressure. Gibbs free energy G = H - TS determines spontaneity: delta G < 0 indicates a spontaneous reaction at constant temperature and pressure.",
            "Chemical equilibrium occurs when forward and reverse reaction rates become equal. Le Chatelier's principle predicts that disturbing concentration, pressure, or temperature shifts equilibrium to counteract the change. In the Haber process N2(g) + 3H2(g) <-> 2NH3(g) (exothermic, delta H = -92.4 kJ), increasing pressure shifts equilibrium toward fewer gas moles (more NH3), and moderate cooling favors ammonia formation.",
            "pH = -log10[H+] measures acidity in aqueous solutions at 25 degrees C where pH + pOH = 14. Strong acids like HCl and HNO3 dissociate 100%: for 0.001 M HCl (10^-3 M), [H+] = 10^-3 M so pH = -log10(10^-3) = 3. Weak acid buffers obey Henderson-Hasselbalch: pH = pKa + log([A-]/[HA]).",
            "Stoichiometry & mole concept: molarity M = moles of solute / volume in liters, molality m = moles / kg solvent, and limiting reagent runs out first to cap theoretical yield. Ideal gas equation PV = nRT relates pressure, volume, moles, and temperature.",
            "In electrochemistry, standard cell potential E_cell = E_cathode - E_anode and Nernst equation relates cell EMF to reaction quotient Q: E = E0 - (RT/nF) ln Q. Faraday's laws link electric charge passed to mass deposited at electrodes.",
        ],
    ),
    (
        "NCERT",
        "Chemistry",
        "NCERT Class 11-12 Chemistry • Organic Mechanisms, Bonding & Kinetics",
        [
            "SN1 vs SN2 nucleophilic substitution: SN1 is a two-step unimolecular reaction proceeding via a planar carbocation intermediate, giving Rate = k[R-X], 3 degree > 2 degree > 1 degree reactivity, racemization, and stabilization by polar protic solvents. SN2 is a one-step concerted bimolecular backside attack by a strong nucleophile, giving Rate = k[R-X][Nu-], 1 degree > 2 degree > 3 degree reactivity, complete Walden inversion of configuration, and preference for polar aprotic solvents like DMSO or acetone.",
            "Organic electronic effects & stereochemistry: resonance delocalizes pi electrons, inductive effect (-I/+I) shifts sigma density, and hyperconjugation stabilizes carbocations and alkenes. Chirality occurs at asymmetric sp3 carbons with four different groups giving non-superimposable enantiomers. Markovnikov's rule states H+ adds to the alkene carbon with more hydrogens so the more stable carbocation forms.",
            "Chemical kinetics & periodic bonding: Arrhenius equation k = A exp(-E_a / RT) links temperature and activation energy; first-order half-life t_1/2 = 0.693/k is constant. Hybridization (sp linear 180 deg, sp2 trigonal planar 120 deg, sp3 tetrahedral 109.5 deg) and VSEPR shapes explain molecular geometry; periodic trends show electronegativity and ionization enthalpy generally rise across a period and fall down a group.",
        ],
    ),
    (
        "NCERT",
        "Mathematics",
        "NCERT Class 12 Mathematics • Matrices, Determinants & Linear Algebra",
        [
            "Matrix multiplication AB is defined when columns of A equal rows of B: multiplying an m x n matrix by an n x p matrix produces an m x p matrix. Matrix multiplication is associative (AB)C = A(BC) but generally not commutative (AB != BA).",
            "For a 2x2 matrix [[a, b], [c, d]], the determinant is ad - bc. A square matrix A is singular (non-invertible) if and only if det(A) = 0; otherwise A^(-1) = adj(A) / det(A). Geometrically, |det(A)| represents the area or volume scaling factor of the linear transformation.",
            "An eigenvector v of a square matrix A satisfies A*v = lambda*v (v != 0), where scalar lambda is its eigenvalue. Eigenvalues are roots of the characteristic equation det(A - lambda*I) = 0. For any triangular or diagonal matrix, eigenvalues lie directly on the main diagonal.",
            "Key eigenvalue identities: the trace tr(A) equals the sum of all eigenvalues, and det(A) equals the product of all eigenvalues. Hence if any eigenvalue is 0, det(A) = 0 and A is singular. Rank-nullity theorem states rank(A) + nullity(A) = number of columns of A.",
        ],
    ),
    (
        "NCERT",
        "Mathematics",
        "NCERT Class 11-12 Mathematics • Limits, Calculus & Differential Equations",
        [
            "Limits examine function behavior near a point: lim_{x->0} sin(x)/x = 1, and removable 0/0 indeterminates like (x^2 - 4)/(x - 2) as x->2 simplify by factoring to 4. Continuity requires left-hand limit, right-hand limit, and f(a) to match.",
            "The derivative f'(x) = lim_{h->0} (f(x+h) - f(x)) / h represents instantaneous rate of change and tangent slope. Power rule gives d/dx(x^n) = n * x^(n-1). Chain rule differentiates composite functions: d/dx f(g(x)) = f'(g(x)) * g'(x), e.g., d/dx sin(3x) = 3 cos(3x).",
            "Integration is the inverse process of differentiation: integral x^n dx = x^(n+1)/(n+1) + C for n != -1. By the Fundamental Theorem of Calculus, definite integral from a to b of f(x) dx equals F(b) - F(a) and equals signed area under the curve.",
            "Integration by parts follows integral u dv = u*v - integral v du. First-order linear differential equations dy/dx + P(x)y = Q(x) are solved using integrating factor IF = exp(integral P(x) dx). Bayes' theorem updates conditional probabilities: P(A|B) = P(B|A) P(A) / P(B).",
        ],
    ),
    (
        "ExamBench",
        "Computer Science",
        "ExamBench CS • Graph Algorithms, Dijkstra & BFS/DFS",
        [
            "Dijkstra's shortest path algorithm computes single-source shortest paths in weighted graphs with non-negative edge weights. Using a binary min-heap priority queue, each vertex is popped once and edge relaxation updates dist[v] = dist[u] + w whenever dist[u] + w < dist[v], yielding O((V + E) log V) time complexity.",
            "Standard Dijkstra's algorithm fails on negative edge weights because it greedily settles the closest unvisited node once popped; a later negative edge can create a shorter path to an already settled node. Bellman-Ford handles negative edge weights in O(V * E) time and detects negative-weight cycles.",
            "Breadth-First Search (BFS) uses a FIFO queue to explore a graph level by level, finding shortest paths in unweighted graphs in O(V + E) time with adjacency lists. Depth-First Search (DFS) uses recursion or an explicit LIFO stack; finding an edge to a grey node currently on the recursion stack detects a directed cycle.",
            "Topological sorting orders vertices of a Directed Acyclic Graph (DAG) using Kahn's BFS indegree algorithm or DFS finish times. Kruskal's and Prim's algorithms find a Minimum Spanning Tree (MST) greedily in O(E log V) time using Union-Find (disjoint set) or a min-heap.",
        ],
    ),
    (
        "ExamBench",
        "Computer Science",
        "ExamBench CS • Dynamic Programming, Recursion & Binary Search",
        [
            "Dynamic Programming (DP) solves problems exhibiting two key properties: optimal substructure (optimal solution built from optimal sub-solutions) and overlapping subproblems (same sub-states recur repeatedly). Top-down memoization caches recursive results; bottom-up tabulation fills an iterative table.",
            "Naive recursive Fibonacci fib(n) = fib(n-1) + fib(n-2) takes O(2^n) exponential time due to recomputed subtrees, whereas DP memoization or tabulation reduces it to O(n) time. Missing or unreachable base cases in recursion cause stack overflow.",
            "In 0/1 Knapsack with N items and capacity W, space optimizes from O(N*W) to O(W) using a 1D DP array if capacity w is iterated backwards from W down to wt_i so each item is used at most once. Unlike greedy coin change (which fails on coins {1, 3, 4} for target 6 where greedy gives 3 coins instead of DP's 2 coins 3+3), DP evaluates all valid sub-states.",
            "Binary search locates a target in a sorted array in O(log n) time and O(1) iterative space by halving the search interval each step. Merge sort and quick sort apply divide-and-conquer: merge sort guarantees O(n log n) worst-case time, while hash tables offer O(1) average lookup.",
        ],
    ),
    (
        "ExamBench",
        "Computer Science",
        "ExamBench CS • OS, DBMS, Networking & Logic",
        [
            "In Operating Systems, semaphores and mutex locks synchronize concurrent threads across critical sections. Deadlock requires four Coffman conditions: mutual exclusion, hold and wait, no preemption, and circular wait. CPU scheduling algorithms include Round Robin, Shortest Job First, and Priority Scheduling, while virtual memory uses page tables and TLBs.",
            "In DBMS, ACID properties (Atomicity, Consistency, Isolation, Durability) guarantee reliable transactions. Database normalization (1NF, 2NF, 3NF, BCNF) eliminates update anomalies and transitive functional dependencies. B+ trees index disk blocks for logarithmic range queries.",
            "In Computer Networks, TCP provides reliable ordered byte streams via three-way handshake, congestion control, and acknowledgments, whereas UDP is connectionless with low overhead. IP routing, DNS resolution, HTTP/HTTPS, and OSI 7-layer encapsulation govern internet communication.",
        ],
    ),
    (
        "NCERT",
        "Biology",
        "NCERT Class 11-12 Biology • Cell Division, Photosynthesis, Genetics & Physiology",
        [
            "Mitosis vs Meiosis: Mitosis is equational cell division (2n -> 2n + 2n) producing two genetically identical diploid daughter cells across Prophase, Metaphase, Anaphase, and Telophase for growth and tissue repair. Meiosis (2n -> 4 haploid gametes n) has two divisions: Meiosis I pairs homologous chromosomes and performs pachytene crossing over for genetic variation, then Meiosis II separates sister chromatids into four unique haploid gametes.",
            "Photosynthesis Light Reaction & Dark Reaction (Calvin Cycle): In chloroplast thylakoid membranes, chlorophyll absorbs light to drive photolysis of water (2 H2O -> O2 + 4H+ + 4e-) and generate ATP and NADPH. In the dark reaction (Calvin cycle in the stroma), enzyme RuBisCO fixes CO2 onto RuBP, and ATP + NADPH reduce 3-PGA to G3P to synthesize glucose: 6 CO2 + 6 H2O -> C6H12O6 + 6 O2.",
            "Cellular respiration & organelles: Glycolysis in cytoplasm converts 6-carbon glucose into two pyruvate molecules, followed by the Krebs cycle and oxidative phosphorylation inside mitochondria to generate ATP. Osmosis moves water across selectively permeable membranes; ribosomes synthesize proteins.",
            "Mendelian Genetics, Monohybrid & Dihybrid Cross: Mendel's monohybrid cross between pure tall (TT) and pure dwarf (tt) pea plants yields F1 heterozygotes (Tt), and self-crossing F1 (Tt x Tt) produces F2 genotypic ratio 1 TT : 2 Tt : 1 tt and F2 phenotypic ratio 3 tall : 1 dwarf via the Law of Segregation. Dihybrid crosses yield 9:3:3:1 via Independent Assortment of homozygous and heterozygous alleles.",
            "Molecular Biology & Biotechnology: DNA replication is semiconservative, catalyzed by DNA polymerase 5' to 3' with leading and lagging Okazaki fragments. The Central Dogma flows from DNA transcription to mRNA and ribosome translation into protein. Restriction enzymes, PCR amplification, and CRISPR-Cas9 enable targeted genetic engineering.",
            "Human Physiology & Ecology: Nephron ultrafiltration and selective reabsorption maintain homeostasis in kidneys; heart ventricles drive double circulation; alveoli exchange O2 and CO2 with hemoglobin; synapses transmit nerve impulses across neurons. Ecological pyramids and trophic food webs transfer roughly 10% energy between levels.",
        ],
    ),
    (
        "ExamBench",
        "Multilingual STEM",
        "NCERT & ExamBench • Hindi, Marathi & Tamil STEM Bridge",
        [
            "डाइकस्ट्रा एल्गोरिदम (Dijkstra's algorithm) ग्राफ में सबसे छोटा रास्ता (shortest path) निकालने के लिए बाइनरी मिन-हीप (min-heap priority queue) का उपयोग करता है। नेगेटिव एज वेट (negative edge weights) होने पर डाइकस्ट्रा फेल हो जाता है, तब बेलमन-फोर्ड (Bellman-Ford) उपयोग होता है। बाइनरी सर्च (binary search), डायनामिक प्रोग्रामिंग (dynamic programming), रिकर्शन (recursion), स्टैक और क्यू प्रमुख कंप्यूटर साइंस एल्गोरिदम हैं।",
            "किरचॉफ का वोल्टेज नियम (KVL) और करंट नियम (KCL) ऊर्जा और आवेश संरक्षण पर आधारित हैं। ओम का नियम (Ohm's law) V = I R है। मैट्रिक्स, डिटरमिनेंट (determinant), आइगनवैल्यू (eigenvalue), अवकलन (derivative), समाकलन (integral) और न्यूटन के गति के नियम (Newton's laws) मुख्य भौतिकी और गणित विषय हैं।",
            "रसायन विज्ञान (Chemistry) में SN1 और SN2 अभिक्रिया (reaction mechanism), pH मान गणना (-log[H+]), ली शातेलिए सिद्धांत (Le Chatelier principle) और हैबर प्रक्रिया (Haber process N2 + 3H2 <-> 2NH3), एन्थैल्पी, गिब्स ऊर्जा और संकरण (hybridization) प्रमुख NCERT और JEE/NEET विषय हैं।",
            "जीव विज्ञान (Biology) में माइटोसिस और मियोसिस (mitosis meiosis cell division), प्रकाश संश्लेषण की लाइट और डार्क रिएक्शन (photosynthesis Calvin cycle), मेंडल का मोनोहाइब्रिड क्रॉस (Mendel monohybrid cross 3:1 ratio), डीएनए प्रतिकृती (DNA replication), ट्रांसक्रिप्शन और नेफ्रॉन मुख्य NCERT और NEET विषय हैं।",
            "रसायनशास्त्र (Chemistry) आणि जीवशास्त्र (Biology) मध्ये SN1/SN2 अभिक्रिया, pH गणना, ली शातेलिए नियम, पेशी विभाजन (mitosis meiosis), प्रकाश संश्लेषण (photosynthesis) आणि मेंडेलचा आनुवंशिक नियम (Mendel cross 3:1 ratio) महत्त्वाचे विज्ञान विषय आहेत.",
            "வேதியியல் மற்றும் உயிரியலில் SN1 SN2 வினைகள், pH கணக்கீடு, லீ சாட்லியர் கொள்கை, மைட்டாசிஸ் மியாசிஸ் செல் பிரிவு, ஒளிச்சேர்க்கை மற்றும் மெண்டலின் மரபியல் விதிகள் முக்கிய STEM பாடங்கள் ஆகும்.",
        ],
    ),
]


def _chunk_words(text: str, min_words: int = 150, max_words: int = 230) -> list[str]:
    words = text.split()
    if len(words) <= max_words:
        return [text.strip()] if words else []
    chunks: list[str] = []
    start = 0
    while start < len(words):
        end = min(len(words), start + max_words)
        if len(words) - end < min_words // 2 and end < len(words):
            end = len(words)
        chunks.append(" ".join(words[start:end]))
        start = end
    return chunks


def build_quick_seed_records(target_count: int = 360) -> list[dict[str, Any]]:
    """Expand curated NCERT + ExamBench STEM modules evenly across Physics, Chem, Bio, Math & CS."""
    base_records: list[dict[str, Any]] = []
    idx = 0
    for source, subject, chapter, paras in _CURATED_MODULES:
        for para in paras:
            idx += 1
            base_records.append(
                {
                    "id": f"seed-{idx:04d}",
                    "source": source,
                    "subject": subject,
                    "chapter_or_topic": chapter,
                    "text": para.strip(),
                }
            )

    # Also include seed questions & explanations from learning_db so quiz concepts match 100%.
    try:
        sys.path.insert(0, str(HERE.parent))
        from learning_db.seed_questions import SEED_QUESTIONS

        for q in SEED_QUESTIONS:
            idx += 1
            src = "ExamBench" if q["subject"] == "algorithms" else "NCERT"
            subj_map = {
                "algorithms": "Computer Science",
                "circuits": "Physics",
                "linear_algebra": "Mathematics",
                "calculus": "Physics",
                "chemistry": "Chemistry",
                "biology": "Biology",
            }
            text = (
                f"{q['topic']} ({q['subtopic']}): {q['prompt']} "
                f"{q['explanation_simple']} Key concepts: {', '.join(q.get('keyterms', []))}."
            )
            base_records.append(
                {
                    "id": f"qseed-{q['id']}",
                    "source": src,
                    "subject": subj_map.get(q["subject"], "STEM"),
                    "chapter_or_topic": f"{src} • {q['topic']}",
                    "text": text,
                }
            )
    except Exception:
        pass

    # Group by subject and pad round-robin so Chemistry & Biology never get starved out by larger packs.
    by_subject: dict[str, list[dict[str, Any]]] = {}
    for rec in base_records:
        by_subject.setdefault(rec["subject"], []).append(rec)

    records = list(base_records)
    subjects = list(by_subject.keys())
    subj_cursor = {s: 0 for s in subjects}
    s_i = 0
    while len(records) < target_count and subjects:
        subj = subjects[s_i % len(subjects)]
        s_i += 1
        bucket = by_subject[subj]
        cur = subj_cursor[subj]
        subj_cursor[subj] += 1
        a = bucket[cur % len(bucket)]
        b = bucket[(cur + 1) % len(bucket)]
        if a["id"] != b["id"]:
            merged = f"{a['text']} {b['text']}"
            for chunk in _chunk_words(merged, 150, 230):
                idx += 1
                records.append(
                    {
                        "id": f"mix-{idx:04d}",
                        "source": a["source"],
                        "subject": a["subject"],
                        "chapter_or_topic": a["chapter_or_topic"],
                        "text": chunk,
                    }
                )
                if len(records) >= target_count:
                    break
        else:
            idx += 1
            records.append(
                {
                    "id": f"rep-{idx:04d}",
                    "source": a["source"],
                    "subject": a["subject"],
                    "chapter_or_topic": a["chapter_or_topic"],
                    "text": a["text"],
                }
            )
    return records[:target_count]


def _load_local_corpus() -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    if not LOCAL_CORPUS_DIR.exists():
        return records
    for path in sorted(LOCAL_CORPUS_DIR.glob("*")):
        if path.suffix.lower() == ".json":
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(data, list):
                    for i, row in enumerate(data):
                        txt = str(row.get("text") or row.get("content") or "").strip()
                        if txt:
                            for j, ch in enumerate(_chunk_words(txt)):
                                records.append(
                                    {
                                        "id": f"local-{path.stem}-{i}-{j}",
                                        "source": str(row.get("source") or "NCERT"),
                                        "subject": str(row.get("subject") or "STEM"),
                                        "chapter_or_topic": str(row.get("chapter_or_topic") or path.stem),
                                        "text": ch,
                                    }
                                )
            except Exception as exc:
                print(f"[warn] skipped {path.name}: {exc}")
        elif path.suffix.lower() == ".txt":
            txt = path.read_text(encoding="utf-8", errors="ignore").strip()
            for j, ch in enumerate(_chunk_words(txt)):
                records.append(
                    {
                        "id": f"local-{path.stem}-{j}",
                        "source": "NCERT",
                        "subject": "STEM",
                        "chapter_or_topic": path.stem,
                        "text": ch,
                    }
                )
    return records


def load_hf_datasets(max_exambench: int = 10000) -> list[dict[str, Any]]:
    """Stream NCERT & 169Pi/exambench STEM subsets via HF datasets or HTTP fallback."""
    records: list[dict[str, Any]] = []
    try:
        from datasets import load_dataset  # type: ignore

        for ds_name in ("KadamParth/Ncert_dataset", "goenkalokesh/NCERT_MCQs"):
            try:
                ds = load_dataset(ds_name, split="train", streaming=True)
                for i, row in enumerate(ds):
                    if i >= 2000:
                        break
                    txt = " ".join(str(row.get(k, "")) for k in ("question", "text", "context", "answer", "explanation") if row.get(k)).strip()
                    if not txt:
                        txt = " ".join(str(v) for v in row.values() if isinstance(v, str)).strip()
                    if len(txt) < 30:
                        continue
                    for j, ch in enumerate(_chunk_words(txt)):
                        records.append(
                            {
                                "id": f"ncert-hf-{i}-{j}",
                                "source": "NCERT",
                                "subject": str(row.get("subject") or "STEM"),
                                "chapter_or_topic": str(row.get("chapter") or row.get("topic") or "NCERT Textbook"),
                                "text": ch,
                            }
                        )
                print(f"[HF] loaded NCERT records from {ds_name}: {len(records)}")
                break
            except Exception as exc:
                print(f"[HF] {ds_name} skipped: {exc}")

        try:
            eb = load_dataset("169Pi/exambench", split="train", streaming=True)
            stem_kw = (
                "physics", "chem", "organic", "inorganic", "stoichi", "equilibri",
                "math", "algorith", "circuit", "computer", "calc", "bio", "botany",
                "zoology", "genetic", "cell", "physiolog", "ecolog", "biotech",
                "jee", "gate", "neet", "ncert", "science",
            )
            taken = 0
            for i, row in enumerate(eb):
                if taken >= max_exambench or i >= max_exambench * 3:
                    break
                subj = str(row.get("subject") or row.get("category") or row.get("domain") or "STEM")
                txt = " ".join(str(row.get(k, "")) for k in ("question", "prompt", "context", "solution", "explanation", "text") if row.get(k)).strip()
                if not txt:
                    txt = " ".join(str(v) for v in row.values() if isinstance(v, str)).strip()
                blob = f"{subj} {txt[:200]}".lower()
                if not any(k in blob for k in stem_kw):
                    continue
                for j, ch in enumerate(_chunk_words(txt)):
                    records.append(
                        {
                            "id": f"exambench-{taken}-{j}",
                            "source": "ExamBench",
                            "subject": subj,
                            "chapter_or_topic": str(row.get("topic") or row.get("exam") or "ExamBench STEM"),
                            "text": ch,
                        }
                    )
                taken += 1
            print(f"[HF] streamed {taken} ExamBench STEM entries")
        except Exception as exc:
            print(f"[HF] 169Pi/exambench stream fallback: {exc}")
    except ImportError:
        print("[info] `datasets` package not installed; using curated + local_corpus fallback")

    records.extend(_load_local_corpus())
    if len(records) < 300:
        records.extend(build_quick_seed_records(300 - len(records)))
    return records


def build_index(records: list[dict[str, Any]], model_name: str = MODEL_NAME) -> tuple[Path, Path]:
    from sentence_transformers import SentenceTransformer

    t0 = time.perf_counter()
    print(f"[index] loading {model_name}...")
    model = SentenceTransformer(model_name)

    texts = [f"passage: {r['chapter_or_topic']}. {r['text']}" for r in records]
    print(f"[index] encoding {len(texts)} passages...")
    embeddings = model.encode(texts, batch_size=64, normalize_embeddings=True, show_progress_bar=False)
    embeddings = np.asarray(embeddings, dtype=np.float32)

    dim = embeddings.shape[1]
    index = faiss.IndexFlatIP(dim)
    index.add(embeddings)

    # Calibrate compressed E5 cosine range onto intuitive [0, 1] guardrail bands.
    probe_embs = np.asarray(model.encode(OFF_TOPIC_PROBES, normalize_embeddings=True), dtype=np.float32)
    off_sims, _ = index.search(probe_embs, 1)
    raw_floor = float(np.percentile(off_sims[:, 0], 85))  # off-topic ceiling (~0.785)
    raw_ceil = min(0.95, raw_floor + 0.11)

    INDEX_DIR.mkdir(parents=True, exist_ok=True)
    faiss.write_index(index, str(FAISS_PATH))
    payload = {
        "model_name": model_name,
        "dimension": int(dim),
        "count": len(records),
        "calibration": {
            "raw_floor": round(raw_floor, 5),
            "raw_ceil": round(raw_ceil, 5),
        },
        "records": records,
    }
    META_PATH.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    elapsed = time.perf_counter() - t0
    print(f"[index] saved {len(records)} passages to {FAISS_PATH} in {elapsed:.2f}s (calibration floor={raw_floor:.4f}, ceil={raw_ceil:.4f})")
    return FAISS_PATH, META_PATH


def main() -> None:
    parser = argparse.ArgumentParser(description="Build VaniSTEM NCERT + ExamBench FAISS syllabus index")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--quick-seed", action="store_true", help="Build fast 300-chunk verified STEM index (< 15 s)")
    mode.add_argument("--full", action="store_true", help="Stream NCERT + 169Pi/exambench STEM subsets from Hugging Face")
    parser.add_argument("--max-exambench", type=int, default=10000, help="Max ExamBench entries in --full mode")
    args = parser.parse_args()

    if args.full:
        records = load_hf_datasets(max_exambench=args.max_exambench)
    else:
        records = build_quick_seed_records(360)

    build_index(records)


if __name__ == "__main__":
    main()
