from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import requests
from dotenv import load_dotenv

load_dotenv()

DID_API_KEY = os.getenv("DID_API_KEY")
DID_BASE_URL = "https://api.d-id.com"
FFMPEG = os.getenv("FFMPEG_BINARY", "ffmpeg")
APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")
REQUEST_TIMEOUT_SECONDS = 15
BASE_DIR = Path(__file__).resolve().parents[1]
STORAGE_DIR = BASE_DIR / "storage"

# 8 diverse realistic avatar options
PRESET_AVATARS = [
    {
        "id": "male_professional_1",
        "name": "Alex",
        "gender": "male",
        "style": "Professional",
        "image_url": "https://randomuser.me/api/portraits/men/32.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/men/32.jpg",
    },
    {
        "id": "female_professional_1",
        "name": "Sarah",
        "gender": "female",
        "style": "Professional",
        "image_url": "https://randomuser.me/api/portraits/women/44.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/women/44.jpg",
    },
    {
        "id": "male_casual_1",
        "name": "James",
        "gender": "male",
        "style": "Casual",
        "image_url": "https://randomuser.me/api/portraits/men/55.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/men/55.jpg",
    },
    {
        "id": "female_casual_1",
        "name": "Emma",
        "gender": "female",
        "style": "Casual",
        "image_url": "https://randomuser.me/api/portraits/women/68.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/women/68.jpg",
    },
    {
        "id": "male_young_1",
        "name": "Marcus",
        "gender": "male",
        "style": "Young",
        "image_url": "https://randomuser.me/api/portraits/men/22.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/men/22.jpg",
    },
    {
        "id": "female_young_1",
        "name": "Priya",
        "gender": "female",
        "style": "Young",
        "image_url": "https://randomuser.me/api/portraits/women/26.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/women/26.jpg",
    },
    {
        "id": "male_senior_1",
        "name": "Robert",
        "gender": "male",
        "style": "Senior",
        "image_url": "https://randomuser.me/api/portraits/men/75.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/men/75.jpg",
    },
    {
        "id": "female_senior_1",
        "name": "Diana",
        "gender": "female",
        "style": "Senior",
        "image_url": "https://randomuser.me/api/portraits/women/77.jpg",
        "thumbnail": "https://randomuser.me/api/portraits/women/77.jpg",
    },
]


def get_preset_avatars():
    return PRESET_AVATARS


def get_did_headers() -> dict[str, str]:
    return {
        "Authorization": f"Basic {DID_API_KEY}",
        "Content-Type": "application/json",
        "accept": "application/json",
    }


def get_avatar_image_url(avatar_type: str, avatar_value: str) -> str:
    if avatar_type.strip().lower() == "upload":
        return avatar_value
    for avatar in PRESET_AVATARS:
        if avatar["id"] == avatar_value:
            return avatar["image_url"]
    return PRESET_AVATARS[0]["image_url"]


def _preset_url_for_cached_path(image_path: Path) -> str | None:
    preset_id = image_path.stem
    for avatar in PRESET_AVATARS:
        if avatar["id"] == preset_id:
            return str(avatar["image_url"])
    return None


def _storage_url_for_local_path(image_path: Path) -> str | None:
    try:
        relative_path = image_path.resolve().relative_to(STORAGE_DIR.resolve())
    except ValueError:
        return None
    return f"{APP_BASE_URL}/storage/{relative_path.as_posix()}"


def _get_did_source_url(avatar_type: str, avatar_value: str) -> str:
    image_url = get_avatar_image_url(avatar_type, avatar_value)
    if image_url.startswith(("http://", "https://")):
        return image_url

    image_path = Path(image_url)
    if image_path.exists():
        preset_url = _preset_url_for_cached_path(image_path)
        if preset_url:
            return preset_url

        storage_url = _storage_url_for_local_path(image_path)
        if storage_url:
            return storage_url

    return image_url


def download_avatar_image(image_url: str, save_path: str) -> str:
    destination = Path(save_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    source_path = Path(str(image_url))
    if source_path.exists():
        shutil.copyfile(str(source_path.resolve()), str(destination))
        return str(destination)

    response = requests.get(image_url, timeout=REQUEST_TIMEOUT_SECONDS)
    response.raise_for_status()
    with destination.open("wb") as file_handle:
        file_handle.write(response.content)
    return str(destination)


def download_image(url: str, save_path: str) -> str:
    return download_avatar_image(url, save_path)


def create_talking_avatar(
    audio_path: str,
    avatar_type: str,
    avatar_value: str,
    output_path: str,
) -> str:
    """Create real lip sync with D-ID; use only a static FFmpeg fallback if D-ID fails."""
    try:
        return _did_lipsync(audio_path, avatar_type, avatar_value, output_path)
    except Exception as exc:
        print(f"D-ID failed: {exc}")
        print("Using clean FFmpeg fallback...")
        return _ffmpeg_clean(audio_path, avatar_type, avatar_value, output_path)


def _did_lipsync(
    audio_path: str,
    avatar_type: str,
    avatar_value: str,
    output_path: str,
) -> str:
    """Use D-ID as the only real lip sync provider."""
    if not DID_API_KEY:
        raise RuntimeError("DID_API_KEY is not configured.")

    audio_source = Path(audio_path).resolve()
    if not audio_source.exists():
        raise RuntimeError(f"Audio file was not found: {audio_source}")

    source_url = _get_did_source_url(avatar_type, avatar_value)
    headers = get_did_headers()
    wav_handle, tmp_wav = tempfile.mkstemp(suffix=".wav")
    os.close(wav_handle)

    try:
        conversion = subprocess.run(
            [
                FFMPEG,
                "-y",
                "-i",
                str(audio_source),
                "-ar",
                "16000",
                "-ac",
                "1",
                tmp_wav,
            ],
            capture_output=True,
            text=True,
        )
        if conversion.returncode != 0:
            raise RuntimeError(
                f"FFmpeg wav conversion failed: {(conversion.stderr or conversion.stdout or '').strip()[-500:]}"
            )

        upload_headers = {
            "Authorization": f"Basic {DID_API_KEY}",
            "accept": "application/json",
        }
        with open(tmp_wav, "rb") as file_handle:
            upload_response = requests.post(
                f"{DID_BASE_URL}/audios",
                headers=upload_headers,
                files={"audio": ("audio.wav", file_handle, "audio/wav")},
                timeout=REQUEST_TIMEOUT_SECONDS,
            )

        if upload_response.status_code not in {200, 201}:
            raise RuntimeError(f"D-ID upload failed: {upload_response.text}")

        audio_url = upload_response.json().get("url")
        if not audio_url:
            raise RuntimeError("No audio URL from D-ID.")

        payload = {
            "source_url": source_url,
            "script": {
                "type": "audio",
                "audio_url": audio_url,
            },
            "config": {
                "fluent": True,
                "pad_audio": 0.0,
                "stitch": True,
            },
        }
        talk_response = requests.post(
            f"{DID_BASE_URL}/talks",
            json=payload,
            headers=headers,
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        if talk_response.status_code not in {200, 201}:
            raise RuntimeError(f"D-ID talk failed: {talk_response.text}")

        talk_id = talk_response.json().get("id")
        if not talk_id:
            raise RuntimeError("No talk id from D-ID.")

        for _ in range(40):
            time.sleep(3)
            status_response = requests.get(
                f"{DID_BASE_URL}/talks/{talk_id}",
                headers=headers,
                timeout=REQUEST_TIMEOUT_SECONDS,
            )
            status_response.raise_for_status()
            status_payload = status_response.json()

            if status_payload.get("status") == "done":
                video_url = status_payload.get("result_url")
                if not video_url:
                    raise RuntimeError("D-ID completed without a result URL.")

                video_response = requests.get(video_url, timeout=60)
                video_response.raise_for_status()
                destination = Path(output_path).resolve()
                destination.parent.mkdir(parents=True, exist_ok=True)
                with destination.open("wb") as file_handle:
                    file_handle.write(video_response.content)
                return str(destination)

            if status_payload.get("status") == "error":
                raise RuntimeError(f"D-ID error: {status_payload}")

        raise RuntimeError("D-ID timed out.")
    finally:
        try:
            Path(tmp_wav).unlink(missing_ok=True)
        except Exception:
            pass


def _ffmpeg_clean(
    audio_path: str,
    avatar_type: str,
    avatar_value: str,
    output_path: str,
) -> str:
    """Clean professional static video fallback. No lip sync, no animation."""
    audio_source = Path(audio_path).resolve()
    if not audio_source.exists():
        raise RuntimeError(f"Audio file was not found: {audio_source}")

    image_source = get_avatar_image_url(avatar_type, avatar_value)
    image_handle, tmp_img = tempfile.mkstemp(suffix=".jpg")
    os.close(image_handle)

    try:
        download_avatar_image(image_source, tmp_img)

        destination = Path(output_path).resolve()
        destination.parent.mkdir(parents=True, exist_ok=True)

        result = subprocess.run(
            [
                FFMPEG,
                "-y",
                "-loop",
                "1",
                "-framerate",
                "25",
                "-i",
                tmp_img,
                "-i",
                str(audio_source),
                "-vf",
                "scale=640:640:force_original_aspect_ratio=decrease,"
                "pad=640:640:(ow-iw)/2:(oh-ih)/2:black",
                "-c:v",
                "libx264",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-crf",
                "18",
                "-preset",
                "fast",
                "-pix_fmt",
                "yuv420p",
                "-shortest",
                str(destination),
            ],
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(f"FFmpeg fallback failed: {(result.stderr or result.stdout or '').strip()[-500:]}")
        return str(destination)
    finally:
        try:
            Path(tmp_img).unlink(missing_ok=True)
        except Exception:
            pass


def upload_user_image(image_file_path: str) -> str:
    return image_file_path
