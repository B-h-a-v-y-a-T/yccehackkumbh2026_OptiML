export type LearningLanguage = 'en-IN' | 'hi-IN' | 'mr-IN' | 'ta-IN';

export const LEARNING_LANGUAGES: Array<{ code: LearningLanguage; short: string; label: string; native: string }> = [
  { code: 'en-IN', short: 'EN', label: 'English', native: 'English' },
  { code: 'hi-IN', short: 'HI', label: 'Hindi / Hinglish', native: 'हिन्दी' },
  { code: 'mr-IN', short: 'MR', label: 'Marathi', native: 'मराठी' },
  { code: 'ta-IN', short: 'TA', label: 'Tamil', native: 'தமிழ்' },
];

export interface LearningUiStrings {
  testEyebrow: string;
  testTitle: string;
  testSub: string;
  weakFlagged: string;
  lastConfusion: string;
  quickDiag: string;
  quickDiagDesc: string;
  start6Q: string;
  topicPractice: string;
  topicPracticeDesc: string;
  practiceBtn: string;
  weakRetest: string;
  weakRetestDesc: string;
  verifyWeak: string;
  run3Q: string;
  subjectFilter: string;
  difficultyLabel: string;
  quizStyleLabel: string;
  voiceQuiz: string;
  classicQuiz: string;
  listen: string;
  stopVoice: string;
  hintBtn: string;
  hideHint: string;
  hintPrefix: string;
  nextQ: string;
  submitDiag: string;
  exitBtn: string;
  questionCounter: (cur: number, total: number) => string;
  diagComplete: string;
  retestComplete: string;
  scoreLabel: string;
  viewMasteryBtn: string;
  newTestBtn: string;
  masteryLabel: string;
  nextDiffLabel: string;
  detectedMiscLabel: string;
  explainVoiceBtn: string;
  reviewTitle: string;
  trippedUpLabel: string;
  sqliteLive: string;
  offlineStore: string;
  masteryEyebrow: string;
  masteryTitle: string;
  masterySub: string;
  resetDemo: string;
  kpiOverall: string;
  kpiWeak: string;
  kpiMastered: string;
  kpiTests: string;
  nextStep: string;
  startRemediation: string;
  retest3Q: string;
  takeDiagnostic: string;
  topicGridTitle: string;
  noMasteryYet: string;
  launchDiagBtn: string;
  simplifyAction: string;
  reviewAction: string;
  trajectoryTitle: string;
  trajectorySub: string;
  trajectoryEmpty: string;
  eventLogTitle: string;
  eventLogEmpty: string;
  dueNow: string;
  notScheduled: string;
  optionWord: (letter: string) => string;
  retestSummaryWeak: (topic: string) => string;
  retestSummaryStrong: string;
}

export const LEARNING_UI: Record<LearningLanguage, LearningUiStrings> = {
  'en-IN': {
    testEyebrow: 'Adaptive Assessment',
    testTitle: 'Test Mode & Weak-Topic Detection',
    testSub: 'Diagnose conceptual gaps in seconds. Any weak topic opens in Live Studio with simplified analogies and a 3-question verification retest.',
    weakFlagged: 'Weak Topics Flagged',
    lastConfusion: 'Last confusion:',
    quickDiag: 'Quick Diagnostic',
    quickDiagDesc: '6 mixed questions spanning DSA, Circuits, Linear Algebra, and Calculus to pinpoint weak spots.',
    start6Q: 'Start 6-Q Check',
    topicPractice: 'Topic Practice',
    topicPracticeDesc: 'Targeted 5-question drill on your chosen STEM subject and difficulty level below.',
    practiceBtn: 'Practice',
    weakRetest: 'Weak-Topic Retest',
    weakRetestDesc: 'Short 3-question verification loop prioritizing your lowest-mastery concepts.',
    verifyWeak: 'Verify Weak Topic',
    run3Q: 'Run 3-Q Check',
    subjectFilter: 'Subject Filter',
    difficultyLabel: 'Difficulty',
    quizStyleLabel: 'Quiz Style',
    voiceQuiz: 'Voice Quiz',
    classicQuiz: 'Classic Tap',
    listen: 'Listen',
    stopVoice: 'Stop',
    hintBtn: 'Need a Simple Hint?',
    hideHint: 'Hide Hint',
    hintPrefix: 'Hint: ',
    nextQ: 'Next Question',
    submitDiag: 'Submit & Diagnose',
    exitBtn: 'Exit',
    questionCounter: (c, t) => `Question ${c} / ${t}`,
    diagComplete: 'Diagnostic Complete',
    retestComplete: 'Verification Retest Complete',
    scoreLabel: 'Score:',
    viewMasteryBtn: 'View Mastery Loop',
    newTestBtn: 'New Test',
    masteryLabel: 'Mastery:',
    nextDiffLabel: 'Next difficulty:',
    detectedMiscLabel: 'Detected misconception: ',
    explainVoiceBtn: 'Explain in Simple Words (Voice Tutor)',
    reviewTitle: 'Plain-Words Question Review',
    trippedUpLabel: 'Why it tripped you up:',
    sqliteLive: 'SQLite DB Live',
    offlineStore: 'Offline Demo Store',
    masteryEyebrow: 'Self-Learning Feedback Loop',
    masteryTitle: 'Mastery & Retention',
    masterySub: 'Every test, simplified voice remediation, and 3-question retest updates your spaced-repetition mastery graph.',
    resetDemo: 'Reset Demo',
    kpiOverall: 'Overall Mastery',
    kpiWeak: 'Weak Topics',
    kpiMastered: 'Mastered',
    kpiTests: 'Tests Completed',
    nextStep: 'Recommended Next Step',
    startRemediation: 'Start Voice Remediation',
    retest3Q: '3-Q Retest',
    takeDiagnostic: 'Take Diagnostic',
    topicGridTitle: 'Topic Mastery Grid',
    noMasteryYet: 'No mastery data yet. Complete a quick test to populate your topic grid.',
    launchDiagBtn: 'Launch Quick Diagnostic',
    simplifyAction: 'Simplify →',
    reviewAction: 'Review →',
    trajectoryTitle: 'Mastery Loop Trajectory',
    trajectorySub: 'Tracks how tests and voice remediation shift your mastery over time.',
    trajectoryEmpty: 'Complete a test to visualize your feedback loop curve.',
    eventLogTitle: 'Feedback Event Log',
    eventLogEmpty: 'No loop events yet.',
    dueNow: 'Due now',
    notScheduled: 'Not scheduled',
    optionWord: (l) => `Option ${l}:`,
    retestSummaryWeak: (topic) => `Focus on ${topic} in simplified voice mode first, then take a 3-question verification retest.`,
    retestSummaryStrong: 'Strong mastery across all tested topics! Ready for harder practice.',
  },
  'hi-IN': {
    testEyebrow: 'अनुकूली मूल्यांकन (Adaptive Test)',
    testTitle: 'टेस्ट मोड और कमज़ोर टॉपिक पहचान',
    testSub: 'कुछ ही सेकंड में अपनी कमज़ोरी पहचानें। कोई भी कमज़ोर टॉपिक सीधे Live Studio में आसान उदाहरणों और 3-सवालों के री-टेस्ट के साथ खुलता है।',
    weakFlagged: 'कमज़ोर टॉपिक चिह्नित',
    lastConfusion: 'पिछली उलझन:',
    quickDiag: 'त्वरित जांच (Diagnostic)',
    quickDiagDesc: 'DSA, Circuits, Linear Algebra और Calculus के 6 मिले-जुले सवालों से कमज़ोर टॉपिक खोजें।',
    start6Q: '6 सवालों की जांच शुरू करें',
    topicPractice: 'टॉपिक प्रैक्टिस',
    topicPracticeDesc: 'नीचे चुने गए विषय और कठिनाई स्तर पर 5 सवालों का अभ्यास करें।',
    practiceBtn: 'अभ्यास करें:',
    weakRetest: 'कमज़ोर टॉपिक री-टेस्ट',
    weakRetestDesc: 'सबसे कम mastery वाले टॉपिक पर 3 सवालों का छोटा सत्यापन टेस्ट।',
    verifyWeak: 'कमज़ोर टॉपिक जांचें',
    run3Q: '3 सवालों का री-टेस्ट',
    subjectFilter: 'विषय चुनें',
    difficultyLabel: 'कठिनाई स्तर',
    quizStyleLabel: 'टेस्ट का तरीका',
    voiceQuiz: 'वॉइस क्विज़',
    classicQuiz: 'टैप मोड',
    listen: 'सुनें',
    stopVoice: 'रोकें',
    hintBtn: 'आसान हिंट चाहिए?',
    hideHint: 'हिंट छुपाएं',
    hintPrefix: 'हिंट: ',
    nextQ: 'अगला सवाल',
    submitDiag: 'सबमिट करें और विश्लेषण देखें',
    exitBtn: 'बाहर निकलें',
    questionCounter: (c, t) => `सवाल ${c} / ${t}`,
    diagComplete: 'जांच पूरी हुई',
    retestComplete: 'सत्यापन री-टेस्ट पूरा हुआ',
    scoreLabel: 'स्कोर:',
    viewMasteryBtn: 'मास्टरी लूप देखें',
    newTestBtn: 'नया टेस्ट',
    masteryLabel: 'मास्टरी:',
    nextDiffLabel: 'अगला स्तर:',
    detectedMiscLabel: 'पहचानी गई गलतफ़हमी: ',
    explainVoiceBtn: 'आसान शब्दों में समझें (Voice Tutor)',
    reviewTitle: 'आसान शब्दों में सवालों की समीक्षा',
    trippedUpLabel: 'गलती क्यों हुई:',
    sqliteLive: 'SQLite DB लाइव',
    offlineStore: 'ऑफलाइन डेमो स्टोर',
    masteryEyebrow: 'स्व-शिक्षण फीडबैक लूप',
    masteryTitle: 'मास्टरी और रिवीज़न',
    masterySub: 'हर टेस्ट, आसान वॉइस ट्यूटर और 3-सवालों का री-टेस्ट आपकी मास्टरी को अपडेट करता है।',
    resetDemo: 'डेमो रीसेट',
    kpiOverall: 'कुल मास्टरी',
    kpiWeak: 'कमज़ोर टॉपिक',
    kpiMastered: 'मजबूत टॉपिक',
    kpiTests: 'पूरे हुए टेस्ट',
    nextStep: 'अगला सुझावित कदम',
    startRemediation: 'आसान वॉइस ट्यूटर शुरू करें',
    retest3Q: '3 सवालों का री-टेस्ट',
    takeDiagnostic: 'जांच टेस्ट दें',
    topicGridTitle: 'टॉपिक मास्टरी ग्रिड',
    noMasteryYet: 'अभी कोई मास्टरी डेटा नहीं है। ग्रिड भरने के लिए एक छोटा टेस्ट दें।',
    launchDiagBtn: 'त्वरित जांच शुरू करें',
    simplifyAction: 'आसान भाषा में सीखें →',
    reviewAction: 'दोहराएं →',
    trajectoryTitle: 'मास्टरी लूप ग्राफ',
    trajectorySub: 'दिखाता है कि टेस्ट और वॉइस ट्यूटर से आपकी समझ कैसे बढ़ी।',
    trajectoryEmpty: 'फीडबैक लूप ग्राफ देखने के लिए एक टेस्ट पूरा करें।',
    eventLogTitle: 'फीडबैक गतिविधि लॉग',
    eventLogEmpty: 'अभी कोई गतिविधि नहीं है।',
    dueNow: 'अभी दोहराएं',
    notScheduled: 'निर्धारित नहीं',
    optionWord: (l) => `विकल्प ${l}:`,
    retestSummaryWeak: (topic) => `पहले ${topic} को आसान वॉइस मोड में समझें, फिर 3-सवालों का सत्यापन री-टेस्ट दें।`,
    retestSummaryStrong: 'सभी जांचे गए टॉपिक पर शानदार पकड़! अब कठिन अभ्यास के लिए तैयार हैं।',
  },
  'mr-IN': {
    testEyebrow: 'अ‍ॅडॅप्टिव्ह चाचणी (Adaptive Test)',
    testTitle: 'टेस्ट मोड आणि कमकुवत विषय ओळख',
    testSub: 'काही सेकंदांत संकल्पनातील त्रुटी शोधा. कोणताही कमकुवत विषय थेट Live Studio मध्ये सोप्या उदाहरणांसह आणि ३ प्रश्नांच्या री-टेस्टसह उघडतो.',
    weakFlagged: 'कमकुवत विषय आढळले',
    lastConfusion: 'मागील गोंधळ:',
    quickDiag: 'झटपट निदान (Diagnostic)',
    quickDiagDesc: 'DSA, Circuits, Linear Algebra आणि Calculus मधील ६ प्रश्नांतून कमकुवत घटक शोधा.',
    start6Q: '६ प्रश्नांची चाचणी सुरू करा',
    topicPractice: 'टॉपिक सराव',
    topicPracticeDesc: 'निवडलेल्या विषयावर आणि काठिण्य पातळीवर ५ प्रश्नांचा सराव करा.',
    practiceBtn: 'सराव:',
    weakRetest: 'कमकुवत घटक री-टेस्ट',
    weakRetestDesc: 'सर्वात कमी mastery असलेल्या विषयावर ३ प्रश्नांची पडताळणी चाचणी.',
    verifyWeak: 'कमकुवत घटक तपासा',
    run3Q: '३ प्रश्नांची चाचणी',
    subjectFilter: 'विषय निवडा',
    difficultyLabel: 'काठिण्य पातळी',
    quizStyleLabel: 'चाचणी प्रकार',
    voiceQuiz: 'व्हॉइस क्विझ',
    classicQuiz: 'टॅप मोड',
    listen: 'ऐका',
    stopVoice: 'थांबवा',
    hintBtn: 'सोपी हिंट हवी का?',
    hideHint: 'हिंट लपवा',
    hintPrefix: 'हिंट: ',
    nextQ: 'पुढील प्रश्न',
    submitDiag: 'सबमिट करा आणि निदान पहा',
    exitBtn: 'बाहेर पडा',
    questionCounter: (c, t) => `प्रश्न ${c} / ${t}`,
    diagComplete: 'निदान चाचणी पूर्ण',
    retestComplete: 'पडताळणी री-टेस्ट पूर्ण',
    scoreLabel: 'गुण:',
    viewMasteryBtn: 'मास्टरी लूप पहा',
    newTestBtn: 'नवीन चाचणी',
    masteryLabel: 'मास्टरी:',
    nextDiffLabel: 'पुढील पातळी:',
    detectedMiscLabel: 'आढळलेला गैरसमज: ',
    explainVoiceBtn: 'सोप्या शब्दांत समजावून घ्या (Voice Tutor)',
    reviewTitle: 'सोप्या शब्दांत प्रश्नांचा आढावा',
    trippedUpLabel: 'चूक का झाली:',
    sqliteLive: 'SQLite DB लाइव्ह',
    offlineStore: 'ऑफलाइन डेमो स्टोअर',
    masteryEyebrow: 'स्व-शिक्षण फीडबॅक लूप',
    masteryTitle: 'मास्टरी आणि उजळणी',
    masterySub: 'प्रत्येक चाचणी, सोपा व्हॉइस ट्यूटर आणि ३ प्रश्नांची री-टेस्ट तुमची प्रगती अद्ययावत करते.',
    resetDemo: 'डेमो रीसेट',
    kpiOverall: 'एकूण मास्टरी',
    kpiWeak: 'कमकुवत विषय',
    kpiMastered: 'प्रवीण विषय',
    kpiTests: 'पूर्ण चाचण्या',
    nextStep: 'पुढील शिफारस केलेले पाऊल',
    startRemediation: 'सोपा व्हॉइस ट्यूटर सुरू करा',
    retest3Q: '३ प्रश्नांची री-टेस्ट',
    takeDiagnostic: 'निदान चाचणी घ्या',
    topicGridTitle: 'विषय मास्टरी ग्रिड',
    noMasteryYet: 'अद्याप डेटा नाही. ग्रिड भरण्यासाठी एक झटपट चाचणी घ्या.',
    launchDiagBtn: 'झटपट चाचणी सुरू करा',
    simplifyAction: 'सोप्या भाषेत शिका →',
    reviewAction: 'उजळणी →',
    trajectoryTitle: 'मास्टरी लूप प्रगती',
    trajectorySub: 'चाचण्या आणि व्हॉइस ट्यूटरमुळे तुमची समज कशी वाढली ते दाखवते.',
    trajectoryEmpty: 'आलेख पाहण्यासाठी एक चाचणी पूर्ण करा.',
    eventLogTitle: 'फीडबॅक नोंदी',
    eventLogEmpty: 'अद्याप नोंदी नाहीत.',
    dueNow: 'आत्ता उजळणी करा',
    notScheduled: 'नियोजित नाही',
    optionWord: (l) => `पर्याय ${l}:`,
    retestSummaryWeak: (topic) => `आधी ${topic} सोप्या व्हॉइस मोडमध्ये समजून घ्या, मग ३ प्रश्नांची पडताळणी री-टेस्ट द्या.`,
    retestSummaryStrong: 'सर्व विषयांवर उत्तम पकड! कठीण सरावासाठी सज्ज आहात.',
  },
  'ta-IN': {
    testEyebrow: 'தகவமைப்பு மதிப்பீடு (Adaptive Test)',
    testTitle: 'தேர்வு முறை & பலவீனமான தலைப்புகள்',
    testSub: 'சில நொடிகளில் கருத்து இடைவெளிகளைக் கண்டறியுங்கள். பலவீனமான தலைப்புகள் Live Studio-வில் எளிய உதாரணங்களுடன் திறக்கும்.',
    weakFlagged: 'பலவீன தலைப்புகள் கண்டறியப்பட்டன',
    lastConfusion: 'முந்தைய குழப்பம்:',
    quickDiag: 'விரைவு சோதனை (Diagnostic)',
    quickDiagDesc: 'DSA, Circuits, Linear Algebra மற்றும் Calculus ஆகியவற்றில் 6 கேள்விகள்.',
    start6Q: '6 கேள்விகள் தொடங்கு',
    topicPractice: 'தலைப்பு பயிற்சி',
    topicPracticeDesc: 'நீங்கள் தேர்ந்தெடுத்த பாடத்தில் 5 கேள்விகள் பயிற்சி செய்யுங்கள்.',
    practiceBtn: 'பயிற்சி:',
    weakRetest: 'பலவீன தலைப்பு மறு-தேர்வு',
    weakRetestDesc: 'குறைந்த mastery உள்ள தலைப்புகளில் 3 கேள்விகள் சரிபார்ப்பு தேர்வு.',
    verifyWeak: 'பலவீன தலைப்பைச் சரிபார்',
    run3Q: '3 கேள்விகள் தேர்வு',
    subjectFilter: 'பாடம் தேர்வு',
    difficultyLabel: 'கடின நிலை',
    quizStyleLabel: 'தேர்வு முறை',
    voiceQuiz: 'குரல் தேர்வு',
    classicQuiz: 'தட்டல் முறை',
    listen: 'கேளுங்கள்',
    stopVoice: 'நிறுத்து',
    hintBtn: 'எளிய குறிப்பு வேண்டுமா?',
    hideHint: 'குறிப்பை மறை',
    hintPrefix: 'குறிப்பு: ',
    nextQ: 'அடுத்த கேள்வி',
    submitDiag: 'சமர்ப்பித்து முடிவு பார்',
    exitBtn: 'வெளியேறு',
    questionCounter: (c, t) => `கேள்வி ${c} / ${t}`,
    diagComplete: 'மதிப்பீடு முடிந்தது',
    retestComplete: 'சரிபார்ப்பு மறு-தேர்வு முடிந்தது',
    scoreLabel: 'மதிப்பெண்:',
    viewMasteryBtn: 'தேர்ச்சி வரைபடம் பார்',
    newTestBtn: 'புதிய தேர்வு',
    masteryLabel: 'தேர்ச்சி:',
    nextDiffLabel: 'அடுத்த நிலை:',
    detectedMiscLabel: 'கண்டறியப்பட்ட தவறான புரிதல்: ',
    explainVoiceBtn: 'எளிய வார்த்தைகளில் விளக்குங்கள் (Voice Tutor)',
    reviewTitle: 'எளிய வார்த்தைகளில் கேள்வி மதிப்பாய்வு',
    trippedUpLabel: 'தவறுக்கான காரணம்:',
    sqliteLive: 'SQLite DB நேரலை',
    offlineStore: 'ஆஃப்லைன் டெமோ சேமிப்பு',
    masteryEyebrow: 'சுய-கற்றல் பின்னூட்ட வளையம்',
    masteryTitle: 'தேர்ச்சி & நினைவாற்றல்',
    masterySub: 'ஒவ்வொரு தேர்வும் எளிய குரல் விளக்கமும் உங்கள் தேர்ச்சி வரைபடத்தை மேம்படுத்தும்.',
    resetDemo: 'டெமோ மீட்டமை',
    kpiOverall: 'மொத்த தேர்ச்சி',
    kpiWeak: 'பலவீன தலைப்புகள்',
    kpiMastered: 'தேர்ச்சி பெற்றவை',
    kpiTests: 'முடித்த தேர்வுகள்',
    nextStep: 'அடுத்த பரிந்துரைக்கப்பட்ட படி',
    startRemediation: 'எளிய குரல் பயிற்சியைத் தொடங்கு',
    retest3Q: '3 கேள்விகள் மறு-தேர்வு',
    takeDiagnostic: 'மதிப்பீட்டுத் தேர்வு எடு',
    topicGridTitle: 'தலைப்பு தேர்ச்சி அட்டவணை',
    noMasteryYet: 'இன்னும் தரவு இல்லை. விரைவு சோதனையைத் தொடங்குங்கள்.',
    launchDiagBtn: 'விரைவு சோதனையைத் தொடங்கு',
    simplifyAction: 'எளிமையாகக் கற்க →',
    reviewAction: 'மீள்பார்வை →',
    trajectoryTitle: 'தேர்ச்சி வளர்ச்சி வரைபடம்',
    trajectorySub: 'தேர்வுகள் மற்றும் குரல் பயிற்சியால் உங்கள் தேர்ச்சி எவ்வாறு உயர்ந்தது.',
    trajectoryEmpty: 'வரைபடத்தைப் பார்க்க ஒரு தேர்வை முடிக்கவும்.',
    eventLogTitle: 'பின்னூட்ட நிகழ்வுகள்',
    eventLogEmpty: 'நிகழ்வுகள் இல்லை.',
    dueNow: 'இப்போது பயிற்சி செய்',
    notScheduled: 'திட்டமிடப்படவில்லை',
    optionWord: (l) => `விருப்பம் ${l}:`,
    retestSummaryWeak: (topic) => `முதலில் ${topic} தலைப்பை எளிய குரல் முறையில் கற்று, பின்னர் 3 கேள்விகள் மறு-தேர்வு எழுதுங்கள்.`,
    retestSummaryStrong: 'அனைத்து தலைப்புகளிலும் சிறப்பான தேர்ச்சி! கடினப் பயிற்சிக்குத் தயார்.',
  },
};
