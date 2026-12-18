/**
 * Demo content for the mock session: STEM cards, keyterm sets and scripted
 * code-mixed turns. A real backend generates all of this server-side.
 */
import type { CodeHighlightCard, FormulaCard, MiniPlotCard, RecoveryPromptCard, StemCard } from '../types/rtvi';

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

// ─── Cards ──────────────────────────────────────────────────────────────────

export const DIJKSTRA_CARD: CodeHighlightCard = {
  type: 'code_highlight',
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
  ].join('\n'),
  highlight_lines: [3, 4, 9],
  caption: 'heappop हर बार minimum distance वाला node O(log V) में देता है — यही greedy step है।',
};

const bigOData = Array.from({ length: 12 }, (_, i) => {
  const n = (i + 1) * 2;
  return { x: n, nlogn: Math.round(n * Math.log2(n)), n2: n * n, n1: n };
});

export const BIG_O_CARD: MiniPlotCard = {
  type: 'mini_plot',
  title: 'Big-O · O(n log n) vs O(n²)',
  x_label: 'input size n',
  y_label: 'operations',
  data: bigOData,
  series: [
    { key: 'n2', label: 'O(n²)', color: '#E0336E' },
    { key: 'nlogn', label: 'O(n log n)', color: '#485E75' },
    { key: 'n1', label: 'O(n)', color: '#94A3B8' },
  ],
  marker: { x: 16, series_key: 'n2', label: 'n=16 → 256 vs 64' },
  caption: 'n = 16 पर n² पहले ही 256 है, जबकि n log n सिर्फ 64 — gap हर step पर बढ़ता है।',
};

export const KVL_CARD: FormulaCard = {
  type: 'formula_card',
  title: "Kirchhoff's Voltage Law (KVL)",
  latex: '\\htmlClass{vs-hl}{\\sum_{k=1}^{n} V_k} = 0',
  sub_latex: '\\varepsilon - I R_1 - I R_2 = 0',
  intuition: 'Loop फिरून परत आलात की potential तेवढंच — म्हणून सगळ्या voltages ची बेरीज zero.',
  target_term: 'Σ V_k',
};

export const KCL_CARD: FormulaCard = {
  type: 'formula_card',
  title: "Kirchhoff's Current Law (KCL)",
  latex: '\\htmlClass{vs-hl}{\\sum I_{\\text{in}}} = \\sum I_{\\text{out}}',
  sub_latex: 'I_1 + I_2 = I_3 + I_4',
  intuition: 'Node मध्ये जितका current येतो, तितकाच बाहेर जातो — charge कुठेही साठत नाही.',
  target_term: 'Σ I_in',
};

export const RECOVERY_CARD: RecoveryPromptCard = {
  type: 'recovery_prompt',
  title: 'Noisy room — quick clarification',
  heard: 'Kirchhoff चा [… law …] कसा लावायचा?',
  question: "Kirchhoff's Voltage Law (KVL) या Current Law (KCL)?",
  options: [
    { id: 'kvl', label: 'Voltage Law (KVL)', say: '“Voltage” / “KVL”' },
    { id: 'kcl', label: 'Current Law (KCL)', say: '“Current” / “KCL”' },
  ],
};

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
      type: 'formula_card',
      title: 'Eigenvalue equation',
      latex: 'A\\mathbf{v} = \\htmlClass{vs-hl}{\\lambda}\\,\\mathbf{v}',
      sub_latex: '\\det(A - \\lambda I) = 0',
      intuition: 'Direction அப்படியே இருக்கும் — length மட்டும் λ மடங்கு.',
      target_term: 'λ',
    },
  },
];
