from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi.encoders import jsonable_encoder

from db import get_db, get_firestore_module
from runtime_checks import load_app_env
from services import render_service

BASE_DIR = Path(__file__).resolve().parents[1]
STORAGE_DIR = BASE_DIR / "storage"
SESSIONS_STORAGE_DIR = STORAGE_DIR / "sessions"
SESSIONS_COLLECTION = "sessions"
SUPPORTED_MODES = {"voice_chat", "live_guest"}
SUPPORTED_ROLES = {"host", "user", "ai"}

load_app_env()
APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")


def _collection(db: Any):
    return db.collection(SESSIONS_COLLECTION)


def _get_firestore_db():
    return get_db()


def _get_firestore_api():
    return get_firestore_module()


def _get_session_snapshot(session_id: str):
    db = _get_firestore_db()
    doc_ref = _collection(db).document(session_id)
    snapshot = doc_ref.get()
    if not snapshot.exists:
        raise RuntimeError(f"Session '{session_id}' was not found.")
    return db, doc_ref, snapshot


def _serialize_session(snapshot) -> dict[str, Any]:
    data = snapshot.to_dict() or {}
    data["id"] = snapshot.id
    data.setdefault("topic", "")
    data.setdefault("mode", "")
    data.setdefault("status", "active")
    data.setdefault("turns", [])
    data.setdefault("final_audio_url", "")
    data.setdefault("episode_id", "")
    return jsonable_encoder(data)


def _estimate_duration_seconds(turns: list[dict[str, Any]]) -> int:
    total_words = sum(len(str(turn.get("content", "")).split()) for turn in turns)
    if total_words <= 0:
        return 0
    return max(1, round(total_words / 2.5))


def _resolve_local_audio_path(audio_url: str) -> str:
    raw_value = str(audio_url).strip()
    if not raw_value:
        raise RuntimeError("Session turn is missing an audio URL.")

    candidate_path = Path(raw_value)
    if candidate_path.is_absolute() and candidate_path.exists():
        return str(candidate_path.resolve())

    if raw_value.startswith(APP_BASE_URL):
        raw_value = raw_value[len(APP_BASE_URL) :]

    if raw_value.startswith("/storage/"):
        relative_storage_path = raw_value.replace("/storage/", "", 1).replace("/", os.sep)
        local_path = (STORAGE_DIR / Path(relative_storage_path)).resolve()
        if local_path.exists():
            return str(local_path)

    fallback_path = (BASE_DIR / raw_value).resolve()
    if fallback_path.exists():
        return str(fallback_path)

    raise RuntimeError(f"Session audio file was not found: {audio_url}")


def create_session(topic: str, mode: str) -> str:
    topic_value = str(topic).strip()
    if not topic_value:
        raise RuntimeError("Session topic is required.")
    if mode not in SUPPORTED_MODES:
        raise RuntimeError("Unsupported session mode. Expected 'voice_chat' or 'live_guest'.")

    db = _get_firestore_db()
    firestore_api = _get_firestore_api()
    doc_ref = _collection(db).document()
    doc_ref.set(
        {
            "id": doc_ref.id,
            "topic": topic_value,
            "mode": mode,
            "status": "active",
            "turns": [],
            "final_audio_url": "",
            "episode_id": "",
            "created_at": firestore_api.SERVER_TIMESTAMP,
        }
    )
    return doc_ref.id


def add_turn(session_id: str, role: str, text: str, audio_url: str | None) -> dict[str, Any]:
    normalized_role = str(role).strip().lower()
    if normalized_role not in SUPPORTED_ROLES:
        raise RuntimeError("Unsupported turn role. Expected 'host', 'ai', or 'user'.")

    _, doc_ref, snapshot = _get_session_snapshot(session_id)
    session = _serialize_session(snapshot)
    turns = list(session.get("turns", []))
    turns.append(
        {
            "role": normalized_role,
            "content": str(text).strip(),
            "audio_url": str(audio_url or "").strip(),
        }
    )
    doc_ref.update({"turns": turns})
    return _serialize_session(doc_ref.get())


def update_session(session_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    _, doc_ref, _ = _get_session_snapshot(session_id)
    doc_ref.update(payload)
    return _serialize_session(doc_ref.get())


def get_session(session_id: str) -> dict[str, Any]:
    _, _, snapshot = _get_session_snapshot(session_id)
    return _serialize_session(snapshot)


def list_sessions() -> list[dict[str, Any]]:
    db = _get_firestore_db()
    firestore_api = _get_firestore_api()
    snapshots = (
        _collection(db)
        .order_by("created_at", direction=firestore_api.Query.DESCENDING)
        .stream()
    )
    return [_serialize_session(snapshot) for snapshot in snapshots]


def end_session(session_id: str) -> dict[str, Any]:
    _, doc_ref, snapshot = _get_session_snapshot(session_id)
    session = _serialize_session(snapshot)

    clip_paths = [
        _resolve_local_audio_path(str(turn.get("audio_url", "")))
        for turn in session.get("turns", [])
        if str(turn.get("audio_url", "")).strip()
    ]
    if not clip_paths:
        raise RuntimeError("Session does not contain any audio turns to merge.")

    temp_final_path = Path(render_service.finalize_episode(session_id, clip_paths)).resolve()
    session_dir = (SESSIONS_STORAGE_DIR / session_id).resolve()
    session_dir.mkdir(parents=True, exist_ok=True)
    final_output_path = (session_dir / "final.mp3").resolve()

    if final_output_path.exists():
        final_output_path.unlink()
    temp_final_path.replace(final_output_path)

    if not final_output_path.exists():
        raise RuntimeError("Final session audio file was not created.")

    final_audio_url = f"{APP_BASE_URL}/storage/sessions/{session_id}/final.mp3"
    doc_ref.update(
        {
            "status": "ended",
            "final_audio_url": final_audio_url,
        }
    )

    updated_session = _serialize_session(doc_ref.get())
    updated_session["duration_estimate"] = _estimate_duration_seconds(updated_session.get("turns", []))
    return updated_session
