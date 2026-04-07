from __future__ import annotations

import os
from pathlib import Path

import ffmpeg
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parents[1]
ENV_PATH = BASE_DIR / ".env"
FINAL_STORAGE_DIR = BASE_DIR / "storage" / "final"
SILENCE_DURATION_SECONDS = 0.3

load_dotenv(ENV_PATH)

# FFmpeg must be installed separately on Windows and added to PATH,
# or set explicitly with FFMPEG_BINARY in backend/.env.
# https://ffmpeg.org/download.html


def _get_ffmpeg_binary() -> str:
    ffmpeg_binary = os.getenv("FFMPEG_BINARY", "ffmpeg")
    return str(Path(ffmpeg_binary)) if ffmpeg_binary != "ffmpeg" else ffmpeg_binary


def _run_ffmpeg(stream) -> None:
    ffmpeg_binary = _get_ffmpeg_binary()

    try:
        stream.run(
            cmd=ffmpeg_binary,
            overwrite_output=True,
            capture_stdout=True,
            capture_stderr=True,
        )
    except FileNotFoundError as exc:
        raise RuntimeError(
            "FFmpeg executable was not found. Set FFMPEG_BINARY in backend/.env or add FFmpeg to PATH."
        ) from exc


def _generate_silence_file(silence_path: Path) -> None:
    stream = ffmpeg.input(
        "anullsrc=r=24000:cl=mono",
        f="lavfi",
        t=SILENCE_DURATION_SECONDS,
    ).output(str(silence_path), acodec="libmp3lame", audio_bitrate="128k")
    _run_ffmpeg(stream)


def transcode_audio_to_mp3(source_path: str, output_path: str) -> str:
    source = Path(source_path).resolve()
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    stream = ffmpeg.input(str(source)).output(
        str(destination),
        acodec="libmp3lame",
        ar=24000,
        ac=1,
        audio_bitrate="128k",
    )
    _run_ffmpeg(stream)

    if not destination.exists():
        raise RuntimeError("Normalized mp3 clip was not created.")

    return str(destination)


def finalize_episode(episode_id: str, clip_paths: list[str]) -> str:
    if not clip_paths:
        raise RuntimeError("No synthesized clip paths were provided for final rendering.")

    episode_dir = (FINAL_STORAGE_DIR / str(episode_id)).resolve()
    episode_dir.mkdir(parents=True, exist_ok=True)

    silence_path = (episode_dir / "silence_300ms.mp3").resolve()
    output_path = (episode_dir / "podcast.mp3").resolve()
    ordered_paths = [Path(path).resolve() for path in clip_paths]

    missing_files = [str(path) for path in ordered_paths if not path.exists()]
    if missing_files:
        raise RuntimeError(f"Audio clip file was not found: {missing_files[0]}")

    try:
        _generate_silence_file(silence_path)

        audio_streams = []
        for index, clip_path in enumerate(ordered_paths):
            audio_streams.append(ffmpeg.input(str(clip_path)).audio)
            if index < len(ordered_paths) - 1:
                audio_streams.append(ffmpeg.input(str(silence_path)).audio)

        concatenated_audio = ffmpeg.concat(*audio_streams, v=0, a=1).node[0]
        stream = ffmpeg.output(
            concatenated_audio,
            str(output_path),
            acodec="libmp3lame",
            audio_bitrate="192k",
        )
        _run_ffmpeg(stream)
    except ffmpeg.Error as exc:
        stderr_output = exc.stderr.decode("utf-8", errors="ignore") if exc.stderr else str(exc)
        print(f"FFmpeg failed while finalizing episode {episode_id}: {stderr_output}")
        raise RuntimeError("FFmpeg failed while finalizing the episode audio.") from exc
    finally:
        if silence_path.exists():
            silence_path.unlink()

    if not output_path.exists():
        raise RuntimeError("Final podcast audio file was not created.")

    return str(output_path)
