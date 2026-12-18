"""Tiny rule-based tutor for MODE=offline (venue Wi-Fi died). No network, no model."""

from __future__ import annotations

from hooks.stem_sidecar import detect_topic

_ANSWERS = {
    "algorithms": (
        "Dijkstra algorithm में हम हर बार सबसे कम distance वाला node priority queue से निकालते हैं "
        "और उसके neighbours को relax करते हैं। इसकी time complexity O of V plus E log V होती है। "
        "क्या आप relaxation step का example सुनना चाहेंगे?"
    ),
    "circuits": (
        "KVL कहता है कि किसी भी closed loop में सारे voltages का sum zero होता है, "
        "और KCL कहता है कि किसी node में आने वाला current, जाने वाले current के बराबर होता है। "
        "आपको KVL चाहिए या KCL का example?"
    ),
    "linear_algebra": (
        "Eigenvalue वो scalar lambda है जिसके लिए A times v बराबर lambda times v होता है। "
        "इसे निकालने के लिए determinant of A minus lambda I को zero रखते हैं। "
        "क्या मैं दो by दो matrix का example दूँ?"
    ),
}

_FALLBACK = (
    "अभी मैं offline mode में हूँ, इसलिए छोटे जवाब दे पाऊँगा। "
    "आप algorithms, circuits या linear algebra में से किस topic पर पूछना चाहते हैं?"
)


def offline_reply(transcript: str) -> str:
    topic = detect_topic(transcript or "")
    return _ANSWERS.get(topic, _FALLBACK)
