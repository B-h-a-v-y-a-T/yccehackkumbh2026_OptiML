/** DPDP-style Voice Sample Notice shown before voice enrollment (EN / HI / MR). */
export type ConsentLang = 'en' | 'hi' | 'mr';

export interface ConsentNotice {
  label: string;
  title: string;
  points: Array<{ k: string; v: string }>;
  consent: string;
}

export const CONSENT_NOTICE: Record<ConsentLang, ConsentNotice> = {
  en: {
    label: 'English',
    title: 'Voice Sample Notice',
    points: [
      { k: 'What', v: 'Two short (~3 second) voice samples are turned into a mathematical speaker vector — a list of numbers, not a recording.' },
      { k: 'Purpose', v: 'Only to recognise your voice so the tutor ignores other speakers in a noisy room.' },
      { k: 'Privacy', v: 'Computed 100% locally on this device and kept only in temporary memory (RAM). The raw audio is discarded immediately. Nothing is written to disk or uploaded to any cloud.' },
      { k: 'Control', v: 'Optional. Skip it, switch to All Voices any time, or click Delete Voiceprint / close the tab to erase it immediately.' },
    ],
    consent: 'I consent to Edi processing my voice sample locally in RAM solely for speaker verification during this session.',
  },
  hi: {
    label: 'हिंदी',
    title: 'आवाज़ नमूना सूचना',
    points: [
      { k: 'क्या', v: 'आपकी आवाज़ के दो छोटे (~3 सेकंड) नमूनों को एक गणितीय स्पीकर वेक्टर में बदला जाता है — यह संख्याओं की सूची है, रिकॉर्डिंग नहीं।' },
      { k: 'उद्देश्य', v: 'केवल आपकी आवाज़ पहचानने के लिए, ताकि शोर वाले कमरे में ट्यूटर दूसरों की आवाज़ को अनदेखा करे।' },
      { k: 'गोपनीयता', v: 'यह 100% इसी डिवाइस पर बनता है और केवल अस्थायी मेमोरी (RAM) में रहता है। मूल ऑडियो तुरंत हटा दिया जाता है। कुछ भी डिस्क पर सेव नहीं होता और न ही किसी क्लाउड पर अपलोड होता है।' },
      { k: 'नियंत्रण', v: 'यह वैकल्पिक है। आप इसे छोड़ सकते हैं, कभी भी All Voices पर जा सकते हैं, या Delete Voiceprint दबाकर / टैब बंद करके इसे तुरंत मिटा सकते हैं।' },
    ],
    consent: 'मैं सहमति देता/देती हूँ कि Edi इस सत्र के दौरान केवल स्पीकर सत्यापन के लिए मेरी आवाज़ के नमूने को स्थानीय रूप से RAM में प्रोसेस करे।',
  },
  mr: {
    label: 'मराठी',
    title: 'आवाज नमुना सूचना',
    points: [
      { k: 'काय', v: 'तुमच्या आवाजाचे दोन छोटे (~3 सेकंद) नमुने एका गणितीय स्पीकर व्हेक्टरमध्ये रूपांतरित केले जातात — ही संख्यांची यादी आहे, रेकॉर्डिंग नाही.' },
      { k: 'उद्देश', v: 'फक्त तुमचा आवाज ओळखण्यासाठी, जेणेकरून गोंगाटाच्या खोलीत ट्यूटर इतरांच्या आवाजाकडे दुर्लक्ष करेल.' },
      { k: 'गोपनीयता', v: 'हे 100% याच डिव्हाइसवर तयार होते आणि फक्त तात्पुरत्या मेमरीत (RAM) राहते. मूळ ऑडिओ लगेच काढून टाकला जातो. काहीही डिस्कवर सेव्ह होत नाही किंवा कोणत्याही क्लाउडवर अपलोड होत नाही.' },
      { k: 'नियंत्रण', v: 'हे ऐच्छिक आहे. तुम्ही हे वगळू शकता, कधीही All Voices वर जाऊ शकता, किंवा Delete Voiceprint दाबून / टॅब बंद करून ते लगेच पुसू शकता.' },
    ],
    consent: 'या सत्रादरम्यान केवळ स्पीकर पडताळणीसाठी Edi ने माझ्या आवाजाचा नमुना स्थानिक पातळीवर RAM मध्ये प्रोसेस करण्यास मी संमती देतो/देते.',
  },
};

export const ENROLL_PROMPTS = [
  { label: 'Clip 1 · Hinglish', text: 'Edi, aaj hum Dijkstra aur Kirchhoff ka voltage law padhenge.' },
  { label: 'Clip 2 · English', text: 'Please explain eigenvalues and Big-O complexity clearly.' },
] as const;
