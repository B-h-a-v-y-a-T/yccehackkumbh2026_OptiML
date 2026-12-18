import type { LearningLanguage } from '../lib/learningI18n';
import type { DifficultyLevel, GradedQuestionItem, LearningQuestion, LearningSubject, MasteryStatus } from '../types/learning';
import { QUESTION_I18N_PART1, type QuestionTranslationMap } from './learningTranslationsPart1';
import { QUESTION_I18N_PART2 } from './learningTranslationsPart2';

export const QUESTION_I18N: QuestionTranslationMap = {
  ...QUESTION_I18N_PART1,
  ...QUESTION_I18N_PART2,
};

export const TOPIC_I18N: Record<string, Partial<Record<Exclude<LearningLanguage, 'en-IN'>, string>>> = {
  'Dijkstra & Shortest Path': { 'hi-IN': 'डाइकस्ट्रा और सबसे छोटा रास्ता', 'mr-IN': 'डायकस्ट्रा आणि शॉर्टेस्ट पाथ', 'ta-IN': 'டைக்ஸ்ட்ரா & குறுகிய பாதை' },
  'Dynamic Programming': { 'hi-IN': 'डायनामिक प्रोग्रामिंग (DP)', 'mr-IN': 'डायनॅमिक प्रोग्रामिंग (DP)', 'ta-IN': 'டைனமிக் புரோகிராமிங் (DP)' },
  'Graph Traversal (BFS/DFS)': { 'hi-IN': 'ग्राफ ट्रैवर्सल (BFS/DFS)', 'mr-IN': 'ग्राफ ट्रॅव्हर्सल (BFS/DFS)', 'ta-IN': 'வரைபட தேடல் (BFS/DFS)' },
  'Recursion & Binary Search': { 'hi-IN': 'रिकर्शन और बाइनरी सर्च', 'mr-IN': 'रिकर्शन आणि बायनरी सर्च', 'ta-IN': 'மீள்சுழற்சி & பைனரி தேடல்' },
  "Kirchhoff's Laws (KVL/KCL)": { 'hi-IN': 'किरचॉफ के नियम (KVL/KCL)', 'mr-IN': 'किरचॉफचे नियम (KVL/KCL)', 'ta-IN': 'கிர்க்காஃப் விதிகள் (KVL/KCL)' },
  'RC Circuits & Time Constant': { 'hi-IN': 'RC सर्किट और टाइम कॉन्स्टेंट', 'mr-IN': 'RC सर्किट आणि टाइम कॉन्स्टंट', 'ta-IN': 'RC சுற்று & நேர மாறிலி' },
  "Ohm's Law & Sign Convention": { 'hi-IN': 'ओम का नियम और चिह्न नियम', 'mr-IN': 'ओहमचा नियम आणि चिन्ह संकेत', 'ta-IN': 'ஓம் விதி & குறி விதி' },
  'Eigenvalues & Eigenvectors': { 'hi-IN': 'आइजेनवैल्यू और आइजेनवेक्टर', 'mr-IN': 'आयगेनव्हॅल्यू आणि आयगेनव्हेक्टर', 'ta-IN': 'ஐகன்மதிப்புகள் & ஐகன்வெக்டர்கள்' },
  'Matrices & Determinants': { 'hi-IN': 'मैट्रिक्स और डिटरमिनेंट', 'mr-IN': 'मॅट्रिक्स आणि डिटरमिनंट', 'ta-IN': 'அணிகள் & அணிக்கோவை' },
  'Derivatives & Integrals': { 'hi-IN': 'डेरिवेटिव और इंटीग्रल', 'mr-IN': 'डेरिव्हेटिव्ह आणि इंटीग्रल', 'ta-IN': 'வகைக்கெழு & தொகையீடு' },
  'Limits & Rates of Change': { 'hi-IN': 'लिमिट्स और परिवर्तन की दर', 'mr-IN': 'लिमिट्स आणि बदलाचा दर', 'ta-IN': 'எல்லைகள் & மாறுபாட்டு விகிதம்' },
  'Kinematics & Motion': { 'hi-IN': 'गतिकी (Kinematics & Motion)', 'mr-IN': 'गतिकी (Kinematics & Motion)', 'ta-IN': 'இயக்கவியல் (Kinematics)' },
};

export const SUBJECT_I18N: Record<LearningSubject, Record<LearningLanguage, string>> = {
  all: { 'en-IN': 'All STEM', 'hi-IN': 'सभी विषय (STEM)', 'mr-IN': 'सर्व विषय (STEM)', 'ta-IN': 'அனைத்து STEM' },
  algorithms: { 'en-IN': 'DSA & Algorithms', 'hi-IN': 'DSA और एल्गोरिदम', 'mr-IN': 'DSA आणि अल्गोरिदम', 'ta-IN': 'DSA & வழிமுறைகள்' },
  circuits: { 'en-IN': 'Circuits (KVL/KCL)', 'hi-IN': 'सर्किट (KVL/KCL)', 'mr-IN': 'सर्किट्स (KVL/KCL)', 'ta-IN': 'சுற்றுகள் (KVL/KCL)' },
  linear_algebra: { 'en-IN': 'Linear Algebra', 'hi-IN': 'लीनियर अलजेब्रा', 'mr-IN': 'लिनियर अल्जेब्रा', 'ta-IN': 'நேரியல் இயற்கணிதம்' },
  calculus: { 'en-IN': 'Physics & Calculus', 'hi-IN': 'भौतिकी और कैलकुलस', 'mr-IN': 'भौतिकशास्त्र आणि कॅल्क्युलस', 'ta-IN': 'இயற்பியல் & நுண்கணிதம்' },
};

export const STATUS_I18N: Record<MasteryStatus, Record<LearningLanguage, string>> = {
  WEAK: { 'en-IN': 'WEAK', 'hi-IN': 'कमज़ोर (WEAK)', 'mr-IN': 'कमकुवत (WEAK)', 'ta-IN': 'பலவீனம் (WEAK)' },
  DEVELOPING: { 'en-IN': 'DEVELOPING', 'hi-IN': 'सुधर रहा (DEV)', 'mr-IN': 'सुधारत आहे', 'ta-IN': 'வளர்கிறது' },
  MASTERED: { 'en-IN': 'MASTERED', 'hi-IN': 'मजबूत (MASTERED)', 'mr-IN': 'प्रवीण (MASTERED)', 'ta-IN': 'தேர்ச்சி (MASTERED)' },
};

export const DIFFICULTY_I18N: Record<DifficultyLevel | 'adaptive', Record<LearningLanguage, string>> = {
  adaptive: { 'en-IN': 'Adaptive', 'hi-IN': 'अनुकूली (Adaptive)', 'mr-IN': 'अ‍ॅडॅप्टिव्ह', 'ta-IN': 'தகவமைப்பு' },
  easy: { 'en-IN': 'Easy', 'hi-IN': 'आसान', 'mr-IN': 'सोपे', 'ta-IN': 'எளிது' },
  medium: { 'en-IN': 'Medium', 'hi-IN': 'मध्यम', 'mr-IN': 'मध्यम', 'ta-IN': 'நடுத்தரம்' },
  hard: { 'en-IN': 'Hard', 'hi-IN': 'कठिन', 'mr-IN': 'कठीण', 'ta-IN': 'கடினம்' },
};

export function translateTopic(topic: string, lang: LearningLanguage): string {
  if (lang === 'en-IN') return topic;
  return TOPIC_I18N[topic]?.[lang] ?? topic;
}

export function translateSubject(subject: string, lang: LearningLanguage): string {
  const key = subject as LearningSubject;
  return SUBJECT_I18N[key]?.[lang] ?? subject.replace('_', ' ');
}

export function translateStatus(status: MasteryStatus, lang: LearningLanguage): string {
  return STATUS_I18N[status]?.[lang] ?? status;
}

export function translateDifficulty(diff: DifficultyLevel | 'adaptive', lang: LearningLanguage): string {
  return DIFFICULTY_I18N[diff]?.[lang] ?? diff;
}

export function translateQuestion<T extends LearningQuestion>(q: T, lang: LearningLanguage): T {
  if (lang === 'en-IN') return q;
  const bundle = QUESTION_I18N[q.id]?.[lang];
  if (!bundle) return { ...q, topic: translateTopic(q.topic, lang) };
  return {
    ...q,
    topic: translateTopic(q.topic, lang),
    prompt: bundle.prompt,
    simple_hint: bundle.simple_hint,
    options: q.options.map((opt) => bundle.options[opt] ?? opt),
  };
}

export function translateGradedItem(item: GradedQuestionItem, lang: LearningLanguage): GradedQuestionItem {
  const qid = item.question_id || item.id;
  if (lang === 'en-IN') return item;
  const bundle = QUESTION_I18N[qid]?.[lang];
  if (!bundle) return { ...item, topic: translateTopic(item.topic, lang) };
  return {
    ...item,
    topic: translateTopic(item.topic, lang),
    prompt: bundle.prompt,
    simple_hint: bundle.simple_hint,
    explanation_simple: bundle.explanation_simple,
    options: item.options.map((opt) => bundle.options[opt] ?? opt),
    detected_misconception: item.detected_misconception
      ? (bundle.misconceptions[item.detected_misconception] ?? item.detected_misconception)
      : null,
  };
}

export function translateMisconception(qidOrTopic: string, text: string | null, lang: LearningLanguage): string | null {
  if (!text || lang === 'en-IN') return text;
  const direct = QUESTION_I18N[qidOrTopic]?.[lang]?.misconceptions[text];
  if (direct) return direct;
  for (const q of Object.values(QUESTION_I18N)) {
    const hit = q[lang]?.misconceptions[text];
    if (hit) return hit;
  }
  return text;
}
