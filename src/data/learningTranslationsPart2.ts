import type { QuestionTranslationMap } from './learningTranslationsPart1';

export const QUESTION_I18N_PART2: QuestionTranslationMap = {
  'lin-eig-1': {
    'hi-IN': {
      prompt: 'किसी स्क्वेयर मैट्रिक्स $A$ से गुणा करने पर आइजेनवेक्टर (eigenvector) $v$ किस शर्त को पूरा करता है?',
      simple_hint: 'घूमते पंखे की धुरी के बारे में सोचें—धुरी पर मौजूद बिंदु चारों ओर नहीं घूमते।',
      explanation_simple: 'मैट्रिक्स ज़्यादातर तीरों को घुमा देता है, लेकिन आइजेनवेक्टर वे खास तीर हैं जो अपनी ही लाइन पर रहते हैं—वे केवल लैम्ब्डा ($\lambda$) गुना खिंचते या सिकुड़ते हैं।',
      options: {
        '$Av = \\lambda v$ — it only scales, never rotates off its line': '$Av = \\lambda v$ — यह केवल स्केल होता है, अपनी लाइन से घूमता नहीं',
        '$Av = v^T$': '$Av = v^T$',
        '$A$ rotates $v$ by $90^\\circ$': '$A$, $v$ को $90^\\circ$ घुमा देता है',
        '$Av = 0$ always': '$Av = 0$ हमेशा',
      },
      misconceptions: {
        'Thinking Av = 0 always (that only happens when λ = 0, i.e. v is in the null space).': 'हमेशा Av = 0 मानना (यह केवल λ = 0 होने पर होता है)।',
        'Confusing matrix-vector scaling with vector transpose.': 'वेक्टर स्केलिंग को ट्रांसपोज़ से मिला दिया।',
        'Thinking eigenvectors rotate orthogonally instead of staying collinear.': 'यह सोचना कि आइजेनवेक्टर 90 डिग्री घूम जाते हैं।',
      },
    },
    'mr-IN': {
      prompt: 'चौरस मॅट्रिक्स $A$ ने गुणल्यावर आयगेनव्हेक्टर (eigenvector) $v$ कोणती अट पूर्ण करतो?',
      simple_hint: 'फिरणाऱ्या पंख्याच्या अक्षाचा विचार करा—अक्षावरचे बिंदू फिरत नाहीत.',
      explanation_simple: 'मॅट्रिक्स बहुतेक बाणांना फिरवतो, पण आयगेनव्हेक्टर आपल्याच रेषेवर राहतो आणि फक्त लॅम्ब्डा ($\lambda$) पटीने बदलतो.',
      options: {
        '$Av = \\lambda v$ — it only scales, never rotates off its line': '$Av = \\lambda v$ — तो फक्त स्केल होतो, रेषेबाहेर फिरत नाही',
        '$Av = v^T$': '$Av = v^T$',
        '$A$ rotates $v$ by $90^\\circ$': '$A$ हा $v$ ला $90^\\circ$ फिरवतो',
        '$Av = 0$ always': 'नेहमी $Av = 0$',
      },
      misconceptions: {
        'Thinking Av = 0 always (that only happens when λ = 0, i.e. v is in the null space).': 'नेहमी Av = 0 मानणे (ते फक्त λ = 0 साठी होते).',
        'Confusing matrix-vector scaling with vector transpose.': 'स्केलिंग आणि ट्रान्सपोज़ची गल्लत.',
        'Thinking eigenvectors rotate orthogonally instead of staying collinear.': 'आयगेनव्हेक्टर लंब दिशेने फिरतात असे समजणे.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு சதுர அணி $A$-ஆல் பெருக்கப்படும்போது, ஐகன்வெக்டர் (eigenvector) $v$ எதை நிறைவு செய்கிறது?',
      simple_hint: 'சுழலும் மின்விசிறியின் அச்சை நினைத்துப் பாருங்கள்.',
      explanation_simple: 'அணி மற்ற வெக்டர்களைச் சுழற்றும், ஆனால் ஐகன்வெக்டர் தன் நேர்க்கோட்டிலேயே நின்று $\\lambda$ மடங்காக மட்டுமே மாறும்.',
      options: {
        '$Av = \\lambda v$ — it only scales, never rotates off its line': '$Av = \\lambda v$ — அளவில் மட்டுமே மாறும், கோட்டை விட்டுச் சுழலாது',
        '$Av = v^T$': '$Av = v^T$',
        '$A$ rotates $v$ by $90^\\circ$': '$A$ என்பது $v$-ஐ $90^\\circ$ சுழற்றும்',
        '$Av = 0$ always': 'எப்போதும் $Av = 0$',
      },
      misconceptions: {
        'Thinking Av = 0 always (that only happens when λ = 0, i.e. v is in the null space).': 'எப்போதும் Av = 0 என நினைத்தல் (λ = 0 என்றால் மட்டுமே).',
        'Confusing matrix-vector scaling with vector transpose.': 'அளவு மாற்றத்தை transpose உடன் குழப்புதல்.',
        'Thinking eigenvectors rotate orthogonally instead of staying collinear.': 'ஐகன்வெக்டர்கள் 90° சுழலும் என நினைத்தல்.',
      },
    },
  },
  'lin-eig-2': {
    'hi-IN': {
      prompt: 'यदि किसी स्क्वेयर मैट्रिक्स $A$ का एक आइजेनवैल्यू $0$ है, तो $A$ के बारे में क्या निश्चित रूप से सही होगा?',
      simple_hint: 'याद रखें: det(A) = λ₁ · λ₂ · ... · λₙ।',
      explanation_simple: 'डिटरमिनेंट सभी आइजेनवैल्यू का गुणनफल होता है। यदि एक भी 0 है, तो $\\det(A) = 0$ होगा, यानी मैट्रिक्स सिंगुलर है और उसका इनवर्स नहीं निकल सकता।',
      options: {
        '$A$ is symmetric': '$A$ सममित (symmetric) है',
        '$A$ is singular (determinant = 0, not invertible)': '$A$ सिंगुलर है (डिटरमिनेंट = 0, इनवर्स संभव नहीं)',
        '$A$ is the identity matrix': '$A$ आइडेंटिटी मैट्रिक्स है',
        'All entries of $A$ are zero': '$A$ के सभी मान शून्य हैं',
      },
      misconceptions: {
        'Identity matrix has all eigenvalues equal to 1, not 0.': 'आइडेंटिटी मैट्रिक्स के सभी आइजेनवैल्यू 1 होते हैं, 0 नहीं।',
        'Symmetry relates to real eigenvalues, not whether one is zero.': 'सिमेट्री का संबंध रियल आइजेनवैल्यू से है, शून्य होने से नहीं।',
        'A matrix can be non-zero (like rank 1) and still have a zero eigenvalue.': 'गैर-शून्य मैट्रिक्स में भी शून्य आइजेनवैल्यू हो सकता है।',
      },
    },
    'mr-IN': {
      prompt: 'जर चौरस मॅट्रिक्स $A$ चा एक आयगेनव्हॅल्यू $0$ असेल, तर $A$ बद्दल काय नक्की खरे आहे?',
      simple_hint: 'लक्षात ठेवा: det(A) = λ₁ · λ₂ · ... · λₙ.',
      explanation_simple: 'डिटरमिनंट हा सर्व आयगेनव्हॅल्यूंचा गुणाकार असतो. एक जरी 0 असेल तर $\\det(A) = 0$ होतो—म्हणजे मॅट्रिक्स सिंगुलर आहे.',
      options: {
        '$A$ is symmetric': '$A$ सिमेट्रिक आहे',
        '$A$ is singular (determinant = 0, not invertible)': '$A$ सिंगुलर आहे (determinant = 0, इन्व्हर्स नाही)',
        '$A$ is the identity matrix': '$A$ आयडेंटिटी मॅट्रिक्स आहे',
        'All entries of $A$ are zero': '$A$ चे सर्व घटक शून्य आहेत',
      },
      misconceptions: {
        'Identity matrix has all eigenvalues equal to 1, not 0.': 'आयडेंटिटी मॅट्रिक्सचे सर्व आयगेनव्हॅल्यू 1 असतात.',
        'Symmetry relates to real eigenvalues, not whether one is zero.': 'सिमेट्रीचा शून्याशी संबंध नाही.',
        'A matrix can be non-zero (like rank 1) and still have a zero eigenvalue.': 'शून्येतर मॅट्रिक्सलाही शून्य आयगेनव्हॅल्यू असू शकतो.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு சதுர அணி $A$-இன் ஐகன்மதிப்புகளில் ஒன்று $0$ எனில், $A$ பற்றி எது கட்டாயம் உண்மை?',
      simple_hint: 'நினைவில் கொள்ளுங்கள்: det(A) = λ₁ · λ₂ · ... · λₙ.',
      explanation_simple: 'Determinant என்பது அனைத்து ஐகன்மதிப்புகளின் பெருக்கல் ஆகும். ஒன்று 0 எனில் $\\det(A) = 0$ ஆகும்; எனவே அணி singular (நேர்மாறு இல்லை).',
      options: {
        '$A$ is symmetric': '$A$ ஒரு சமச்சீர் அணி',
        '$A$ is singular (determinant = 0, not invertible)': '$A$ ஒரு singular அணி (determinant = 0, நேர்மாறு இல்லை)',
        '$A$ is the identity matrix': '$A$ ஒரு அலகு அணி',
        'All entries of $A$ are zero': '$A$-இன் அனைத்து உறுப்புகளும் சுழி',
      },
      misconceptions: {
        'Identity matrix has all eigenvalues equal to 1, not 0.': 'அலகு அணியின் அனைத்து ஐகன்மதிப்புகளும் 1 ஆகும்.',
        'Symmetry relates to real eigenvalues, not whether one is zero.': 'சமச்சீர் தன்மை 0-வுடன் தொடர்புடையதல்ல.',
        'A matrix can be non-zero (like rank 1) and still have a zero eigenvalue.': 'சுழியற்ற அணிக்கும் 0 ஐகன்மதிப்பு இருக்கலாம்.',
      },
    },
  },
  'lin-eig-3': {
    'hi-IN': {
      prompt: 'मैट्रिक्स $A = \\begin{bmatrix} 5 & 2 \\\\ 0 & 3 \\end{bmatrix}$ के आइजेनवैल्यू (eigenvalues) क्या हैं?',
      simple_hint: 'det(A − λI) = (5 − λ)(3 − λ) = 0 हल करें।',
      explanation_simple: 'अपर-ट्रायंगुलर मैट्रिक्स के आइजेनवैल्यू सीधे मुख्य विकर्ण (diagonal) पर होते हैं: 5 और 3।',
      options: { '$8$ and $2$': '$8$ और $2$', '$2$ and $3$': '$2$ और $3$', '$5$ and $3$': '$5$ और $3$', '$5$ and $0$': '$5$ और $0$' },
      misconceptions: {
        'Reading off-diagonal zero as an eigenvalue.': 'ऑफ-डायगोनल शून्य को आइजेनवैल्यू पढ़ लिया।',
        'Picking the off-diagonal entry 2 instead of the diagonal entry 5.': 'मुख्य विकर्ण 5 की जगह 2 चुन लिया।',
        'Adding the diagonal entries together instead of reading each one.': 'विकर्ण संख्याओं को अलग पढ़ने की जगह जोड़ दिया।',
      },
    },
    'mr-IN': {
      prompt: 'मॅट्रिक्स $A = \\begin{bmatrix} 5 & 2 \\\\ 0 & 3 \\end{bmatrix}$ चे आयगेनव्हॅल्यू कोणते आहेत?',
      simple_hint: 'det(A − λI) = (5 − λ)(3 − λ) = 0 सोडवा.',
      explanation_simple: 'अपर-ट्रँग्युलर मॅट्रिक्सचे आयगेनव्हॅल्यू मुख्य कर्णावरच असतात: 5 आणि 3.',
      options: { '$8$ and $2$': '$8$ आणि $2$', '$2$ and $3$': '$2$ आणि $3$', '$5$ and $3$': '$5$ आणि $3$', '$5$ and $0$': '$5$ आणि $0$' },
      misconceptions: {
        'Reading off-diagonal zero as an eigenvalue.': 'कर्णाबाहेरील शून्य घेतले.',
        'Picking the off-diagonal entry 2 instead of the diagonal entry 5.': 'कर्णाऐवजी 2 निवडला.',
        'Adding the diagonal entries together instead of reading each one.': 'कर्णातील संख्यांची बेरीज केली.',
      },
    },
    'ta-IN': {
      prompt: 'அணி $A = \\begin{bmatrix} 5 & 2 \\\\ 0 & 3 \\end{bmatrix}$-இன் ஐகன்மதிப்புகள் யாவை?',
      simple_hint: 'det(A − λI) = (5 − λ)(3 − λ) = 0 தீர்க்கவும்.',
      explanation_simple: 'Upper-triangular அணியில் ஐகன்மதிப்புகள் முதன்மை மூலைவிட்டத்திலேயே இருக்கும்: 5 மற்றும் 3.',
      options: { '$8$ and $2$': '$8$ மற்றும் $2$', '$2$ and $3$': '$2$ மற்றும் $3$', '$5$ and $3$': '$5$ மற்றும் $3$', '$5$ and $0$': '$5$ மற்றும் $0$' },
      misconceptions: {
        'Reading off-diagonal zero as an eigenvalue.': 'மூலைவிட்டத்திற்கு வெளியே உள்ள 0-ஐ எடுத்தீர்கள்.',
        'Picking the off-diagonal entry 2 instead of the diagonal entry 5.': '5-க்குப் பதிலாக 2-ஐத் தேர்ந்தெடுத்தீர்கள்.',
        'Adding the diagonal entries together instead of reading each one.': 'மூலைவிட்ட எண்களைக் கூட்டினீர்கள்.',
      },
    },
  },
  'lin-eig-4': {
    'hi-IN': {
      prompt: 'मैट्रिक्स $\\begin{pmatrix} 3 & 0 \\\\ 0 & 7 \\end{pmatrix}$ के आइजेनवैल्यू क्या हैं?',
      simple_hint: 'det(A − λI) = (3 − λ)(7 − λ) = 0 हल करें।',
      explanation_simple: 'डायगोनल मैट्रिक्स x-अक्ष को 3 गुना और y-अक्ष को 7 गुना खींचता है—यही 3 और 7 इसके आइजेनवैल्यू हैं।',
      options: { '$10$ only': 'केवल $10$', '$3$ and $7$': '$3$ और $7$', '$0$ and $0$': '$0$ और $0$', '$21$ only': 'केवल $21$' },
      misconceptions: {
        'Reading the off-diagonal zeros as eigenvalues.': 'ऑफ-डायगोनल शून्य को आइजेनवैल्यू समझ लिया।',
        'Using the trace (sum) as the only eigenvalue.': 'ट्रेस (योग) को ही एकमात्र आइजेनवैल्यू मान लिया।',
        'Using the determinant (product) as the only eigenvalue.': 'डिटरमिनेंट (गुणनफल) को ही आइजेनवैल्यू मान लिया।',
      },
    },
    'mr-IN': {
      prompt: 'मॅट्रिक्स $\\begin{pmatrix} 3 & 0 \\\\ 0 & 7 \\end{pmatrix}$ चे आयगेनव्हॅल्यू कोणते आहेत?',
      simple_hint: 'det(A − λI) = (3 − λ)(7 − λ) = 0 सोडवा.',
      explanation_simple: 'डायगोनल मॅट्रिक्स x-अक्षाला 3 पटीने आणि y-अक्षाला 7 पटीने ताणतो—म्हणून 3 आणि 7 हे आयगेनव्हॅल्यू आहेत.',
      options: { '$10$ only': 'फक्त $10$', '$3$ and $7$': '$3$ आणि $7$', '$0$ and $0$': '$0$ आणि $0$', '$21$ only': 'फक्त $21$' },
      misconceptions: {
        'Reading the off-diagonal zeros as eigenvalues.': 'कर्णाबाहेरील शून्य घेतले.',
        'Using the trace (sum) as the only eigenvalue.': 'बेरीज (trace) वापरली.',
        'Using the determinant (product) as the only eigenvalue.': 'गुणाकार (determinant) वापरला.',
      },
    },
    'ta-IN': {
      prompt: '$\\begin{pmatrix} 3 & 0 \\\\ 0 & 7 \\end{pmatrix}$ அணியின் ஐகன்மதிப்புகள் யாவை?',
      simple_hint: 'det(A − λI) = (3 − λ)(7 − λ) = 0 தீர்க்கவும்.',
      explanation_simple: 'மூலைவிட்ட அணி x-அச்சை 3 மடங்காகவும் y-அச்சை 7 மடங்காகவும் நீட்டும்; எனவே 3 மற்றும் 7 ஐகன்மதிப்புகள்.',
      options: { '$10$ only': '$10$ மட்டும்', '$3$ and $7$': '$3$ மற்றும் $7$', '$0$ and $0$': '$0$ மற்றும் $0$', '$21$ only': '$21$ மட்டும்' },
      misconceptions: {
        'Reading the off-diagonal zeros as eigenvalues.': 'மூலைவிட்டத்திற்கு வெளியே உள்ள 0-ஐ எடுத்தீர்கள்.',
        'Using the trace (sum) as the only eigenvalue.': 'கூட்டுத்தொகையை (trace) எடுத்தீர்கள்.',
        'Using the determinant (product) as the only eigenvalue.': 'பெருக்கலை (determinant) எடுத்தீர்கள்.',
      },
    },
  },
  'lin-mat-1': {
    'hi-IN': {
      prompt: 'यदि $A$ का आकार $2 \\times 3$ और $B$ का आकार $3 \\times 4$ है, तो गुणनफल $AB$ का आकार क्या होगा?',
      simple_hint: 'अंदर की विमाएं (3 और 3) मिलती हैं और बाहर की विमाएं बचती हैं।',
      explanation_simple: 'डोमिनोज़ की तरह सोचें: अंदर की संख्याएं (3 और 3) मेल खाकर गायब हो जाती हैं, और बाहर की संख्याएं $2 \\times 4$ बचती हैं।',
      options: { '$3 \\times 3$': '$3 \\times 3$', 'Not defined': 'परिभाषित नहीं', '$2 \\times 4$': '$2 \\times 4$', '$4 \\times 2$': '$4 \\times 2$' },
      misconceptions: {
        'Keeping the inner dimensions instead of the outer ones.': 'बाहर के बजाय अंदर की विमाएं रख लीं।',
        'Reversing the order of the result shape.': 'उत्तर के आकार का क्रम उल्टा कर दिया।',
        'Thinking the inner dimensions do not match.': 'यह सोचना कि अंदर की विमाएं मेल नहीं खातीं।',
      },
    },
    'mr-IN': {
      prompt: 'जर $A$ चा आकार $2 \\times 3$ आणि $B$ चा आकार $3 \\times 4$ असेल, तर गुणाकार $AB$ चा आकार काय असेल?',
      simple_hint: 'आतील परिमाणे जुळतात आणि बाहेरील शिल्लक राहतात.',
      explanation_simple: 'आतील संख्या (3 आणि 3) जुळून नाहीशा होतात, आणि बाहेरील परिमाणे $2 \\times 4$ मिळतात.',
      options: { '$3 \\times 3$': '$3 \\times 3$', 'Not defined': 'अस्तित्वात नाही', '$2 \\times 4$': '$2 \\times 4$', '$4 \\times 2$': '$4 \\times 2$' },
      misconceptions: {
        'Keeping the inner dimensions instead of the outer ones.': 'बाहेरीलऐवजी आतील परिमाणे घेतली.',
        'Reversing the order of the result shape.': 'आकाराचा क्रम उलट केला.',
        'Thinking the inner dimensions do not match.': 'आतील परिमाणे जुळत नाहीत असे वाटणे.',
      },
    },
    'ta-IN': {
      prompt: '$A$ என்பது $2 \\times 3$ மற்றும் $B$ என்பது $3 \\times 4$ எனில், பெருக்கல் $AB$-இன் அளவு என்ன?',
      simple_hint: 'உள் அளவுகள் பொருந்த வேண்டும், வெளி அளவுகள் விடையாகும்.',
      explanation_simple: 'உள் எண்கள் (3 மற்றும் 3) பொருந்தி மறைந்துவிடும்; வெளி எண்களான $2 \\times 4$ விடையாகும்.',
      options: { '$3 \\times 3$': '$3 \\times 3$', 'Not defined': 'வரையறுக்கப்படவில்லை', '$2 \\times 4$': '$2 \\times 4$', '$4 \\times 2$': '$4 \\times 2$' },
      misconceptions: {
        'Keeping the inner dimensions instead of the outer ones.': 'வெளி அளவுகளுக்குப் பதிலாக உள் அளவுகளை எடுத்தீர்கள்.',
        'Reversing the order of the result shape.': 'வரிசையை மாற்றிவிட்டீர்கள்.',
        'Thinking the inner dimensions do not match.': 'உள் அளவுகள் பொருந்தாது என நினைத்தல்.',
      },
    },
  },
  'lin-mat-2': {
    'hi-IN': {
      prompt: '$\\det\\begin{pmatrix} 2 & 1 \\\\ 4 & 3 \\end{pmatrix}$ का मान क्या है?',
      simple_hint: 'det = ad − bc।',
      explanation_simple: '2×2 मैट्रिक्स में मुख्य विकर्ण से दूसरे विकर्ण का गुणनफल घटाएं: $2 \\cdot 3 - 1 \\cdot 4 = 6 - 4 = 2$।',
      options: { '$10$': '$10$', '$2$': '$2$', '$-2$': '$-2$', '$6$': '$6$' },
      misconceptions: {
        'Adding the diagonal products instead of subtracting.': 'घटाने की जगह दोनों को जोड़ दिया।',
        'Subtracting in the wrong order (bc − ad).': 'गलत क्रम (bc − ad) में घटा दिया।',
        'Using only the main diagonal.': 'केवल मुख्य विकर्ण का उपयोग किया।',
      },
    },
    'mr-IN': {
      prompt: '$\\det\\begin{pmatrix} 2 & 1 \\\\ 4 & 3 \\end{pmatrix}$ किती आहे?',
      simple_hint: 'det = ad − bc.',
      explanation_simple: 'मुख्य कर्णाच्या गुणाकारातून दुसरा कर्ण वजा करा: $2 \\cdot 3 - 1 \\cdot 4 = 6 - 4 = 2$.',
      options: { '$10$': '$10$', '$2$': '$2$', '$-2$': '$-2$', '$6$': '$6$' },
      misconceptions: {
        'Adding the diagonal products instead of subtracting.': 'वजाबाकीऐवजी बेरीज केली.',
        'Subtracting in the wrong order (bc − ad).': 'उलट्या क्रमाने (bc − ad) वजा केले.',
        'Using only the main diagonal.': 'फक्त मुख्य कर्ण वापरला.',
      },
    },
    'ta-IN': {
      prompt: '$\\det\\begin{pmatrix} 2 & 1 \\\\ 4 & 3 \\end{pmatrix}$ மதிப்பு என்ன?',
      simple_hint: 'det = ad − bc.',
      explanation_simple: 'முதன்மை மூலைவிட்டப் பெருக்கலிலிருந்து மற்றதைக் கழிக்கவும்: $2 \\cdot 3 - 1 \\cdot 4 = 6 - 4 = 2$.',
      options: { '$10$': '$10$', '$2$': '$2$', '$-2$': '$-2$', '$6$': '$6$' },
      misconceptions: {
        'Adding the diagonal products instead of subtracting.': 'கழிப்பதற்குப் பதிலாகக் கூட்டினீர்கள்.',
        'Subtracting in the wrong order (bc − ad).': 'தவறான வரிசையில் (bc − ad) கழித்தீர்கள்.',
        'Using only the main diagonal.': 'முதன்மை மூலைவிட்டத்தை மட்டும் பயன்படுத்தினீர்கள்.',
      },
    },
  },
  'lin-mat-3': {
    'hi-IN': {
      prompt: 'यदि किसी स्क्वेयर मैट्रिक्स $A$ के लिए $\\det(A) = 0$ है, तो:',
      simple_hint: 'det को क्षेत्रफल बढ़ाने के पैमाने की तरह सोचें।',
      explanation_simple: 'डिटरमिनेंट शून्य होने का मतलब है कि मैट्रिक्स जगह को समतल चिपटा देता है—इसलिए उसे वापस नहीं खोला जा सकता, यानी इसका कोई इनवर्स नहीं है (सिंगुलर)।',
      options: {
        '$A$ is the identity matrix': '$A$ आइडेंटिटी मैट्रिक्स है',
        '$A$ has no inverse (it is singular)': '$A$ का कोई इनवर्स नहीं है (यह सिंगुलर है)',
        '$A$ is always symmetric': '$A$ हमेशा सममित है',
        '$A$ has all entries zero': '$A$ के सभी मान शून्य हैं',
      },
      misconceptions: {
        'Confusing det = 0 with det = 1.': 'det = 0 को det = 1 से मिला दिया।',
        'Thinking only the zero matrix has det 0.': 'यह सोचना कि सिर्फ शून्य मैट्रिक्स का det 0 होता है।',
        'Linking determinant to symmetry.': 'डिटरमिनेंट को सिमेट्री से जोड़ दिया।',
      },
    },
    'mr-IN': {
      prompt: 'जर चौरस मॅट्रिक्स $A$ साठी $\\det(A) = 0$ असेल, तर:',
      simple_hint: 'det म्हणजे क्षेत्रफळ गुणक समजून विचार करा.',
      explanation_simple: 'det शून्य म्हणजे मॅट्रिक्स जागा सपाट करतो—त्यामुळे त्याचा इन्व्हर्स काढता येत नाही (तो सिंगुलर आहे).',
      options: {
        '$A$ is the identity matrix': '$A$ आयडेंटिटी मॅट्रिक्स आहे',
        '$A$ has no inverse (it is singular)': '$A$ ला इन्व्हर्स नाही (तो सिंगुलर आहे)',
        '$A$ is always symmetric': '$A$ नेहमी सिमेट्रिक असतो',
        '$A$ has all entries zero': '$A$ चे सर्व घटक शून्य आहेत',
      },
      misconceptions: {
        'Confusing det = 0 with det = 1.': 'det = 0 आणि det = 1 ची गल्लत.',
        'Thinking only the zero matrix has det 0.': 'फक्त शून्य मॅट्रिक्सचाच det 0 असतो असे वाटणे.',
        'Linking determinant to symmetry.': 'सिमेट्रीशी संबंध जोडणे.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு சதுர அணி $A$-க்கு $\\det(A) = 0$ எனில்:',
      simple_hint: 'det என்பது பரப்பளவு அளவுகோல் என நினைத்துப் பாருங்கள்.',
      explanation_simple: 'Determinant சுழி என்றால் அணி இடத்தைத் தட்டையாக்குகிறது—எனவே அதற்கு நேர்மாறு (inverse) இல்லை (அது singular).',
      options: {
        '$A$ is the identity matrix': '$A$ ஒரு அலகு அணி',
        '$A$ has no inverse (it is singular)': '$A$-க்கு நேர்மாறு இல்லை (அது singular)',
        '$A$ is always symmetric': '$A$ எப்போதும் சமச்சீர் அணி',
        '$A$ has all entries zero': '$A$-இன் அனைத்து உறுப்புகளும் சுழி',
      },
      misconceptions: {
        'Confusing det = 0 with det = 1.': 'det = 0 என்பதை det = 1 உடன் குழப்புதல்.',
        'Thinking only the zero matrix has det 0.': 'சுழி அணிக்கு மட்டுமே det 0 என நினைத்தல்.',
        'Linking determinant to symmetry.': 'சமச்சீர் தன்மையுடன் தொடர்புபடுத்துதல்.',
      },
    },
  },
  'lin-mat-4': {
    'hi-IN': {
      prompt: 'दो सामान्य स्क्वेयर मैट्रिक्स $A$ और $B$ के लिए कौन-सा कथन सही है?',
      simple_hint: 'एक छोटा 2×2 उदाहरण दोनों क्रम में करके देखें।',
      explanation_simple: 'मैट्रिक्स गुणा मोज़े और जूते पहनने जैसा है: क्रम मायने रखता है। इसलिए $AB$ और $BA$ आमतौर पर अलग होते हैं।',
      options: {
        '$AB = BA$ always': '$AB = BA$ हमेशा',
        '$AB = A + B$': '$AB = A + B$',
        '$AB$ is never defined': '$AB$ कभी परिभाषित नहीं होता',
        '$AB$ and $BA$ are usually different': '$AB$ और $BA$ आमतौर पर अलग होते हैं',
      },
      misconceptions: {
        'Carrying over the commutative rule from ordinary numbers.': 'साधारण संख्याओं का क्रम-विनिमेय नियम मैट्रिक्स पर लगा दिया।',
        'Thinking square matrices cannot be multiplied.': 'स्क्वेयर मैट्रिक्स का गुणा संभव नहीं समझना।',
        'Confusing multiplication with addition.': 'गुणा को जोड़ से मिला देना।',
      },
    },
    'mr-IN': {
      prompt: 'दोन सामान्य चौरस मॅट्रिक्स $A$ आणि $B$ साठी कोणते विधान बरोबर आहे?',
      simple_hint: 'एक छोटे 2×2 उदाहरण दोन्ही क्रमाने तपासा.',
      explanation_simple: 'मॅट्रिक्स गुणाकारामध्ये क्रम महत्त्वाचा असतो, म्हणून $AB$ आणि $BA$ सहसा वेगळे असतात.',
      options: {
        '$AB = BA$ always': 'नेहमी $AB = BA$',
        '$AB = A + B$': '$AB = A + B$',
        '$AB$ is never defined': '$AB$ कधीही व्याख्यायित नसतो',
        '$AB$ and $BA$ are usually different': '$AB$ आणि $BA$ सहसा वेगळे असतात',
      },
      misconceptions: {
        'Carrying over the commutative rule from ordinary numbers.': 'साध्या संख्यांचा नियम मॅट्रिक्सला लावला.',
        'Thinking square matrices cannot be multiplied.': 'चौरस मॅट्रिक्स गुणता येत नाहीत असे समजणे.',
        'Confusing multiplication with addition.': 'गुणाकार आणि बेरजेची गल्लत.',
      },
    },
    'ta-IN': {
      prompt: 'இரண்டு பொதுவான சதுர அணிகள் $A$ மற்றும் $B$-க்கு எந்தக் கூற்று உண்மை?',
      simple_hint: 'ஒரு சிறிய 2×2 உதாரணத்தை இரு வரிசையிலும் செய்து பாருங்கள்.',
      explanation_simple: 'அணிப் பெருக்கலில் வரிசை முக்கியம்; எனவே $AB$ மற்றும் $BA$ பெரும்பாலும் வெவ்வேறாக இருக்கும்.',
      options: {
        '$AB = BA$ always': 'எப்போதும் $AB = BA$',
        '$AB = A + B$': '$AB = A + B$',
        '$AB$ is never defined': '$AB$ ஒருபோதும் வரையறுக்கப்படாது',
        '$AB$ and $BA$ are usually different': '$AB$ மற்றும் $BA$ பொதுவாக வெவ்வேறானவை',
      },
      misconceptions: {
        'Carrying over the commutative rule from ordinary numbers.': 'சாதாரண எண்களின் பரிமாற்று விதியை அணிகளுக்குப் பயன்படுத்தினீர்கள்.',
        'Thinking square matrices cannot be multiplied.': 'சதுர அணிகளைப் பெருக்க முடியாது என நினைத்தல்.',
        'Confusing multiplication with addition.': 'பெருக்கலைக் கூட்டலுடன் குழப்புதல்.',
      },
    },
  },
  // ── CALCULUS & KINEMATICS ──
  'cal-deriv-1': {
    'hi-IN': {
      prompt: '$\\frac{d}{dx}(x^3)$ का डेरिवेटिव क्या है?',
      simple_hint: 'घात को आगे लाएं और फिर घात से 1 घटाएं।',
      explanation_simple: 'डिफरेंशिएशन में घात को आगे लाते हैं और ऊपर वाली घात से 1 घटाते हैं। तो $x^3$ का डेरिवेटिव $3x^2$ होता है—इसे इंटीग्रेशन से न मिलाएं।',
      options: { '$3x^2$': '$3x^2$', '$x^2$': '$x^2$', '$\\frac{x^4}{4}$': '$\\frac{x^4}{4}$', '$3x^3$': '$3x^3$' },
      misconceptions: {
        'Mixing up differentiation with integration (x^4 / 4 is the integral, not derivative!).': 'डिफरेंशिएशन को इंटीग्रेशन ($x^4 / 4$) से मिला दिया!',
        'Bringing the power down but forgetting to subtract 1 from the exponent.': 'घात आगे लाए लेकिन ऊपर से 1 घटाना भूल गए।',
        'Dropping the exponent without multiplying by the old power.': 'पुरानी घात से गुणा किए बिना घात कम कर दी।',
      },
    },
    'mr-IN': {
      prompt: '$\\frac{d}{dx}(x^3)$ चा डेरिव्हेटिव्ह किती आहे?',
      simple_hint: 'घात पुढे आणा आणि घातातून 1 वजा करा.',
      explanation_simple: 'डेरिव्हेटिव्ह काढताना घात पुढे आणून घातातून 1 वजा करायचा, म्हणून उत्तर $3x^2$ येते—इंटीग्रेशनशी गल्लत करू नका.',
      options: { '$3x^2$': '$3x^2$', '$x^2$': '$x^2$', '$\\frac{x^4}{4}$': '$\\frac{x^4}{4}$', '$3x^3$': '$3x^3$' },
      misconceptions: {
        'Mixing up differentiation with integration (x^4 / 4 is the integral, not derivative!).': 'डेरिव्हेटिव्ह आणि इंटीग्रेशनची गल्लत केली.',
        'Bringing the power down but forgetting to subtract 1 from the exponent.': 'घातातून 1 वजा करायचे विसरलात.',
        'Dropping the exponent without multiplying by the old power.': 'पुढे गुणाकार न करता घात कमी केली.',
      },
    },
    'ta-IN': {
      prompt: '$\\frac{d}{dx}(x^3)$-இன் வகைக்கெழு (derivative) என்ன?',
      simple_hint: 'அடுக்கை முன்னால் கொண்டு வந்து அதிலிருந்து 1-ஐக் கழிக்கவும்.',
      explanation_simple: 'வகைக்கெழுவில் அடுக்கை முன்னால் கொண்டு வந்து அடுக்கிலிருந்து 1-ஐக் கழிக்க வேண்டும்; எனவே விடை $3x^2$.',
      options: { '$3x^2$': '$3x^2$', '$x^2$': '$x^2$', '$\\frac{x^4}{4}$': '$\\frac{x^4}{4}$', '$3x^3$': '$3x^3$' },
      misconceptions: {
        'Mixing up differentiation with integration (x^4 / 4 is the integral, not derivative!).': 'வகைக்கெழுவைத் தொகையிடலுடன் ($x^4 / 4$) குழப்பிக்கொண்டீர்கள்.',
        'Bringing the power down but forgetting to subtract 1 from the exponent.': 'அடுக்கிலிருந்து 1-ஐக் கழிக்க மறந்துவிட்டீர்கள்.',
        'Dropping the exponent without multiplying by the old power.': 'பழைய அடுக்கால் பெருக்காமல் விட்டீர்கள்.',
      },
    },
  },
  'cal-deriv-2': {
    'hi-IN': {
      prompt: '$f(x) = \\sin(3x)$ का डेरिवेटिव क्या है?',
      simple_hint: 'अंदर वाले पद $3x$ के डेरिवेटिव से गुणा करना न भूलें।',
      explanation_simple: 'चेन रूल प्याज छीलने जैसा है: बाहर ($\\sin \\to \\cos$) करें, फिर अंदर वाले $3x$ के डेरिवेटिव $3$ से गुणा करें। उत्तर: $3\\cos(3x)$।',
      options: { '$-3\\cos(3x)$': '$-3\\cos(3x)$', '$3\\cos(3x)$': '$3\\cos(3x)$', '$\\sin(3)$': '$\\sin(3)$', '$\\cos(3x)$': '$\\cos(3x)$' },
      misconceptions: {
        'Forgetting the chain rule inner derivative factor of 3.': 'चेन रूल का अंदरूनी फैक्टर 3 गुणा करना भूल गए।',
        'Confusing the sign of derivative of sin(x) (+cos) with cos(x) (-sin).': 'sin और cos के डेरिवेटिव के चिह्न (+ / -) में गलती की।',
        'Treating sin as a constant coefficient.': 'sin को कॉन्स्टेंट मान लिया।',
      },
    },
    'mr-IN': {
      prompt: '$f(x) = \\sin(3x)$ चा डेरिव्हेटिव्ह किती आहे?',
      simple_hint: 'आतील $3x$ च्या डेरिव्हेटिव्हने गुणायला विसरू नका.',
      explanation_simple: 'चेन रूलप्रमाणे बाहेरचा डेरिव्हेटिव्ह $\\cos(3x)$ आणि आतील $3x$ चा डेरिव्हेटिव्ह $3$, म्हणून उत्तर $3\\cos(3x)$.',
      options: { '$-3\\cos(3x)$': '$-3\\cos(3x)$', '$3\\cos(3x)$': '$3\\cos(3x)$', '$\\sin(3)$': '$\\sin(3)$', '$\\cos(3x)$': '$\\cos(3x)$' },
      misconceptions: {
        'Forgetting the chain rule inner derivative factor of 3.': 'चेन रूलचा 3 गुणक विसरलात.',
        'Confusing the sign of derivative of sin(x) (+cos) with cos(x) (-sin).': 'sin आणि cos च्या चिन्हात चूक केली.',
        'Treating sin as a constant coefficient.': 'sin ला स्थिरांक मानले.',
      },
    },
    'ta-IN': {
      prompt: '$f(x) = \\sin(3x)$-இன் வகைக்கெழு என்ன?',
      simple_hint: 'உள்ளே உள்ள $3x$-இன் வகைக்கெழுவால் பெருக்க மறக்காதீர்கள்.',
      explanation_simple: 'Chain rule படி, வெளிப்பகுதி $\\cos(3x)$ மற்றும் உட்பகுதி $3x$-இன் வகைக்கெழு $3$; எனவே விடை $3\\cos(3x)$.',
      options: { '$-3\\cos(3x)$': '$-3\\cos(3x)$', '$3\\cos(3x)$': '$3\\cos(3x)$', '$\\sin(3)$': '$\\sin(3)$', '$\\cos(3x)$': '$\\cos(3x)$' },
      misconceptions: {
        'Forgetting the chain rule inner derivative factor of 3.': 'Chain rule காரணி 3-ஐ மறந்துவிட்டீர்கள்.',
        'Confusing the sign of derivative of sin(x) (+cos) with cos(x) (-sin).': 'sin மற்றும் cos குறிகளில் குழப்பம்.',
        'Treating sin as a constant coefficient.': 'sin-ஐ மாறிலியாகக் கருதினீர்கள்.',
      },
    },
  },
  'cal-deriv-3': {
    'hi-IN': {
      prompt: 'यदि $s(t)$ समय के साथ कार की स्थिति है, तो निश्चित समाकलन $\\int_0^5 v(t)\\,dt$ क्या दर्शाता है?',
      simple_hint: 'v–t ग्राफ के नीचे का क्षेत्रफल विस्थापन (displacement) बताता है।',
      explanation_simple: 'वेग का इंटीग्रेशन 0 से 5 सेकंड के बीच के छोटे-छोटे दूरी के टुकड़ों को जोड़ता है—यानी कुल विस्थापन (net displacement)।',
      options: {
        'Acceleration at $t = 5$': '$t = 5$ पर त्वरण (Acceleration)',
        'Net displacement between $t = 0$ and $t = 5$': '$t = 0$ से $t = 5$ के बीच कुल विस्थापन',
        'Average speed divided by 5': 'औसत चाल बटा 5',
        'Slope of the velocity graph': 'वेग ग्राफ की ढलान (Slope)',
      },
      misconceptions: {
        'Confusing integral with derivative (derivative of velocity is acceleration).': 'इंटीग्रल को डेरिवेटिव से मिला दिया (वेग का डेरिवेटिव त्वरण है)।',
        'Reading slope (derivative) instead of area (integral).': 'क्षेत्रफल के बजाय ढलान चुन ली।',
        'Forgetting the integral already sums over the whole time interval.': 'यह भूल गए कि इंटीग्रल पूरे समय का जोड़ पहले ही कर लेता है।',
      },
    },
    'mr-IN': {
      prompt: 'जर $s(t)$ ही वेळेनुसार कारची स्थिती असेल, तर $\\int_0^5 v(t)\\,dt$ काय दर्शवते?',
      simple_hint: 'v–t आलेखाखालील क्षेत्रफळ म्हणजे विस्थापन.',
      explanation_simple: 'वेगाचे इंटीग्रेशन म्हणजे $t=0$ ते $t=5$ मधील एकूण विस्थापन (net displacement).',
      options: {
        'Acceleration at $t = 5$': '$t = 5$ वर त्वरण',
        'Net displacement between $t = 0$ and $t = 5$': '$t = 0$ ते $t = 5$ मधील निव्वळ विस्थापन',
        'Average speed divided by 5': 'सरासरी वेग भागिले 5',
        'Slope of the velocity graph': 'वेग आलेखाचा उतार',
      },
      misconceptions: {
        'Confusing integral with derivative (derivative of velocity is acceleration).': 'इंटीग्रल आणि डेरिव्हेटिव्हची गल्लत केली.',
        'Reading slope (derivative) instead of area (integral).': 'क्षेत्रफळाऐवजी उतार निवडला.',
        'Forgetting the integral already sums over the whole time interval.': 'इंटीग्रल आधीच पूर्ण वेळेची बेरीज करतो हे विसरलात.',
      },
    },
    'ta-IN': {
      prompt: '$s(t)$ என்பது காரின் நிலை எனில், $\\int_0^5 v(t)\\,dt$ எதைக் குறிக்கிறது?',
      simple_hint: 'v–t வரைபடத்தின் கீழ் உள்ள பரப்பளவு இடப்பெயர்ச்சியைத் தரும்.',
      explanation_simple: 'திசைவேகத்தின் தொகையீடு $t = 0$ முதல் $t = 5$ வரையிலான மொத்த இடப்பெயர்ச்சியைத் தருகிறது.',
      options: {
        'Acceleration at $t = 5$': '$t = 5$-இல் முடுக்கம்',
        'Net displacement between $t = 0$ and $t = 5$': '$t = 0$ மற்றும் $t = 5$ இடையிலான நிகர இடப்பெயர்ச்சி',
        'Average speed divided by 5': 'சராசரி வேகம் / 5',
        'Slope of the velocity graph': 'திசைவேக வரைபடத்தின் சாய்வு',
      },
      misconceptions: {
        'Confusing integral with derivative (derivative of velocity is acceleration).': 'தொகையீட்டை வகைக்கெழுவுடன் குழப்பிக்கொண்டீர்கள்.',
        'Reading slope (derivative) instead of area (integral).': 'பரப்பளவுக்குப் பதிலாக சாய்வைத் தேர்ந்தெடுத்தீர்கள்.',
        'Forgetting the integral already sums over the whole time interval.': 'தொகையீடு முழு நேரத்தையும் கூட்டுகிறது என்பதை மறந்துவிட்டீர்கள்.',
      },
    },
  },
  'cal-deriv-4': {
    'hi-IN': {
      prompt: '$\\dfrac{d}{dx}\\,\\sin(2x)$ क्या है?',
      simple_hint: 'बाहरी डेरिवेटिव × भीतरी डेरिवेटिव।',
      explanation_simple: 'चेन रूल: बाहर का डेरिवेटिव $\\cos(2x)$ और अंदर के $2x$ का डेरिवेटिव $2$, यानी $2\\cos(2x)$।',
      options: { '$2\\cos(2x)$': '$2\\cos(2x)$', '$-2\\cos(2x)$': '$-2\\cos(2x)$', '$\\cos(2x)$': '$\\cos(2x)$', '$\\sin(2)$': '$\\sin(2)$' },
      misconceptions: {
        'Forgetting to multiply by the inner derivative.': 'भीतरी डेरिवेटिव 2 से गुणा करना भूल गए।',
        'Adding a minus sign that belongs to the derivative of cos.': 'cos वाला ऋण चिह्न लगा दिया।',
        'Treating x as a constant.': 'x को कॉन्स्टेंट मान लिया।',
      },
    },
    'mr-IN': {
      prompt: '$\\dfrac{d}{dx}\\,\\sin(2x)$ किती आहे?',
      simple_hint: 'बाहेरील डेरिव्हेटिव्ह × आतील डेरिव्हेटिव्ह.',
      explanation_simple: 'चेन रूलनुसार $\\cos(2x)$ ला आतील $2x$ च्या डेरिव्हेटिव्ह $2$ ने गुणल्यास $2\\cos(2x)$ मिळते.',
      options: { '$2\\cos(2x)$': '$2\\cos(2x)$', '$-2\\cos(2x)$': '$-2\\cos(2x)$', '$\\cos(2x)$': '$\\cos(2x)$', '$\\sin(2)$': '$\\sin(2)$' },
      misconceptions: {
        'Forgetting to multiply by the inner derivative.': 'आतील 2 ने गुणायचे विसरलात.',
        'Adding a minus sign that belongs to the derivative of cos.': 'cos चे ऋण चिन्ह दिले.',
        'Treating x as a constant.': 'x ला स्थिरांक मानले.',
      },
    },
    'ta-IN': {
      prompt: '$\\dfrac{d}{dx}\\,\\sin(2x)$ என்ன?',
      simple_hint: 'வெளி வகைக்கெழு × உள் வகைக்கெழு.',
      explanation_simple: 'Chain rule படி $\\cos(2x) \\times 2 = 2\\cos(2x)$ ஆகும்.',
      options: { '$2\\cos(2x)$': '$2\\cos(2x)$', '$-2\\cos(2x)$': '$-2\\cos(2x)$', '$\\cos(2x)$': '$\\cos(2x)$', '$\\sin(2)$': '$\\sin(2)$' },
      misconceptions: {
        'Forgetting to multiply by the inner derivative.': 'உள் வகைக்கெழு 2-ஆல் பெருக்க மறந்தீர்கள்.',
        'Adding a minus sign that belongs to the derivative of cos.': 'cos-க்குரிய எதிர்மறை குறியைச் சேர்த்தீர்கள்.',
        'Treating x as a constant.': 'x-ஐ மாறிலியாகக் கருதினீர்கள்.',
      },
    },
  },
  'cal-lim-1': {
    'hi-IN': {
      prompt: '$\\displaystyle\\lim_{x \\to 0} \\frac{\\sin x}{x}$ का मान क्या है?',
      simple_hint: 'sin(0.01) और 0.01 की तुलना करें।',
      explanation_simple: 'बहुत छोटे कोणों के लिए $\\sin x$ और $x$ लगभग बराबर होते हैं, इसलिए इनका अनुपात $1$ की ओर जाता है।',
      options: { '$0$': '$0$', '$\\infty$': '$\\infty$', 'Undefined': 'अपरिभाषित', '$1$': '$1$' },
      misconceptions: {
        'Plugging in x = 0 on top only and ignoring the bottom.': 'सिर्फ ऊपर x = 0 रखकर नीचे वाले हर को भूल गए।',
        'Thinking dividing by something near zero always blows up.': 'यह सोचना कि 0 के पास की संख्या से भाग देने पर मान हमेशा अनंत होता है।',
        "Confusing 'not defined at 0' with 'no limit'.": '0 पर मान न होने को लिमिट न होना समझ लिया।',
      },
    },
    'mr-IN': {
      prompt: '$\\displaystyle\\lim_{x \\to 0} \\frac{\\sin x}{x}$ ची किंमत किती?',
      simple_hint: 'sin(0.01) आणि 0.01 यांची तुलना करा.',
      explanation_simple: 'खूप लहान कोनासाठी $\\sin x$ आणि $x$ जवळपास समान असतात, म्हणून त्यांचे गुणोत्तर $1$ येते.',
      options: { '$0$': '$0$', '$\\infty$': '$\\infty$', 'Undefined': 'अव्याख्यायित', '$1$': '$1$' },
      misconceptions: {
        'Plugging in x = 0 on top only and ignoring the bottom.': 'फक्त अंशात x = 0 ठेवले.',
        'Thinking dividing by something near zero always blows up.': 'शून्याजवळच्या संख्येने भागल्यास नेहमी अनंत येते असे मानणे.',
        "Confusing 'not defined at 0' with 'no limit'.": '0 वर किंमत नसणे म्हणजे मर्यादा नाही असे समजणे.',
      },
    },
    'ta-IN': {
      prompt: '$\\displaystyle\\lim_{x \\to 0} \\frac{\\sin x}{x}$ மதிப்பு என்ன?',
      simple_hint: 'sin(0.01) மற்றும் 0.01-ஐ ஒப்பிட்டுப் பாருங்கள்.',
      explanation_simple: 'மிகச் சிறிய கோணங்களுக்கு $\\sin x$ மற்றும் $x$ ஏறக்குறைய சமம்; எனவே விகிதம் $1$ ஆகும்.',
      options: { '$0$': '$0$', '$\\infty$': '$\\infty$', 'Undefined': 'வரையறுக்கப்படாதது', '$1$': '$1$' },
      misconceptions: {
        'Plugging in x = 0 on top only and ignoring the bottom.': 'மேலே மட்டும் x = 0 போட்டுப் பார்த்தீர்கள்.',
        'Thinking dividing by something near zero always blows up.': 'சுழிக்கு அருகில் வகுத்தால் எப்போதும் முடிவிலி வரும் என நினைத்தல்.',
        "Confusing 'not defined at 0' with 'no limit'.": '0-இல் வரையறுக்கப்படாததை limit இல்லை என நினைத்தல்.',
      },
    },
  },
  'cal-lim-2': {
    'hi-IN': {
      prompt: '$\\displaystyle\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2}$ का मान निकालें।',
      simple_hint: 'पहले ऊपर के अंश के गुणनखंड (factor) करें।',
      explanation_simple: '2 रखने पर $0/0$ आता है जो छिपा हुआ उत्तर है। गुणनखंड करें: $(x-2)(x+2)/(x-2) = x+2 \\to 4$।',
      options: { '$2$': '$2$', 'It does not exist': 'यह मौजूद नहीं है', '$4$': '$4$', '$0$': '$0$' },
      misconceptions: {
        'Reading 0/0 as zero.': '0/0 को शून्य पढ़ लिया।',
        'Cancelling incorrectly to get x.': 'गलत काटकर x ले आए।',
        'Thinking 0/0 always means the limit does not exist.': '0/0 आने पर लिमिट मौजूद ही नहीं है ऐसा मान लिया।',
      },
    },
    'mr-IN': {
      prompt: '$\\displaystyle\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2}$ सोडवा.',
      simple_hint: 'आधी अंशाचे अवयव (factors) पाडा.',
      explanation_simple: '$(x-2)(x+2)/(x-2) = x+2$. आता $x=2$ ठेवल्यास उत्तर $4$ येते.',
      options: { '$2$': '$2$', 'It does not exist': 'अस्तित्वात नाही', '$4$': '$4$', '$0$': '$0$' },
      misconceptions: {
        'Reading 0/0 as zero.': '0/0 म्हणजे शून्य मानले.',
        'Cancelling incorrectly to get x.': 'चुकीचे भाग देऊन x आणले.',
        'Thinking 0/0 always means the limit does not exist.': '0/0 म्हणजे मर्यादा नाही असे समजणे.',
      },
    },
    'ta-IN': {
      prompt: '$\\displaystyle\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2}$-ஐ மதிப்பிடுக.',
      simple_hint: 'முதலில் தொகுதியை காரணிப்படுத்துங்கள்.',
      explanation_simple: '$(x-2)(x+2)/(x-2) = x+2$. இதில் $x=2$ எனில் விடை $4$ கிடைக்கும்.',
      options: { '$2$': '$2$', 'It does not exist': 'இதற்கு மதிப்பு இல்லை', '$4$': '$4$', '$0$': '$0$' },
      misconceptions: {
        'Reading 0/0 as zero.': '0/0 என்பதை சுழி என நினைத்தீர்கள்.',
        'Cancelling incorrectly to get x.': 'தவறாக வெட்டி x என எடுத்தீர்கள்.',
        'Thinking 0/0 always means the limit does not exist.': '0/0 என்றால் limit இல்லை என நினைத்தல்.',
      },
    },
  },
  'cal-lim-3': {
    'hi-IN': {
      prompt: 'डेरिवेटिव $f\'(x)$ को किस रूप में परिभाषित किया जाता है?',
      simple_hint: 'ढलान = ऊंचाई / आधार, फिर आधार को शून्य के करीब ले जाएं।',
      explanation_simple: 'डेरिवेटिव दो बहुत करीब बिंदुओं के बीच की ढलान है जब तक कि वह स्पर्शरेखा (tangent) न बन जाए: $\\lim_{h\\to 0} \\frac{f(x+h)-f(x)}{h}$।',
      options: {
        '$\\lim_{h\\to 0} \\frac{f(x+h) - f(x)}{h}$': '$\\lim_{h\\to 0} \\frac{f(x+h) - f(x)}{h}$',
        '$f(x+h) - f(x)$': '$f(x+h) - f(x)$',
        '$\\int f(x)\\,dx$': '$\\int f(x)\\,dx$',
        '$\\frac{f(x)}{x}$': '$\\frac{f(x)}{x}$',
      },
      misconceptions: {
        'Forgetting to divide by h (that is only the rise).': 'h से भाग देना भूल गए।',
        'Using an average ratio from the origin.': 'मूल बिंदु से औसत अनुपात ले लिया।',
        'Confusing differentiation with integration.': 'डिफरेंशिएशन को इंटीग्रेशन से मिला दिया।',
      },
    },
    'mr-IN': {
      prompt: 'डेरिव्हेटिव्ह $f\'(x)$ ची व्याख्या काय आहे?',
      simple_hint: 'उतार = उंचीतील बदल / आडवा बदल.',
      explanation_simple: 'दोन बिंदू जवळ येत असतानाचा स्पर्शरेषेचा उतार म्हणजे डेरिव्हेटिव्ह: $\\lim_{h\\to 0} \\frac{f(x+h)-f(x)}{h}$.',
      options: {
        '$\\lim_{h\\to 0} \\frac{f(x+h) - f(x)}{h}$': '$\\lim_{h\\to 0} \\frac{f(x+h) - f(x)}{h}$',
        '$f(x+h) - f(x)$': '$f(x+h) - f(x)$',
        '$\\int f(x)\\,dx$': '$\\int f(x)\\,dx$',
        '$\\frac{f(x)}{x}$': '$\\frac{f(x)}{x}$',
      },
      misconceptions: {
        'Forgetting to divide by h (that is only the rise).': 'h ने भागायचे विसरलात.',
        'Using an average ratio from the origin.': 'मूळ बिंदूपासूनचे गुणोत्तर वापरले.',
        'Confusing differentiation with integration.': 'डेरिव्हेटिव्ह आणि इंटीग्रेशनची गल्लत.',
      },
    },
    'ta-IN': {
      prompt: 'வகைக்கெழு $f\'(x)$ எவ்வாறு வரையறுக்கப்படுகிறது?',
      simple_hint: 'சாய்வு = உயரம் / அடிப்பகுதி, பின்னர் அடிப்பகுதியை சுழியாக்குங்கள்.',
      explanation_simple: 'இரு புள்ளிகள் மிக அருகில் வரும்போது கிடைக்கும் தொடுகோட்டின் சாய்வே வகைக்கெழு: $\\lim_{h\\to 0} \\frac{f(x+h)-f(x)}{h}$.',
      options: {
        '$\\lim_{h\\to 0} \\frac{f(x+h) - f(x)}{h}$': '$\\lim_{h\\to 0} \\frac{f(x+h) - f(x)}{h}$',
        '$f(x+h) - f(x)$': '$f(x+h) - f(x)$',
        '$\\int f(x)\\,dx$': '$\\int f(x)\\,dx$',
        '$\\frac{f(x)}{x}$': '$\\frac{f(x)}{x}$',
      },
      misconceptions: {
        'Forgetting to divide by h (that is only the rise).': 'h-ஆல் வகுக்க மறந்தீர்கள்.',
        'Using an average ratio from the origin.': 'ஆதிப்புள்ளியிலிருந்து சராசரி விகிதம் எடுத்தீர்கள்.',
        'Confusing differentiation with integration.': 'வகைக்கெழுவைத் தொகையிடலுடன் குழப்பிக்கொண்டீர்கள்.',
      },
    },
  },
  'cal-lim-4': {
    'hi-IN': {
      prompt: 'एक कार 2 घंटे में 120 किमी चलती है। एक पल उसका स्पीडोमीटर 80 किमी/घंटा दिखाता है। यह 80 किमी/घंटा क्या है?',
      simple_hint: 'कौन-सा मान एक पल की तस्वीर है और कौन-सा पूरी यात्रा का?',
      explanation_simple: 'औसत चाल कुल दूरी ÷ समय (60 किमी/घंटा) है। स्पीडोमीटर इसी पल की तात्क्षणिक चाल (instantaneous speed) दिखाता है।',
      options: {
        'The total distance': 'कुल दूरी',
        'The instantaneous speed': 'तात्क्षणिक चाल (Instantaneous speed)',
        'The average speed': 'औसत चाल',
        'The acceleration': 'त्वरण (Acceleration)',
      },
      misconceptions: {
        'Mixing the trip average with the speedometer reading.': 'पूरी यात्रा की औसत चाल को स्पीडोमीटर रीडिंग से मिला दिया।',
        'Confusing a rate with an amount.': 'दर और कुल दूरी की गल्लत।',
        'Confusing speed with change of speed.': 'चाल और त्वरण को एक समझ लिया।',
      },
    },
    'mr-IN': {
      prompt: 'एक कार 2 तासांत 120 किमी जाते. एका क्षणी स्पीडोमीटर 80 किमी/तास दाखवतो. ही 80 किमी/तास किंमत म्हणजे:',
      simple_hint: 'एका क्षणाचा वेग आणि संपूर्ण प्रवासाचा वेग यातील फरक पहा.',
      explanation_simple: 'सरासरी वेग 60 किमी/तास आहे; स्पीडोमीटर त्या क्षणाचा तात्कालिक वेग (instantaneous speed) दाखवतो.',
      options: {
        'The total distance': 'एकूण अंतर',
        'The instantaneous speed': 'तात्कालिक वेग (Instantaneous speed)',
        'The average speed': 'सरासरी वेग',
        'The acceleration': 'त्वरण',
      },
      misconceptions: {
        'Mixing the trip average with the speedometer reading.': 'सरासरी वेग आणि स्पीडोमीटरची गल्लत.',
        'Confusing a rate with an amount.': 'दर आणि अंतर एकत्र केले.',
        'Confusing speed with change of speed.': 'वेग आणि त्वरण एकत्र केले.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு கார் 2 மணி நேரத்தில் 120 கி.மீ செல்கிறது. ஒரு கணத்தில் அதன் வேகமானி 80 கி.மீ/மணி எனக் காட்டுகிறது. அந்த 80 கி.மீ/மணி என்பது:',
      simple_hint: 'எது ஒரு கணத்தின் அளவு, எது முழு பயணத்தின் அளவு?',
      explanation_simple: 'சராசரி வேகம் 60 கி.மீ/மணி; வேகமானி காட்டுவது அந்தக் கணத்தின் உடனடி வேகம் (instantaneous speed).',
      options: {
        'The total distance': 'மொத்த தூரம்',
        'The instantaneous speed': 'உடனடி வேகம் (Instantaneous speed)',
        'The average speed': 'சராசரி வேகம்',
        'The acceleration': 'முடுக்கம்',
      },
      misconceptions: {
        'Mixing the trip average with the speedometer reading.': 'பயண சராசரியை வேகமானியுடன் குழப்பிக்கொண்டீர்கள்.',
        'Confusing a rate with an amount.': 'விகிதத்தைத் தூரத்துடன் குழப்புதல்.',
        'Confusing speed with change of speed.': 'வேகத்தை முடுக்கத்துடன் குழப்புதல்.',
      },
    },
  },
  'cal-kin-1': {
    'hi-IN': {
      prompt: 'एक वस्तु विराम से शुरू होकर $5\\,s$ तक $2\\,m/s^2$ के त्वरण से चलती है। वह कितनी दूरी तय करेगी?',
      simple_hint: 'u = 0 के साथ s = ut + ½at² लगाएं।',
      explanation_simple: 'विराम से शुरू होने पर दूरी $= \\frac{1}{2} a t^2 = \\frac{1}{2} \\times 2 \\times 25 = 25\\,m$।',
      options: { '$25\\,m$': '$25\\,m$', '$5\\,m$': '$5\\,m$', '$50\\,m$': '$50\\,m$', '$10\\,m$': '$10\\,m$' },
      misconceptions: {
        'Using a·t (that is the final speed, not distance).': 'a·t निकाल दिया (वह अंतिम वेग है, दूरी नहीं)।',
        'Forgetting the ½ in ½at².': '½at² में ½ लगाना भूल गए।',
        'Using t alone.': 'केवल समय t चुन लिया।',
      },
    },
    'mr-IN': {
      prompt: 'एक वस्तू स्थिर स्थितीतून सुरू होऊन $5\\,s$ साठी $2\\,m/s^2$ त्वरणाने जाते. ती किती अंतर कापेल?',
      simple_hint: 'u = 0 घेऊन s = ut + ½at² वापरा.',
      explanation_simple: 'अंतर $= \\frac{1}{2} a t^2 = \\frac{1}{2} \\times 2 \\times 25 = 25\\,m$.',
      options: { '$25\\,m$': '$25\\,m$', '$5\\,m$': '$5\\,m$', '$50\\,m$': '$50\\,m$', '$10\\,m$': '$10\\,m$' },
      misconceptions: {
        'Using a·t (that is the final speed, not distance).': 'a·t वापरले (तो अंतिम वेग आहे).',
        'Forgetting the ½ in ½at².': '½ विसरलात.',
        'Using t alone.': 'फक्त t वापरले.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு பொருள் ஓய்விலிருந்து தொடங்கி $2\\,m/s^2$ முடுக்கத்துடன் $5\\,s$ பயணிக்கிறது. அது கடக்கும் தூரம் என்ன?',
      simple_hint: 'u = 0 உடன் s = ut + ½at² பயன்படுத்தவும்.',
      explanation_simple: 'தூரம் $= \\frac{1}{2} a t^2 = \\frac{1}{2} \\times 2 \\times 25 = 25\\,m$.',
      options: { '$25\\,m$': '$25\\,m$', '$5\\,m$': '$5\\,m$', '$50\\,m$': '$50\\,m$', '$10\\,m$': '$10\\,m$' },
      misconceptions: {
        'Using a·t (that is the final speed, not distance).': 'a·t பயன்படுத்தினீர்கள் (அது இறுதி வேகம்).',
        'Forgetting the ½ in ½at².': '½-ஐ மறந்துவிட்டீர்கள்.',
        'Using t alone.': 't-ஐ மட்டும் எடுத்தீர்கள்.',
      },
    },
  },
  'cal-kin-2': {
    'hi-IN': {
      prompt: '$45^\\circ$ कोण पर फेंका गया प्रक्षेप्य (बिना हवा के प्रतिरोध के) क्षैतिज रूप से सबसे दूर क्यों जाता है?',
      simple_hint: 'वह कोण खोजें जो sin(2θ) को अधिकतम बनाता है।',
      explanation_simple: 'क्षैतिज परास $R = u^2 \\sin(2\\theta)/g$ है। $45^\\circ$ पर $\\sin(90^\\circ) = 1$ यानी अधिकतम होता है।',
      options: {
        'Because time of flight is minimum': 'क्योंकि उड़ान का समय न्यूनतम होता है',
        'Because $\\sin(2\\theta)$ becomes $0$': 'क्योंकि $\\sin(2\\theta)$ शून्य हो जाता है',
        'Because $\\sin(2\\theta)$ becomes $1$': 'क्योंकि $\\sin(2\\theta)$ का मान $1$ हो जाता है',
        'Because $\\cos\\theta$ becomes $0$': 'क्योंकि $\\cos\\theta$ शून्य हो जाता है',
      },
      misconceptions: {
        'Mixing up the maximum and the zero of sine.': 'sine के अधिकतम (1) और शून्य (0) को आपस में मिला दिया।',
        'Using cos θ = 0, which means a vertical launch with zero range.': 'cos θ = 0 मतलब सीधा ऊपर फेंकना (दूरी 0)।',
        'Thinking shorter flight time means longer range.': 'कम समय को ज़्यादा दूरी मान लिया।',
      },
    },
    'mr-IN': {
      prompt: '$45^\\circ$ कोनातून फेकलेला प्रक्षेप्य आडव्या दिशेने सर्वात लांब का जातो?',
      simple_hint: 'sin(2θ) जास्तीत जास्त करणारा कोन शोधा.',
      explanation_simple: 'पल्ला $R = u^2 \\sin(2\\theta)/g$ असतो. $45^\\circ$ ला $\\sin(90^\\circ) = 1$ मिळतो, जो सर्वाधिक आहे.',
      options: {
        'Because time of flight is minimum': 'उड्डाण वेळ किमान असतो म्हणून',
        'Because $\\sin(2\\theta)$ becomes $0$': '$\\sin(2\\theta)$ शून्य होतो म्हणून',
        'Because $\\sin(2\\theta)$ becomes $1$': '$\\sin(2\\theta)$ चे मूल्य $1$ होते म्हणून',
        'Because $\\cos\\theta$ becomes $0$': '$\\cos\\theta$ शून्य होतो म्हणून',
      },
      misconceptions: {
        'Mixing up the maximum and the zero of sine.': 'sine चे कमाल आणि शून्य मूल्य एकत्र केले.',
        'Using cos θ = 0, which means a vertical launch with zero range.': 'cos θ = 0 म्हणजे सरळ वर फेकणे.',
        'Thinking shorter flight time means longer range.': 'कमी वेळ म्हणजे जास्त पल्ला असे वाटणे.',
      },
    },
    'ta-IN': {
      prompt: '$45^\\circ$ கோணத்தில் எறியப்படும் பொருள் (காற்றுத் தடை இல்லாமல்) கிடைமட்டத்தில் ஏன் அதிக தூரம் செல்கிறது?',
      simple_hint: 'sin(2θ)-ஐ அதிகபட்சமாக்கும் கோணத்தைக் கண்டறியுங்கள்.',
      explanation_simple: 'வீச்சு $R = u^2 \\sin(2\\theta)/g$. $45^\\circ$-இல் $\\sin(90^\\circ) = 1$ என அதிகபட்ச மதிப்பைப் பெறுகிறது.',
      options: {
        'Because time of flight is minimum': 'பறக்கும் நேரம் குறைவு என்பதால்',
        'Because $\\sin(2\\theta)$ becomes $0$': '$\\sin(2\\theta)$ மதிப்பு $0$ ஆவதால்',
        'Because $\\sin(2\\theta)$ becomes $1$': '$\\sin(2\\theta)$ மதிப்பு $1$ ஆவதால்',
        'Because $\\cos\\theta$ becomes $0$': '$\\cos\\theta$ மதிப்பு $0$ ஆவதால்',
      },
      misconceptions: {
        'Mixing up the maximum and the zero of sine.': 'sine-இன் அதிகபட்சத்தையும் சுழியையும் குழப்பிக்கொண்டீர்கள்.',
        'Using cos θ = 0, which means a vertical launch with zero range.': 'cos θ = 0 என்றால் செங்குத்தாக எறிதல்.',
        'Thinking shorter flight time means longer range.': 'குறைந்த நேரம் அதிக தூரம் தரும் என நினைத்தல்.',
      },
    },
  },
  'cal-kin-3': {
    'hi-IN': {
      prompt: 'एक कार $5\\,s$ में समान रूप से $20\\,m/s$ से रुकने तक धीमी होती है। ब्रेक लगाने में वह कितनी दूरी तय करेगी?',
      simple_hint: 'समान त्वरण में औसत वेग = (u + v)/2।',
      explanation_simple: 'औसत वेग $(20 + 0)/2 = 10\\,m/s$ है, तो दूरी $= 10 \\times 5 = 50\\,m$।',
      options: { '$25\\,m$': '$25\\,m$', '$100\\,m$': '$100\\,m$', '$4\\,m$': '$4\\,m$', '$50\\,m$': '$50\\,m$' },
      misconceptions: {
        'Using the initial speed for the whole time.': 'पूरे समय के लिए शुरुआती वेग ही मान लिया।',
        'Halving the answer twice.': 'उत्तर को दो बार आधा कर दिया।',
        'Computing the deceleration instead of the distance.': 'दूरी की जगह मंदन (deceleration) निकाल दिया।',
      },
    },
    'mr-IN': {
      prompt: 'एक कार $5\\,s$ मध्ये एकसमान वेगाने $20\\,m/s$ वरून थांबते. ब्रेक लावताना ती किती अंतर कापेल?',
      simple_hint: 'सरासरी वेग = (u + v)/2.',
      explanation_simple: 'सरासरी वेग $(20 + 0)/2 = 10\\,m/s$, म्हणून अंतर $= 10 \\times 5 = 50\\,m$.',
      options: { '$25\\,m$': '$25\\,m$', '$100\\,m$': '$100\\,m$', '$4\\,m$': '$4\\,m$', '$50\\,m$': '$50\\,m$' },
      misconceptions: {
        'Using the initial speed for the whole time.': 'पूर्ण वेळेसाठी सुरुवातीचाच वेग वापरला.',
        'Halving the answer twice.': 'दोनदा निम्मे केले.',
        'Computing the deceleration instead of the distance.': 'अंतराऐवजी मंदन काढले.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு கார் $20\\,m/s$ வேகத்திலிருந்து சீராகக் குறைந்து $5\\,s$-இல் நிற்கிறது. பிரேக் போடும்போது அது எவ்வளவு தூரம் செல்லும்?',
      simple_hint: 'சராசரி திசைவேகம் = (u + v)/2.',
      explanation_simple: 'சராசரி வேகம் $(20 + 0)/2 = 10\\,m/s$; எனவே தூரம் $= 10 \\times 5 = 50\\,m$.',
      options: { '$25\\,m$': '$25\\,m$', '$100\\,m$': '$100\\,m$', '$4\\,m$': '$4\\,m$', '$50\\,m$': '$50\\,m$' },
      misconceptions: {
        'Using the initial speed for the whole time.': 'முழு நேரத்திற்கும் ஆரம்ப வேகத்தைப் பயன்படுத்தினீர்கள்.',
        'Halving the answer twice.': 'இருமுறை பாதியாக்கினீர்கள்.',
        'Computing the deceleration instead of the distance.': 'தூரத்திற்குப் பதிலாக எதிர்முடுக்கத்தைக் கணக்கிட்டீர்கள்.',
      },
    },
  },
  'cal-kin-4': {
    'hi-IN': {
      prompt: 'वेग–समय (velocity–time) ग्राफ धनात्मक ढलान वाली एक सीधी रेखा है। यह गति कैसी है?',
      simple_hint: 'v–t की ढलान = त्वरण।',
      explanation_simple: 'v–t ग्राफ की ढलान त्वरण बताती है। सीधी धनात्मक रेखा का मतलब है एकसमान त्वरण (uniformly accelerated)।',
      options: {
        'At rest': 'विराम में',
        'Uniformly decelerated': 'समान रूप से मंदित',
        'Uniform velocity': 'एकसमान वेग',
        'Uniformly accelerated': 'एकसमान त्वरित (Uniformly accelerated)',
      },
      misconceptions: {
        'Confusing a v–t graph with an x–t graph.': 'v–t ग्राफ को x–t ग्राफ समझ लिया।',
        'Thinking a straight line always means constant velocity.': 'सीधी रेखा का मतलब हमेशा स्थिर वेग मान लेना।',
        'Misreading the sign of the slope.': 'ढलान का चिह्न गलत पढ़ लिया।',
      },
    },
    'mr-IN': {
      prompt: 'वेग–वेळ (v–t) आलेख धन उताराची सरळ रेषा आहे. ही गती कशी आहे?',
      simple_hint: 'v–t चा उतार = त्वरण.',
      explanation_simple: 'सरळ धन उतार म्हणजे वेग सतत समान दराने वाढतोय—म्हणजे एकसमान त्वरित गती.',
      options: {
        'At rest': 'स्थिर',
        'Uniformly decelerated': 'एकसमान मंदित',
        'Uniform velocity': 'एकसमान वेग',
        'Uniformly accelerated': 'एकसमान त्वरित (Uniformly accelerated)',
      },
      misconceptions: {
        'Confusing a v–t graph with an x–t graph.': 'v–t आणि x–t आलेखाची गल्लत.',
        'Thinking a straight line always means constant velocity.': 'सरळ रेषा म्हणजे स्थिर वेग असे मानणे.',
        'Misreading the sign of the slope.': 'उताराचे चिन्ह चुकीचे वाचले.',
      },
    },
    'ta-IN': {
      prompt: 'திசைவேகம்–நேரம் (v–t) வரைபடம் நேர்மறை சாய்வு கொண்ட நேர்க்கோடாக இருந்தால், அந்த இயக்கம்:',
      simple_hint: 'v–t வரைபடத்தின் சாய்வு = முடுக்கம்.',
      explanation_simple: 'சாய்வு மாறாமல் நேர்மறையாக இருப்பதால் இது சீரான முடுக்க இயக்கம் (uniformly accelerated) ஆகும்.',
      options: {
        'At rest': 'ஓய்வு நிலையில்',
        'Uniformly decelerated': 'சீரான எதிர்முடுக்கம்',
        'Uniform velocity': 'சீரான திசைவேகம்',
        'Uniformly accelerated': 'சீரான முடுக்கம் (Uniformly accelerated)',
      },
      misconceptions: {
        'Confusing a v–t graph with an x–t graph.': 'v–t வரைபடத்தை x–t வரைபடத்துடன் குழப்பிக்கொண்டீர்கள்.',
        'Thinking a straight line always means constant velocity.': 'நேர்க்கோடு என்றால் மாறா வேகம் என நினைத்தல்.',
        'Misreading the sign of the slope.': 'சாய்வின் குறியைத் தவறாகப் படித்தீர்கள்.',
      },
    },
  },
  'cal-kin-5': {
    'hi-IN': {
      prompt: 'एक कण विराम से $a(t) = 2t$ त्वरण के साथ चलना शुरू करता है। $t = 3\\,s$ पर उसका वेग क्या होगा?',
      simple_hint: 'a(t) को 0 से 3 तक इंटीग्रेट करें।',
      explanation_simple: 'वेग त्वरण का इंटीग्रल है: $v = \\int 2t\\,dt = t^2$। $t = 3$ पर $v = 9\\,m/s$ होगा।',
      options: { '$3\\,m/s$': '$3\\,m/s$', '$18\\,m/s$': '$18\\,m/s$', '$9\\,m/s$': '$9\\,m/s$', '$6\\,m/s$': '$6\\,m/s$' },
      misconceptions: {
        'Using the acceleration value a(3) = 6 as if it were the velocity.': 'त्वरण a(3) = 6 को ही वेग समझ लिया।',
        'Using t itself.': 'सिर्फ t का मान रख दिया।',
        'Using a(3) × t = 6 × 3 (only valid for constant acceleration).': 'बदलते त्वरण में भी स्थिर त्वरण का सूत्र a × t लगा दिया।',
      },
    },
    'mr-IN': {
      prompt: 'एक कण स्थिर स्थितीतून $a(t) = 2t$ त्वरणाने सुरू होतो. $t = 3\\,s$ वेळी त्याचा वेग किती?',
      simple_hint: 'a(t) चे 0 ते 3 दरम्यान इंटीग्रेशन करा.',
      explanation_simple: 'वेग म्हणजे त्वरणाचे इंटीग्रेशन: $v = \\int 2t\\,dt = t^2$. $t = 3$ ला $v = 9\\,m/s$.',
      options: { '$3\\,m/s$': '$3\\,m/s$', '$18\\,m/s$': '$18\\,m/s$', '$9\\,m/s$': '$9\\,m/s$', '$6\\,m/s$': '$6\\,m/s$' },
      misconceptions: {
        'Using the acceleration value a(3) = 6 as if it were the velocity.': 'त्वरण 6 लाच वेग मानले.',
        'Using t itself.': 'फक्त t वापरला.',
        'Using a(3) × t = 6 × 3 (only valid for constant acceleration).': 'बदलत्या त्वरणात स्थिर त्वरणाचे सूत्र वापरले.',
      },
    },
    'ta-IN': {
      prompt: 'ஒரு துகள் ஓய்விலிருந்து $a(t) = 2t$ முடுக்கத்துடன் தொடங்குகிறது. $t = 3\\,s$-இல் அதன் திசைவேகம் என்ன?',
      simple_hint: 'a(t)-ஐ 0 முதல் 3 வரை தொகையீடு (integrate) செய்யவும்.',
      explanation_simple: 'திசைவேகம் $v = \\int 2t\\,dt = t^2$. எனவே $t = 3$-இல் $v = 9\\,m/s$.',
      options: { '$3\\,m/s$': '$3\\,m/s$', '$18\\,m/s$': '$18\\,m/s$', '$9\\,m/s$': '$9\\,m/s$', '$6\\,m/s$': '$6\\,m/s$' },
      misconceptions: {
        'Using the acceleration value a(3) = 6 as if it were the velocity.': 'முடுக்கம் a(3)=6-ஐ திசைவேகமாக எடுத்துக்கொண்டீர்கள்.',
        'Using t itself.': 't-ஐ மட்டுமே பயன்படுத்தினீர்கள்.',
        'Using a(3) × t = 6 × 3 (only valid for constant acceleration).': 'மாறும் முடுக்கத்திற்கு மாறா முடுக்க சூத்திரத்தைப் பயன்படுத்தினீர்கள்.',
      },
    },
  },
};
