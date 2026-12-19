"""Local voice-command spotter for the ACTIVE session ("Done", "Bye Edi").

Sarvam's cloud STT often transcribes a short Indian-English "Done" as
"And." / "On." / "No." and "Bye Edi" as "by AD.", so text matching alone
misses them. This runs the same on-device sherpa-onnx keyword spotter that
already detects "Hi Edi" in standby, on the audio the wake gate forwards
while a session is active, with its own small command keyword list.

Framework-free: ``CommandSpotter.accept(samples)`` returns ``"DONE"``,
``"SLEEP"`` or ``None``.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from loguru import logger

import config

# (phrase, command). Spellings follow what the GigaSpeech KWS model decodes for
# Indian-English speech (it hears "Edi" as ADDY / ADI / EDDIE).
# (phrase, command, boost score, trigger threshold). The GigaSpeech KWS model hears
# Indian-English "Edi" as ADDY / ADI / EDDIE / EIGHTY, so those spellings are listed.
# SLEEP is easier to trigger (lower threshold) but is confirmed by the gate only as a
# short standalone utterance followed by silence ("divide by eighty" never sleeps).
COMMAND_PHRASES: list[tuple[str, str, float, float]] = [
    ("DONE", "DONE", 2.0, 0.18),
    ("ALL DONE", "DONE", 1.5, 0.25),
    ("I AM DONE", "DONE", 1.5, 0.25),
    ("BYE EDI", "SLEEP", 2.0, 0.15),
    ("BYE ADDY", "SLEEP", 2.0, 0.15),
    ("BYE ADI", "SLEEP", 2.0, 0.15),
    ("BYE EDDIE", "SLEEP", 2.0, 0.15),
    ("BYE EDDY", "SLEEP", 2.0, 0.15),
    ("BYE EIGHTY", "SLEEP", 2.0, 0.15),
    ("BYE BYE EDI", "SLEEP", 2.0, 0.15),
    ("BYE BYE ADDY", "SLEEP", 2.0, 0.15),
    ("BYE BYE EIGHTY", "SLEEP", 2.0, 0.15),
    ("GOODBYE EDI", "SLEEP", 2.0, 0.15),
    ("GOODBYE ADDY", "SLEEP", 2.0, 0.15),
    # "BYE" alone also fires on "Bayes", so it is only a hint: it ends the session
    # when the STT final for the same moment is just "Edi" ("AD.", "ID.").
    ("BYE", "BYE_HINT", 1.5, 0.25),
    ("BYE BYE", "BYE_HINT", 1.5, 0.25),
]

COMMANDS_FILE_NAME = "commands.txt"


def write_command_keywords(model_dir: Path = config.KWS_MODEL_DIR) -> Path:
    """Tokenise COMMAND_PHRASES with the model's BPE into a sherpa keywords file."""
    from sherpa_onnx import text2token

    dest = model_dir / COMMANDS_FILE_NAME
    phrases = [p for p, *_ in COMMAND_PHRASES]
    toks = text2token(
        phrases, tokens=str(model_dir / "tokens.txt"), tokens_type="bpe", bpe_model=str(model_dir / "bpe.model")
    )
    lines = [
        f"{' '.join(map(str, t))} :{score} #{thr} @{p.replace(' ', '_')}"
        for (p, _, score, thr), t in zip(COMMAND_PHRASES, toks)
    ]
    dest.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return dest


def command_for_keyword(keyword: str) -> str | None:
    norm = keyword.replace("_", " ").strip().upper()
    if norm in ("BYE", "BYE BYE"):
        return "BYE_HINT"
    for phrase, cmd, *_ in COMMAND_PHRASES:
        if norm == phrase:
            return cmd
    if norm.startswith(("BYE", "GOODBYE")):
        return "SLEEP"
    if "DONE" in norm:
        return "DONE"
    return None


class CommandSpotter:
    def __init__(self, model_dir: Path = config.KWS_MODEL_DIR):
        import sherpa_onnx

        def pick(*patterns: str) -> str:
            for pat in patterns:
                hits = sorted(model_dir.glob(pat))
                if hits:
                    return str(hits[0])
            raise FileNotFoundError(f"None of {patterns} in {model_dir}. Run `python setup_models.py`.")

        keywords = write_command_keywords(model_dir)  # cheap; keeps the list in sync with code
        self._kws = sherpa_onnx.KeywordSpotter(
            tokens=pick("tokens.txt"),
            encoder=pick("encoder*.int8.onnx", "encoder*.onnx"),
            decoder=pick("decoder*.onnx"),
            joiner=pick("joiner*.int8.onnx", "joiner*.onnx"),
            keywords_file=str(keywords),
            num_threads=config.KWS_NUM_THREADS,
            keywords_score=config.CMD_KWS_SCORE,
            keywords_threshold=config.CMD_KWS_THRESHOLD,
            provider="cpu",
        )
        self._stream = self._kws.create_stream()

    def accept(self, samples: np.ndarray) -> str | None:
        self._stream.accept_waveform(config.SAMPLE_RATE, samples)
        while self._kws.is_ready(self._stream):
            self._kws.decode_stream(self._stream)
            result = self._kws.get_result(self._stream)
            if result:
                self._kws.reset_stream(self._stream)
                cmd = command_for_keyword(str(result))
                logger.info(f"local command spotted: {result!r} -> {cmd}")
                return cmd
        return None

    def reset(self) -> None:
        self._stream = self._kws.create_stream()


def build_command_spotter() -> CommandSpotter | None:
    if not config.CMD_KWS_ENABLED:
        return None
    try:
        sp = CommandSpotter()
        logger.info("local command spotter loaded: 'Done' / 'Bye Edi'")
        return sp
    except Exception as e:
        logger.warning(f"local command spotter unavailable ({e}); falling back to STT text only")
        return None
