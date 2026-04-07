from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

load_dotenv()

FFMPEG = os.getenv("FFMPEG_BINARY", "ffmpeg")
_FFMPEG_PATH = Path(FFMPEG)
FFPROBE = os.getenv(
    "FFPROBE_BINARY",
    str(_FFMPEG_PATH.with_name("ffprobe.exe" if _FFMPEG_PATH.suffix.lower() == ".exe" else "ffprobe")),
)
VIDEO_QUALITY_ARGS = [
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-preset",
    "medium",
    "-pix_fmt",
    "yuv420p",
]


def _escape_drawtext_text(value: str) -> str:
    return (
        str(value)
        .replace("\\", r"\\")
        .replace(":", r"\:")
        .replace("'", r"\'")
        .replace("%", r"\%")
    )


def _write_concat_list(file_paths: list[str], list_path: Path) -> None:
    with list_path.open("w", encoding="utf-8") as file_handle:
        for file_path in file_paths:
            resolved_path = Path(file_path).resolve().as_posix().replace("'", r"'\\''")
            file_handle.write(f"file '{resolved_path}'\n")


def _infer_turn_speaker(video_path: str) -> str:
    stem = Path(video_path).stem.lower()
    if stem.endswith("_host"):
        return "HOST"
    if stem.endswith("_guest"):
        return "GUEST"
    raise Exception(f"Could not infer speaker from turn video path: {video_path}")


def get_media_duration(media_path: str) -> float:
    source = Path(media_path).resolve()
    result = subprocess.run(
        [
            FFPROBE,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(source),
        ],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise Exception(f"FFprobe duration error: {result.stderr}")

    try:
        return max(0.1, float((result.stdout or "").strip()))
    except ValueError as exc:
        raise Exception(f"Could not parse media duration for {source}") from exc


def create_idle_avatar_video(image_path: str, duration_seconds: float, output_path: str) -> str:
    """
    Create a silent idle avatar clip from a still image.
    Used so the non-speaking side can stay visible in split-screen composites.
    """
    source = Path(image_path).resolve()
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        FFMPEG,
        "-y",
        "-loop",
        "1",
        "-i",
        str(source),
        "-f",
        "lavfi",
        "-i",
        "anullsrc=channel_layout=stereo:sample_rate=44100",
        "-t",
        f"{max(0.1, duration_seconds):.3f}",
        "-vf",
        "scale=560:560:force_original_aspect_ratio=decrease,"
        "pad=560:560:(ow-iw)/2:(oh-ih)/2:black",
        "-c:v",
        "libx264",
        "-tune",
        "stillimage",
        "-c:a",
        "aac",
        "-pix_fmt",
        "yuv420p",
        "-shortest",
        str(destination),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg idle avatar error: {result.stderr}")
    return str(destination)


def create_avatar_still_video(image_path: str, audio_path: str, output_path: str) -> str:
    """
    Create a still avatar clip that keeps the original audio.
    Used for non-key turns so we can skip SadTalker and keep pacing intact.
    """
    source_image = Path(image_path).resolve()
    source_audio = Path(audio_path).resolve()
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        FFMPEG,
        "-y",
        "-loop",
        "1",
        "-i",
        str(source_image),
        "-i",
        str(source_audio),
        "-vf",
        "scale=560:560:force_original_aspect_ratio=decrease,"
        "pad=560:560:(ow-iw)/2:(oh-ih)/2:black",
        *VIDEO_QUALITY_ARGS,
        "-shortest",
        str(destination),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg still avatar error: {result.stderr}")
    return str(destination)


def create_silence_audio(duration_seconds: float, output_path: str) -> str:
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        FFMPEG,
        "-y",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=24000:cl=mono",
        "-t",
        f"{max(0.1, duration_seconds):.3f}",
        "-acodec",
        "libmp3lame",
        "-b:a",
        "128k",
        str(destination),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg silence audio error: {result.stderr}")
    return str(destination)


def merge_side_by_side(host_video_path: str, guest_video_path: str, output_path: str) -> str:
    """
    Merge HOST and GUEST avatar videos side by side.
    Left = HOST, Right = GUEST
    Both scaled to 640x480
    Final = 1280x480 MP4
    """
    host_path = Path(host_video_path).resolve()
    guest_path = Path(guest_video_path).resolve()
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        FFMPEG,
        "-y",
        "-i",
        str(host_path),
        "-i",
        str(guest_path),
        "-filter_complex",
        "[0:v]scale=640:480[left];"
        "[1:v]scale=640:480[right];"
        "[left][right]hstack=inputs=2[v];"
        "[0:a][1:a]concat=n=2:v=0:a=1[a]",
        "-map",
        "[v]",
        "-map",
        "[a]",
        *VIDEO_QUALITY_ARGS,
        str(destination),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg error: {result.stderr}")
    return str(destination)


def concatenate_audio(clip_paths: list[str], output_path: str) -> str:
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    if not clip_paths:
        raise Exception("No audio clips were provided for concatenation.")

    list_file = (destination.parent / "audio_list.txt").resolve()
    with list_file.open("w", encoding="utf-8") as file_handle:
        for clip_path in clip_paths:
            resolved_clip_path = Path(clip_path).resolve().as_posix().replace("'", r"'\\''")
            file_handle.write(f"file '{resolved_clip_path}'\n")

    try:
        cmd = [
            FFMPEG,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-c",
            "copy",
            str(destination),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode == 0:
            return str(destination)

        fallback_cmd = [
            FFMPEG,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-c:a",
            "libmp3lame",
            "-ar",
            "24000",
            "-ac",
            "1",
            "-b:a",
            "192k",
            str(destination),
        ]
        fallback_result = subprocess.run(fallback_cmd, capture_output=True, text=True)
        if fallback_result.returncode != 0:
            raise Exception(f"FFmpeg audio concat error: {fallback_result.stderr or result.stderr}")
        return str(destination)
    finally:
        try:
            list_file.unlink(missing_ok=True)
        except Exception:
            pass


def composite_avatar_on_background(
    host_video_path: str,
    guest_video_path: str,
    background_image_path: str,
    output_path: str,
) -> str:
    """
    Creates a split-screen podcast video with:
    - Themed background image filling full frame
    - HOST avatar on LEFT side (40% width, centered)
    - GUEST avatar on RIGHT side (40% width, centered)
    - Subtle name labels at bottom of each avatar
    - Background fills the frame cleanly without blur or zoom
    """
    host_path = Path(host_video_path).resolve()
    guest_path = Path(guest_video_path).resolve()
    background_path = Path(background_image_path).resolve()
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        FFMPEG,
        "-y",
        "-i",
        str(host_path),
        "-i",
        str(guest_path),
        "-i",
        str(background_path),
        "-filter_complex",
        "[2:v]scale=1280:720,setsar=1[bg];"
        "[0:v]scale=500:380[host];"
        "[1:v]scale=500:380[guest];"
        "[bg][host]overlay=90:170[with_host];"
        "[with_host][guest]overlay=690:170[base];"
        "[base]"
        "drawtext=text='HOST':fontsize=24:fontcolor=white@0.92:"
        "x=240:y=600:box=1:boxcolor=black@0.35:boxborderw=8,"
        "drawtext=text='GUEST':fontsize=24:fontcolor=white@0.92:"
        "x=830:y=600:box=1:boxcolor=black@0.35:boxborderw=8"
        "[v];"
        "[0:a][1:a]concat=n=2:v=0:a=1[a]",
        "-map",
        "[v]",
        "-map",
        "[a]",
        *VIDEO_QUALITY_ARGS,
        str(destination),
    ]

    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg composite error: {result.stderr}")
    return str(destination)



def concatenate_videos(video_paths: list[str], output_path: str) -> str:
    """
    Concatenate multiple mp4 clips in order into one video.
    Used to join all HOST clips and all GUEST clips separately.
    Uses FFmpeg concat demuxer.
    """
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    list_file = (destination.parent / "concat_list.txt").resolve()
    _write_concat_list(video_paths, list_file)

    cmd = [
        FFMPEG,
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(list_file),
        *VIDEO_QUALITY_ARGS,
        str(destination),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg concat error: {result.stderr}")
    return str(destination)


def create_podcast_video_with_background(
    turn_videos: list[str],
    background_path: str,
    output_path: str,
    host_name: str = "HOST",
    guest_name: str = "GUEST",
    host_avatar_path: str | None = None,
    guest_avatar_path: str | None = None,
    turn_speakers: list[str] | None = None,
) -> str:
    """
    Create a podcast video with a fixed studio layout and turn-by-turn sequencing.

    Each dialogue turn becomes a composite clip with:
    - full-frame studio background
    - HOST on the left and GUEST on the right
    - one active speaking clip and one idle portrait
    - speaker labels under each portrait
    - clean scaling only; no blur, zoom, or audio mixing
    """
    if not turn_videos:
        raise Exception("No turn videos were provided for podcast rendering.")
    if not host_avatar_path or not guest_avatar_path:
        raise Exception("Both host_avatar_path and guest_avatar_path are required.")

    normalized_speakers = [speaker.strip().upper() for speaker in (turn_speakers or [])]
    if normalized_speakers and len(normalized_speakers) != len(turn_videos):
        raise Exception("turn_speakers length must match turn_videos length.")

    turn_videos_with_speakers: list[dict[str, Any]] = []
    for index, turn_video_path in enumerate(turn_videos):
        speaker = normalized_speakers[index] if normalized_speakers else _infer_turn_speaker(turn_video_path)
        turn_videos_with_speakers.append(
            {
                "video_path": turn_video_path,
                "speaker": speaker,
                "host_avatar_path": host_avatar_path,
                "guest_avatar_path": guest_avatar_path,
                "host_name": host_name,
                "guest_name": guest_name,
            }
        )

    return create_professional_podcast_video(
        turn_videos_with_speakers=turn_videos_with_speakers,
        background_path=background_path,
        output_path=output_path,
    )


def create_professional_podcast_video(
    turn_videos_with_speakers: list[dict[str, Any]],
    background_path: str,
    output_path: str,
) -> str:
    """
    Creates realistic podcast video:
    - Dark studio background 1280x720
    - When HOST speaks: HOST avatar on LEFT, Guest static image on RIGHT (dimmed)
    - When GUEST speaks: GUEST avatar on RIGHT, Host static image on LEFT (dimmed)
    - Speaker name labels at bottom
    - Sequential turns with no overlap or audio mixing
    """
    if not turn_videos_with_speakers:
        raise Exception("No turn videos were provided for professional podcast rendering.")

    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    first_item = turn_videos_with_speakers[0]
    host_name = str(first_item.get("host_name") or "HOST")
    guest_name = str(first_item.get("guest_name") or "GUEST")
    host_label = _escape_drawtext_text(host_name)
    guest_label = _escape_drawtext_text(guest_name)

    default_host_avatar_path = str(first_item.get("host_avatar_path") or "").strip()
    default_guest_avatar_path = str(first_item.get("guest_avatar_path") or "").strip()
    if not default_host_avatar_path or not default_guest_avatar_path:
        raise Exception("host_avatar_path and guest_avatar_path are required in turn_videos_with_speakers.")

    tmp_dir = (destination.parent / "professional_segments").resolve()
    tmp_dir.mkdir(parents=True, exist_ok=True)
    composite_turns: list[str] = []

    background_source = Path(background_path).resolve() if str(background_path or "").strip() else None
    use_background_image = bool(background_source and background_source.exists())

    for index, item in enumerate(turn_videos_with_speakers):
        video_path = str(item.get("video_path") or "").strip()
        speaker = str(item.get("speaker") or "").strip().upper()
        if not video_path:
            raise Exception(f"turn_videos_with_speakers[{index}] is missing video_path.")
        if speaker not in {"HOST", "GUEST"}:
            raise Exception(f"turn_videos_with_speakers[{index}] has invalid speaker '{speaker}'.")

        turn_video = Path(video_path).resolve()
        if not turn_video.exists():
            raise Exception(f"Turn video was not found: {turn_video}")

        host_avatar_path = str(item.get("host_avatar_path") or default_host_avatar_path).strip()
        guest_avatar_path = str(item.get("guest_avatar_path") or default_guest_avatar_path).strip()
        if not host_avatar_path or not guest_avatar_path:
            raise Exception(f"turn_videos_with_speakers[{index}] is missing avatar paths.")

        duration_seconds = get_media_duration(str(turn_video))
        idle_video_path = (tmp_dir / f"idle_{index:03d}.mp4").resolve()
        composite_path = (tmp_dir / f"professional_{index:03d}.mp4").resolve()

        if speaker == "HOST":
            create_idle_avatar_video(guest_avatar_path, duration_seconds, str(idle_video_path))
            left_video = str(turn_video)
            right_video = str(idle_video_path)
            audio_source_index = 1
            left_filter = (
                "[1:v]scale=560:560:force_original_aspect_ratio=decrease,"
                "pad=560:560:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[left];"
            )
            right_filter = (
                "[2:v]scale=560:560:force_original_aspect_ratio=decrease,"
                "pad=560:560:(ow-iw)/2:(oh-ih)/2:color=black,"
                "eq=brightness=-0.22:saturation=0.68,setsar=1[right];"
            )
        else:
            create_idle_avatar_video(host_avatar_path, duration_seconds, str(idle_video_path))
            left_video = str(idle_video_path)
            right_video = str(turn_video)
            audio_source_index = 2
            left_filter = (
                "[1:v]scale=560:560:force_original_aspect_ratio=decrease,"
                "pad=560:560:(ow-iw)/2:(oh-ih)/2:color=black,"
                "eq=brightness=-0.22:saturation=0.68,setsar=1[left];"
            )
            right_filter = (
                "[2:v]scale=560:560:force_original_aspect_ratio=decrease,"
                "pad=560:560:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[right];"
            )

        command = [
            FFMPEG,
            "-y",
        ]
        if use_background_image:
            command.extend(["-loop", "1", "-i", str(background_source)])
        else:
            command.extend(["-f", "lavfi", "-i", "color=c=0x0a0a1a:size=1280x720:rate=25"])
        command.extend(
            [
                "-i",
                left_video,
                "-i",
                right_video,
                "-filter_complex",
                "[0:v]scale=1280:720,setsar=1,"
                "eq=brightness=-0.10:saturation=0.82[bg];"
                "[bg]drawbox=x=76:y=76:w=568:h=568:color=black@0.30:t=fill[left_panel];"
                "[left_panel]drawbox=x=636:y=76:w=568:h=568:color=black@0.30:t=fill[panels];"
                "[panels]drawbox=x=638:y=88:w=4:h=544:color=white@0.18:t=fill[stage];"
                f"{left_filter}"
                f"{right_filter}"
                "[stage][left]overlay=80:80[with_left];"
                "[with_left][right]overlay=640:80[base];"
                f"[base]drawtext=text='{host_label}':fontsize=30:fontcolor=white:"
                "x=360-text_w/2:y=660:box=1:boxcolor=0x7c3aed@0.82:boxborderw=12,"
                f"drawtext=text='{guest_label}':fontsize=30:fontcolor=white:"
                "x=920-text_w/2:y=660:box=1:boxcolor=0x2563eb@0.82:boxborderw=12[v]",
                "-map",
                "[v]",
                "-map",
                f"{audio_source_index}:a",
                *VIDEO_QUALITY_ARGS,
                "-shortest",
                str(composite_path),
            ]
        )
        result = subprocess.run(command, capture_output=True, text=True)
        if result.returncode != 0:
            raise Exception(f"FFmpeg professional podcast layout error: {result.stderr}")

        composite_turns.append(str(composite_path))

    list_file = (destination.parent / "pro_list.txt").resolve()
    tmp_concat = (destination.parent / "tmp_pro.mp4").resolve()
    _write_concat_list(composite_turns, list_file)

    try:
        concat_result = subprocess.run(
            [
                FFMPEG,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(list_file),
                *VIDEO_QUALITY_ARGS,
                str(tmp_concat),
            ],
            capture_output=True,
            text=True,
        )
        if concat_result.returncode != 0:
            raise Exception(f"FFmpeg professional concat failed: {concat_result.stderr}")

        final_result = subprocess.run(
            [
                FFMPEG,
                "-y",
                "-i",
                str(tmp_concat),
                *VIDEO_QUALITY_ARGS,
                str(destination),
            ],
            capture_output=True,
            text=True,
        )
        if final_result.returncode != 0:
            raise Exception(f"FFmpeg professional final render failed: {final_result.stderr}")

        return str(destination)
    finally:
        try:
            list_file.unlink(missing_ok=True)
        except Exception:
            pass
        try:
            tmp_concat.unlink(missing_ok=True)
        except Exception:
            pass



def add_speaker_label(video_path: str, label: str, output_path: str) -> str:
    """
    Add speaker name label at bottom of video using drawtext.
    label: "HOST" or "GUEST"
    """
    source = Path(video_path).resolve()
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        FFMPEG,
        "-y",
        "-i",
        str(source),
        "-vf",
        f"drawtext=text='{label}':fontsize=28:fontcolor=white:"
        f"x=20:y=h-50:box=1:boxcolor=black@0.5:boxborderw=6",
        "-c:a",
        "copy",
        str(destination),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg drawtext error: {result.stderr}")
    return str(destination)



def merge_audio_to_video(video_path: str, audio_path: str, output_path: str) -> str:
    """
    Replace or add audio track to a video file.
    Used when D-ID video needs audio replaced.
    """
    source_video = Path(video_path).resolve()
    source_audio = Path(audio_path).resolve()
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        FFMPEG,
        "-y",
        "-i",
        str(source_video),
        "-i",
        str(source_audio),
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-shortest",
        str(destination),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise Exception(f"FFmpeg audio merge error: {result.stderr}")
    return str(destination)
