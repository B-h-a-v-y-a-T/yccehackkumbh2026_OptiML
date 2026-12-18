"""Register / verify a Sarvam TTS pronunciation dictionary for tricky STEM terms.

    python setup_pronunciation_dict.py --create   # uploads, prints the dict_id
    python setup_pronunciation_dict.py --verify   # synthesises a probe with dict_id

Put the id in .env as SARVAM_PRONUNCIATION_DICT_ID and, only after --verify
passes, set SARVAM_PRONUNCIATION_DICT_VERIFIED=true. bot.py attaches dict_id
only when both are set, because an invalid dict_id makes streaming TTS fail.

NOTE: the dictionary endpoint path below follows Sarvam's REST conventions;
confirm it against https://docs.sarvam.ai before the event (override with
SARVAM_DICT_ENDPOINT if it differs).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

import config

API = "https://api.sarvam.ai"
DICT_ENDPOINT = os.getenv("SARVAM_DICT_ENDPOINT", f"{API}/text-to-speech/pronunciation-dictionaries")

STEM_PRONUNCIATIONS: dict[str, str] = {
    "Dijkstra": "डाइक्स्ट्रा",
    "Kirchhoff": "किरचॉफ़",
    "KVL": "के वी एल",
    "KCL": "के सी एल",
    "eigenvalue": "आइगन वैल्यू",
    "Big-O": "बिग ओ",
    "O(n log n)": "ओ ऑफ़ एन लॉग एन",
    "Thevenin": "थेवेनिन",
    "memoization": "मेमोइज़ेशन",
}


def _post(url: str, payload: dict) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"api-subscription-key": config.SARVAM_API_KEY, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        body = r.read()
        try:
            return json.loads(body)
        except json.JSONDecodeError:
            return {"_raw_bytes": len(body)}


def create() -> None:
    payload = {
        "name": "edi-stem",
        "entries": [{"word": w, "pronunciation": p} for w, p in STEM_PRONUNCIATIONS.items()],
    }
    try:
        res = _post(DICT_ENDPOINT, payload)
    except urllib.error.HTTPError as e:
        sys.exit(f"create failed: HTTP {e.code} {e.read()[:300]!r} (check SARVAM_DICT_ENDPOINT / docs)")
    print(json.dumps(res, indent=2, ensure_ascii=False))
    print("\nAdd the returned id to .env as SARVAM_PRONUNCIATION_DICT_ID, then run --verify.")


def verify() -> None:
    dict_id = config.SARVAM_PRONUNCIATION_DICT_ID
    if not dict_id:
        sys.exit("SARVAM_PRONUNCIATION_DICT_ID is empty")
    payload = {
        "text": "Dijkstra और Kirchhoff का KVL, O(n log n) में।",
        "target_language_code": config.TTS_LANGUAGE,
        "speaker": config.TTS_VOICE,
        "model": config.TTS_MODEL,
        "dict_id": dict_id,
        "speech_sample_rate": config.SAMPLE_RATE,
    }
    try:
        _post(f"{API}/text-to-speech", payload)
    except urllib.error.HTTPError as e:
        sys.exit(f"VERIFY FAILED: HTTP {e.code}. Do NOT set SARVAM_PRONUNCIATION_DICT_VERIFIED.")
    print("verify OK -> set SARVAM_PRONUNCIATION_DICT_VERIFIED=true in .env")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--create", action="store_true")
    g.add_argument("--verify", action="store_true")
    a = ap.parse_args()
    if not config.SARVAM_API_KEY:
        sys.exit("SARVAM_API_KEY missing")
    create() if a.create else verify()
