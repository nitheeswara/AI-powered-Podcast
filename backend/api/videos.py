from __future__ import annotations

import json
import logging
import os
import subprocess
import shutil
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel

from db import classify_firestore_error, get_db
from runtime_checks import load_app_env
from services import avatar_service, background_service, video_render_service

BASE_DIR = Path(__file__).resolve().parents[1]
STORAGE_DIR = BASE_DIR / "storage"
AVATARS_STORAGE_DIR = STORAGE_DIR / "avatars"
VIDEOS_STORAGE_DIR = STORAGE_DIR / "videos"
CLIPS_STORAGE_DIR = STORAGE_DIR / "clips"
VOICE_SAMPLES_STORAGE_DIR = STORAGE_DIR / "voice_samples"
FINAL_AUDIO_STORAGE_DIR = STORAGE_DIR / "final"
EPISODES_COLLECTION = "episodes"
ALLOWED_IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
ALLOWED_VOICE_SAMPLE_SUFFIXES = {".webm", ".mp3", ".wav", ".m4a"}
LOGGER = logging.getLogger("podcaste.videos")

load_app_env()
APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")

router = APIRouter(tags=["videos"])


class VideoCreateRequest(BaseModel):
    episode_id: str
    host_avatar_type: str = "preset"
    host_avatar_value: str = "male_professional_1"
    guest_avatar_type: str = "preset"
    guest_avatar_value: str = "female_professional_1"
    host_engine: str = "gtts"
    host_voice: str = "en"
    guest_engine: str = "gtts"
    guest_voice: str = "en"


class VideoStatusResponse(BaseModel):
    episode_id: str
    status: str
    video_url: str
    background_url: str = ""
    background_prompt: str = ""


class VideoProgressResponse(BaseModel):
    episode_id: str
    stage: str
    percent: int


class AvatarUploadResponse(BaseModel):
    image_url: str


class VoiceSampleUploadResponse(BaseModel):
    file_path: str | None = None
    file_url: str | None = None
    filename: str | None = None
    success: bool
    error: str | None = None


PRESET_AVATAR_IDS = {avatar["id"] for avatar in avatar_service.get_preset_avatars()}
VIDEO_PROGRESS_FILENAME = "progress.json"
PRESET_VOICES = [
    {"id": "21m00Tcm4TlvDq8ikWAM", "name": "Rachel", "gender": "female"},
    {"id": "pNInz6obpgDQGcFmaJgB", "name": "Adam", "gender": "male"},
    {"id": "ErXwobaYiN019PkySvjV", "name": "Antoni", "gender": "male"},
    {"id": "AZnzlk1XvdvUeBnXmlld", "name": "Domi", "gender": "female"},
    {"id": "TxGEqnHWrfWFTfGW9XjX", "name": "Josh", "gender": "male"},
]


def _firestore_http_exception(error: dict[str, Any]) -> HTTPException:
    LOGGER.warning("Firestore video request failed: %s", error["error_code"])
    return HTTPException(
        status_code=error["http_status"],
        detail={
            "success": False,
            "service": "firestore",
            "error_code": error["error_code"],
            "message": error["message"],
            "action": error["action"],
        },
    )


def _raise_firestore_http_exception(exc: Exception) -> None:
    raise _firestore_http_exception(classify_firestore_error(exc)) from exc


def _serialize_document(document) -> dict[str, Any]:
    data = document.to_dict() or {}
    data["id"] = document.id
    return jsonable_encoder(data)


def _storage_url(relative_path: Path) -> str:
    return f"{APP_BASE_URL}/storage/{relative_path.as_posix()}"


def _video_progress_path(episode_id: str) -> Path:
    return (VIDEOS_STORAGE_DIR / episode_id / VIDEO_PROGRESS_FILENAME).resolve()


def _write_video_progress(episode_id: str, stage: str, percent: int) -> None:
    progress_path = _video_progress_path(episode_id)
    progress_path.parent.mkdir(parents=True, exist_ok=True)
    progress_path.write_text(
        json.dumps(
            {
                "episode_id": episode_id,
                "stage": stage,
                "percent": max(0, min(100, int(percent))),
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def _read_video_progress(episode_id: str) -> dict[str, Any] | None:
    progress_path = _video_progress_path(episode_id)
    if not progress_path.exists():
        return None

    try:
        return json.loads(progress_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def _validate_avatar_selection(avatar_type: str, avatar_value: str) -> None:
    normalized_type = avatar_type.strip().lower()
    if normalized_type not in {"preset", "upload"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "success": False,
                "service": "videos",
                "error_code": "invalid_avatar_type",
                "message": "avatar_type must be 'preset' or 'upload'.",
            },
        )

    if normalized_type == "preset" and avatar_value not in PRESET_AVATAR_IDS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "success": False,
                "service": "videos",
                "error_code": "invalid_avatar_value",
                "message": "avatar_value must be a valid preset avatar id.",
            },
        )


def _resolve_avatar_image_path(avatar_type: str, avatar_value: str) -> str:
    normalized_type = avatar_type.strip().lower()

    if normalized_type == "preset":
        preset = next(
            (
                avatar
                for avatar in avatar_service.get_preset_avatars()
                if avatar.get("id") == avatar_value
            ),
            None,
        )
        if not preset:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "success": False,
                    "service": "videos",
                    "error_code": "invalid_avatar_value",
                    "message": "avatar_value must be a valid preset avatar id.",
                },
            )

        cache_dir = (AVATARS_STORAGE_DIR / "preset_cache").resolve()
        cache_dir.mkdir(parents=True, exist_ok=True)
        cache_path = (cache_dir / f"{avatar_value}.jpg").resolve()
        if not cache_path.exists():
            avatar_service.download_image(str(preset.get("image_url", "")), str(cache_path))
        return str(cache_path)

    candidate_path = Path(avatar_value)
    if candidate_path.exists():
        return str(candidate_path.resolve())

    normalized_value = avatar_value.strip()
    if normalized_value.startswith(("http://", "https://")):
        cache_dir = (AVATARS_STORAGE_DIR / "uploaded_cache").resolve()
        cache_dir.mkdir(parents=True, exist_ok=True)
        cache_path = (cache_dir / f"{uuid4().hex}_{Path(normalized_value).name or 'avatar.jpg'}").resolve()
        avatar_service.download_image(normalized_value, str(cache_path))
        return str(cache_path)

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail={
            "success": False,
            "service": "videos",
            "error_code": "invalid_avatar_value",
            "message": "Uploaded avatar path could not be resolved.",
        },
    )


def _load_video_dialogue(script_json: Any) -> list[dict[str, str]]:
    raw_dialogue = json.loads(script_json) if isinstance(script_json, str) else script_json
    if not isinstance(raw_dialogue, list):
        raise RuntimeError("Episode script_json must be a JSON array of dialogue turns.")

    normalized_dialogue: list[dict[str, str]] = []
    for index, turn in enumerate(raw_dialogue):
        if not isinstance(turn, dict):
            raise RuntimeError(f"Dialogue turn at index {index} is invalid.")

        speaker = str(turn.get("speaker", "")).strip().upper()
        line = str(turn.get("line", "")).strip()
        if speaker not in {"HOST", "GUEST"}:
            raise RuntimeError(f"Dialogue turn at index {index} has an invalid speaker.")
        if not line:
            raise RuntimeError(f"Dialogue turn at index {index} has an empty line.")

        normalized_dialogue.append(
            {
                "speaker": speaker,
                "line": line,
            }
        )

    if not normalized_dialogue:
        raise RuntimeError("Episode script_json must include at least one dialogue turn.")

    return normalized_dialogue


def _speaker_avatar_config_for_request(
    speaker: str,
    request: VideoCreateRequest,
) -> tuple[str, str]:
    normalized_speaker = speaker.strip().upper()
    if normalized_speaker == "HOST":
        return request.host_avatar_type, request.host_avatar_value
    if normalized_speaker == "GUEST":
        return request.guest_avatar_type, request.guest_avatar_value
    raise RuntimeError(f"Unsupported speaker '{speaker}'.")


@router.get("/avatars")
def list_avatars() -> list[dict[str, str]]:
    return avatar_service.get_preset_avatars()


@router.post("/upload-avatar", response_model=AvatarUploadResponse)
async def upload_avatar(image_file: UploadFile = File(...)) -> dict[str, str]:
    suffix = Path(image_file.filename or "").suffix.lower()
    if suffix not in ALLOWED_IMAGE_SUFFIXES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "success": False,
                "service": "videos",
                "error_code": "invalid_avatar_file",
                "message": "Avatar upload must be a jpg or png image.",
            },
        )

    AVATARS_STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = f"{uuid4().hex}_{Path(image_file.filename or 'avatar').name}"
    local_path = (AVATARS_STORAGE_DIR / safe_name).resolve()

    try:
        with local_path.open("wb") as buffer:
            shutil.copyfileobj(image_file.file, buffer)
        image_url = avatar_service.upload_user_image(str(local_path))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "success": False,
                "service": "videos",
                "error_code": "avatar_upload_failed",
                "message": str(exc) or "Could not upload avatar image.",
            },
        ) from exc
    finally:
        image_file.file.close()

    return {"image_url": image_url}


@router.get("/preset-voices")
def list_preset_voices() -> list[dict[str, str]]:
    return PRESET_VOICES


@router.post("/upload-voice-sample", response_model=VoiceSampleUploadResponse)
async def upload_voice_sample(audio_file: UploadFile = File(...)) -> dict[str, Any]:
    suffix = Path(audio_file.filename or "").suffix.lower()
    if suffix not in ALLOWED_VOICE_SAMPLE_SUFFIXES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "success": False,
                "service": "videos",
                "error_code": "invalid_voice_sample_file",
                "message": "Voice sample upload must be a webm, mp3, wav, or m4a file.",
            },
        )

    ffmpeg_binary = os.getenv("FFMPEG_BINARY", "ffmpeg")
    app_base_url = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")
    save_dir = VOICE_SAMPLES_STORAGE_DIR.resolve()
    save_dir.mkdir(parents=True, exist_ok=True)
    file_id = uuid4().hex[:8]
    original_ext = suffix.lstrip(".") or "webm"
    original_path = (save_dir / f"{file_id}.{original_ext}").resolve()
    wav_path = (save_dir / f"{file_id}.wav").resolve()

    try:
        content = await audio_file.read()
        with original_path.open("wb") as buffer:
            buffer.write(content)

        conversion = subprocess.run(
            [
                ffmpeg_binary,
                "-y",
                "-i",
                str(original_path),
                "-ar",
                "22050",
                "-ac",
                "1",
                "-acodec",
                "pcm_s16le",
                str(wav_path),
            ],
            capture_output=True,
            text=True,
        )

        if conversion.returncode != 0:
            LOGGER.warning(
                "Voice sample conversion failed for %s: %s",
                original_path.name,
                (conversion.stderr or conversion.stdout or "").strip()[:500],
            )

        if wav_path.exists() and wav_path.stat().st_size > 0:
            final_path = wav_path
            filename = wav_path.name
        else:
            final_path = original_path
            filename = original_path.name

        file_url = f"{app_base_url}/storage/voice_samples/{filename}"
        return {
            "success": True,
            "file_path": str(final_path),
            "file_url": file_url,
            "filename": filename,
        }
    except Exception as exc:
        LOGGER.warning("Voice sample upload failed: %s", exc)
        return {
            "success": False,
            "file_path": None,
            "file_url": None,
            "filename": None,
            "error": str(exc),
        }
    finally:
        audio_file.file.close()


@router.post("/create")
async def create_video(request: VideoCreateRequest, db=Depends(get_db)):
    stage = "fetch_episode"
    episode_id = request.episode_id
    episode_ref = None
    episode_exists = False

    try:
        _validate_avatar_selection(request.host_avatar_type, request.host_avatar_value)
        _validate_avatar_selection(request.guest_avatar_type, request.guest_avatar_value)
        _write_video_progress(episode_id, "starting", 0)

        episode_ref = db.collection("episodes").document(episode_id)
        snapshot = episode_ref.get()
        episode = snapshot.to_dict() if snapshot.exists else None
        if not episode:
            raise HTTPException(status_code=404, detail="Episode not found")

        episode_exists = True
        episode_ref.update({"status": "video_generating"})

        app_base_url = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")

        stage = "parse_dialogue"
        script_json = episode.get("script_json", "[]")
        dialogue = json.loads(script_json) if isinstance(script_json, str) else script_json
        if not isinstance(dialogue, list):
            raise RuntimeError("Episode script_json must be a JSON array of dialogue turns.")

        stage = "collect_clips"
        clips_dir = (CLIPS_STORAGE_DIR / episode_id).resolve()
        video_dir = (VIDEOS_STORAGE_DIR / episode_id).resolve()
        video_dir.mkdir(parents=True, exist_ok=True)

        host_clips: list[str] = []
        guest_clips: list[str] = []

        for i, turn in enumerate(dialogue):
            clip_path = (clips_dir / f"turn_{i}.mp3").resolve()
            if not clip_path.exists():
                continue

            speaker = str(turn.get("speaker", "HOST")).strip().upper()
            if speaker == "GUEST":
                guest_clips.append(str(clip_path))
            else:
                host_clips.append(str(clip_path))

        host_clips = host_clips[:4]
        guest_clips = guest_clips[:4]

        if not host_clips and not guest_clips:
            final_audio = (FINAL_AUDIO_STORAGE_DIR / episode_id / "podcast.mp3").resolve()
            if final_audio.exists():
                host_clips = [str(final_audio)]
                guest_clips = [str(final_audio)]
            else:
                raise RuntimeError("No audio clips found for video generation.")

        stage = "merge_audio"
        _write_video_progress(episode_id, "merge audio", 15)
        host_audio = (video_dir / "host_audio.mp3").resolve()
        guest_audio = (video_dir / "guest_audio.mp3").resolve()

        if len(host_clips) > 1:
            video_render_service.concatenate_audio(host_clips, str(host_audio))
        elif host_clips:
            shutil.copyfile(host_clips[0], host_audio)

        if len(guest_clips) > 1:
            video_render_service.concatenate_audio(guest_clips, str(guest_audio))
        elif guest_clips:
            shutil.copyfile(guest_clips[0], guest_audio)

        if not host_audio.exists() and guest_audio.exists():
            shutil.copyfile(guest_audio, host_audio)
        if not guest_audio.exists() and host_audio.exists():
            shutil.copyfile(host_audio, guest_audio)

        if not host_audio.exists() or not guest_audio.exists():
            raise RuntimeError("Could not prepare host and guest audio for video generation.")

        stage = "render_host"
        _write_video_progress(episode_id, "render host", 40)
        host_video = (video_dir / "host_video.mp4").resolve()
        avatar_service.create_talking_avatar(
            audio_path=str(host_audio),
            avatar_type=request.host_avatar_type,
            avatar_value=request.host_avatar_value,
            output_path=str(host_video),
        )

        stage = "render_guest"
        _write_video_progress(episode_id, "render guest", 70)
        guest_video = (video_dir / "guest_video.mp4").resolve()
        avatar_service.create_talking_avatar(
            audio_path=str(guest_audio),
            avatar_type=request.guest_avatar_type,
            avatar_value=request.guest_avatar_value,
            output_path=str(guest_video),
        )

        stage = "merge_video"
        _write_video_progress(episode_id, "final merge", 90)
        final_video = (video_dir / "final.mp4").resolve()
        video_render_service.merge_side_by_side(
            str(host_video),
            str(guest_video),
            str(final_video),
        )
        if not final_video.exists() or final_video.stat().st_size == 0:
            raise RuntimeError("Final video was not created.")

        stage = "update_firestore"
        video_url = f"{app_base_url}/storage/videos/{episode_id}/final.mp4"
        episode_ref.update(
            {
                "video_url": video_url,
                "status": "video_done",
            }
        )
        _write_video_progress(episode_id, "complete", 100)

        return {
            "success": True,
            "video_url": video_url,
            "episode_id": episode_id,
        }

    except HTTPException as exc:
        if episode_ref is not None and episode_exists:
            try:
                episode_ref.update({"status": "video_error"})
            except Exception:
                pass
        _write_video_progress(episode_id, stage, 0)
        raise exc
    except Exception as exc:
        if episode_ref is not None and episode_exists:
            try:
                episode_ref.update({"status": "video_error"})
            except Exception:
                pass
        _write_video_progress(episode_id, stage, 0)
        raise HTTPException(
            status_code=502,
            detail={
                "success": False,
                "message": str(exc),
            },
        ) from exc


@router.get("/{episode_id}/status", response_model=VideoStatusResponse)
def get_video_status(episode_id: str, db=Depends(get_db)) -> dict[str, str]:
    try:
        episode_ref = db.collection("episodes").document(episode_id)
        snapshot = episode_ref.get()
    except Exception as exc:
        _raise_firestore_http_exception(exc)

    if not snapshot.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "success": False,
                "service": "firestore",
                "error_code": "episode_not_found",
                "message": f"Episode '{episode_id}' was not found.",
                "action": "Create the episode first or verify the episode id.",
            },
        )

    episode = _serialize_document(snapshot)
    return {
        "episode_id": episode_id,
        "status": str(episode.get("status", "pending")),
        "video_url": str(episode.get("video_url", "")),
        "background_url": str(episode.get("background_url", "")),
        "background_prompt": str(episode.get("background_prompt", "")),
    }


@router.get("/{episode_id}/progress", response_model=VideoProgressResponse)
def get_video_progress(episode_id: str, db=Depends(get_db)) -> dict[str, Any]:
    progress = _read_video_progress(episode_id)
    if progress:
        return {
            "episode_id": episode_id,
            "stage": str(progress.get("stage") or "starting"),
            "percent": max(0, min(100, int(progress.get("percent") or 0))),
        }

    try:
        episode_ref = db.collection("episodes").document(episode_id)
        snapshot = episode_ref.get()
    except Exception as exc:
        _raise_firestore_http_exception(exc)

    if not snapshot.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "success": False,
                "service": "firestore",
                "error_code": "episode_not_found",
                "message": f"Episode '{episode_id}' was not found.",
                "action": "Create the episode first or verify the episode id.",
            },
        )

    episode = _serialize_document(snapshot)
    current_status = str(episode.get("status", "pending"))
    if current_status == "video_done":
        return {"episode_id": episode_id, "stage": "complete", "percent": 100}
    if current_status == "video_error":
        return {"episode_id": episode_id, "stage": "error", "percent": 0}
    return {"episode_id": episode_id, "stage": "starting", "percent": 0}

