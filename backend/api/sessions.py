from __future__ import annotations

import asyncio
import json
import math
import os
import shutil
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from gtts import gTTS
from pydantic import BaseModel, Field

from db import classify_firestore_error, get_db, get_firestore_module
from runtime_checks import load_app_env
from services import conversation_service, render_service, session_service, stt_service

BASE_DIR = Path(__file__).resolve().parents[1]
SESSIONS_STORAGE_DIR = BASE_DIR / "storage" / "sessions"
CLIPS_STORAGE_DIR = BASE_DIR / "storage" / "clips"
EPISODES_COLLECTION = "episodes"

load_app_env()
APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")

router = APIRouter(tags=["sessions"])

SESSION_AI_VOICE = {
    "host": {"lang": "en", "tld": "com"},
    "ai": {"lang": "en", "tld": "co.uk"},
}
SUPPORTED_UPLOAD_SUFFIXES = {".mp3", ".wav", ".webm", ".ogg", ".m4a", ".mp4"}


class SessionCreateRequest(BaseModel):
    topic: str = Field(..., min_length=1)
    mode: str = Field(...)


class SessionTextResponseRequest(BaseModel):
    user_text: str = Field(..., min_length=1)


def _storage_url(relative_path: Path) -> str:
    return f"{APP_BASE_URL}/storage/{relative_path.as_posix()}"


def _episode_collection(db: Any):
    return db.collection(EPISODES_COLLECTION)


def _session_dir(session_id: str) -> Path:
    session_dir = (SESSIONS_STORAGE_DIR / session_id).resolve()
    session_dir.mkdir(parents=True, exist_ok=True)
    return session_dir


def _assistant_role_for_mode(mode: str) -> str:
    return "host" if mode == "live_guest" else "ai"


def _episode_speaker_for_session_role(role: str) -> str:
    return "GUEST" if str(role).strip().lower() == "user" else "HOST"


def _next_ai_turn_number(turns: list[dict[str, Any]]) -> int:
    return sum(1 for turn in turns if str(turn.get("role", "")).strip().lower() in {"host", "ai"})


def _synthesize_turn_audio(session_id: str, turn_number: int, role: str, text: str) -> str:
    voice = SESSION_AI_VOICE.get(role)
    if not voice:
        raise RuntimeError("Unsupported AI turn role for audio synthesis.")

    audio_path = (_session_dir(session_id) / f"turn_{turn_number}.mp3").resolve()
    try:
        tts = gTTS(text=text, lang=voice["lang"], tld=voice["tld"])
        tts.save(str(audio_path))
    except Exception as exc:
        raise RuntimeError("Failed to synthesize session audio with gTTS.") from exc

    return _storage_url(Path("sessions") / session_id / audio_path.name)


def _synthesize_episode_turn_audio(text: str, speaker: str, output_path: Path) -> str:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tld = "co.uk" if speaker == "GUEST" else "com"
    try:
        tts = gTTS(text=text, lang="en", tld=tld)
        tts.save(str(output_path))
    except Exception as exc:
        raise RuntimeError("Failed to synthesize episode clip for a text-only session turn.") from exc
    return str(output_path)


def _save_uploaded_audio(session_id: str, turn_index: int, audio_file: UploadFile) -> tuple[str, Path]:
    suffix = Path(audio_file.filename or "").suffix.lower()
    if suffix not in SUPPORTED_UPLOAD_SUFFIXES:
        raise RuntimeError("Uploaded audio must be an mp3, wav, webm, ogg, m4a, or mp4 file.")

    destination = (_session_dir(session_id) / f"user_turn_{turn_index}{suffix}").resolve()
    try:
        with destination.open("wb") as buffer:
            shutil.copyfileobj(audio_file.file, buffer)
    finally:
        audio_file.file.close()

    return _storage_url(Path("sessions") / session_id / destination.name), destination


def _export_session_turn_clip_to_episode(
    *,
    turn: dict[str, Any],
    speaker: str,
    output_path: Path,
) -> str:
    text = str(turn.get("content", "")).strip()
    if not text:
        raise RuntimeError("Session turn is missing text content for episode export.")

    audio_url = str(turn.get("audio_url", "")).strip()
    if audio_url:
        source_audio_path = session_service._resolve_local_audio_path(audio_url)
        try:
            return render_service.transcode_audio_to_mp3(source_audio_path, str(output_path))
        except Exception as exc:
            raise RuntimeError(f"Failed to normalize session turn audio for episode export: {exc}") from exc

    return _synthesize_episode_turn_audio(text, speaker, output_path)


def _create_episode_from_session(session_id: str, session: dict[str, Any]) -> str:
    existing_episode_id = str(session.get("episode_id", "")).strip()
    if existing_episode_id:
        return existing_episode_id

    db = get_db()
    firestore_api = get_firestore_module()
    episode_ref = _episode_collection(db).document()
    episode_id = episode_ref.id
    clips_dir = (CLIPS_STORAGE_DIR / episode_id).resolve()
    clips_dir.mkdir(parents=True, exist_ok=True)

    dialogue: list[dict[str, str]] = []
    turns = session.get("turns", [])
    if not isinstance(turns, list):
        turns = []

    for turn in turns:
        if not isinstance(turn, dict):
            continue

        content = str(turn.get("content", "")).strip()
        if not content:
            continue

        speaker = _episode_speaker_for_session_role(str(turn.get("role", "")))
        clip_index = len(dialogue)
        clip_output_path = (clips_dir / f"turn_{clip_index}.mp3").resolve()
        _export_session_turn_clip_to_episode(
            turn=turn,
            speaker=speaker,
            output_path=clip_output_path,
        )
        dialogue.append(
            {
                "speaker": speaker,
                "line": content,
            }
        )

    if not dialogue:
        raise RuntimeError("Session does not contain any turns that can be converted into an episode.")

    duration_estimate = int(session.get("duration_estimate") or 0)
    duration_minutes = max(1, math.ceil(duration_estimate / 60)) if duration_estimate > 0 else 1
    mode = str(session.get("mode", "")).strip().lower()
    tone = "interview" if mode == "live_guest" else "conversational"
    topic = str(session.get("topic", "")).strip() or f"Session {session_id}"
    final_audio_url = str(session.get("final_audio_url", "")).strip()

    episode_ref.set(
        {
            "id": episode_id,
            "topic": topic,
            "audience": "general audience",
            "tone": tone,
            "duration_minutes": duration_minutes,
            "user_id": str(session.get("user_id", "")).strip(),
            "language_code": "en",
            "language_name": "English",
            "host_engine": "gtts",
            "host_voice_id": "com",
            "guest_engine": "gtts",
            "guest_voice_id": "co.uk",
            "script_json": json.dumps(dialogue, ensure_ascii=False),
            "status": "done",
            "audio_url": final_audio_url,
            "video_url": "",
            "background_url": "",
            "background_prompt": "",
            "created_at": firestore_api.SERVER_TIMESTAMP,
        }
    )
    session_service.update_session(session_id, {"episode_id": episode_id})
    return episode_id


def _session_http_exception(exc: Exception) -> HTTPException:
    message = str(exc).strip() or "Session request failed."
    normalized = message.lower()

    if "session '" in normalized and "was not found" in normalized:
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "success": False,
                "service": "sessions",
                "error_code": "session_not_found",
                "message": message,
            },
        )

    if any(token in normalized for token in ("firestore", "firebase", "service account", "cloud firestore")):
        error = classify_firestore_error(message=message)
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

    if any(
        token in normalized
        for token in (
            "unsupported",
            "required",
            "must be",
            "missing",
            "not found:",
            "does not contain any audio turns",
            "not active",
        )
    ):
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "success": False,
                "service": "sessions",
                "error_code": "invalid_session_request",
                "message": message,
            },
        )

    if any(
        token in normalized
        for token in (
            "transcrib",
            "synthes",
            "groq",
            "gtts",
            "whisper",
            "failed to generate",
            "empty conversational response",
        )
    ):
        return HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "success": False,
                "service": "sessions",
                "error_code": "session_processing_failed",
                "message": message,
            },
        )

    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail={
            "success": False,
            "service": "sessions",
            "error_code": "session_unknown_error",
            "message": message,
        },
    )


@router.post("/create", status_code=status.HTTP_201_CREATED)
async def create_session(request: dict, db=Depends(get_db)) -> dict[str, Any]:
    try:
        import uuid
        from datetime import datetime

        from services.multilingual_tts_service import synthesize_gtts

        app_base_url = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")

        topic = str(request.get("topic", "AI and Technology")).strip() or "AI and Technology"
        mode = str(request.get("mode", "voice_chat")).strip() or "voice_chat"
        if mode not in {"voice_chat", "live_guest"}:
            raise HTTPException(status_code=400, detail="Unsupported session mode")

        session_id = str(uuid.uuid4())[:12]
        assistant_role = _assistant_role_for_mode(mode)

        session_data = {
            "id": session_id,
            "topic": topic,
            "mode": mode,
            "status": "active",
            "turns": [],
            "final_audio_url": "",
            "episode_id": "",
            "created_at": datetime.utcnow().isoformat(),
        }
        db.collection("sessions").document(session_id).set(session_data)

        if mode == "live_guest":
            opening = (
                "Welcome to our podcast! I am your AI host. "
                f"Today we are discussing {topic}. Could you start by introducing yourself "
                "and sharing your perspective on this topic?"
            )
        else:
            opening = (
                "Welcome to our AI podcast! "
                f"Today we are exploring {topic}. What are your thoughts on this fascinating subject?"
            )

        audio_dir = _session_dir(session_id)
        audio_path = str((audio_dir / "turn_0.mp3").resolve())

        await asyncio.wait_for(
            asyncio.to_thread(synthesize_gtts, opening, "en", audio_path),
            timeout=15,
        )

        audio_url = f"{app_base_url}/storage/sessions/{session_id}/turn_0.mp3"
        db.collection("sessions").document(session_id).update(
            {
                "turns": [
                    {
                        "role": assistant_role,
                        "text": opening,
                        "content": opening,
                        "audio_url": audio_url,
                    }
                ]
            }
        )

        return {
            "session_id": session_id,
            "mode": mode,
            "topic": topic,
            "opening_text": opening,
            "opening_audio_url": audio_url,
            "status": "active",
        }
    except asyncio.TimeoutError as exc:
        raise HTTPException(status_code=504, detail="Session opening audio generation timed out") from exc
    except HTTPException:
        raise
    except Exception as exc:
        import traceback

        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/{session_id}/respond")
async def respond_to_session(session_id: str, audio_file: UploadFile = File(...)) -> dict[str, Any]:
    temp_audio_path: Path | None = None
    warning: str | None = None

    try:
        session = session_service.get_session(session_id)
        if session.get("status") != "active":
            raise RuntimeError("Session is not active.")

        user_turn_index = len(session.get("turns", []))
        user_audio_url, local_audio_path = _save_uploaded_audio(session_id, user_turn_index, audio_file)

        with tempfile.NamedTemporaryFile(suffix=local_audio_path.suffix, delete=False) as tmp_file:
            temp_audio_path = Path(tmp_file.name)
        shutil.copyfile(local_audio_path, temp_audio_path)

        try:
            user_text = stt_service.transcribe_audio(str(temp_audio_path))
        except Exception as exc:
            raise RuntimeError(f"Transcription failed for uploaded audio: {exc}") from exc

        if not user_text:
            warning = "No speech was detected in the uploaded recording."

        session = session_service.add_turn(session_id, "user", user_text, user_audio_url)

        assistant_role = _assistant_role_for_mode(str(session.get("mode", "")))
        ai_turn_number = _next_ai_turn_number(session.get("turns", []))
        ai_text = conversation_service.get_ai_response(
            session.get("turns", []),
            str(session.get("mode", "")),
            str(session.get("topic", "")),
        )
        ai_audio_url = _synthesize_turn_audio(session_id, ai_turn_number, assistant_role, ai_text)
        session = session_service.add_turn(session_id, assistant_role, ai_text, ai_audio_url)
    except Exception as exc:
        raise _session_http_exception(exc) from exc
    finally:
        if temp_audio_path is not None:
            try:
                temp_audio_path.unlink(missing_ok=True)
            except Exception:
                pass

    response = {
        "user_text": user_text,
        "ai_text": ai_text,
        "ai_audio_url": ai_audio_url,
        "turn_number": ai_turn_number,
        "is_conversation_active": session.get("status") == "active",
    }
    if warning:
        response["warning"] = warning
    return response


@router.post("/{session_id}/respond-text")
def respond_to_session_with_text(session_id: str, payload: SessionTextResponseRequest) -> dict[str, Any]:
    try:
        session = session_service.get_session(session_id)
        if session.get("status") != "active":
            raise RuntimeError("Session is not active.")

        user_text = payload.user_text.strip()
        session = session_service.add_turn(session_id, "user", user_text, "")

        assistant_role = _assistant_role_for_mode(str(session.get("mode", "")))
        ai_turn_number = _next_ai_turn_number(session.get("turns", []))
        ai_text = conversation_service.get_ai_response(
            session.get("turns", []),
            str(session.get("mode", "")),
            str(session.get("topic", "")),
        )
        ai_audio_url = _synthesize_turn_audio(session_id, ai_turn_number, assistant_role, ai_text)
        session = session_service.add_turn(session_id, assistant_role, ai_text, ai_audio_url)
    except Exception as exc:
        raise _session_http_exception(exc) from exc

    return {
        "user_text": user_text,
        "ai_text": ai_text,
        "ai_audio_url": ai_audio_url,
        "turn_number": ai_turn_number,
        "is_conversation_active": session.get("status") == "active",
    }


@router.post("/{session_id}/end")
def end_session(session_id: str) -> dict[str, Any]:
    try:
        session = session_service.end_session(session_id)
        episode_id = _create_episode_from_session(session_id, session)
    except Exception as exc:
        raise _session_http_exception(exc) from exc

    return {
        "final_audio_url": session.get("final_audio_url", ""),
        "total_turns": len(session.get("turns", [])),
        "duration_estimate": session.get("duration_estimate", 0),
        "episode_id": episode_id,
    }


@router.get("/{session_id}")
def get_session(session_id: str) -> dict[str, Any]:
    try:
        session = session_service.get_session(session_id)
    except Exception as exc:
        raise _session_http_exception(exc) from exc

    return {
        "id": session.get("id", session_id),
        "topic": session.get("topic", ""),
        "mode": session.get("mode", ""),
        "status": session.get("status", "active"),
        "turns": session.get("turns", []),
        "final_audio_url": session.get("final_audio_url", ""),
        "episode_id": session.get("episode_id", ""),
    }


@router.get("")
def list_sessions() -> list[dict[str, Any]]:
    try:
        sessions = session_service.list_sessions()
    except Exception as exc:
        raise _session_http_exception(exc) from exc

    return sessions
