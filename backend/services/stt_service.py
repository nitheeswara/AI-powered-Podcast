from __future__ import annotations

import os
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

import whisper
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parents[1]


@lru_cache(maxsize=1)
def _get_model():
    return whisper.load_model("base")


def transcribe_audio(file_path: str) -> str:
    load_dotenv(dotenv_path=BASE_DIR / ".env")

    audio_path = Path(file_path)
    if not audio_path.is_absolute():
        audio_path = (BASE_DIR / audio_path).resolve()
    else:
        audio_path = audio_path.resolve()

    if not audio_path.exists():
        raise RuntimeError(f"Audio file was not found: {audio_path}")

    ffmpeg_binary = os.getenv("FFMPEG_BINARY", "ffmpeg")
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_file:
        tmp_wav = Path(tmp_file.name)

    cmd = [
        ffmpeg_binary,
        "-y",
        "-i",
        str(audio_path),
        "-ar",
        "16000",
        "-ac",
        "1",
        str(tmp_wav),
    ]

    try:
        conversion = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if conversion.returncode != 0:
            message = conversion.stderr.strip() or "Unknown FFmpeg conversion error."
            raise RuntimeError(f"Failed to convert audio for transcription: {message}")

        result = _get_model().transcribe(str(tmp_wav))
        return str(result.get("text", "")).strip()
    finally:
        try:
            tmp_wav.unlink(missing_ok=True)
        except Exception:
            pass
