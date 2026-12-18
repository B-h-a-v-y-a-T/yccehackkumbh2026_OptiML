"""Multi-rate PCM audio timeline mixer and H.264/AAC MP4 exporter using Pillow + imageio-ffmpeg."""

from __future__ import annotations

import io
import os
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Iterable

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .models import AudioChunk, SessionData, SessionSummary

TARGET_SAMPLE_RATE = 24000
COVER_WIDTH = 1280
COVER_HEIGHT = 720


def _decode_chunk_to_float_mono(chunk: AudioChunk) -> tuple[np.ndarray, int]:
    """Decode raw PCM or WAV bytes into a float32 mono array in [-1.0, 1.0] and its sample rate."""
    if not chunk.data:
        return np.zeros(0, dtype=np.float32), chunk.sample_rate

    if chunk.audio_format == "wav":
        with wave.open(io.BytesIO(chunk.data), "rb") as wf:
            channels = wf.getnchannels()
            sample_width = wf.getsampwidth()
            sample_rate = wf.getframerate()
            frames = wf.readframes(wf.getnframes())
    else:
        channels = chunk.channels
        sample_width = chunk.sample_width
        sample_rate = chunk.sample_rate
        frames = chunk.data

    if not frames:
        return np.zeros(0, dtype=np.float32), sample_rate

    if sample_width == 1:
        # 8-bit PCM WAV is unsigned [0, 255]
        arr = (np.frombuffer(frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    elif sample_width == 2:
        usable = len(frames) - (len(frames) % 2)
        arr = np.frombuffer(frames[:usable], dtype="<i2").astype(np.float32) / 32768.0
    elif sample_width == 4:
        usable = len(frames) - (len(frames) % 4)
        arr = np.frombuffer(frames[:usable], dtype="<i4").astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported PCM sample width: {sample_width} bytes")

    if channels > 1:
        usable_samples = (len(arr) // channels) * channels
        arr = arr[:usable_samples].reshape(-1, channels).mean(axis=1)

    return arr.astype(np.float32), sample_rate


def _resample_linear(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    """Resample 1D float32 audio from src_rate to dst_rate using NumPy linear interpolation."""
    if len(samples) == 0 or src_rate == dst_rate:
        return samples
    duration = len(samples) / float(src_rate)
    dst_len = max(1, int(round(duration * dst_rate)))
    src_x = np.linspace(0.0, 1.0, num=len(samples), endpoint=False)
    dst_x = np.linspace(0.0, 1.0, num=dst_len, endpoint=False)
    return np.interp(dst_x, src_x, samples).astype(np.float32)


def _soft_peak_normalize(timeline: np.ndarray, ceiling: float = 0.92) -> np.ndarray:
    """Prevent clipping on overlapping barge-in audio via soft limiting and peak normalization."""
    if len(timeline) == 0:
        return timeline
    peak = float(np.max(np.abs(timeline)))
    if peak == 0.0:
        return timeline
    if peak > 0.98:
        # Smooth soft-saturation protects loud barge-in overlaps before scaling to ceiling
        timeline = np.tanh(timeline * (0.95 / max(peak * 0.65, 0.95)))
        peak = float(np.max(np.abs(timeline)))
    if peak > ceiling:
        timeline = timeline * (ceiling / peak)
    return np.clip(timeline, -1.0, 1.0).astype(np.float32)


def mix_audio_timeline(
    chunks: Iterable[AudioChunk],
    target_sample_rate: int = TARGET_SAMPLE_RATE,
    min_duration_sec: float = 1.0,
) -> tuple[np.ndarray, float]:
    """Mix multi-rate student & tutor audio chunks onto a single 24 kHz 16-bit mono PCM timeline.

    Returns:
        (pcm_int16_array, duration_seconds)
    """
    decoded_segments: list[tuple[int, np.ndarray]] = []
    max_end_sample = int(round(max(min_duration_sec, 0.5) * target_sample_rate))

    for chunk in chunks:
        mono, src_rate = _decode_chunk_to_float_mono(chunk)
        if len(mono) == 0:
            continue
        resampled = _resample_linear(mono, src_rate, target_sample_rate)
        start_idx = max(0, int(round(chunk.timestamp_sec * target_sample_rate)))
        end_idx = start_idx + len(resampled)
        max_end_sample = max(max_end_sample, end_idx)
        decoded_segments.append((start_idx, resampled))

    timeline = np.zeros(max_end_sample, dtype=np.float32)
    for start_idx, segment in decoded_segments:
        timeline[start_idx : start_idx + len(segment)] += segment

    normalized = _soft_peak_normalize(timeline)
    pcm_s16 = (normalized * 32767.0).round().astype("<i2")
    duration_sec = len(pcm_s16) / float(target_sample_rate)
    return pcm_s16, round(duration_sec, 3)


def _load_font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates: list[str] = []
    if mono:
        candidates = [
            "C:/Windows/Fonts/consolab.ttf" if bold else "C:/Windows/Fonts/consola.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
            if bold
            else "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
            "/System/Library/Fonts/Menlo.ttc",
        ]
    elif bold:
        candidates = [
            "C:/Windows/Fonts/seguisb.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
        ]
    else:
        candidates = [
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
        ]

    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default(size=size)


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> list[str]:
    words = text.split()
    if not words:
        return [""]
    lines: list[str] = []
    current = words[0]
    for word in words[1:]:
        candidate = f"{current} {word}"
        bbox = draw.textbbox((0, 0), candidate, font=font)
        if bbox[2] - bbox[0] <= max_width:
            current = candidate
        else:
            lines.append(current)
            current = word
    lines.append(current)
    return lines


def render_cover_slide(
    session: SessionData,
    summary: SessionSummary,
    pcm_s16: np.ndarray,
    audio_duration_sec: float,
    output_path: Path,
) -> Path:
    """Render a 1280x720 dark-mode academic cover slide with metadata and audio waveform strip."""
    img = Image.new("RGB", (COVER_WIDTH, COVER_HEIGHT), color=(15, 23, 42))  # #0F172A slate-900
    draw = ImageDraw.Draw(img)

    # Subtle background gradient / geometric accent cards
    for y in range(COVER_HEIGHT):
        blend = int(15 + (y / COVER_HEIGHT) * 10)
        draw.line([(0, y), (COVER_WIDTH, y)], fill=(blend, 23 + blend // 4, 42 + blend // 2))

    # Top accent bar
    draw.rectangle([(0, 0), (COVER_WIDTH, 8)], fill=(56, 189, 248))  # Sky-400
    draw.rounded_rectangle([(56, 52), (COVER_WIDTH - 56, COVER_HEIGHT - 52)], radius=24, fill=(30, 41, 59), outline=(51, 65, 85), width=2)

    font_tag = _load_font(20, bold=True)
    font_title = _load_font(44, bold=True)
    font_meta = _load_font(24, bold=False)
    font_pill = _load_font(20, bold=True)
    font_small = _load_font(18, mono=True)

    # Subject badge
    badge_text = f"{session.subject.upper()}  •  VOICE SESSION RECORDING"
    draw.rounded_rectangle([(96, 88), (520, 128)], radius=18, fill=(14, 116, 144))
    draw.text((116, 97), badge_text, font=font_tag, fill=(224, 242, 254))

    # Title (wrapped up to 2 lines)
    title_lines = _wrap_text(draw, summary.title, font_title, COVER_WIDTH - 220)[:2]
    y_cursor = 152
    for line in title_lines:
        draw.text((96, y_cursor), line, font=font_title, fill=(248, 250, 252))
        y_cursor += 56

    # Metadata line: Date | Duration | Languages
    mins = int(audio_duration_sec // 60)
    secs = int(round(audio_duration_sec % 60))
    dur_label = f"{mins:02d}:{secs:02d}"
    date_label = session.started_at.strftime("%Y-%m-%d %H:%M UTC")
    lang_label = ", ".join(summary.languages)
    meta_text = f"Recorded: {date_label}   |   Duration: {dur_label}   |   Languages: {lang_label}"
    draw.text((96, y_cursor + 12), meta_text, font=font_meta, fill=(148, 163, 184))

    # Topic pills
    pill_x = 96
    pill_y = y_cursor + 64
    for topic in summary.topics[:5]:
        tb = draw.textbbox((0, 0), topic, font=font_pill)
        pw = (tb[2] - tb[0]) + 32
        if pill_x + pw > COVER_WIDTH - 96:
            break
        draw.rounded_rectangle([(pill_x, pill_y), (pill_x + pw, pill_y + 40)], radius=20, fill=(51, 65, 85), outline=(56, 189, 248), width=1)
        draw.text((pill_x + 16, pill_y + 8), topic, font=font_pill, fill=(224, 242, 254))
        pill_x += pw + 14

    # Waveform strip panel
    wf_box = (96, 440, COVER_WIDTH - 96, 610)
    draw.rounded_rectangle([wf_box[:2], wf_box[2:]], radius=16, fill=(15, 23, 42), outline=(51, 65, 85), width=2)

    num_bars = 120
    bar_area_w = (wf_box[2] - wf_box[0]) - 48
    bar_left = wf_box[0] + 24
    center_y = (wf_box[1] + wf_box[3]) // 2
    max_half_h = (wf_box[3] - wf_box[1]) // 2 - 22

    if len(pcm_s16) > 0:
        float_audio = np.abs(pcm_s16.astype(np.float32)) / 32768.0
        chunks = np.array_split(float_audio, num_bars)
        peaks = np.array([float(np.sqrt(np.mean(c * c))) if len(c) else 0.0 for c in chunks])
        max_peak = float(np.max(peaks)) if np.max(peaks) > 0 else 1.0
        norms = np.clip(peaks / max_peak, 0.06, 1.0)
    else:
        norms = np.full(num_bars, 0.08)

    step = bar_area_w / num_bars
    bar_w = max(3, int(step * 0.62))
    for i, amp in enumerate(norms):
        bx = int(bar_left + i * step)
        bh = int(max(4, amp * max_half_h))
        # Subtle cyan-to-indigo gradient across bars
        t = i / max(1, num_bars - 1)
        color = (
            int(56 + t * (129 - 56)),
            int(189 + t * (140 - 189)),
            int(248 + t * (248 - 248)),
        )
        draw.rounded_rectangle([(bx, center_y - bh), (bx + bar_w, center_y + bh)], radius=2, fill=color)

    footer_text = f"Session ID: {session.session_id}  •  24 kHz Mixed Audio  •  {len(summary.formula_sheet)} Formulae  •  {len(summary.code_snippets)} Code Blocks"
    draw.text((96, 626), footer_text, font=font_small, fill=(100, 116, 139))

    img.save(output_path, format="PNG")
    return output_path


def _write_wav(pcm_s16: np.ndarray, sample_rate: int, wav_path: Path) -> Path:
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_s16.tobytes())
    return wav_path


class MP4Exporter:
    """Exports mixed student/tutor voice audio + cover slide into a universally playable MP4."""

    def __init__(self, target_sample_rate: int = TARGET_SAMPLE_RATE) -> None:
        self.target_sample_rate = target_sample_rate

    def export(
        self,
        session: SessionData,
        summary: SessionSummary,
        output_path: str | Path,
    ) -> tuple[Path, float]:
        """Mix session audio and mux with a 1280x720 cover image into an H.264/AAC MP4.

        Returns:
            (output_mp4_path, mixed_audio_duration_sec)
        """
        out_path = Path(output_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)

        min_dur = max(1.0, min(summary.duration_sec, 2.0) if not session.audio_chunks else 1.0)
        pcm_s16, audio_duration_sec = mix_audio_timeline(
            session.audio_chunks,
            target_sample_rate=self.target_sample_rate,
            min_duration_sec=min_dur,
        )

        ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()

        with tempfile.TemporaryDirectory(prefix="mp4_export_") as tmpdir:
            tmp = Path(tmpdir)
            wav_path = _write_wav(pcm_s16, self.target_sample_rate, tmp / "mixed.wav")
            cover_path = render_cover_slide(
                session=session,
                summary=summary,
                pcm_s16=pcm_s16,
                audio_duration_sec=audio_duration_sec,
                output_path=tmp / "cover.png",
            )

            cmd = [
                ffmpeg_exe,
                "-y",
                "-loop",
                "1",
                "-framerate",
                "1",
                "-i",
                str(cover_path),
                "-i",
                str(wav_path),
                "-c:v",
                "libx264",
                "-tune",
                "stillimage",
                "-pix_fmt",
                "yuv420p",
                "-r",
                "1",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-ar",
                str(self.target_sample_rate),
                "-ac",
                "1",
                "-movflags",
                "+faststart",
                "-t",
                f"{audio_duration_sec:.3f}",
                "-shortest",
                str(out_path),
            ]
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0 or not out_path.exists():
                raise RuntimeError(
                    f"ffmpeg MP4 muxing failed (exit {proc.returncode}): {proc.stderr[-800:]}"
                )

        return out_path, audio_duration_sec
