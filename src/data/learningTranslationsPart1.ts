import type { LearningLanguage } from '../lib/learningI18n';

export interface QuestionLocaleBundle {
  prompt: string;
  simple_hint: string;
  explanation_simple: string;
  options: Record<string, string>;
  misconceptions: Record<string, string>;
}

export type QuestionTranslationMap = Record<string, Partial<Record<Exclude<LearningLanguage, 'en-IN'>, QuestionLocaleBundle>>>;

export const QUESTION_I18N_PART1: QuestionTranslationMap = {
  'alg-dijkstra-1': {
    'hi-IN': {
      prompt: 'जब किसी ग्राफ में नेगेटिव एज वेट (negative edge weights) हों, तो स्टैंडर्ड डाइकस्ट्रा एल्गोरिदम क्यों फेल हो जाता है?',
      simple_hint: 'सोचें कि जब डाइकस्ट्रा किसी नोड को हमेशा के लिए visited मानकर लॉक कर देता है तो क्या होता है।',
      explanation_simple: 'डाइकस्ट्रा पहले ही सबसे छोटे रास्ते वाले नोड को पक्का लॉक कर देता है। अगर बाद में कोई नेगेटिव एज मिलता है जो रास्ता और छोटा कर दे, तो डाइकस्ट्रा उस लॉक किए हुए नोड को दोबारा नहीं खोलता।',
      options: {
        'Once a node is popped as settled, a later negative edge can create a shorter path to it': 'एक बार नोड पक्का (settled) हो जाने के बाद, बाद वाला नेगेटिव एज उस तक छोटा रास्ता बना सकता है',
        'Priority queues cannot store negative integers': 'प्रायोरिटी क्यू नेगेटिव संख्याएं स्टोर नहीं कर सकती',
        'Its time complexity becomes exponential': 'इसकी टाइम कॉम्प्लेक्सिटी एक्सपोनेंशियल हो जाती है',
        'It enters an infinite loop on every connected graph': 'यह हर जुड़े हुए ग्राफ में इनफिनिट लूप में फंस जाता है',
      },
      misconceptions: {
        "Confusing Dijkstra's greedy settlement flaw with Bellman-Ford negative-cycle loops.": 'डाइकस्ट्रा की ग्रीडी लॉक-इन गलती को बेलमैन-फोर्ड के नेगेटिव-साइकल लूप से मिला दिया।',
        'Assuming min-heaps cannot compare negative numbers (they can!).': 'यह मान लेना कि मिन-हीप नेगेटिव संख्याओं की तुलना नहीं कर सकता (वह कर सकता है!).',
        'Thinking negative weights change heap complexity instead of correctness.': 'यह सोचना कि नेगेटिव वेट सही उत्तर की जगह हीप की स्पीड बदलते हैं।',
      },
    },
    'mr-IN': {
      prompt: 'ग्राफमध्ये निगेटिव्ह एज वेट्स असतील तर स्टँडर्ड डायकस्ट्रा अल्गोरिदम का अपयशी ठरतो?',
      simple_hint: 'डायकस्ट्रा एखादा नोड कायमचा लॉक करतो तेव्हा काय होते याचा विचार करा.',
      explanation_simple: 'डायकस्ट्रा सर्वात जवळचा नोड आधीच कायमचा लॉक करतो. नंतर निगेटिव्ह एजमुळे लहान रस्ता मिळाला तरी तो लॉक केलेला नोड पुन्हा तपासला जात नाही.',
      options: {
        'Once a node is popped as settled, a later negative edge can create a shorter path to it': 'एकदा नोड निश्चित झाला की, नंतरची निगेटिव्ह एज त्याच्यापर्यंत अधिक लहान मार्ग तयार करू शकते',
        'Priority queues cannot store negative integers': 'प्रायोरिटी क्यू निगेटिव्ह संख्या साठवू शकत नाही',
        'Its time complexity becomes exponential': 'त्याची टाइम कॉम्प्लेक्सिटी एक्सपोनेंशियल होते',
        'It enters an infinite loop on every connected graph': 'तो प्रत्येक जोडलेल्या ग्राफमध्ये अनंत लूपमध्ये अडकतो',
      },
      misconceptions: {
        "Confusing Dijkstra's greedy settlement flaw with Bellman-Ford negative-cycle loops.": 'डायकस्ट्राच्या ग्रीडी चुकीला बेलमन-फोर्डच्या निगेटिव्ह-सायकल लूपशी गल्लत केली.',
        'Assuming min-heaps cannot compare negative numbers (they can!).': 'मिन-हीप निगेटिव्ह संख्यांची तुलना करू शकत नाही असे समजणे.',
        'Thinking negative weights change heap complexity instead of correctness.': 'निगेटिव्ह वेट्समुळे अचूकतेऐवजी वेग बदलतो असे वाटणे.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு வரைபடத்தில் எதிர்மறை எடைகள் (negative edge weights) இருந்தால், சாதாரண டைக்ஸ்ட்ரா வழிமுறை ஏன் தோல்வியடைகிறது?',
      simple_hint: 'டைக்ஸ்ட்ரா ஒரு நோடை நிரந்தரமாக லாக் செய்த பிறகு என்ன நடக்கும் என்று சிந்தியுங்கள்.',
      explanation_simple: 'டைக்ஸ்ட்ரா முதலில் அருகிலுள்ள நோடை நிரந்தரமாக லாக் செய்கிறது. பிறகு எதிர்மறை எட்ஜ் வழியாக குறுகிய பாதை வந்தாலும், அது பழைய நோடை மீண்டும் திறக்காது.',
      options: {
        'Once a node is popped as settled, a later negative edge can create a shorter path to it': 'ஒரு நோட் உறுதி செய்யப்பட்ட பிறகு, பின்னால் வரும் எதிர்மறை எட்ஜ் அதைவிடக் குறுகிய பாதையை உருவாக்கலாம்',
        'Priority queues cannot store negative integers': 'Priority queue-களில் எதிர்மறை எண்களைச் சேமிக்க முடியாது',
        'Its time complexity becomes exponential': 'இதன் நேர சிக்கல் அதிவேகமாக மாறும்',
        'It enters an infinite loop on every connected graph': 'இது எல்லா வரைபடத்திலும் முடிவற்ற சுழலில் சிக்கும்',
      },
      misconceptions: {
        "Confusing Dijkstra's greedy settlement flaw with Bellman-Ford negative-cycle loops.": 'டைக்ஸ்ட்ராவின் தவறை பெல்மேன்-ஃபோர்டு எதிர்மறை சுழலுடன் குழப்பிக்கொண்டீர்கள்.',
        'Assuming min-heaps cannot compare negative numbers (they can!).': 'Min-heap எதிர்மறை எண்களை ஒப்பிடாது என நினைத்தல்.',
        'Thinking negative weights change heap complexity instead of correctness.': 'எதிர்மறை எடைகள் சரியான விடையை அல்ல, வேகத்தை மாற்றும் என நினைத்தல்.',
      },
    },
  },
  'alg-dijkstra-2': {
    'hi-IN': {
      prompt: '$V$ वर्टेक्स और $E$ एज वाले ग्राफ पर बाइनरी मिन-हीप के साथ डाइकस्ट्रा एल्गोरिदम की टाइम कॉम्प्लेक्सिटी क्या है?',
      simple_hint: 'गिनें कि हर एज कितनी बार हीप अपडेट ट्रिगर करता है।',
      explanation_simple: 'बाइनरी मिन-हीप में हर वर्टेक्स एक बार निकलता है और हर एज पड़ोसी को अपडेट कर सकता है। हर हीप ऑपरेशन में लॉग V समय लगता है, इसलिए कुल समय O((V + E) log V) होता है।',
      options: {
        '$O(V^2)$': '$O(V^2)$',
        '$O(V \\cdot E)$': '$O(V \\cdot E)$',
        '$O(E)$': '$O(E)$',
        '$O((V + E) \\log V)$': '$O((V + E) \\log V)$',
      },
      misconceptions: {
        'Using the array-based Dijkstra complexity instead of the binary min-heap version.': 'मिन-हीप की जगह ऐरे-आधारित डाइकस्ट्रा की कॉम्प्लेक्सिटी चुन ली।',
        "Confusing Dijkstra's complexity with Bellman-Ford's O(V * E).": 'डाइकस्ट्रा को बेलमैन-फोर्ड के O(V * E) से मिला दिया।',
        'Forgetting the logarithmic factor of priority queue operations.': 'प्रायोरिटी क्यू ऑपरेशन का लॉग फैक्टर भूल गए।',
      },
    },
    'mr-IN': {
      prompt: '$V$ व्हर्टेक्स आणि $E$ एजेस असलेल्या ग्राफवर बायनरी मिन-हीप वापरून डायकस्ट्रा अल्गोरिदमची टाइम कॉम्प्लेक्सिटी किती आहे?',
      simple_hint: 'प्रत्येक एज किती वेळा हीप अपडेट करते ते मोजा.',
      explanation_simple: 'बायनरी मिन-हीपमध्ये प्रत्येक व्हर्टेक्स एकदा बाहेर काढला जातो आणि प्रत्येक एज शेजाऱ्याचे अंतर अपडेट करू शकते. त्यामुळे एकूण वेळ O((V + E) log V) लागतो.',
      options: {
        '$O(V^2)$': '$O(V^2)$',
        '$O(V \\cdot E)$': '$O(V \\cdot E)$',
        '$O(E)$': '$O(E)$',
        '$O((V + E) \\log V)$': '$O((V + E) \\log V)$',
      },
      misconceptions: {
        'Using the array-based Dijkstra complexity instead of the binary min-heap version.': 'बायनरी मिन-हीपऐवजी अ‍ॅरे-आधारित डायकस्ट्राची कॉम्प्लेक्सिटी निवडली.',
        "Confusing Dijkstra's complexity with Bellman-Ford's O(V * E).": 'डायकस्ट्रा आणि बेलमन-फोर्डची कॉम्प्लेक्सिटी एकत्र केली.',
        'Forgetting the logarithmic factor of priority queue operations.': 'प्रायोरिटी क्यूमधील लॉग घटक विसरलात.',
      },
    },
    'ta-IN': {
      prompt: '$V$ முனைகளும் $E$ விளிம்புகளும் கொண்ட வரைபடத்தில், பைனரி மின்-ஹீப் பயன்படுத்தும் டைக்ஸ்ட்ரா வழிமுறையின் நேர சிக்கல் என்ன?',
      simple_hint: 'ஒவ்வொரு விளிம்பும் எத்தனை முறை ஹீப்பைப் புதுப்பிக்கிறது எனக் கணக்கிடுங்கள்.',
      explanation_simple: 'பைனரி மின்-ஹீப்பில் ஒவ்வொரு முனையும் ஒருமுறை எடுக்கப்பட்டு விளிம்புகள் புதுப்பிக்கப்படும். இதனால் மொத்த நேரம் O((V + E) log V) ஆகும்.',
      options: {
        '$O(V^2)$': '$O(V^2)$',
        '$O(V \\cdot E)$': '$O(V \\cdot E)$',
        '$O(E)$': '$O(E)$',
        '$O((V + E) \\log V)$': '$O((V + E) \\log V)$',
      },
      misconceptions: {
        'Using the array-based Dijkstra complexity instead of the binary min-heap version.': 'மின்-ஹீப்பிற்குப் பதிலாக அரே டைக்ஸ்ட்ரா நேரத்தைத் தேர்ந்தெடுத்தீர்கள்.',
        "Confusing Dijkstra's complexity with Bellman-Ford's O(V * E).": 'டைக்ஸ்ட்ராவை பெல்மேன்-ஃபோர்டு O(V * E)-உடன் குழப்பிக்கொண்டீர்கள்.',
        'Forgetting the logarithmic factor of priority queue operations.': 'Priority queue-வின் log காரணி விடுபட்டது.',
      },
    },
  },
  'alg-dijkstra-3': {
    'hi-IN': {
      prompt: 'अगर ग्राफ की सभी एजेस का वेट बराबर $1$ हो, तो कौन-सा एल्गोरिदम $O(V + E)$ समय में सबसे छोटा रास्ता ढूंढता है?',
      simple_hint: 'शुरुआती नोड से परत-दर-परत (layer by layer) खोजने के बारे में सोचें।',
      explanation_simple: 'जब हर कदम की कीमत 1 हो, तो BFS तालाब की लहरों की तरह परत दर परत आगे बढ़ता है। मंज़िल तक पहुंचने वाली पहली लहर हमेशा सबसे छोटा रास्ता होती है।',
      options: {
        'Depth-First Search (DFS)': 'डेप्थ-फर्स्ट सर्च (DFS)',
        "Kruskal's algorithm": 'क्रुस्कल का एल्गोरिदम',
        'Floyd-Warshall': 'फ्लॉयड-वॉर्शल',
        'Breadth-First Search (BFS)': 'ब्रेड्थ-फर्स्ट सर्च (BFS)',
      },
      misconceptions: {
        'Assuming DFS finds shortest paths (DFS can wander down a very long branch first).': 'यह मान लेना कि DFS सबसे छोटा रास्ता देता है (DFS लंबी शाखा में भटक सकता है)।',
        'Choosing all-pairs O(V^3) Floyd-Warshall when a simple queue works.': 'जहां साधारण क्यू काम आती है वहां O(V^3) फ्लॉयड-वॉर्शल चुनना।',
        'Confusing Minimum Spanning Tree (Kruskal) with Shortest Path.': 'Minimum Spanning Tree (Kruskal) को Shortest Path समझ लेना।',
      },
    },
    'mr-IN': {
      prompt: 'जर ग्राफमधील सर्व एजेसचे वजन $1$ असेल, तर कोणता अल्गोरिदम $O(V + E)$ वेळेत सर्वात लहान मार्ग शोधतो?',
      simple_hint: 'सुरुवातीच्या नोडपासून थरा-थराने (layer by layer) शोधण्याचा विचार करा.',
      explanation_simple: 'जेव्हा प्रत्येक पावलाची किंमत १ असते, तेव्हा BFS पाण्याच्या लहरींप्रमाणे टप्प्याटप्प्याने पुढे जाते. ध्येयापर्यंत पोहोचणारी पहिलीच लहर सर्वात लहान मार्ग असते.',
      options: {
        'Depth-First Search (DFS)': 'डेप्थ-फर्स्ट सर्च (DFS)',
        "Kruskal's algorithm": 'क्रुस्कल अल्गोरिदम',
        'Floyd-Warshall': 'फ्लॉइड-वॉर्शल',
        'Breadth-First Search (BFS)': 'ब्रेड्थ-फर्स्ट सर्च (BFS)',
      },
      misconceptions: {
        'Assuming DFS finds shortest paths (DFS can wander down a very long branch first).': 'DFS सर्वात लहान मार्ग देतो असे समजणे.',
        'Choosing all-pairs O(V^3) Floyd-Warshall when a simple queue works.': 'साध्या क्यूऐवजी O(V^3) फ्लॉइड-वॉर्शल निवडणे.',
        'Confusing Minimum Spanning Tree (Kruskal) with Shortest Path.': 'Minimum Spanning Tree (Kruskal) आणि Shortest Path मध्ये गल्लत.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு வரைபடத்தில் எல்லா விளிம்புகளின் எடையும் $1$ எனில், $O(V + E)$ நேரத்தில் மிகக் குறுகிய பாதையைக் கண்டறியும் வழிமுறை எது?',
      simple_hint: 'தொடக்க நோடிலிருந்து அடுக்கடுக்காகத் தேடுவதை நினைத்துப் பாருங்கள்.',
      explanation_simple: 'எல்லா விளிம்புகளுக்கும் எடை 1 என்றால், BFS அலை போல அடுக்கடுக்காகச் செல்லும். முதலில் இலக்கைத் தொடும் பாதையே மிகக் குறுகிய பாதை.',
      options: {
        'Depth-First Search (DFS)': 'Depth-First Search (DFS)',
        "Kruskal's algorithm": 'Kruskal வழிமுறை',
        'Floyd-Warshall': 'Floyd-Warshall',
        'Breadth-First Search (BFS)': 'Breadth-First Search (BFS)',
      },
      misconceptions: {
        'Assuming DFS finds shortest paths (DFS can wander down a very long branch first).': 'DFS குறுகிய பாதையைத் தரும் என நினைத்தல்.',
        'Choosing all-pairs O(V^3) Floyd-Warshall when a simple queue works.': 'எளிய queue போதும் போது O(V^3) Floyd-Warshall தேர்வு செய்தல்.',
        'Confusing Minimum Spanning Tree (Kruskal) with Shortest Path.': 'Minimum Spanning Tree-ஐ குறுகிய பாதையுடன் குழப்புதல்.',
      },
    },
  },
  'alg-dp-1': {
    'hi-IN': {
      prompt: 'डायनामिक प्रोग्रामिंग (DP) प्रभावी होने के लिए किसी समस्या में कौन-सी दो विशेषताएं होनी ही चाहिए?',
      simple_hint: 'Fibonacci क्लासिक DP समस्या क्यों है जबकि Merge Sort नहीं?',
      explanation_simple: 'DP तब काम करता है जब बड़ा उत्तर छोटे बेहतरीन उत्तरों से बनता है (optimal substructure), और वे छोटे सवाल बार-बार दोहराए जाते हैं (overlapping subproblems) ताकि उन्हें याद करके समय बचाया जा सके।',
      options: {
        'Optimal substructure and overlapping subproblems': 'ऑप्टिमल सबस्ट्रक्चर और ओवरलैपिंग सबप्रॉब्लम्स',
        'Greedy choice and randomized input': 'ग्रीडी चॉइस और रैंडम इनपुट',
        'Disjoint subproblems and constant space': 'अलग-अलग सबप्रॉब्लम्स और कॉन्स्टेंट स्पेस',
        'Sorted input and logarithmic branching': 'सॉर्टेड इनपुट और लॉगरिदमिक ब्रांचिंग',
      },
      misconceptions: {
        'Confusing Dynamic Programming with Greedy algorithms.': 'डायनामिक प्रोग्रामिंग को ग्रीडी एल्गोरिदम से मिला दिया।',
        'Thinking disjoint subproblems need DP (disjoint ones use plain Divide & Conquer like Merge Sort).': 'अलग-अलग (disjoint) हिस्सों में DP नहीं, Divide & Conquer (जैसे Merge Sort) लगता है।',
        'Confusing DP prerequisites with Binary Search.': 'DP की शर्तों को बाइनरी सर्च से मिला दिया।',
      },
    },
    'mr-IN': {
      prompt: 'डायनॅमिक प्रोग्रामिंग (DP) प्रभावी होण्यासाठी समस्येमध्ये कोणते दोन गुणधर्म असणे आवश्यक आहे?',
      simple_hint: 'Fibonacci ही DP समस्या का आहे आणि Merge Sort का नाही?',
      explanation_simple: 'मोठे उत्तर लहान सर्वोत्तम उत्तरांपासून बनते (optimal substructure) आणि तेच लहान उप-प्रश्न वारंवार येतात (overlapping subproblems) तेव्हा DP वापरून वेळ वाचवता येतो.',
      options: {
        'Optimal substructure and overlapping subproblems': 'ऑप्टिमल सबस्ट्रक्चर आणि ओव्हरलॅपिंग सबप्रॉब्लेम्स',
        'Greedy choice and randomized input': 'ग्रीडी चॉइस आणि रँडम इनपुट',
        'Disjoint subproblems and constant space': 'वेगळे सबप्रॉब्लेम्स आणि कॉन्स्टंट स्पेस',
        'Sorted input and logarithmic branching': 'सॉर्टेड इनपुट आणि लॉगरिदमिक ब्रांचिंग',
      },
      misconceptions: {
        'Confusing Dynamic Programming with Greedy algorithms.': 'DP आणि Greedy अल्गोरिदमची गल्लत केली.',
        'Thinking disjoint subproblems need DP (disjoint ones use plain Divide & Conquer like Merge Sort).': 'वेगळ्या उप-समस्यांसाठी DP नाही तर Divide & Conquer वापरतात.',
        'Confusing DP prerequisites with Binary Search.': 'DP च्या अटी Binary Search सोबत गल्लत केल्या.',
      },
    },
    'ta-IN': {
      prompt: 'Dynamic Programming (DP) பயனுள்ளதாக இருக்க ஒரு சிக்கலில் கட்டாயம் இருக்க வேண்டிய இரண்டு பண்புகள் யாவை?',
      simple_hint: 'Merge Sort அல்லாமல் Fibonacci ஏன் ஒரு DP சிக்கலாக உள்ளது?',
      explanation_simple: 'பெரிய விடை சிறிய சிறந்த விடைகளிலிருந்து உருவாகும் (optimal substructure), மேலும் அதே சிறிய கேள்விகள் மீண்டும் மீண்டும் வரும் (overlapping subproblems) போது DP நேரத்தைச் சேமிக்கும்.',
      options: {
        'Optimal substructure and overlapping subproblems': 'Optimal substructure மற்றும் overlapping subproblems',
        'Greedy choice and randomized input': 'Greedy தேர்வு மற்றும் சீரற்ற உள்ளீடு',
        'Disjoint subproblems and constant space': 'தனித்தனி துணைச் சிக்கல்கள் மற்றும் மாறா இடம்',
        'Sorted input and logarithmic branching': 'வரிசைப்படுத்தப்பட்ட உள்ளீடு மற்றும் log கிளைகள்',
      },
      misconceptions: {
        'Confusing Dynamic Programming with Greedy algorithms.': 'DP-ஐ Greedy வழிமுறையுடன் குழப்பிக்கொண்டீர்கள்.',
        'Thinking disjoint subproblems need DP (disjoint ones use plain Divide & Conquer like Merge Sort).': 'தனித்தனி துணைச் சிக்கல்களுக்கு DP அல்ல, Divide & Conquer போதும்.',
        'Confusing DP prerequisites with Binary Search.': 'DP விதிகளை Binary Search உடன் குழப்பிக்கொண்டீர்கள்.',
      },
    },
  },
  'alg-dp-2': {
    'hi-IN': {
      prompt: '$N$ वस्तुओं और क्षमता $W$ वाली 0/1 नैपसैक (Knapsack) समस्या में 1D DP ऐरे से न्यूनतम स्पेस कॉम्प्लेक्सिटी क्या है?',
      simple_hint: 'क्षमता W पर पीछे की ओर (backwards) लूप चलाने से एक ही वस्तु दोबारा क्यों नहीं जुड़ती?',
      explanation_simple: 'अगली पंक्ति निकालने के लिए आपको केवल पिछली पंक्ति चाहिए। क्षमता W पर दाएं से बाएं (पीछे) चलने से एक ही वस्तु एक राउंड में दो बार उपयोग नहीं होती, इसलिए स्पेस केवल O(W) लगता है।',
      options: {
        '$O(N)$ iterating items backwards': '$O(N)$ वस्तुओं पर पीछे से लूप',
        '$O(W)$ iterating capacity backwards': '$O(W)$ क्षमता पर पीछे की ओर लूप',
        '$O(N \\cdot W)$': '$O(N \\cdot W)$',
        '$O(1)$': '$O(1)$',
      },
      misconceptions: {
        'Keeping the full 2D table when only the previous row is needed.': 'जब सिर्फ पिछली पंक्ति चाहिए तब भी पूरी 2D टेबल रखना।',
        'Indexing by item count instead of knapsack capacity W.': 'क्षमता W की जगह वस्तुओं की गिनती से इंडेक्स करना।',
        'Assuming DP state can be dropped without depending on capacity.': 'यह मान लेना कि क्षमता W के बिना भी DP स्टेट बन सकता है।',
      },
    },
    'mr-IN': {
      prompt: '$N$ वस्तू आणि क्षमता $W$ असलेल्या 0/1 नॅपसॅक समस्येत 1D DP अ‍ॅरे वापरून किमान स्पेस कॉम्प्लेक्सिटी किती असते?',
      simple_hint: 'क्षमता W वर उलट्या दिशेने (backwards) लूप फिरवल्याने एकच वस्तू पुन्हा का वापरली जात नाही?',
      explanation_simple: 'पुढील ओळ काढण्यासाठी फक्त आधीची ओळ लागते. क्षमता W वर उजवीकडून डावीकडे गेल्याने एक वस्तू दोनदा वापरली जात नाही आणि जागा फक्त O(W) लागते.',
      options: {
        '$O(N)$ iterating items backwards': '$O(N)$ वस्तूंवर उलटा लूप',
        '$O(W)$ iterating capacity backwards': '$O(W)$ क्षमतेवर उलटा लूप',
        '$O(N \\cdot W)$': '$O(N \\cdot W)$',
        '$O(1)$': '$O(1)$',
      },
      misconceptions: {
        'Keeping the full 2D table when only the previous row is needed.': 'फक्त आधीची ओळ पुरेशी असताना पूर्ण 2D टेबल ठेवणे.',
        'Indexing by item count instead of knapsack capacity W.': 'क्षमतेऐवजी वस्तूंच्या संख्येवरून इंडेक्स करणे.',
        'Assuming DP state can be dropped without depending on capacity.': 'क्षमतेशिवाय DP स्टेट काढता येते असे मानणे.',
      },
    },
    'ta-IN': {
      prompt: '$N$ பொருட்கள் மற்றும் கொள்ளளவு $W$ கொண்ட 0/1 Knapsack சிக்கலில், 1D DP அரே மூலம் குறைந்தபட்ச இடச் சிக்கல் (space complexity) என்ன?',
      simple_hint: 'கொள்ளளவு W-ஐப் பின்னோக்கி (backwards) இயக்குவது ஒரு பொருளை மீண்டும் பயன்படுத்துவதை எப்படித் தடுக்கிறது?',
      explanation_simple: 'அடுத்த வரிசையைக் கணக்கிட முந்தைய வரிசை மட்டுமே போதும். W-ஐப் பின்னோக்கிச் செல்லும்போது ஒரே பொருள் இருமுறை வராது; எனவே O(W) இடம் போதும்.',
      options: {
        '$O(N)$ iterating items backwards': '$O(N)$ பொருட்களைப் பின்னோக்கி இயக்குவது',
        '$O(W)$ iterating capacity backwards': '$O(W)$ கொள்ளளவைப் பின்னோக்கி இயக்குவது',
        '$O(N \\cdot W)$': '$O(N \\cdot W)$',
        '$O(1)$': '$O(1)$',
      },
      misconceptions: {
        'Keeping the full 2D table when only the previous row is needed.': 'முந்தைய வரிசை போதும் போது முழு 2D அட்டவணையை வைத்திருத்தல்.',
        'Indexing by item count instead of knapsack capacity W.': 'கொள்ளளவு W-க்குப் பதிலாக பொருட்களின் எண்ணிக்கையைப் பயன்படுத்துதல்.',
        'Assuming DP state can be dropped without depending on capacity.': 'கொள்ளளவு இல்லாமலே DP நிலை அமையும் என நினைத்தல்.',
      },
    },
  },
  'alg-bsearch-1': {
    'hi-IN': {
      prompt: 'मेमोइज़ेशन (memoization) और टैबुलेशन (tabulation) के बीच मुख्य अंतर क्या है?',
      simple_hint: 'इनमें से कौन-सा फॉर-लूप (for-loop) से बेस केस से टेबल भरता है?',
      explanation_simple: 'मेमोइज़ेशन बड़े सवाल से शुरू होकर रिकर्शन से छोटे उत्तर कैश करता है (टॉप-डाउन)। टैबुलेशन छोटे से बड़े की ओर लूप चलाकर टेबल भरता है (बॉटम-अप)।',
      options: {
        'Memoization is top-down recursion with caching; tabulation is bottom-up iteration': 'मेमोइज़ेशन कैशिंग के साथ टॉप-डाउन रिकर्शन है; टैबुलेशन बॉटम-अप लूप है',
        'Memoization only works on graphs': 'मेमोइज़ेशन केवल ग्राफ पर काम करता है',
        'Memoization uses a queue; tabulation uses a stack': 'मेमोइज़ेशन क्यू का उपयोग करता है; टैबुलेशन स्टैक का',
        'Tabulation is always slower than naive recursion': 'टैबुलेशन हमेशा सामान्य रिकर्शन से धीमा होता है',
      },
      misconceptions: {
        'Confusing DP styles with BFS/DFS data structures.': 'DP तरीकों को BFS/DFS डेटा स्ट्रक्चर से मिला दिया।',
        'Thinking bottom-up tables recompute overlapping work.': 'यह सोचना कि बॉटम-अप टेबल बार-बार वही काम दोहराती है।',
        'Restricting memoization only to graph problems.': 'मेमोइज़ेशन को केवल ग्राफ सवालों तक सीमित समझना।',
      },
    },
    'mr-IN': {
      prompt: 'मेमोआयझेशन (memoization) आणि टॅब्युलेशन (tabulation) यांमधील मुख्य फरक कोणता?',
      simple_hint: 'बेस केसपासून फॉर-लूप वापरून टेबल कोण भरते?',
      explanation_simple: 'मेमोआयझेशन मोठ्या प्रश्नापासून रिकर्शनने उत्तरे सेव्ह करते (टॉप-डाउन). टॅब्युलेशन लहानापासून मोठ्याकडे लूपने टेबल भरते (बॉटम-अप).',
      options: {
        'Memoization is top-down recursion with caching; tabulation is bottom-up iteration': 'मेमोआयझेशन म्हणजे कॅशिंगसह टॉप-डाउन रिकर्शन; टॅब्युलेशन म्हणजे बॉटम-अप लूप',
        'Memoization only works on graphs': 'मेमोआयझेशन फक्त ग्राफवर चालते',
        'Memoization uses a queue; tabulation uses a stack': 'मेमोआयझेशन क्यू वापरते; टॅब्युलेशन स्टॅक वापरते',
        'Tabulation is always slower than naive recursion': 'टॅब्युलेशन नेहमी साध्या रिकर्शनपेक्षा हळू असते',
      },
      misconceptions: {
        'Confusing DP styles with BFS/DFS data structures.': 'DP पद्धती आणि BFS/DFS डेटा स्ट्रक्चर्स एकत्र केले.',
        'Thinking bottom-up tables recompute overlapping work.': 'बॉटम-अप टेबल पुन्हा तीच कामे करते असे मानणे.',
        'Restricting memoization only to graph problems.': 'मेमोआयझेशन फक्त ग्राफपुरते मर्यादित मानणे.',
      },
    },
    'ta-IN': {
      prompt: 'Memoization மற்றும் Tabulation ஆகியவற்றுக்கு இடையேயான முக்கிய வேறுபாடு என்ன?',
      simple_hint: 'இவற்றில் எது for-loop மூலம் அட்டவணையை நிரப்புகிறது?',
      explanation_simple: 'Memoization பெரிய கேள்வியிலிருந்து தொடங்கி recursion மூலம் சேமிக்கும் (top-down). Tabulation சிறியதிலிருந்து பெரியதாக loop மூலம் அட்டவணையை நிரப்பும் (bottom-up).',
      options: {
        'Memoization is top-down recursion with caching; tabulation is bottom-up iteration': 'Memoization என்பது cache உடன் top-down recursion; tabulation என்பது bottom-up loop',
        'Memoization only works on graphs': 'Memoization வரைபடங்களில் மட்டுமே வேலை செய்யும்',
        'Memoization uses a queue; tabulation uses a stack': 'Memoization queue-வையும் tabulation stack-ஐயும் பயன்படுத்துகிறது',
        'Tabulation is always slower than naive recursion': 'Tabulation எப்போதும் சாதாரண recursion-ஐ விட மெதுவானது',
      },
      misconceptions: {
        'Confusing DP styles with BFS/DFS data structures.': 'DP முறைகளை BFS/DFS தரவு கட்டமைப்புகளுடன் குழப்பிக்கொண்டீர்கள்.',
        'Thinking bottom-up tables recompute overlapping work.': 'Bottom-up அட்டவணை மீண்டும் கணக்கிடும் என நினைத்தல்.',
        'Restricting memoization only to graph problems.': 'Memoization வரைபடங்களுக்கு மட்டுமே என நினைத்தல்.',
      },
    },
  },
  'alg-dijkstra-4': {
    'hi-IN': {
      prompt: 'डाइकस्ट्रा एल्गोरिदम में वेट $w$ वाले एज $(u, v)$ को "रिलैक्स" (relax) करने का क्या मतलब है?',
      simple_hint: 'रिलैक्सेशन हमेशा किसी दूरी को कम ही करता है।',
      explanation_simple: 'रिलैक्स करने का मतलब है दोस्त के घर का छोटा रास्ता मिलना: अगर $u$ से होकर जाने पर $dist[u] + w$, पुराने $dist[v]$ से कम है, तो हम $dist[v]$ को अपडेट कर देते हैं।',
      options: {
        'Doubling the weight to discourage it': 'रास्ता टालने के लिए वेट दोगुना करना',
        'If $dist[u] + w < dist[v]$, update $dist[v]$': 'अगर $dist[u] + w < dist[v]$, तो $dist[v]$ को अपडेट करें',
        'Marking $v$ as visited immediately': '$v$ को तुरंत visited मार्क करना',
        'Deleting the edge if it is too long': 'एज बहुत लंबा होने पर उसे डिलीट करना',
      },
      misconceptions: {
        'Thinking relaxation modifies the graph instead of the distance table.': 'यह सोचना कि रिलैक्सेशन दूरी की टेबल की जगह ग्राफ को बदलता है।',
        'Confusing relaxation with penalty/weighting schemes.': 'रिलैक्सेशन को पेनल्टी स्कीम समझ लेना।',
        'Mixing up relaxation with settling a node.': 'रिलैक्सेशन को नोड लॉक करने से मिला देना।',
      },
    },
    'mr-IN': {
      prompt: 'डायकस्ट्रा अल्गोरिदममध्ये वजन $w$ असलेली एज $(u, v)$ "रिलॅक्स" करणे म्हणजे काय?',
      simple_hint: 'रिलॅक्सेशनमुळे अंतर नेहमी कमीच होते.',
      explanation_simple: 'रिलॅक्स करणे म्हणजे जवळचा रस्ता शोधणे: जर $u$ मार्गे अंतर $dist[u] + w < dist[v]$ असेल, तर $dist[v]$ अपडेट केले जाते.',
      options: {
        'Doubling the weight to discourage it': 'वजन दुप्पट करणे',
        'If $dist[u] + w < dist[v]$, update $dist[v]$': 'जर $dist[u] + w < dist[v]$ असेल तर $dist[v]$ अपडेट करणे',
        'Marking $v$ as visited immediately': '$v$ ला लगेच visited करणे',
        'Deleting the edge if it is too long': 'लांब एज काढून टाकणे',
      },
      misconceptions: {
        'Thinking relaxation modifies the graph instead of the distance table.': 'रिलॅक्सेशन अंतर सारणीऐवजी ग्राफ बदलतो असे समजणे.',
        'Confusing relaxation with penalty/weighting schemes.': 'रिलॅक्सेशनला दंड समजणे.',
        'Mixing up relaxation with settling a node.': 'रिलॅक्सेशन आणि नोड निश्चित करणे यात गल्लत.',
      },
    },
    'ta-IN': {
      prompt: 'டைக்ஸ்ட்ரா வழிமுறையில் எடை $w$ கொண்ட எட்ஜ் $(u, v)$-ஐ "relax" செய்வது என்றால் என்ன?',
      simple_hint: 'Relaxation எப்போதும் தூரத்தைக் குறைக்கவே செய்யும்.',
      explanation_simple: 'Relaxation என்பது குறுகிய பாதையைக் கண்டறிவது: $dist[u] + w < dist[v]$ எனில் $dist[v]$-ஐப் புதுப்பிப்போம்.',
      options: {
        'Doubling the weight to discourage it': 'எடையை இரட்டிப்பாக்குதல்',
        'If $dist[u] + w < dist[v]$, update $dist[v]$': '$dist[u] + w < dist[v]$ எனில் $dist[v]$-ஐப் புதுப்பித்தல்',
        'Marking $v$ as visited immediately': '$v$-ஐ உடனே visited எனக் குறித்தல்',
        'Deleting the edge if it is too long': 'நீளமான எட்ஜை நீக்குதல்',
      },
      misconceptions: {
        'Thinking relaxation modifies the graph instead of the distance table.': 'தூர அட்டவணைக்குப் பதிலாக வரைபடத்தை மாற்றுவதாக நினைத்தல்.',
        'Confusing relaxation with penalty/weighting schemes.': 'Relaxation-ஐ அபராத முறையுடன் குழப்புதல்.',
        'Mixing up relaxation with settling a node.': 'Relaxation-ஐ நோட் லாக் செய்வதோடு குழப்புதல்.',
      },
    },
  },
  'alg-graph-1': {
    'hi-IN': {
      prompt: 'इटरेटिव डेप्थ-फर्स्ट सर्च (DFS) यह तय करने के लिए किस डेटा स्ट्रक्चर का उपयोग करता है कि अगला नोड कौन-सा देखना है?',
      simple_hint: 'DFS पहले गहराई में जाता है: सबसे हाल ही में मिला नोड पहले देखा जाता है।',
      explanation_simple: 'DFS एक गुफा घूमने जैसा है: आप एक सुरंग के अंत तक जाते हैं और वापस लौटने के लिए स्टैक (LIFO) का उपयोग करते हैं।',
      options: {
        'A stack (LIFO)': 'एक स्टैक (LIFO)',
        'A hash map only': 'केवल एक हैश मैप',
        'A queue (FIFO)': 'एक क्यू (FIFO)',
        'A min-heap': 'एक मिन-हीप',
      },
      misconceptions: {
        'Mixing up DFS with BFS, which uses a queue.': 'DFS को BFS से मिला दिया, जो क्यू का उपयोग करता है।',
        'Thinking every graph search needs a priority queue like Dijkstra.': 'यह सोचना कि हर ग्राफ सर्च में प्रायोरिटी क्यू चाहिए।',
        'Confusing the visited-set with the frontier structure.': 'visited सेट को अगले नोड्स रखने वाले स्टैक से मिला दिया।',
      },
    },
    'mr-IN': {
      prompt: 'इटरेटिव्ह डेप्थ-फर्स्ट सर्च (DFS) पुढे कोणता नोड पाहायचा हे ठरवण्यासाठी कोणते डेटा स्ट्रक्चर वापरतो?',
      simple_hint: 'DFS आधी खोलवर जातो: सर्वात शेवटी सापडलेला नोड आधी तपासला जातो.',
      explanation_simple: 'DFS म्हणजे गुहेत खोलवर जाण्यासारखे आहे; शेवटच्या वळणावर परत येण्यासाठी स्टॅक (LIFO) वापरला जातो.',
      options: {
        'A stack (LIFO)': 'स्टॅक (LIFO)',
        'A hash map only': 'फक्त हॅश मॅप',
        'A queue (FIFO)': 'क्यू (FIFO)',
        'A min-heap': 'मिन-हीप',
      },
      misconceptions: {
        'Mixing up DFS with BFS, which uses a queue.': 'DFS आणि क्यू वापरणाऱ्या BFS ची गल्लत केली.',
        'Thinking every graph search needs a priority queue like Dijkstra.': 'प्रत्येक सर्चला प्रायोरिटी क्यू लागतो असे वाटणे.',
        'Confusing the visited-set with the frontier structure.': 'visited सेट आणि फ्रंटियर स्ट्रक्चर एकत्र केले.',
      },
    },
    'ta-IN': {
      prompt: 'Iterative Depth-First Search (DFS) அடுத்து எந்த நோடைப் பார்க்க வேண்டும் என்பதைத் தீர்மானிக்க எந்தத் தரவு அமைப்பைப் பயன்படுத்துகிறது?',
      simple_hint: 'DFS ஆழமாகச் செல்லும்: கடைசியாகக் கண்டறிந்த நோட் முதலில் ஆராயப்படும்.',
      explanation_simple: 'DFS என்பது குகைக்குள் செல்வது போல; கடைசியாகப் பார்த்த பாதைக்குத் திரும்ப Stack (LIFO) உதவுகிறது.',
      options: {
        'A stack (LIFO)': 'ஒரு Stack (LIFO)',
        'A hash map only': 'Hash map மட்டும்',
        'A queue (FIFO)': 'ஒரு Queue (FIFO)',
        'A min-heap': 'ஒரு Min-heap',
      },
      misconceptions: {
        'Mixing up DFS with BFS, which uses a queue.': 'DFS-ஐ queue பயன்படுத்தும் BFS உடன் குழப்பிக்கொண்டீர்கள்.',
        'Thinking every graph search needs a priority queue like Dijkstra.': 'எல்லாத் தேடலுக்கும் priority queue தேவை என நினைத்தல்.',
        'Confusing the visited-set with the frontier structure.': 'Visited தொகுப்பை frontier அமைப்புடன் குழப்புதல்.',
      },
    },
  },
  'alg-graph-2': {
    'hi-IN': {
      prompt: 'एडजेसेंसी लिस्ट (adjacency list) के साथ $V$ वर्टेक्स और $E$ एज वाले ग्राफ पर पूरे BFS की टाइम कॉम्प्लेक्सिटी क्या है?',
      simple_hint: 'गिनें कि हर वर्टेक्स और हर एज को कितनी बार देखा जाता है।',
      explanation_simple: 'BFS हर वर्टेक्स को एक बार देखता है और हर एज से एक बार गुजरता है। यह डाकिये के हर घर और हर गली को एक बार घूमने जैसा है, यानी $O(V + E)$।',
      options: {
        '$O(V + E)$': '$O(V + E)$',
        '$O(E \\log V)$': '$O(E \\log V)$',
        '$O(V \\log V)$': '$O(V \\log V)$',
        '$O(V^2)$': '$O(V^2)$',
      },
      misconceptions: {
        'Using the adjacency-matrix cost instead of the adjacency-list cost.': 'एडजेसेंसी लिस्ट की जगह मैट्रिक्स की कॉम्प्लेक्सिटी चुन ली।',
        'Adding a sorting/heap log factor that plain BFS does not have.': 'सादे BFS में लॉग फैक्टर जोड़ दिया जो उसमें नहीं होता।',
        'Confusing BFS with heap-based Dijkstra.': 'BFS को हीप-आधारित डाइकस्ट्रा से मिला दिया।',
      },
    },
    'mr-IN': {
      prompt: 'अ‍ॅडजेसन्सी लिस्टसह $V$ व्हर्टेक्स आणि $E$ एजेस असलेल्या ग्राफवर पूर्ण BFS ची टाइम कॉम्प्लेक्सिटी किती आहे?',
      simple_hint: 'प्रत्येक व्हर्टेक्स आणि प्रत्येक एज किती वेळा तपासले जातात ते मोजा.',
      explanation_simple: 'BFS प्रत्येक व्हर्टेक्स एकदा पाहतो आणि प्रत्येक एजवरून एकदा जातो, त्यामुळे वेळ $O(V + E)$ लागतो.',
      options: {
        '$O(V + E)$': '$O(V + E)$',
        '$O(E \\log V)$': '$O(E \\log V)$',
        '$O(V \\log V)$': '$O(V \\log V)$',
        '$O(V^2)$': '$O(V^2)$',
      },
      misconceptions: {
        'Using the adjacency-matrix cost instead of the adjacency-list cost.': 'अ‍ॅडजेसन्सी मॅट्रिक्सची किंमत वापरली.',
        'Adding a sorting/heap log factor that plain BFS does not have.': 'साध्या BFS मध्ये नसलेला लॉग घटक जोडला.',
        'Confusing BFS with heap-based Dijkstra.': 'BFS आणि डायकस्ट्रा एकत्र केले.',
      },
    },
    'ta-IN': {
      prompt: 'Adjacency list உடன் $V$ முனைகளும் $E$ விளிம்புகளும் கொண்ட வரைபடத்தில் முழு BFS-இன் நேர சிக்கல் என்ன?',
      simple_hint: 'ஒவ்வொரு முனையும் விளிம்பும் எத்தனை முறை பார்க்கப்படுகின்றன எனக் கணக்கிடுங்கள்.',
      explanation_simple: 'BFS ஒவ்வொரு முனையையும் ஒரு முறையும் ஒவ்வொரு விளிம்பையும் ஒரு முறையும் பார்க்கும்; எனவே நேர சிக்கல் $O(V + E)$.',
      options: {
        '$O(V + E)$': '$O(V + E)$',
        '$O(E \\log V)$': '$O(E \\log V)$',
        '$O(V \\log V)$': '$O(V \\log V)$',
        '$O(V^2)$': '$O(V^2)$',
      },
      misconceptions: {
        'Using the adjacency-matrix cost instead of the adjacency-list cost.': 'Adjacency matrix நேரத்தைத் தேர்ந்தெடுத்தீர்கள்.',
        'Adding a sorting/heap log factor that plain BFS does not have.': 'சாதாரண BFS-இல் இல்லாத log காரணியைச் சேர்த்தீர்கள்.',
        'Confusing BFS with heap-based Dijkstra.': 'BFS-ஐ டைக்ஸ்ட்ராவுடன் குழப்பிக்கொண்டீர்கள்.',
      },
    },
  },
  'alg-graph-3': {
    'hi-IN': {
      prompt: 'डायरेक्टेड ग्राफ पर DFS के दौरान, वर्तमान रिकर्शन स्टैक ("grey") में मौजूद किसी नोड तक एज मिलना क्या दर्शाता है?',
      simple_hint: 'Grey = वर्तमान रास्ते पर। अपने ही रास्ते पर वापस आना मतलब आप गोल घूम गए।',
      explanation_simple: 'Grey नोड का मतलब है कि आप अभी उसी के अंदर चल रहे हैं। अगर आप वापस उसी पर पहुंच जाएं, तो ग्राफ में एक डायरेक्टेड साइकल (लूप) मौजूद है।',
      options: {
        'BFS would find a shorter path': 'BFS छोटा रास्ता खोज लेगा',
        'The graph has a directed cycle': 'ग्राफ में एक डायरेक्टेड साइकल (चक्र) है',
        'The graph is a tree': 'ग्राफ एक ट्री है',
        'The graph is disconnected': 'ग्राफ जुड़ा हुआ नहीं (disconnected) है',
      },
      misconceptions: {
        'Confusing reachability (connected components) with cycles.': 'कनेक्टिविटी और साइकल को आपस में मिला दिया।',
        'Thinking any DFS back-edge means a tree structure.': 'बैक-एज मिलने का मतलब ट्री नहीं, बल्कि साइकल होता है।',
        'Mixing cycle detection with shortest-path questions.': 'साइकल पहचान को सबसे छोटे रास्ते से मिला दिया।',
      },
    },
    'mr-IN': {
      prompt: 'डायरेक्टेड ग्राफवर DFS करताना, सध्याच्या रिकर्शन स्टॅकवर ("grey") असलेल्या नोडकडे जाणारी एज सापडल्यास याचा अर्थ काय?',
      simple_hint: 'Grey = सध्याच्या मार्गावर. स्वतःच्याच मार्गावर परत येणे म्हणजे चक्र तयार झाले.',
      explanation_simple: 'आपण एका नोडमध्ये असतानाच पुन्हा त्याच नोडवर पोहोचलो तर याचा अर्थ ग्राफमध्ये डायरेक्टेड साइकल (लूप) आहे.',
      options: {
        'BFS would find a shorter path': 'BFS जवळचा मार्ग शोधेल',
        'The graph has a directed cycle': 'ग्राफमध्ये डायरेक्टेड साइकल आहे',
        'The graph is a tree': 'ग्राफ हा ट्री आहे',
        'The graph is disconnected': 'ग्राफ डिस्कनेक्टेड आहे',
      },
      misconceptions: {
        'Confusing reachability (connected components) with cycles.': 'कनेक्टिव्हिटी आणि साइकलची गल्लत.',
        'Thinking any DFS back-edge means a tree structure.': 'बॅक-एज म्हणजे ट्री नसून साइकल असते.',
        'Mixing cycle detection with shortest-path questions.': 'साइकल तपासणीला शॉर्टेस्ट पाथशी गल्लत केली.',
      },
    },
    'ta-IN': {
      prompt: 'திசையுள்ள வரைபடத்தில் DFS செய்யும்போது, தற்போதைய recursion stack ("grey")-ல் உள்ள நோடிற்கு எட்ஜ் கிடைத்தால் அதன் பொருள் என்ன?',
      simple_hint: 'Grey = தற்போதைய பாதையில் உள்ளது. உங்கள் பாதைக்கே திரும்பி வந்தால் சுழல் உள்ளது.',
      explanation_simple: 'நாம் இன்னும் வெளியே வராத ஒரு நோடை மீண்டும் தொட்டால், வரைபடத்தில் ஒரு directed cycle (சுழற்சி) உள்ளது என்று அர்த்தம்.',
      options: {
        'BFS would find a shorter path': 'BFS குறுகிய பாதையைக் கண்டறியும்',
        'The graph has a directed cycle': 'வரைபடத்தில் directed cycle (சுழல்) உள்ளது',
        'The graph is a tree': 'வரைபடம் ஒரு tree ஆகும்',
        'The graph is disconnected': 'வரைபடம் துண்டிக்கப்பட்டுள்ளது',
      },
      misconceptions: {
        'Confusing reachability (connected components) with cycles.': 'இணைப்புத் தன்மையை சுழற்சியுடன் குழப்பிக்கொண்டீர்கள்.',
        'Thinking any DFS back-edge means a tree structure.': 'Back-edge என்பது tree அல்ல, cycle ஆகும்.',
        'Mixing cycle detection with shortest-path questions.': 'சுழற்சி கண்டறிதலை குறுகிய பாதையுடன் குழப்புதல்.',
      },
    },
  },
  'alg-rec-1': {
    'hi-IN': {
      prompt: 'एक रिकर्सिव फ़ंक्शन खुद को बार-बार कॉल करता रहता है और प्रोग्राम stack overflow से क्रैश हो जाता है। सबसे संभावित गलती क्या है?',
      simple_hint: 'पूछें: यह फ़ंक्शन खुद को कॉल करना कब रोकता है?',
      explanation_simple: 'रिकर्शन प्लेटों के ढेर जैसा है—हर कॉल एक प्लेट जोड़ती है। बेस केस रुकने का नियम है; इसके बिना ढेर गिर जाता है।',
      options: {
        'The base case is missing or never reached': 'बेस केस गायब है या वहां तक कभी पहुंच ही नहीं रहा',
        'Recursion is not allowed in Python': 'Python में रिकर्शन की अनुमति नहीं है',
        'It uses too many local variables': 'इसमें बहुत सारे लोकल वेरिएबल हैं',
        'The function returns an integer': 'फ़ंक्शन एक पूर्णांक (integer) लौटाता है',
      },
      misconceptions: {
        'Thinking the return type causes recursion depth problems.': 'रिटर्न टाइप को रिकर्शन क्रैश की वजह समझना।',
        'Blaming local variables instead of unbounded call depth.': 'असीमित कॉल की जगह लोकल वेरिएबल्स को दोष देना।',
        'Believing recursion is unsupported rather than depth-limited.': 'यह मानना कि रिकर्शन समर्थित ही नहीं है।',
      },
    },
    'mr-IN': {
      prompt: 'एक रिकर्सिव्ह फंक्शन स्वतःला सतत कॉल करत राहते आणि प्रोग्राम stack overflow मुळे क्रॅश होतो. सर्वात संभाव्य चूक कोणती?',
      simple_hint: 'फंक्शन स्वतःला कॉल करणे कधी थांबवते ते पहा.',
      explanation_simple: 'रिकर्शन म्हणजे एकावर एक ठेवलेल्या ताटांसारखे आहे. बेस केस थांबण्याचा नियम असतो; तो नसेल तर स्टॅक ओव्हरफ्लो होतो.',
      options: {
        'The base case is missing or never reached': 'बेस केस गहाळ आहे किंवा तिथपर्यंत पोहोचत नाही',
        'Recursion is not allowed in Python': 'Python मध्ये रिकर्शनला परवानगी नाही',
        'It uses too many local variables': 'त्यात खूप लोकल व्हेरिएबल्स आहेत',
        'The function returns an integer': 'फंक्शन इंटीजर परत करते',
      },
      misconceptions: {
        'Thinking the return type causes recursion depth problems.': 'रिटर्न टाइपमुळे क्रॅश होतो असे समजणे.',
        'Blaming local variables instead of unbounded call depth.': 'लोकल व्हेरिएबल्सना दोष देणे.',
        'Believing recursion is unsupported rather than depth-limited.': 'रिकर्शनला परवानगीच नाही असे समजणे.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு recursive function தன்னைத்தானே அழைத்துக்கொண்டே இருந்து stack overflow மூலம் crash ஆகிறது. இதற்கு மிக முக்கியமான பிழை என்ன?',
      simple_hint: 'அந்த function எப்போது தன்னை அழைப்பதை நிறுத்துகிறது என்று கேளுங்கள்.',
      explanation_simple: 'Recursion என்பது தட்டுகளை அடுக்குவது போன்றது. Base case என்பது நிறுத்தும் விதி; அது இல்லாவிட்டால் stack நிரம்பி வழியும்.',
      options: {
        'The base case is missing or never reached': 'Base case இல்லை அல்லது அதை அடையவே இல்லை',
        'Recursion is not allowed in Python': 'Python-இல் recursion அனுமதிக்கப்படாது',
        'It uses too many local variables': 'அதிகமான local variables உள்ளன',
        'The function returns an integer': 'Function ஒரு integer-ஐத் திருப்புகிறது',
      },
      misconceptions: {
        'Thinking the return type causes recursion depth problems.': 'Return type தான் காரணம் என நினைத்தல்.',
        'Blaming local variables instead of unbounded call depth.': 'Local variables மீது பழி போடுதல்.',
        'Believing recursion is unsupported rather than depth-limited.': 'Recursion அனுமதிக்கப்படாது என நினைத்தல்.',
      },
    },
  },
  'alg-rec-2': {
    'hi-IN': {
      prompt: 'बिना मेमोइज़ेशन के सामान्य रिकर्सिव `fib(n) = fib(n-1) + fib(n-2)` की टाइम कॉम्प्लेक्सिटी क्या है?',
      simple_hint: 'fib(5) का कॉल ट्री बनाकर दोहराए गए नोड्स गिनें।',
      explanation_simple: 'हर कॉल दो नई कॉल में बंटती है, जिससे एक ही मान बार-बार निकाला जाता है और समय एक्सपोनेंशियल $O(2^n)$ हो जाता है।',
      options: {
        '$O(2^n)$ (exponential)': '$O(2^n)$ (एक्सपोनेंशियल)',
        '$O(1)$': '$O(1)$',
        '$O(n \\log n)$': '$O(n \\log n)$',
        '$O(n)$': '$O(n)$',
      },
      misconceptions: {
        'Assuming each value is computed once (that is only true with memoization).': 'यह मान लेना कि हर मान एक बार निकलता है (यह सिर्फ मेमोइज़ेशन से होता है)।',
        'Guessing a divide-and-conquer cost like merge sort.': 'मर्ज सॉर्ट जैसी डिवाइड-एंड-कॉन्कर कॉम्प्लेक्सिटी चुन लेना।',
        'Thinking a short formula means constant time.': 'छोटा कोड देखकर कॉन्स्टेंट टाइम मान लेना।',
      },
    },
    'mr-IN': {
      prompt: 'मेमोआयझेशनशिवाय साध्या रिकर्सिव्ह `fib(n) = fib(n-1) + fib(n-2)` ची टाइम कॉम्प्लेक्सिटी किती आहे?',
      simple_hint: 'fib(5) चे कॉल ट्री काढून रिपीट होणारे नोड्स मोजा.',
      explanation_simple: 'प्रत्येक कॉल दोन भागांत विभागतो आणि तीच मूल्ये पुन्हा पुन्हा काढली जातात, म्हणून वेळ $O(2^n)$ लागतो.',
      options: {
        '$O(2^n)$ (exponential)': '$O(2^n)$ (एक्सपोनेंशियल)',
        '$O(1)$': '$O(1)$',
        '$O(n \\log n)$': '$O(n \\log n)$',
        '$O(n)$': '$O(n)$',
      },
      misconceptions: {
        'Assuming each value is computed once (that is only true with memoization).': 'प्रत्येक किंमत एकदाच मोजली जाते असे मानणे.',
        'Guessing a divide-and-conquer cost like merge sort.': 'Merge sort सारखी किंमत निवडणे.',
        'Thinking a short formula means constant time.': 'लहान सूत्र म्हणजे कॉन्स्टंट टाइम असे समजणे.',
      },
    },
    'ta-IN': {
      prompt: 'Memoization இல்லாமல் சாதாரண recursive `fib(n) = fib(n-1) + fib(n-2)`-இன் நேர சிக்கல் என்ன?',
      simple_hint: 'fib(5)-க்கான call tree வரைந்து மீண்டும் வரும் கணக்கீடுகளை எண்ணுங்கள்.',
      explanation_simple: 'ஒவ்வொரு அழைப்பும் இரண்டாகப் பிரிவதால் ஒரே மதிப்புகள் மீண்டும் கணக்கிடப்படுகின்றன; எனவே நேரம் $O(2^n)$ ஆகும்.',
      options: {
        '$O(2^n)$ (exponential)': '$O(2^n)$ (அதிவேகம்)',
        '$O(1)$': '$O(1)$',
        '$O(n \\log n)$': '$O(n \\log n)$',
        '$O(n)$': '$O(n)$',
      },
      misconceptions: {
        'Assuming each value is computed once (that is only true with memoization).': 'ஒவ்வொரு மதிப்பும் ஒருமுறை மட்டுமே கணக்கிடப்படும் என நினைத்தல்.',
        'Guessing a divide-and-conquer cost like merge sort.': 'Merge sort போன்ற நேரத்தைத் தேர்ந்தெடுத்தல்.',
        'Thinking a short formula means constant time.': 'சிறிய சூத்திரம் என்பதால் மாறா நேரம் என நினைத்தல்.',
      },
    },
  },
  'alg-rec-3': {
    'hi-IN': {
      prompt: 'बाइनरी सर्च $O(\\log n)$ समय में तत्व खोजता है। इसके लिए ऐरे के बारे में क्या सही होना ज़रूरी है?',
      simple_hint: 'एक तुलना के बाद हम आधा ऐरे क्यों छोड़ पाते हैं?',
      explanation_simple: 'बाइनरी सर्च "ऊपर या नीचे" वाले इशारों से नंबर ढूंढने जैसा है—यह तभी काम करता है जब ऐरे सॉर्टेड (क्रम में) हो।',
      options: {
        'It must contain only positive numbers': 'इसमें केवल धनात्मक संख्याएं होनी चाहिए',
        'Its length must be a power of 2': 'इसकी लंबाई 2 की घात होनी चाहिए',
        'It must have no duplicates': 'इसमें कोई डुप्लिकेट नहीं होना चाहिए',
        'It must be sorted': 'यह सॉर्टेड (क्रमबद्ध) होना चाहिए',
      },
      misconceptions: {
        "Thinking the values' sign matters instead of their order.": 'क्रम की जगह संख्याओं के चिह्न को ज़रूरी समझना।',
        'Believing halving only works on power-of-two lengths.': 'आधा करने का नियम सिर्फ 2 की घात लंबाई पर चलता है ऐसा सोचना।',
        'Confusing a correctness requirement with a uniqueness nice-to-have.': 'सॉर्टेड होने की शर्त को यूनिकनेस से मिला देना।',
      },
    },
    'mr-IN': {
      prompt: 'बायनरी सर्च $O(\\log n)$ वेळेत घटक शोधतो. त्यासाठी अ‍ॅरेबद्दल कोणती गोष्ट खरी असणे आवश्यक आहे?',
      simple_hint: 'एका तुलनानंतर आपण अर्धा अ‍ॅरे का सोडून देऊ शकतो?',
      explanation_simple: 'बायनरी सर्च लहान-मोठ्याच्या संकेतावरून संख्या शोधण्यासारखा आहे; त्यासाठी अ‍ॅरे सॉर्टेड (क्रमाने) असणे आवश्यक आहे.',
      options: {
        'It must contain only positive numbers': 'त्यात फक्त धन संख्या असाव्यात',
        'Its length must be a power of 2': 'त्याची लांबी २ च्या घातात असावी',
        'It must have no duplicates': 'त्यात डुप्लिकेट्स नसावेत',
        'It must be sorted': 'तो सॉर्टेड (क्रमाने) असावा',
      },
      misconceptions: {
        "Thinking the values' sign matters instead of their order.": 'क्रमाऐवजी चिन्ह महत्त्वाचे मानणे.',
        'Believing halving only works on power-of-two lengths.': 'लांबी २ च्या घातात हवी असे मानणे.',
        'Confusing a correctness requirement with a uniqueness nice-to-have.': 'सॉर्टेड असण्याची अट डुप्लिकेटशी गल्लत केली.',
      },
    },
    'ta-IN': {
      prompt: 'Binary search $O(\\log n)$ நேரத்தில் ஒரு உறுப்பைத் தேடுகிறது. இதற்கு அந்த array எவ்வாறு இருக்க வேண்டும்?',
      simple_hint: 'ஒரு ஒப்பீட்டிற்குப் பிறகு பாதி array-ஐ ஏன் விட்டுவிட முடிகிறது?',
      explanation_simple: 'Binary search என்பது "பெரியது/சிறியது" குறிப்புகளைப் பயன்படுத்தித் தேடுவது போல; அதற்கு array வரிசைப்படுத்தப்பட்டிருக்க (sorted) வேண்டும்.',
      options: {
        'It must contain only positive numbers': 'நேர்மறை எண்கள் மட்டுமே இருக்க வேண்டும்',
        'Its length must be a power of 2': 'நீளம் 2-இன் அடுக்காக இருக்க வேண்டும்',
        'It must have no duplicates': 'நகல்கள் (duplicates) இருக்கக் கூடாது',
        'It must be sorted': 'அது வரிசைப்படுத்தப்பட்டிருக்க (sorted) வேண்டும்',
      },
      misconceptions: {
        "Thinking the values' sign matters instead of their order.": 'வரிசையை விட எண்களின் குறி முக்கியம் என நினைத்தல்.',
        'Believing halving only works on power-of-two lengths.': '2-இன் அடுக்காக இருந்தால் மட்டுமே பாதியாக்க முடியும் என நினைத்தல்.',
        'Confusing a correctness requirement with a uniqueness nice-to-have.': 'வரிசைப்படுத்தலை நகல்கள் இல்லாததுடன் குழப்புதல்.',
      },
    },
  },
  'alg-dp-3': {
    'hi-IN': {
      prompt: 'डायनामिक प्रोग्रामिंग किसी रिकर्सिव समाधान को मुख्य रूप से तब तेज़ बनाती है जब समस्या में हों:',
      simple_hint: 'मेमोइज़ेशन क्या स्टोर करता है और वह कब दोबारा काम आता है?',
      explanation_simple: 'DP नोटबुक में उत्तर लिखने जैसा है ताकि एक ही होमवर्क सवाल दोबारा न हल करना पड़े—यह ओवरलैपिंग सबप्रॉब्लम्स होने पर ही समय बचाता है।',
      options: {
        'Random inputs': 'रैंडम इनपुट',
        'Overlapping subproblems and optimal substructure': 'ओवरलैपिंग सबप्रॉब्लम्स और ऑप्टिमल सबस्ट्रक्चर',
        'No recursion at all': 'बिल्कुल कोई रिकर्शन नहीं',
        'Only one subproblem': 'केवल एक सबप्रॉब्लम',
      },
      misconceptions: {
        'Thinking DP helps even without repeated work.': 'दोहराव के बिना भी DP मदद करेगा ऐसा सोचना।',
        'Confusing DP with randomized algorithms.': 'DP को रैंडम एल्गोरिदम समझ लेना।',
        'Believing DP and recursion are unrelated.': 'DP और रिकर्शन का कोई संबंध नहीं मानना।',
      },
    },
    'mr-IN': {
      prompt: 'डायनॅमिक प्रोग्रामिंग रिकर्सिव्ह सोल्यूशनला प्रामुख्याने तेव्हा वेगवान बनवते जेव्हा समस्येत:',
      simple_hint: 'मेमोआयझेशन काय साठवते आणि ते पुन्हा कधी वापरले जाते?',
      explanation_simple: 'DP म्हणजे एकाच प्रश्नाचे उत्तर वहीत लिहून ठेवण्यासारखे आहे जेणेकरून तेच काम पुन्हा करावे लागू नये.',
      options: {
        'Random inputs': 'रँडम इनपुट',
        'Overlapping subproblems and optimal substructure': 'ओव्हरलॅपिंग सबप्रॉब्लेम्स आणि ऑप्टिमल सबस्ट्रक्चर',
        'No recursion at all': 'अजिबात रिकर्शन नाही',
        'Only one subproblem': 'फक्त एकच सबप्रॉब्लेम',
      },
      misconceptions: {
        'Thinking DP helps even without repeated work.': 'पुनरावृत्तीशिवायही DP मदत करते असे वाटणे.',
        'Confusing DP with randomized algorithms.': 'DP ला रँडम अल्गोरिदम समजणे.',
        'Believing DP and recursion are unrelated.': 'DP आणि रिकर्शन वेगळे आहेत असे मानणे.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு சிக்கலில் எவை இருக்கும்போது Dynamic Programming ஒரு recursive தீர்வை விரைவுபடுத்துகிறது?',
      simple_hint: 'Memoization எதைச் சேமிக்கிறது, எப்போது மீண்டும் பயன்படுகிறது?',
      explanation_simple: 'DP என்பது ஒரே கேள்வியை மீண்டும் செய்யாமல் இருக்க விடையை நோட்டில் எழுதி வைப்பது போன்றது; மீண்டும் வரும் துணைச் சிக்கல்கள் இருக்கும்போது இது உதவும்.',
      options: {
        'Random inputs': 'சீரற்ற உள்ளீடுகள்',
        'Overlapping subproblems and optimal substructure': 'Overlapping subproblems மற்றும் optimal substructure',
        'No recursion at all': 'Recursion இல்லாதபோது',
        'Only one subproblem': 'ஒரே ஒரு துணைச் சிக்கல்',
      },
      misconceptions: {
        'Thinking DP helps even without repeated work.': 'மீண்டும் வரும் வேலை இல்லாமலும் DP உதவும் என நினைத்தல்.',
        'Confusing DP with randomized algorithms.': 'DP-ஐ random வழிமுறைகளுடன் குழப்புதல்.',
        'Believing DP and recursion are unrelated.': 'DP மற்றும் recursion தொடர்பற்றவை என நினைத்தல்.',
      },
    },
  },
  'alg-dp-4': {
    'hi-IN': {
      prompt: 'सिक्के {1, 3, 4} हैं और लक्ष्य 6 है। ग्रीडी तरीका (पहले सबसे बड़ा सिक्का) 3 सिक्के (4+1+1) लेता है। DP क्या ढूंढेगा?',
      simple_hint: '1, 3, 4 सिक्कों से best[0..6] की टेबल बनाएं।',
      explanation_simple: 'ग्रीडी सबसे बड़ा सिक्का लेकर फंस जाता है। DP हर राशि के लिए सभी विकल्प जांचता है और 2 सिक्के (3+3) खोज लेता है।',
      options: {
        '6 coins': '6 सिक्के',
        '2 coins (3+3)': '2 सिक्के (3+3)',
        '1 coin': '1 सिक्का',
        '3 coins — greedy is always optimal': '3 सिक्के — ग्रीडी हमेशा सबसे अच्छा है',
      },
      misconceptions: {
        'Believing greedy coin change is always optimal for every coin set.': 'हर सिक्कों के सेट पर ग्रीडी हमेशा सही होता है ऐसा मानना।',
        'Ignoring that no single coin equals 6.': 'यह भूल जाना कि 6 का कोई एक सिक्का नहीं है।',
        'Counting only 1-coins.': 'सिर्फ 1 के सिक्कों को गिनना।',
      },
    },
    'mr-IN': {
      prompt: 'नाणी {1, 3, 4} आहेत आणि लक्ष्य 6 आहे. ग्रीडी पद्धत 3 नाणी (4+1+1) वापरते. DP काय शोधेल?',
      simple_hint: '1, 3, 4 नाणी वापरून best[0..6] टेबल बनवा.',
      explanation_simple: 'ग्रीडी सर्वात मोठे नाणे घेऊन अडकते. DP प्रत्येक रकमेसाठी सर्व पर्याय तपासते आणि 2 नाणी (3+3) शोधते.',
      options: {
        '6 coins': '6 नाणी',
        '2 coins (3+3)': '2 नाणी (3+3)',
        '1 coin': '1 नाणे',
        '3 coins — greedy is always optimal': '3 नाणी — ग्रीडी नेहमीच सर्वोत्तम असते',
      },
      misconceptions: {
        'Believing greedy coin change is always optimal for every coin set.': 'प्रत्येक नाण्यांच्या संचासाठी ग्रीडी सर्वोत्तम असते असे मानणे.',
        'Ignoring that no single coin equals 6.': '6 किमतीचे एकही नाणे नाही याकडे दुर्लक्ष.',
        'Counting only 1-coins.': 'फक्त 1 ची नाणी मोजणे.',
      },
    },
    'ta-IN': {
      prompt: 'நாணயங்கள் {1, 3, 4} மற்றும் இலக்கு 6. Greedy முறை 3 நாணயங்களை (4+1+1) பயன்படுத்துகிறது. DP என்ன கண்டுபிடிக்கும்?',
      simple_hint: '1, 3, 4 நாணயங்களைப் பயன்படுத்தி best[0..6] அட்டவணையை உருவாக்குங்கள்.',
      explanation_simple: 'Greedy பெரிய நாணயத்தை எடுத்து மாட்டிக்கொள்ளும். DP எல்லா வழிகளையும் சோதித்து 2 நாணயங்களை (3+3) கண்டறியும்.',
      options: {
        '6 coins': '6 நாணயங்கள்',
        '2 coins (3+3)': '2 நாணயங்கள் (3+3)',
        '1 coin': '1 நாணயம்',
        '3 coins — greedy is always optimal': '3 நாணயங்கள் — greedy எப்போதும் சிறந்தது',
      },
      misconceptions: {
        'Believing greedy coin change is always optimal for every coin set.': 'எல்லா நாணயங்களுக்கும் greedy எப்போதும் சிறந்தது என நினைத்தல்.',
        'Ignoring that no single coin equals 6.': '6 மதிப்புள்ள ஒரு நாணயம் இல்லை என்பதைக் கவனிக்காமல் விடுதல்.',
        'Counting only 1-coins.': '1-நாணயங்களை மட்டும் எண்ணுதல்.',
      },
    },
  },
  // ── CIRCUITS ──
  'cir-kvl-1': {
    'hi-IN': {
      prompt: 'किरचॉफ का वोल्टेज नियम (KVL) और करंट नियम (KCL) किन संरक्षण नियमों (conservation laws) का सीधा परिणाम हैं?',
      simple_hint: 'वोल्टेज प्रति यूनिट चार्ज ऊर्जा है; करंट प्रति सेकंड चार्ज है।',
      explanation_simple: 'पानी के पाइप की तरह सोचें: KCL कहता है जंक्शन में जितना करंट आएगा उतना ही बाहर जाएगा (चार्ज संरक्षण)। KVL कहता है बंद लूप में घूमने पर कुल वोल्टेज बदलाव शून्य होता है (ऊर्जा संरक्षण)।',
      options: {
        'KVL: Energy, KCL: Electric Charge': 'KVL: ऊर्जा (Energy), KCL: विद्युत आवेश (Electric Charge)',
        'KVL: Momentum, KCL: Energy': 'KVL: संवेग, KCL: ऊर्जा',
        'KVL: Power, KCL: Resistance': 'KVL: शक्ति, KCL: प्रतिरोध',
        'KVL: Electric Charge, KCL: Energy': 'KVL: विद्युत आवेश, KCL: ऊर्जा',
      },
      misconceptions: {
        'Swapping the conservation laws between KVL (energy) and KCL (charge).': 'KVL (ऊर्जा) और KCL (आवेश) के नियमों को आपस में उल्टा कर दिया।',
        'Confusing electrical laws with mechanical momentum.': 'इलेक्ट्रिकल नियमों को यांत्रिक संवेग से मिला दिया।',
        'Confusing resistance/power with fundamental conserved quantities.': 'प्रतिरोध या शक्ति को मूलभूत संरक्षित राशि समझ लेना।',
      },
    },
    'mr-IN': {
      prompt: 'किरचॉफचा व्होल्टेज नियम (KVL) आणि करंट नियम (KCL) हे कोणत्या संवर्धन नियमांवर आधारित आहेत?',
      simple_hint: 'व्होल्टेज म्हणजे प्रति एकक प्रभाराची ऊर्जा; करंट म्हणजे प्रति सेकंद प्रभार.',
      explanation_simple: 'पाण्याच्या पाइपसारखा विचार करा: KCL म्हणजे जंक्शनवर येणारा व जाणारा करंट समान (प्रभार संवर्धन). KVL म्हणजे बंद लूपमध्ये एकूण व्होल्टेज बदल शून्य (ऊर्जा संवर्धन).',
      options: {
        'KVL: Energy, KCL: Electric Charge': 'KVL: ऊर्जा, KCL: विद्युत प्रभार',
        'KVL: Momentum, KCL: Energy': 'KVL: संवेग, KCL: ऊर्जा',
        'KVL: Power, KCL: Resistance': 'KVL: शक्ती, KCL: रोध',
        'KVL: Electric Charge, KCL: Energy': 'KVL: विद्युत प्रभार, KCL: ऊर्जा',
      },
      misconceptions: {
        'Swapping the conservation laws between KVL (energy) and KCL (charge).': 'KVL (ऊर्जा) आणि KCL (प्रभार) यांची अदलाबदल केली.',
        'Confusing electrical laws with mechanical momentum.': 'यांत्रिक संवेगाशी गल्लत केली.',
        'Confusing resistance/power with fundamental conserved quantities.': 'रोध किंवा शक्तीला संवर्धित राशी मानले.',
      },
    },
    'ta-IN': {
      prompt: 'கிர்க்காஃப்பின் மின்னழுத்த விதி (KVL) மற்றும் மின்னோட்ட விதி (KCL) எந்த அழிவின்மை விதிகளின் விளைவுகளாகும்?',
      simple_hint: 'மின்னழுத்தம் என்பது ஓரலகு மின்னூட்டத்திற்கான ஆற்றல்; மின்னோட்டம் என்பது வினாடிக்கான மின்னூட்டம்.',
      explanation_simple: 'தண்ணீர் குழாய் போல நினைத்துப் பாருங்கள்: KCL என்பது மின்னூட்ட அழிவின்மை; KVL என்பது மூடிய சுற்றில் ஆற்றல் அழிவின்மை விதி.',
      options: {
        'KVL: Energy, KCL: Electric Charge': 'KVL: ஆற்றல், KCL: மின்னூட்டம்',
        'KVL: Momentum, KCL: Energy': 'KVL: உந்தம், KCL: ஆற்றல்',
        'KVL: Power, KCL: Resistance': 'KVL: திறன், KCL: மின்தடை',
        'KVL: Electric Charge, KCL: Energy': 'KVL: மின்னூட்டம், KCL: ஆற்றல்',
      },
      misconceptions: {
        'Swapping the conservation laws between KVL (energy) and KCL (charge).': 'KVL (ஆற்றல்) மற்றும் KCL (மின்னூட்டம்) விதிகளை மாற்றிவிட்டீர்கள்.',
        'Confusing electrical laws with mechanical momentum.': 'இயந்திர உந்தத்துடன் குழப்பிக்கொண்டீர்கள்.',
        'Confusing resistance/power with fundamental conserved quantities.': 'மின்தடை/திறனை அழிவின்மை அளவுகளாக நினைத்தல்.',
      },
    },
  },
  'cir-kvl-2': {
    'hi-IN': {
      prompt: 'एक बंद लूप में $12\\text{ V}$ बैटरी और दो सीरीज रेसिस्टर $R_1 = 2\\,\\Omega$ और $R_2 = 4\\,\\Omega$ हैं। $R_2$ पर वोल्टेज ड्रॉप कितना होगा?',
      simple_hint: 'वोल्टेज डिवाइडर नियम लगाएं: V2 = V × R2 / (R1 + R2)।',
      explanation_simple: 'कुल रेसिस्टेंस 2 + 4 = 6 ओम है, तो करंट 12 / 6 = 2 एम्पियर हुआ। R2 पर वोल्टेज 2 × 4 = 8 V होगा।',
      options: { '$12\\text{ V}$': '$12\\text{ V}$', '$4\\text{ V}$': '$4\\text{ V}$', '$8\\text{ V}$': '$8\\text{ V}$', '$6\\text{ V}$': '$6\\text{ V}$' },
      misconceptions: {
        'Giving the drop across R1 (4 V) instead of R2 (8 V).': 'R2 (8 V) की जगह R1 (4 V) का वोल्टेज दे दिया।',
        'Assuming voltage splits equally regardless of resistance.': 'रेसिस्टेंस देखे बिना वोल्टेज को बराबर बांट देना।',
        'Forgetting series resistors share the supply voltage (parallel gets full 12 V).': 'यह भूल जाना कि सीरीज में वोल्टेज बंटता है।',
      },
    },
    'mr-IN': {
      prompt: 'एका बंद लूपमध्ये $12\\text{ V}$ बॅटरी आणि दोन सिरीज रेझिस्टर्स $R_1 = 2\\,\\Omega$ आणि $R_2 = 4\\,\\Omega$ आहेत. $R_2$ वरील व्होल्टेज ड्रॉप किती?',
      simple_hint: 'व्होल्टेज डिव्हायडर नियम वापरा: V2 = V × R2 / (R1 + R2).',
      explanation_simple: 'एकूण रोध 2 + 4 = 6 ओहम, म्हणून करंट 12 / 6 = 2 अँपिअर. R2 वरील व्होल्टेज 2 × 4 = 8 V.',
      options: { '$12\\text{ V}$': '$12\\text{ V}$', '$4\\text{ V}$': '$4\\text{ V}$', '$8\\text{ V}$': '$8\\text{ V}$', '$6\\text{ V}$': '$6\\text{ V}$' },
      misconceptions: {
        'Giving the drop across R1 (4 V) instead of R2 (8 V).': 'R2 ऐवजी R1 चा व्होल्टेज ड्रॉप दिला.',
        'Assuming voltage splits equally regardless of resistance.': 'रोध न पाहता व्होल्टेज समान विभागले.',
        'Forgetting series resistors share the supply voltage (parallel gets full 12 V).': 'सिरीजमध्ये व्होल्टेज विभागले जाते हे विसरलात.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு மூடிய சுற்றில் $12\\text{ V}$ மின்கலமும், தொடரில் $R_1 = 2\\,\\Omega$, $R_2 = 4\\,\\Omega$ மின்தடையங்களும் உள்ளன. $R_2$-இல் உள்ள மின்னழுத்த வீழ்ச்சி என்ன?',
      simple_hint: 'Voltage divider விதியைப் பயன்படுத்துங்கள்: V2 = V × R2 / (R1 + R2).',
      explanation_simple: 'மொத்த மின்தடை 2 + 4 = 6 ஓம்; மின்னோட்டம் 12 / 6 = 2 A. எனவே R2-இல் மின்னழுத்தம் 2 × 4 = 8 V.',
      options: { '$12\\text{ V}$': '$12\\text{ V}$', '$4\\text{ V}$': '$4\\text{ V}$', '$8\\text{ V}$': '$8\\text{ V}$', '$6\\text{ V}$': '$6\\text{ V}$' },
      misconceptions: {
        'Giving the drop across R1 (4 V) instead of R2 (8 V).': 'R2-க்குப் பதிலாக R1 (4 V) மதிப்பைக் கொடுத்தீர்கள்.',
        'Assuming voltage splits equally regardless of resistance.': 'மின்தடையைப் பார்க்காமல் மின்னழுத்தம் சமமாகப் பிரியும் என நினைத்தல்.',
        'Forgetting series resistors share the supply voltage (parallel gets full 12 V).': 'தொடர் சுற்றில் மின்னழுத்தம் பிரியும் என்பதை மறந்துவிட்டீர்கள்.',
      },
    },
  },
  'cir-kvl-3': {
    'hi-IN': {
      prompt: 'एक सर्किट नोड पर $3\\text{ A}$ और $2\\text{ A}$ करंट अंदर आ रहे हैं, जबकि $4\\text{ A}$ एक ब्रांच से बाहर जा रहा है। बची हुई ब्रांच में करंट कितना होगा?',
      simple_hint: 'अंदर आने वाला कुल करंट = बाहर जाने वाला कुल करंट।',
      explanation_simple: 'अंदर आने वाला कुल करंट = 3 + 2 = 5 A। चूंकि 4 A पहले से बाहर जा रहा है, तो आखिरी तार से 1 A बाहर जाएगा।',
      options: {
        '$5\\text{ A}$ leaving': '$5\\text{ A}$ बाहर जाता हुआ',
        '$9\\text{ A}$ leaving': '$9\\text{ A}$ बाहर जाता हुआ',
        '$1\\text{ A}$ leaving': '$1\\text{ A}$ बाहर जाता हुआ',
        '$1\\text{ A}$ entering': '$1\\text{ A}$ अंदर आता हुआ',
      },
      misconceptions: {
        'Reversing the sign/direction of the missing branch current.': 'बची हुई ब्रांच की दिशा उल्टी कर दी।',
        'Adding entering currents while ignoring the 4 A already leaving.': 'बाहर जा रहे 4 A को घटाना भूल गए।',
        'Adding all numbers together instead of balancing entering vs leaving.': 'अंदर और बाहर का संतुलन बनाने की जगह सभी संख्याएं जोड़ दीं।',
      },
    },
    'mr-IN': {
      prompt: 'एका सर्किट नोडवर $3\\text{ A}$ आणि $2\\text{ A}$ करंट आत येत आहेत, तर एका शाखेतून $4\\text{ A}$ बाहेर जात आहे. उरलेल्या शाखेतील करंट किती?',
      simple_hint: 'आत येणारा एकूण करंट = बाहेर जाणारा एकूण करंट.',
      explanation_simple: 'आत येणारा करंट = 3 + 2 = 5 A. त्यातील 4 A बाहेर गेला, म्हणजे उरलेल्या तारेतून 1 A बाहेर जाईल.',
      options: {
        '$5\\text{ A}$ leaving': '$5\\text{ A}$ बाहेर जाणारा',
        '$9\\text{ A}$ leaving': '$9\\text{ A}$ बाहेर जाणारा',
        '$1\\text{ A}$ leaving': '$1\\text{ A}$ बाहेर जाणारा',
        '$1\\text{ A}$ entering': '$1\\text{ A}$ आत येणारा',
      },
      misconceptions: {
        'Reversing the sign/direction of the missing branch current.': 'उरलेल्या शाखेची दिशा उलट केली.',
        'Adding entering currents while ignoring the 4 A already leaving.': 'बाहेर जाणाऱ्या 4 A कडे दुर्लक्ष केले.',
        'Adding all numbers together instead of balancing entering vs leaving.': 'समतोल न साधता सर्व संख्यांची बेरीज केली.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு சுற்று முனையில் $3\\text{ A}$ மற்றும் $2\\text{ A}$ உள்ளே வருகின்றன; ஒரு கிளை வழியாக $4\\text{ A}$ வெளியேறுகிறது. மீதமுள்ள கிளையில் மின்னோட்டம் என்ன?',
      simple_hint: 'உள்ளே வரும் மொத்த மின்னோட்டம் = வெளியேறும் மொத்த மின்னோட்டம்.',
      explanation_simple: 'உள்ளே வருவது 3 + 2 = 5 A. ஏற்கனவே 4 A வெளியேறுவதால், கடைசி கிளையில் 1 A வெளியேறும்.',
      options: {
        '$5\\text{ A}$ leaving': '$5\\text{ A}$ வெளியேறும்',
        '$9\\text{ A}$ leaving': '$9\\text{ A}$ வெளியேறும்',
        '$1\\text{ A}$ leaving': '$1\\text{ A}$ வெளியேறும்',
        '$1\\text{ A}$ entering': '$1\\text{ A}$ உள்ளே வரும்',
      },
      misconceptions: {
        'Reversing the sign/direction of the missing branch current.': 'மின்னோட்டத்தின் திசையை மாற்றிவிட்டீர்கள்.',
        'Adding entering currents while ignoring the 4 A already leaving.': 'வெளியேறும் 4 A-ஐக் கழிக்க மறந்துவிட்டீர்கள்.',
        'Adding all numbers together instead of balancing entering vs leaving.': 'உள்ளே வருவதையும் வெளியேறுவதையும் சமன் செய்யாமல் கூட்டினீர்கள்.',
      },
    },
  },
  'cir-kvl-4': {
    'hi-IN': {
      prompt: 'एक नोड पर एक तार से $3\\,A$ करंट अंदर आता है और दूसरे से $1\\,A$ बाहर जाता है। तीसरे तार से कितना करंट बाहर निकलेगा?',
      simple_hint: 'KCL: कुल अंदर = कुल बाहर।',
      explanation_simple: 'नोड चौराहे जैसा है: 3 A अंदर आया और 1 A एक तरफ निकल गया, तो तीसरे तार से 2 A बाहर जाएगा।',
      options: { '$4\\,A$': '$4\\,A$', '$0\\,A$': '$0\\,A$', '$3\\,A$': '$3\\,A$', '$2\\,A$': '$2\\,A$' },
      misconceptions: {
        'Adding all currents instead of balancing in vs out.': 'अंदर-बाहर संतुलन की जगह सबको जोड़ दिया।',
        'Ignoring the 1 A that already left.': 'बाहर गए 1 A को नजरअंदाज कर दिया।',
        'Thinking currents cancel to zero on one wire.': 'यह सोचना कि करंट शून्य हो जाएगा।',
      },
    },
    'mr-IN': {
      prompt: 'एका नोडवर एका तारेतून $3\\,A$ आत येतो आणि दुसऱ्यातून $1\\,A$ बाहेर जातो. तिसऱ्या तारेतून किती करंट बाहेर पडेल?',
      simple_hint: 'KCL: एकूण आत = एकूण बाहेर.',
      explanation_simple: '3 A आत आला आणि 1 A बाहेर गेला, म्हणजे तिसऱ्या तारेतून 2 A बाहेर जाईल.',
      options: { '$4\\,A$': '$4\\,A$', '$0\\,A$': '$0\\,A$', '$3\\,A$': '$3\\,A$', '$2\\,A$': '$2\\,A$' },
      misconceptions: {
        'Adding all currents instead of balancing in vs out.': 'सर्व करंटची बेरीज केली.',
        'Ignoring the 1 A that already left.': 'बाहेर गेलेल्या 1 A कडे दुर्लक्ष केले.',
        'Thinking currents cancel to zero on one wire.': 'करंट शून्य होतो असे समजणे.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு முனையில் ஒரு கம்பி வழியாக $3\\,A$ உள்ளே வருகிறது, மற்றொன்றில் $1\\,A$ வெளியேறுகிறது. மூன்றாவது கம்பியில் எவ்வளவு மின்னோட்டம் வெளியேறும்?',
      simple_hint: 'KCL: மொத்த உள்வரவு = மொத்த வெளியேற்றம்.',
      explanation_simple: '3 A உள்ளே வந்து 1 A வெளியேறியதால், மூன்றாவது கம்பி வழியாக 2 A வெளியேறும்.',
      options: { '$4\\,A$': '$4\\,A$', '$0\\,A$': '$0\\,A$', '$3\\,A$': '$3\\,A$', '$2\\,A$': '$2\\,A$' },
      misconceptions: {
        'Adding all currents instead of balancing in vs out.': 'எல்லா மின்னோட்டங்களையும் கூட்டினீர்கள்.',
        'Ignoring the 1 A that already left.': 'வெளியேறிய 1 A-ஐக் கழிக்க மறந்தீர்கள்.',
        'Thinking currents cancel to zero on one wire.': 'மின்னோட்டம் சுழியாகும் என நினைத்தல்.',
      },
    },
  },
  'cir-rc-1': {
    'hi-IN': {
      prompt: 'ठीक एक टाइम कॉन्स्टेंट ($t = \\tau = RC$) के बाद, $0\\text{ V}$ से चार्ज हो रहा कैपेसिटर $V_{\\text{supply}}$ के लगभग कितने प्रतिशत तक पहुंच जाता है?',
      simple_hint: 'V(t) = V_s (1 - e^{-t/RC}) में t = RC रखें।',
      explanation_simple: 'चार्जिंग $1 - e^{-1} = 63.2\%$ के नियम से होती है। यानी एक टाइम कॉन्स्टेंट में बाल्टी लगभग दो-तिहाई भर जाती है।',
      options: { '$50\\%$': '$50\\%$', '$36.8\\%$': '$36.8\\%$', '$99.3\\%$': '$99.3\\%$', '$63.2\\%$': '$63.2\\%$' },
      misconceptions: {
        'Giving the remaining gap / discharging fraction (e^-1 = 36.8%) instead of the charged voltage.': 'चार्ज हुए हिस्से की जगह बचे हुए हिस्से (36.8%) को चुन लिया।',
        'Assuming linear charging instead of exponential.': 'चार्जिंग को रैखिक (linear) मान लेना।',
        'Confusing 1 time constant (63.2%) with 5 time constants (99.3%).': '1 टाइम कॉन्स्टेंट को 5 टाइम कॉन्स्टेंट (99.3%) से मिला दिया।',
      },
    },
    'mr-IN': {
      prompt: 'नेमक्या एका टाइम कॉन्स्टंटनंतर ($t = \\tau = RC$), $0\\text{ V}$ पासून चार्ज होणारा कॅपॅसिटर $V_{\\text{supply}}$ च्या किती टक्के चार्ज होतो?',
      simple_hint: 'V(t) = V_s (1 - e^{-t/RC}) मध्ये t = RC ठेवा.',
      explanation_simple: 'चार्जिंग $1 - e^{-1} = 63.2\%$ नुसार होते; म्हणजे एका टाइम कॉन्स्टंटमध्ये जवळपास दोन-तृतीयांश भरतो.',
      options: { '$50\\%$': '$50\\%$', '$36.8\\%$': '$36.8\\%$', '$99.3\\%$': '$99.3\\%$', '$63.2\\%$': '$63.2\\%$' },
      misconceptions: {
        'Giving the remaining gap / discharging fraction (e^-1 = 36.8%) instead of the charged voltage.': 'चार्जऐवजी उरलेला भाग (36.8%) निवडला.',
        'Assuming linear charging instead of exponential.': 'चार्जिंग रेषीय मानले.',
        'Confusing 1 time constant (63.2%) with 5 time constants (99.3%).': '1τ आणि 5τ मध्ये गल्लत केली.',
      },
    },
    'ta-IN': {
      prompt: 'சரியாக ஒரு நேர மாறிலிக்குப் ($t = \\tau = RC$) பிறகு, $0\\text{ V}$-லிருந்து சார்ஜ் ஆகும் மின்தேக்கி $V_{\\text{supply}}$-இல் எத்தனை சதவீதம் அடையும்?',
      simple_hint: 'V(t) = V_s (1 - e^{-t/RC})-இல் t = RC எனப் பிரதியிடவும்.',
      explanation_simple: 'சார்ஜிங் $1 - e^{-1} = 63.2\%$ என்ற விதியைப் பின்பற்றுகிறது; ஒரு நேர மாறிலியில் சுமார் 63.2% நிரம்பும்.',
      options: { '$50\\%$': '$50\\%$', '$36.8\\%$': '$36.8\\%$', '$99.3\\%$': '$99.3\\%$', '$63.2\\%$': '$63.2\\%$' },
      misconceptions: {
        'Giving the remaining gap / discharging fraction (e^-1 = 36.8%) instead of the charged voltage.': 'சார்ஜ் அளவுக்குப் பதிலாக மீதமுள்ள 36.8%-ஐத் தேர்ந்தெடுத்தீர்கள்.',
        'Assuming linear charging instead of exponential.': 'நேரியல் சார்ஜிங் என நினைத்தல்.',
        'Confusing 1 time constant (63.2%) with 5 time constants (99.3%).': '1τ-ஐ 5τ உடன் குழப்பிக்கொண்டீர்கள்.',
      },
    },
  },
  'cir-rc-2': {
    'hi-IN': {
      prompt: 'फर्स्ट-ऑर्डर RC लो-पास फ़िल्टर की $-3\\text{ dB}$ कटऑफ फ़्रीक्वेंसी $f_c$ क्या होती है?',
      simple_hint: 'कोणीय आवृत्ति ω_c = 1/RC होती है, और ω = 2πf।',
      explanation_simple: 'कटऑफ पर कैपेसिटिव रिएक्टेंस प्रतिरोध के बराबर ($X_c = R$) होता है, जिससे $f_c = \\frac{1}{2\\pi RC}$ हर्ट्ज़ मिलता है।',
      options: { '$RC$': '$RC$', '$\\frac{1}{2\\pi RC}$': '$\\frac{1}{2\\pi RC}$', '$\\frac{1}{RC}$': '$\\frac{1}{RC}$', '$2\\pi RC$': '$2\\pi RC$' },
      misconceptions: {
        'Giving time constant τ = RC (in seconds) instead of frequency (in Hz).': 'फ़्रीक्वेंसी की जगह टाइम कॉन्स्टेंट RC बता दिया।',
        'Giving angular frequency ω_c = 1/RC (rad/s) instead of ordinary frequency f_c (Hz).': 'सामान्य फ़्रीक्वेंसी की जगह कोणीय आवृत्ति 1/RC चुन ली।',
        'Inverting the cutoff frequency formula.': 'फ़्रीक्वेंसी का सूत्र उल्टा कर दिया।',
      },
    },
    'mr-IN': {
      prompt: 'फर्स्ट-ऑर्डर RC लो-पास फिल्टरची $-3\\text{ dB}$ कटऑफ फ्रिक्वेन्सी $f_c$ किती असते?',
      simple_hint: 'कोनीय फ्रिक्वेन्सी ω_c = 1/RC असते, आणि ω = 2πf.',
      explanation_simple: 'कटऑफला $X_c = R$ असते, म्हणून $f_c = \\frac{1}{2\\pi RC}$ हर्ट्झ येते.',
      options: { '$RC$': '$RC$', '$\\frac{1}{2\\pi RC}$': '$\\frac{1}{2\\pi RC}$', '$\\frac{1}{RC}$': '$\\frac{1}{RC}$', '$2\\pi RC$': '$2\\pi RC$' },
      misconceptions: {
        'Giving time constant τ = RC (in seconds) instead of frequency (in Hz).': 'फ्रिक्वेन्सीऐवजी टाइम कॉन्स्टंट RC निवडला.',
        'Giving angular frequency ω_c = 1/RC (rad/s) instead of ordinary frequency f_c (Hz).': 'साध्या फ्रिक्वेन्सीऐवजी कोनीय फ्रिक्वेन्सी निवडली.',
        'Inverting the cutoff frequency formula.': 'सूत्र उलटे केले.',
      },
    },
    'ta-IN': {
      prompt: 'முதல்-நிலை RC low-pass வடிப்பானின் $-3\\text{ dB}$ வெட்டு அதிர்வெண் (cutoff frequency) $f_c$ என்ன?',
      simple_hint: 'கோண அதிர்வெண் ω_c = 1/RC, மேலும் ω = 2πf என்பதை நினைவில் கொள்ளுங்கள்.',
      explanation_simple: 'வெட்டு அதிர்வெண்ணில் $X_c = R$ ஆகும்; எனவே $f_c = \\frac{1}{2\\pi RC}$ ஹெர்ட்ஸ் கிடைக்கும்.',
      options: { '$RC$': '$RC$', '$\\frac{1}{2\\pi RC}$': '$\\frac{1}{2\\pi RC}$', '$\\frac{1}{RC}$': '$\\frac{1}{RC}$', '$2\\pi RC$': '$2\\pi RC$' },
      misconceptions: {
        'Giving time constant τ = RC (in seconds) instead of frequency (in Hz).': 'அதிர்வெண்ணுக்குப் பதிலாக நேர மாறிலியைக் கொடுத்தீர்கள்.',
        'Giving angular frequency ω_c = 1/RC (rad/s) instead of ordinary frequency f_c (Hz).': 'சாதாரண அதிர்வெண்ணுக்குப் பதிலாக கோண அதிர்வெண்ணைத் தேர்ந்தெடுத்தீர்கள்.',
        'Inverting the cutoff frequency formula.': 'சூத்திரத்தைத் தலைகீழாக மாற்றினீர்கள்.',
      },
    },
  },
  'cir-rc-3': {
    'hi-IN': {
      prompt: 'DC सर्किट में बहुत लंबे समय के बाद (स्टेडी स्टेट में), एक आदर्श कैपेसिटर कैसा व्यवहार करता है?',
      simple_hint: 'DC में आवृत्ति f = 0 होती है। तब X_c = 1/(2πfC) क्या होगा?',
      explanation_simple: 'जब बाल्टी पूरी भर जाए तो उसमें और पानी नहीं जाता—इसी तरह स्टेडी DC में कैपेसिटर करंट रोक देता है और ओपन सर्किट बन जाता है।',
      options: {
        'Short circuit (zero resistance)': 'शॉर्ट सर्किट (शून्य प्रतिरोध)',
        'Open circuit (zero current)': 'ओपन सर्किट (शून्य करंट)',
        'An inductor': 'एक इंडक्टर',
        'A constant current source': 'एक कॉन्स्टेंट करंट सोर्स',
      },
      misconceptions: {
        'Confusing a capacitor with an inductor (an inductor becomes a short circuit at DC steady state).': 'कैपेसिटर को इंडक्टर से मिला दिया (DC में इंडक्टर शॉर्ट सर्किट होता है)।',
        'Thinking a full capacitor keeps pushing current in steady DC.': 'भरा हुआ कैपेसिटर DC में करंट भेजता रहता है ऐसा सोचना।',
        'Mixing up reactive component behaviors.': 'रिएक्टिव पुर्जों के व्यवहार में भ्रम।',
      },
    },
    'mr-IN': {
      prompt: 'DC सर्किटमध्ये खूप वेळानंतर (steady state मध्ये) एक आदर्श कॅपॅसिटर कसा वागतो?',
      simple_hint: 'DC मध्ये फ्रिक्वेन्सी f = 0 असते.',
      explanation_simple: 'पूर्ण भरल्यानंतर कॅपॅसिटर DC करंट पूर्ण थांबवतो—म्हणजे तो ओपन सर्किटसारखा काम करतो.',
      options: {
        'Short circuit (zero resistance)': 'शॉर्ट सर्किट (शून्य रोध)',
        'Open circuit (zero current)': 'ओपन सर्किट (शून्य करंट)',
        'An inductor': 'इंडक्टर',
        'A constant current source': 'कॉन्स्टंट करंट सोर्स',
      },
      misconceptions: {
        'Confusing a capacitor with an inductor (an inductor becomes a short circuit at DC steady state).': 'कॅपॅसिटर आणि इंडक्टरमध्ये गल्लत केली.',
        'Thinking a full capacitor keeps pushing current in steady DC.': 'पूर्ण भरलेला कॅपॅसिटर करंट देत राहतो असे समजणे.',
        'Mixing up reactive component behaviors.': 'घटकांच्या वर्तनात गल्लत.',
      },
    },
    'ta-IN': {
      prompt: 'DC சுற்றில் நீண்ட நேரத்திற்குப் பிறகு (steady state), ஒரு சிறந்த மின்தேக்கி (capacitor) எவ்வாறு செயல்படும்?',
      simple_hint: 'DC-இல் அதிர்வெண் f = 0 ஆகும்.',
      explanation_simple: 'முழுமையாக சார்ஜ் ஆன பிறகு மின்தேக்கி DC மின்னோட்டத்தைத் தடுத்து Open circuit போலச் செயல்படும்.',
      options: {
        'Short circuit (zero resistance)': 'Short circuit (சுழி மின்தடை)',
        'Open circuit (zero current)': 'Open circuit (சுழி மின்னோட்டம்)',
        'An inductor': 'ஒரு மின்தூண்டி (inductor)',
        'A constant current source': 'மாறா மின்னோட்ட மூலம்',
      },
      misconceptions: {
        'Confusing a capacitor with an inductor (an inductor becomes a short circuit at DC steady state).': 'மின்தேக்கியை மின்தூண்டியுடன் குழப்பிக்கொண்டீர்கள்.',
        'Thinking a full capacitor keeps pushing current in steady DC.': 'நிரம்பிய மின்தேக்கி மின்னோட்டத்தைத் தொடர்ந்து அனுப்பும் என நினைத்தல்.',
        'Mixing up reactive component behaviors.': 'உறுப்புகளின் செயல்பாட்டில் குழப்பம்.',
      },
    },
  },
  'cir-rc-4': {
    'hi-IN': {
      prompt: 'लगभग कितने टाइम कॉन्स्टेंट $\\tau$ के बाद चार्ज हो रहा कैपेसिटर पूरी तरह (~99%) चार्ज माना जाता है?',
      simple_hint: '1τ पर 63% याद रखें और हर बार बचा हुआ हिस्सा e⁻¹ से गुणा करें।',
      explanation_simple: '1τ पर यह 63% भरता है और 5τ तक आते-आते 99% से अधिक — यानी लगभग पूरा चार्ज हो जाता है।',
      options: { '$2\\tau$': '$2\\tau$', '$100\\tau$': '$100\\tau$', '$1\\tau$': '$1\\tau$', '$5\\tau$': '$5\\tau$' },
      misconceptions: {
        'Thinking 1τ means fully charged (it is only 63%).': '1τ को ही पूरा चार्ज मान लेना (वह सिर्फ 63% होता है)।',
        'Stopping at 86%.': '86% पर रुक जाना।',
        'Overestimating the time needed.': 'समय का बहुत अधिक अनुमान लगाना।',
      },
    },
    'mr-IN': {
      prompt: 'साधारण किती टाइम कॉन्स्टंट $\\tau$ नंतर चार्ज होणारा कॅपॅसिटर पूर्णपणे (~99%) चार्ज मानला जातो?',
      simple_hint: '1τ ला 63% लक्षात ठेवा.',
      explanation_simple: '1τ नंतर 63% भरतो आणि 5τ नंतर 99% पेक्षा जास्त म्हणजे जवळपास पूर्ण चार्ज होतो.',
      options: { '$2\\tau$': '$2\\tau$', '$100\\tau$': '$100\\tau$', '$1\\tau$': '$1\\tau$', '$5\\tau$': '$5\\tau$' },
      misconceptions: {
        'Thinking 1τ means fully charged (it is only 63%).': '1τ म्हणजे पूर्ण चार्ज असे वाटणे.',
        'Stopping at 86%.': '86% वर थांबणे.',
        'Overestimating the time needed.': 'जास्त वेळ लागेल असे मानणे.',
      },
    },
    'ta-IN': {
      prompt: 'சுமார் எத்தனை நேர மாறிலிகளுக்குப் ($\tau$) பிறகு ஒரு மின்தேக்கி முழுமையாக (~99%) சார்ஜ் ஆனதாகக் கருதப்படுகிறது?',
      simple_hint: '1τ-இல் 63% என்பதை நினைவில் கொள்ளுங்கள்.',
      explanation_simple: '1τ-இல் 63% நிரம்பும்; 5τ-இல் 99%-க்கு மேல் அதாவது முழுமையாக சார்ஜ் ஆகிவிடும்.',
      options: { '$2\\tau$': '$2\\tau$', '$100\\tau$': '$100\\tau$', '$1\\tau$': '$1\\tau$', '$5\\tau$': '$5\\tau$' },
      misconceptions: {
        'Thinking 1τ means fully charged (it is only 63%).': '1τ-லேயே முழுமையாக சார்ஜ் ஆகும் என நினைத்தல்.',
        'Stopping at 86%.': '86%-இல் நிறுத்திவிடுதல்.',
        'Overestimating the time needed.': 'தேவையான நேரத்தை அதிகமாக மதிப்பிடுதல்.',
      },
    },
  },
  'cir-ohm-1': {
    'hi-IN': {
      prompt: 'एक $5\\,\\Omega$ रेसिस्टर से $2\\,A$ करंट बह रहा है। इसके सिरों पर वोल्टेज कितना होगा?',
      simple_hint: 'V = I R का उपयोग करें।',
      explanation_simple: 'ओम के नियम से $V = I \\times R = 2 \\times 5 = 10\\text{ V}$।',
      options: { '$0.4\\,V$': '$0.4\\,V$', '$10\\,V$': '$10\\,V$', '$7\\,V$': '$7\\,V$', '$2.5\\,V$': '$2.5\\,V$' },
      misconceptions: {
        'Dividing R by I instead of multiplying.': 'गुणा करने की जगह R को I से भाग दे दिया।',
        'Adding current and resistance.': 'करंट और रेसिस्टेंस को जोड़ दिया।',
        'Computing I / R instead of I × R.': 'I × R की जगह I / R निकाल दिया।',
      },
    },
    'mr-IN': {
      prompt: 'एका $5\\,\\Omega$ रेझिस्टरमधून $2\\,A$ करंट वाहत आहे. त्यावरील व्होल्टेज किती असेल?',
      simple_hint: 'V = I R वापरा.',
      explanation_simple: 'ओहमच्या नियमानुसार $V = I \\times R = 2 \\times 5 = 10\\text{ V}$.',
      options: { '$0.4\\,V$': '$0.4\\,V$', '$10\\,V$': '$10\\,V$', '$7\\,V$': '$7\\,V$', '$2.5\\,V$': '$2.5\\,V$' },
      misconceptions: {
        'Dividing R by I instead of multiplying.': 'गुणाकाराऐवजी R ला I ने भागले.',
        'Adding current and resistance.': 'करंट आणि रोधाची बेरीज केली.',
        'Computing I / R instead of I × R.': 'I × R ऐवजी I / R काढले.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு $5\\,\\Omega$ மின்தடையில் $2\\,A$ மின்னோட்டம் பாய்கிறது. அதன் குறுக்கே உள்ள மின்னழுத்தம் என்ன?',
      simple_hint: 'V = I R பயன்படுத்தவும்.',
      explanation_simple: 'ஓம் விதிப்படி $V = I \\times R = 2 \\times 5 = 10\\text{ V}$.',
      options: { '$0.4\\,V$': '$0.4\\,V$', '$10\\,V$': '$10\\,V$', '$7\\,V$': '$7\\,V$', '$2.5\\,V$': '$2.5\\,V$' },
      misconceptions: {
        'Dividing R by I instead of multiplying.': 'பெருக்குவதற்குப் பதிலாக வகுத்தீர்கள்.',
        'Adding current and resistance.': 'மின்னோட்டத்தையும் மின்தடையையும் கூட்டினீர்கள்.',
        'Computing I / R instead of I × R.': 'I × R-க்குப் பதிலாக I / R கணக்கிட்டீர்கள்.',
      },
    },
  },
  'cir-ohm-2': {
    'hi-IN': {
      prompt: 'एक $10\\,V$ बैटरी दो सीरीज रेसिस्टर $2\\,\\Omega$ और $3\\,\\Omega$ को चलाती है। सर्किट में कितना करंट बहेगा?',
      simple_hint: 'सीरीज में रेसिस्टर सीधे जुड़ जाते हैं।',
      explanation_simple: 'सीरीज में कुल रेसिस्टेंस 2 + 3 = 5 Ω है, तो करंट $I = 10 / 5 = 2\\text{ A}$ होगा।',
      options: { '$3.33\\,A$': '$3.33\\,A$', '$2\\,A$': '$2\\,A$', '$5\\,A$': '$5\\,A$', '$0.5\\,A$': '$0.5\\,A$' },
      misconceptions: {
        'Using only the 2 Ω resistor.': 'केवल 2 Ω वाले रेसिस्टर को गिना।',
        'Computing R / V instead of V / R.': 'V / R की जगह R / V निकाल दिया।',
        'Using only the 3 Ω resistor.': 'केवल 3 Ω वाले रेसिस्टर को गिना।',
      },
    },
    'mr-IN': {
      prompt: 'एक $10\\,V$ बॅटरी सिरीजमधील $2\\,\\Omega$ आणि $3\\,\\Omega$ रेझिस्टर्सना जोडली आहे. किती करंट वाहील?',
      simple_hint: 'सिरीजमधील रोधांची सरळ बेरीज होते.',
      explanation_simple: 'एकूण रोध 2 + 3 = 5 Ω, म्हणून करंट $I = 10 / 5 = 2\\text{ A}$.',
      options: { '$3.33\\,A$': '$3.33\\,A$', '$2\\,A$': '$2\\,A$', '$5\\,A$': '$5\\,A$', '$0.5\\,A$': '$0.5\\,A$' },
      misconceptions: {
        'Using only the 2 Ω resistor.': 'फक्त 2 Ω रोध वापरला.',
        'Computing R / V instead of V / R.': 'V / R ऐवजी R / V काढले.',
        'Using only the 3 Ω resistor.': 'फक्त 3 Ω रोध वापरला.',
      },
    },
    'ta-IN': {
      prompt: '$10\\,V$ மின்கலம் தொடரில் இணைக்கப்பட்ட $2\\,\\Omega$ மற்றும் $3\\,\\Omega$ மின்தடைகளை இயக்குகிறது. எவ்வளவு மின்னோட்டம் பாயும்?',
      simple_hint: 'தொடர் மின்தடைகள் நேரடியாகக் கூட்டப்படும்.',
      explanation_simple: 'மொத்த மின்தடை 2 + 3 = 5 Ω; எனவே மின்னோட்டம் $I = 10 / 5 = 2\\text{ A}$.',
      options: { '$3.33\\,A$': '$3.33\\,A$', '$2\\,A$': '$2\\,A$', '$5\\,A$': '$5\\,A$', '$0.5\\,A$': '$0.5\\,A$' },
      misconceptions: {
        'Using only the 2 Ω resistor.': '2 Ω மின்தடையை மட்டும் பயன்படுத்தினீர்கள்.',
        'Computing R / V instead of V / R.': 'V / R-க்குப் பதிலாக R / V கணக்கிட்டீர்கள்.',
        'Using only the 3 Ω resistor.': '3 Ω மின்தடையை மட்டும் பயன்படுத்தினீர்கள்.',
      },
    },
  },
  'cir-ohm-3': {
    'hi-IN': {
      prompt: 'समानांतर (parallel) में जुड़े $6\\,\\Omega$ और $3\\,\\Omega$ का समतुल्य प्रतिरोध (equivalent resistance) क्या होगा?',
      simple_hint: 'पैरेलल प्रतिरोध हमेशा सबसे छोटे रेसिस्टर से भी कम होता है।',
      explanation_simple: 'पैरेलल में रास्ते बढ़ने से रुकावट घटती है: $R = (6 \\times 3) / (6 + 3) = 2\\,\\Omega$।',
      options: { '$9\\,\\Omega$': '$9\\,\\Omega$', '$4.5\\,\\Omega$': '$4.5\\,\\Omega$', '$18\\,\\Omega$': '$18\\,\\Omega$', '$2\\,\\Omega$': '$2\\,\\Omega$' },
      misconceptions: {
        'Adding parallel resistors as if they were in series.': 'पैरेलल रेसिस्टर को सीरीज मानकर जोड़ दिया।',
        'Taking the plain average.': 'सीधा औसत निकाल लिया।',
        'Multiplying without dividing by the sum.': 'जोड़ से भाग दिए बिना गुणा कर दिया।',
      },
    },
    'mr-IN': {
      prompt: 'समांतर (parallel) जोडलेल्या $6\\,\\Omega$ आणि $3\\,\\Omega$ चा समतुल्य रोध किती?',
      simple_hint: 'समांतर रोध नेहमी सर्वात लहान रोधापेक्षा कमी असतो.',
      explanation_simple: 'समांतर जोडणीत प्रवाहाला अधिक मार्ग मिळतात: $R = (6 \\times 3)/(6 + 3) = 2\\,\\Omega$.',
      options: { '$9\\,\\Omega$': '$9\\,\\Omega$', '$4.5\\,\\Omega$': '$4.5\\,\\Omega$', '$18\\,\\Omega$': '$18\\,\\Omega$', '$2\\,\\Omega$': '$2\\,\\Omega$' },
      misconceptions: {
        'Adding parallel resistors as if they were in series.': 'सिरीजप्रमाणे सरळ बेरीज केली.',
        'Taking the plain average.': 'साधी सरासरी काढली.',
        'Multiplying without dividing by the sum.': 'बेरजेने न भागता गुणाकार केला.',
      },
    },
    'ta-IN': {
      prompt: 'பக்க இணைப்பில் (parallel) உள்ள $6\\,\\Omega$ மற்றும் $3\\,\\Omega$-இன் சமமான மின்தடை என்ன?',
      simple_hint: 'பக்க இணைப்பில் சமமான மின்தடை சிறிய மின்தடையை விடக் குறைவாக இருக்கும்.',
      explanation_simple: 'பக்க இணைப்பில் $R = (6 \\times 3)/(6 + 3) = 2\\,\\Omega$ கிடைக்கும்.',
      options: { '$9\\,\\Omega$': '$9\\,\\Omega$', '$4.5\\,\\Omega$': '$4.5\\,\\Omega$', '$18\\,\\Omega$': '$18\\,\\Omega$', '$2\\,\\Omega$': '$2\\,\\Omega$' },
      misconceptions: {
        'Adding parallel resistors as if they were in series.': 'தொடர் இணைப்பு போலக் கூட்டினீர்கள்.',
        'Taking the plain average.': 'சாதாரண சராசரி எடுத்தீர்கள்.',
        'Multiplying without dividing by the sum.': 'கூட்டுத்தொகையால் வகுக்காமல் பெருக்கினீர்கள்.',
      },
    },
  },
  'cir-ohm-4': {
    'hi-IN': {
      prompt: 'करंट एक रेसिस्टर में टर्मिनल A से प्रवेश करता है और टर्मिनल B से निकलता है। कौन-सा टर्मिनल उच्च विभव (higher potential) पर है?',
      simple_hint: 'रेसिस्टर में करंट + से − की ओर बहता है।',
      explanation_simple: 'करंट हमेशा ऊंचे विभव से नीचे विभव की ओर बहता है—जैसे पानी ऊंचाई से ढलान पर। इसलिए प्रवेश वाला सिरा A उच्च विभव पर है।',
      options: {
        'Both are equal': 'दोनों बराबर हैं',
        'Terminal A': 'टर्मिनल A',
        'Terminal B': 'टर्मिनल B',
        'It depends on the battery only': 'यह केवल बैटरी पर निर्भर करता है',
      },
      misconceptions: {
        'Reversing the drop direction (a common KVL sign error).': 'वोल्टेज ड्रॉप की दिशा उल्टी कर दी (आम KVL चिह्न गलती)।',
        'Thinking a resistor carrying current has no voltage across it.': 'करंट बहते समय कोई वोल्टेज अंतर नहीं मानना।',
        'Ignoring the local current direction.': 'करंट की दिशा को नजरअंदाज करना।',
      },
    },
    'mr-IN': {
      prompt: 'करंट एका रेझिस्टरमध्ये टर्मिनल A मधून प्रवेश करतो आणि टर्मिनल B मधून बाहेर पडतो. कोणते टर्मिनल उच्च विभवावर (higher potential) आहे?',
      simple_hint: 'रेझिस्टरमध्ये करंट + कडून − कडे वाहतो.',
      explanation_simple: 'करंट उंचावरून खालील विभवाकडे वाहतो, म्हणून जिथे करंट प्रवेश करतो ते टर्मिनल A उच्च विभवावर आहे.',
      options: {
        'Both are equal': 'दोन्ही समान आहेत',
        'Terminal A': 'टर्मिनल A',
        'Terminal B': 'टर्मिनल B',
        'It depends on the battery only': 'फक्त बॅटरीवर अवलंबून असते',
      },
      misconceptions: {
        'Reversing the drop direction (a common KVL sign error).': 'ड्रॉपची दिशा उलट केली.',
        'Thinking a resistor carrying current has no voltage across it.': 'रेझिस्टरवर व्होल्टेज नाही असे समजणे.',
        'Ignoring the local current direction.': 'स्थानिक करंटच्या दिशेकडे दुर्लक्ष.',
      },
    },
    'ta-IN': {
      prompt: 'மின்னோட்டம் ஒரு மின்தடையில் A முனை வழியாக நுழைந்து B முனை வழியாக வெளியேறுகிறது. எந்த முனை அதிக மின்னழுத்தத்தில் உள்ளது?',
      simple_hint: 'மின்தடையில் மின்னோட்டம் + இலிருந்து − நோக்கிப் பாயும்.',
      explanation_simple: 'மின்னோட்டம் உயர்ந்த மின்னழுத்தத்திலிருந்து குறைந்த மின்னழுத்தத்திற்குப் பாயும்; எனவே நுழையும் முனை A அதிக மின்னழுத்தத்தில் உள்ளது.',
      options: {
        'Both are equal': 'இரண்டும் சமம்',
        'Terminal A': 'முனை A',
        'Terminal B': 'முனை B',
        'It depends on the battery only': 'மின்கலத்தை மட்டுமே சார்ந்தது',
      },
      misconceptions: {
        'Reversing the drop direction (a common KVL sign error).': 'திசையைத் தலைகீழாக மாற்றினீர்கள்.',
        'Thinking a resistor carrying current has no voltage across it.': 'மின்னழுத்த வேறுபாடு இல்லை என நினைத்தல்.',
        'Ignoring the local current direction.': 'மின்னோட்டத் திசையைக் கவனிக்காமல் விடுதல்.',
      },
    },
  },
};
