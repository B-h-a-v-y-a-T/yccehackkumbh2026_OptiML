/**
 * Demo content for the mock session: STEM cards, keyterm sets and scripted
 * code-mixed turns. A real backend generates all of this server-side.
 */
import type { CodeHighlightCard, FormulaCard, MiniPlotCard, RecoveryPromptCard, StemCard, TeachingPersonality } from '../types/rtvi';

// ─── Keyterm sets (dynamic booster, 50-term budget) ─────────────────────────

export const KEYTERMS = {
  dsa: [
    'Dijkstra', 'Priority Queue', 'Min-Heap', 'heappop', 'Relaxation', 'Adjacency List',
    'Shortest Path', 'Greedy', 'O((V+E) log V)', 'Edge Weight', 'Graph', 'BFS',
  ],
  bigO: [
    'Big-O', 'O(n log n)', 'O(n²)', 'Asymptotic', 'Merge Sort', 'Quick Sort',
    'Time Complexity', 'Growth Rate', 'Worst Case', 'Memoization',
  ],
  circuits: [
    'Kirchhoff', 'KVL', 'KCL', 'Closed Loop', 'Node', 'Voltage Drop',
    'EMF', "Ohm's Law", 'Resistor', 'Mesh Analysis', 'Potential Difference',
  ],
};

// ─── Cards (Person 2 `ui_morph.card` shapes) ─────────────────────────────────

export const DIJKSTRA_CARD: CodeHighlightCard = {
  card_type: 'code_highlight',
  title: 'Dijkstra · min-heap se shortest path',
  language: 'python',
  code: [
    'def dijkstra(graph, src):',
    '    dist, pq = {src: 0}, [(0, src)]',
    '    while pq:',
    '        d, u = heapq.heappop(pq)      # sabse chhota distance',
    '        if d > dist.get(u, INF): continue',
    '        for v, w in graph[u]:',
    '            if d + w < dist.get(v, INF):',
    '                dist[v] = d + w       # relaxation',
    '                heapq.heappush(pq, (d + w, v))',
    '    return dist',
  ],
  highlight_lines: [3, 4, 9],
  concept_breakdown: 'GPS jaisa samjho: min-heap hamesha sabse kam distance wala node pehle nikalta hai, taaki lamba detour explore karne mein time waste na ho.',
  solved_example: {
    problem: 'Shortest distance from $A$ when edges are $A\\to B(4)$, $A\\to C(1)$, and $C\\to B(2)$:',
    steps: [
      'Start: $dist[A]=0$, heap $[(0, A)]$. Pop $A$: $dist[B]=4$, $dist[C]=1$.',
      'Min-heap pops smallest $(1, C)$. Edge $C\\to B(2)$ gives $1 + 2 = 3 < 4$.',
      'Update $dist[B]=3$ and push $(3, B)$. Stale $(4, B)$ is skipped on pop.',
    ],
    answer: 'Shortest path $A\\to C\\to B$ with distance $3$.',
    difficulty: 'medium',
  },
  follow_ups: ['Solve another question', 'Explain with an easier example', 'Negative edge weights pe kya hoga?'],
  misconception_alert: null,
};

/** n = 1‥16, Person 2's `series` / `points` structure. */
const range16 = Array.from({ length: 16 }, (_, i) => i + 1);

export const BIG_O_CARD: MiniPlotCard = {
  card_type: 'mini_plot',
  title: 'Big-O · O(n log n) vs O(n²)',
  plot_kind: 'complexity',
  series: [
    { name: 'O(n log n)', points: range16.map((n) => ({ x: n, y: Math.round(n * Math.log2(n) * 100) / 100 })) },
    { name: 'O(n^2)', points: range16.map((n) => ({ x: n, y: n * n })) },
  ],
  x_label: 'n (input size)',
  y_label: 'operations',
  params: { max_n: 16, log_base: 2 },
  concept_breakdown: 'Nested loops $O(n^2)$ har pair compare karte hain, jabki divide-and-conquer $O(n \\log n)$ har step par problem ko aadha karta hai.',
  solved_example: {
    problem: 'Compare rough operations at $n = 1{,}024$ for $O(n \\log_2 n)$ vs $O(n^2)$:',
    steps: [
      'Divide levels: $\\log_2(1024) = 10$.',
      'Merge Sort: $1024 \\times 10 = 10{,}240$ ops.',
      'Bubble Sort: $1024^2 = 1{,}048{,}576$ ops.',
    ],
    answer: 'Merge Sort is over $100\\times$ faster ($10{,}240$ vs $1{,}048{,}576$).',
    difficulty: 'easy',
  },
  follow_ups: ['Solve another question', 'Explain with an easier example', 'n = 1000 pe kitna gap hoga?'],
  misconception_alert: null,
};

export const KVL_CARD: FormulaCard = {
  card_type: 'formula_card',
  title: "Kirchhoff's Voltage Law (KVL)",
  latex: '\\sum_{k=1}^{n} V_k = 0',
  highlight_term: 'V_k',
  note: 'Loop फिरून परत आलात की potential तेवढंच — म्हणून सगळ्या voltages ची बेरीज zero.',
  concept_breakdown: 'Closed loop mein battery jo voltage deti hai, resistors bilkul utna hi voltage drop karte hain — energy conserve rehti hai.',
  solved_example: {
    problem: '$12\\text{ V}$ battery connected in series with $R_1 = 2\\,\\Omega$ and $R_2 = 4\\,\\Omega$. Find current $I$ and drop $V_2$:',
    steps: [
      'KVL loop equation: $+12 - I(2) - I(4) = 0$.',
      'Solve for $I$: $12 = 6I \\implies I = 2\\text{ A}$.',
      'Drop across $R_2$: $V_2 = I \\cdot R_2 = 2 \\times 4 = 8\\text{ V}$.',
    ],
    answer: 'Loop current $I = 2\\text{ A}$, $V_1 = 4\\text{ V}$, $V_2 = 8\\text{ V}$.',
    difficulty: 'easy',
  },
  follow_ups: ['Solve another question', 'Explain with an easier example', 'Sign convention कसं ठरवायचं?'],
  misconception_alert: {
    claimed: 'Loop मध्ये current वापरला जातो, म्हणून voltage कमी होतो.',
    correction: 'Current वापरला जात नाही — resistors मध्ये energy drop होते; पूर्ण loop मध्ये voltage changes ची बेरीज zero.',
  },
};

export const KCL_CARD: FormulaCard = {
  card_type: 'formula_card',
  title: "Kirchhoff's Current Law (KCL)",
  latex: '\\sum I_{\\text{in}} = \\sum I_{\\text{out}}',
  highlight_term: 'I_{\\text{in}}',
  note: 'Node मध्ये जितका current येतो, तितकाच बाहेर जातो — charge कुठेही साठत नाही.',
  follow_ups: ['Node म्हणजे नक्की काय?', 'KVL सोबत कसं वापरायचं?'],
  misconception_alert: null,
};

/** Shown by the stale-turn guard test; must never reach the board. */
export const STALE_TEST_CARD: FormulaCard = {
  card_type: 'formula_card',
  title: '⚠ STALE card from turn 1 — should never render',
  latex: '\\text{stale} = \\text{bug}',
  highlight_term: '\\text{bug}',
  note: 'If you can read this, the barge-in turn_id guard failed.',
  follow_ups: [],
  misconception_alert: null,
};

export const RECOVERY_CARD: RecoveryPromptCard = {
  card_type: 'recovery_prompt',
  title: 'Noisy room — quick clarification',
  heard: 'Kirchhoff चा [… law …] कसा लावायचा?',
  question: "Kirchhoff's Voltage Law (KVL) या Current Law (KCL)?",
  options: [
    { id: 'kvl', label: 'Voltage Law (KVL)', say: '“Voltage” / “KVL”' },
    { id: 'kcl', label: 'Current Law (KCL)', say: '“Current” / “KCL”' },
  ],
};

// ─── Teaching modes & lecture notes (mode_update / lecture_notes demo payloads) ─

export const MODE_CYCLE: Array<{ personality: TeachingPersonality; socratic: boolean }> = [
  { personality: 'analogy', socratic: true },
  { personality: 'exam_shortcut', socratic: false },
  { personality: 'professor', socratic: true },
  { personality: 'beginner', socratic: false },
  { personality: 'intuition', socratic: true },
];

export const LECTURE_NOTES_MD = `# Session notes · Graphs, Big-O & KVL

## 1. Dijkstra (Hinglish)
- Har step pe **minimum distance** wala node chahiye → \`heapq.heappop(pq)\`
- Min-heap se ye kaam $O(\\log V)$ mein hota hai
- Total complexity: $O((V+E)\\log V)$

## 2. O(n log n) vs O(n²)
1. n = 16 pe $n^2 = 256$, jabki $n\\log_2 n = 64$
2. Gap har step pe badhta hai — isliye *merge sort* bade input pe scale karta hai

## 3. Kirchhoff's Voltage Law (Marathi)
$$\\sum_{k=1}^{n} V_k = 0$$

> **Misconception fixed:** current loop मध्ये "वापरला" जात नाही — energy resistors मध्ये drop होते.

### Try next
- Sign convention कसं ठरवायचं?
- Do loops wala circuit solve karo
`;

// ─── Scripted turns ─────────────────────────────────────────────────────────

export interface TurnScript {
  id: 'dsa' | 'bigO' | 'circuits' | 'recovery' | 'kcl';
  language: string;
  topic: string;
  keyterms: string[];
  /** Interim ASR hypotheses with keyterm boosting ON. */
  partials: string[];
  final: string;
  /** What ASR produces with keyterm boosting OFF (shows the recall gap). */
  partialsRaw?: string[];
  finalRaw?: string;
  ttfaMs: number;
  card: StemCard;
  tutorChunks: string[];
}

export const SCRIPTS: Record<TurnScript['id'], TurnScript> = {
  dsa: {
    id: 'dsa',
    language: 'hi-IN / en-IN',
    topic: 'Graphs · Dijkstra',
    keyterms: KEYTERMS.dsa,
    partials: ['Dijkstra', 'Dijkstra algorithm mein', 'Dijkstra algorithm mein priority queue', 'Dijkstra algorithm mein priority queue kyun'],
    final: 'Dijkstra algorithm mein priority queue kyun use karte hain?',
    partialsRaw: ['dike stra', 'dike stra algorithm mein', 'dike stra algorithm mein priority cue', 'dike stra algorithm mein priority cue kyun'],
    finalRaw: 'dike stra algorithm mein priority cue kyun use karte hain?',
    ttfaMs: 710,
    card: DIJKSTRA_CARD,
    tutorChunks: [
      'अच्छा, देखो — ', 'Dijkstra में हर step पर ', 'हमें सबसे छोटा distance वाला node चाहिए। ',
      'Min-heap वो node ', 'O(log V) में दे देता है, ', 'इसलिए total O((V+E) log V) आता है।',
    ],
  },
  bigO: {
    id: 'bigO',
    language: 'hi-IN / en-IN',
    topic: 'Complexity · Big-O curves',
    keyterms: KEYTERMS.bigO,
    partials: ['ruko', 'ruko ruko —', 'ruko ruko — O(n log n) aur O(n²)', 'ruko ruko — O(n log n) aur O(n²) ka graph'],
    final: 'Ruko ruko — O(n log n) aur O(n²) ka graph pe comparison dikhao.',
    partialsRaw: ['ruko', 'ruko ruko —', 'ruko ruko — O and log and aur O and square', 'ruko ruko — O and log and aur O and square ka graph'],
    finalRaw: 'Ruko ruko — O and log and aur O and square ka graph pe comparison dikhao.',
    ttfaMs: 655,
    card: BIG_O_CARD,
    tutorChunks: ['बिल्कुल! ', 'Graph देखो — ', 'n = 16 पर n² already 256 है, ', 'जबकि n log n सिर्फ 64। ', 'इसीलिए merge sort बड़े input पर scale करता है।'],
  },
  circuits: {
    id: 'circuits',
    language: 'mr-IN / en-IN',
    topic: 'Circuits · Kirchhoff KVL',
    keyterms: KEYTERMS.circuits,
    partials: ['Kirchhoff', 'Kirchhoff चा voltage law', 'Kirchhoff चा voltage law closed loop मध्ये'],
    final: 'Kirchhoff चा voltage law closed loop मध्ये कसा apply करायचा?',
    partialsRaw: ['किरचॉफ', 'किरचॉफ चा voltage लॉ', 'किरचॉफ चा voltage लॉ closed लूप मध्ये'],
    finalRaw: 'किरचॉफ चा voltage लॉ closed लूप मध्ये कसा apply करायचा?',
    ttfaMs: 684,
    card: KVL_CARD,
    tutorChunks: ['छान प्रश्न! ', 'कोणत्याही closed loop मध्ये ', 'सगळ्या voltage drops आणि EMF ची बेरीज ', 'नेहमी zero असते — ', 'कारण energy conserve होते।'],
  },
  recovery: {
    id: 'recovery',
    language: 'mr-IN / en-IN',
    topic: 'Circuits · Kirchhoff (ambiguous)',
    keyterms: KEYTERMS.circuits,
    partials: ['[noise]', 'Kirchhoff चा …', 'Kirchhoff चा … [inaudible]'],
    final: 'Kirchhoff चा [… law …] कसा लावायचा?',
    ttfaMs: 642,
    card: RECOVERY_CARD,
    tutorChunks: ['थोडा noise होता — ', "Kirchhoff's Voltage Law (KVL) ", 'या Current Law (KCL)?'],
  },
  kcl: {
    id: 'kcl',
    language: 'mr-IN / en-IN',
    topic: 'Circuits · Kirchhoff KCL',
    keyterms: KEYTERMS.circuits,
    partials: ['Current', 'Current law'],
    final: 'Current law — KCL.',
    ttfaMs: 598,
    card: KCL_CARD,
    tutorChunks: ['ठीक आहे, KCL — ', 'कोणत्याही node मध्ये ', 'येणारा current = जाणारा current, ', 'charge साठत नाही।'],
  },
};

// ─── Landing page preview tabs ──────────────────────────────────────────────

export interface PreviewTab {
  id: 'dsa' | 'circuits' | 'linalg';
  label: string;
  langLabel: string;
  langCode: string;
  student: string;
  tutor: string;
  card: StemCard;
}

export const PREVIEW_TABS: PreviewTab[] = [
  {
    id: 'dsa',
    label: 'DSA',
    langLabel: 'Hinglish',
    langCode: 'hi-IN + en-IN',
    student: 'Dijkstra में priority queue क्यों use करते हैं?',
    tutor: 'Dijkstra में हर step पर हम सबसे छोटा distance वाला node min-heap से निकालते हैं — इसीलिए complexity O((V+E) log V) आती है।',
    card: DIJKSTRA_CARD,
  },
  {
    id: 'circuits',
    label: 'Circuits',
    langLabel: 'Marathi-Eng',
    langCode: 'mr-IN + en-IN',
    student: 'Kirchhoff चा voltage law closed loop मध्ये कसा apply करायचा?',
    tutor: 'Kirchhoff चा Voltage Law सांगतो की कोणत्याही closed loop मध्ये सगळ्या voltages ची बेरीज zero असते।',
    card: KVL_CARD,
  },
  {
    id: 'linalg',
    label: 'Linear Algebra',
    langLabel: 'Tamil-Eng',
    langCode: 'ta-IN + en-IN',
    student: 'Eigenvector-னா என்ன, simple-ஆ சொல்லுங்க?',
    tutor: 'Matrix A-ஆல eigenvector-ஐ multiply பண்ணா, அதோட direction மாறாது — λ அளவுக்கு மட்டும் scale ஆகும்.',
    card: {
      card_type: 'formula_card',
      title: 'Eigenvalue equation',
      latex: 'A\\mathbf{v} = \\lambda\\,\\mathbf{v}',
      highlight_term: '\\lambda',
      note: 'Direction அப்படியே இருக்கும் — length மட்டும் λ மடங்கு.',
    },
  },
];
