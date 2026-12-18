"""Self-contained demo generating a realistic Hinglish/English STEM session + .mp4 & .pdf."""

from __future__ import annotations

import io
import math
import wave
from pathlib import Path

import numpy as np

from session_exporter import (
    AudioChunk,
    MasteryScore,
    MisconceptionRecord,
    SessionData,
    SessionExporter,
    TranscriptTurn,
    VisualCard,
)


def _synth_pcm(
    duration_sec: float,
    sample_rate: int,
    base_freq: float,
    amplitude: float = 0.45,
) -> bytes:
    """Synthesize a speech-cadence modulated tone as 16-bit signed mono PCM."""
    n = int(round(duration_sec * sample_rate))
    t = np.linspace(0.0, duration_sec, n, endpoint=False)
    envelope = 0.5 + 0.5 * np.sin(2.0 * math.pi * 3.2 * t)
    signal = (
        0.65 * np.sin(2.0 * math.pi * base_freq * t)
        + 0.25 * np.sin(2.0 * math.pi * (base_freq * 1.5) * t)
        + 0.10 * np.sin(2.0 * math.pi * (base_freq * 2.2) * t)
    ) * (amplitude * envelope)
    pcm = (np.clip(signal, -1.0, 1.0) * 32767.0).astype("<i2")
    return pcm.tobytes()


def _wrap_wav(pcm_bytes: bytes, sample_rate: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def build_demo_session(session_id: str = "demo_projectile_001") -> SessionData:
    """Build a realistic code-mixed Hinglish/Marathi-English/English STEM session."""
    turns = [
        TranscriptTurn(
            turn_id="t1",
            speaker="student",
            timestamp_sec=0.5,
            end_timestamp_sec=4.2,
            language="Hinglish",
            topic="Projectile Motion",
            text="Sir, projectile motion mein highest point par total velocity zero hoti hai kya?",
        ),
        TranscriptTurn(
            turn_id="t2_draft",
            speaker="tutor",
            timestamp_sec=4.5,
            end_timestamp_sec=7.0,
            language="Hinglish",
            topic="Projectile Motion",
            text="Achha sawal hai! Dekho highest point par vertical velocity component zero hota hai, lekin",
            interrupted=True,
        ),
        TranscriptTurn(
            turn_id="t2_noise",
            speaker="student",
            timestamp_sec=6.7,
            end_timestamp_sec=7.2,
            language="Hinglish",
            topic="Projectile Motion",
            text="ek minute sir",
            interrupted=True,
        ),
        TranscriptTurn(
            turn_id="t3",
            speaker="student",
            timestamp_sec=7.4,
            end_timestamp_sec=10.5,
            language="Hinglish",
            topic="Projectile Motion",
            text="Wait, sir matlab horizontal velocity v_x same rehti hai kya throughout the flight?",
        ),
        TranscriptTurn(
            turn_id="t4",
            speaker="tutor",
            timestamp_sec=10.8,
            end_timestamp_sec=17.5,
            language="Hinglish",
            topic="Projectile Motion",
            text=(
                "Bilkul sahi! Neglecting air drag, horizontal acceleration a_x = 0 hai, isliye "
                "v_x = u cos(theta) constant rehta hai. Sirf v_y zero hota hai peak par! "
                "Horizontal range ka formula $$R = \\frac{u^2 \\sin(2\\theta)}{g}$$ use hota hai."
            ),
        ),
        TranscriptTurn(
            turn_id="t5",
            speaker="student",
            timestamp_sec=18.0,
            end_timestamp_sec=21.2,
            language="Marathi-English",
            topic="Euler Simulation",
            text="Sir, Python madhe time-step simulation karaycha asel tar dt kasa update kartat?",
        ),
        TranscriptTurn(
            turn_id="t6",
            speaker="tutor",
            timestamp_sec=21.5,
            end_timestamp_sec=28.0,
            language="English",
            topic="Euler Simulation",
            text=(
                "In semi-implicit Euler integration, first update v_y using gravity g * dt, "
                "then update position (x, y) with the new velocity so energy drift stays small."
            ),
        ),
    ]

    cards = [
        VisualCard(
            card_id="card_formula_1",
            card_type="formula",
            title="Maximum Height of a Projectile",
            timestamp_sec=11.5,
            topic="Projectile Motion",
            latex=r"\displaystyle H_{\max} = \frac{u^2 \sin^2(\theta)}{2g} \quad \text{at } v_y = 0",
            variables=["u", "theta", "g", "H_max"],
            highlight_variable="v_y = 0",
            intuition="Peak height depends solely on the vertical initial velocity component u*sin(theta).",
        ),
        VisualCard(
            card_id="card_formula_2",
            card_type="formula",
            title="Time of Flight",
            timestamp_sec=14.0,
            topic="Projectile Motion",
            latex=r"T = \frac{2 u \sin(\theta)}{g}",
            variables=["u", "theta", "g", "T"],
            highlight_variable="T",
            intuition="Total airborne time doubles the time required to reach the peak.",
        ),
        VisualCard(
            card_id="card_code_1",
            card_type="code",
            title="2D Projectile Simulation (Semi-Implicit Euler)",
            timestamp_sec=22.0,
            topic="Euler Simulation",
            language="python",
            highlight_lines=[5, 6],
            description="Simulates (x, y) trajectory until the projectile hits y = 0.",
            code=(
                "def simulate_projectile(u: float, theta_rad: float, dt: float = 0.01):\n"
                "    x, y = 0.0, 0.0\n"
                "    vx, vy = u * math.cos(theta_rad), u * math.sin(theta_rad)\n"
                "    while y >= 0.0:\n"
                "        vy -= 9.81 * dt          # update vertical velocity first\n"
                "        x, y = x + vx * dt, y + vy * dt\n"
                "    return x"
            ),
        ),
    ]

    misconceptions = [
        MisconceptionRecord(
            misconception_id="m1",
            topic="Projectile Motion",
            timestamp_sec=4.5,
            initial_assumption="Total velocity becomes zero at the highest point of a projectile.",
            correct_concept="Only vertical velocity v_y = 0 at the peak; horizontal velocity v_x = u cos(theta) remains non-zero and constant.",
        )
    ]

    mastery = [
        MasteryScore(topic="Projectile Motion", score=0.86, notes="Strong grasp after correcting peak velocity"),
        MasteryScore(topic="Euler Simulation", score=0.72, notes="Needs practice choosing stable dt"),
    ]

    # Multi-rate audio: 16 kHz student mic + 24 kHz tutor TTS + overlapping barge-in + WAV chunk
    audio_chunks = [
        AudioChunk(
            speaker="student",
            timestamp_sec=0.5,
            sample_rate=16000,
            data=_synth_pcm(3.5, 16000, base_freq=210.0),
        ),
        AudioChunk(
            speaker="tutor",
            timestamp_sec=4.5,
            sample_rate=24000,
            data=_synth_pcm(2.8, 24000, base_freq=330.0),
        ),
        AudioChunk(
            speaker="student",
            timestamp_sec=6.6,  # Intentional 0.7s overlap (barge-in) with tutor!
            sample_rate=16000,
            data=_synth_pcm(3.6, 16000, base_freq=220.0, amplitude=0.55),
        ),
        AudioChunk(
            speaker="tutor",
            timestamp_sec=10.8,
            sample_rate=24000,
            audio_format="wav",
            data=_wrap_wav(_synth_pcm(6.2, 24000, base_freq=310.0), 24000),
        ),
    ]

    return SessionData(
        session_id=session_id,
        title="Projectile Motion & Euler Integration in Python",
        student_name="Aarav",
        subject="Physics & Computational Modeling",
        languages=["Hinglish", "Marathi-English", "English"],
        topics=["Projectile Motion", "Euler Simulation"],
        stem_terms=["Projectile Motion", "Horizontal Range", "Semi-Implicit Euler", "Time of Flight"],
        turns=turns,
        visual_cards=cards,
        misconceptions=misconceptions,
        mastery_scores=mastery,
        audio_chunks=audio_chunks,
    )


def main() -> None:
    exporter = SessionExporter(export_dir=Path("exports"))
    session = build_demo_session()
    bundle = exporter.export(session)

    print("=== Voice Session Export Complete ===")
    print(f"Session ID   : {bundle.session_id}")
    print(f"Summary Mode : {bundle.summary.summarizer_mode}")
    print(f"MP4 Output   : {bundle.mp4_path} ({bundle.mp4_size_bytes} bytes, {bundle.audio_duration_sec}s)")
    print(f"PDF Output   : {bundle.pdf_path} ({bundle.pdf_size_bytes} bytes)")
    print(f"Summary JSON : {bundle.summary_json_path}")
    print(f"Summary MD   : {bundle.summary_md_path}")


if __name__ == "__main__":
    main()
