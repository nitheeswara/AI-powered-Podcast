from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from api.episodes import router as episodes_router
from api.sessions import router as sessions_router
from api.videos import router as videos_router
from db import can_initialize_firebase, probe_firestore_connection
from runtime_checks import (
    detect_ffmpeg,
    get_debug_env_checks,
    get_missing_env_vars,
    load_app_env,
    probe_openai_connection,
)

BASE_DIR = Path(__file__).resolve().parent
storage_dir = BASE_DIR / "storage"
videos_storage_dir = storage_dir / "videos"
voice_samples_storage_dir = storage_dir / "voice_samples"
previews_storage_dir = storage_dir / "previews"
LOGGER = logging.getLogger("podcaste.startup")

load_app_env()
storage_dir.mkdir(exist_ok=True)
videos_storage_dir.mkdir(parents=True, exist_ok=True)
voice_samples_storage_dir.mkdir(parents=True, exist_ok=True)
previews_storage_dir.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="AI Podcast Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(episodes_router, prefix="/episodes")
app.include_router(sessions_router, prefix="/sessions")
app.include_router(videos_router, prefix="/videos")
app.mount("/storage/previews", StaticFiles(directory=str(previews_storage_dir)), name="previews")
app.mount("/storage/voice_samples", StaticFiles(directory=str(voice_samples_storage_dir)), name="voice_samples")
app.mount("/storage/videos", StaticFiles(directory=str(videos_storage_dir)), name="storage-videos")
app.mount("/storage", StaticFiles(directory=str(storage_dir)), name="storage")


@app.on_event("startup")
async def validate_startup_configuration() -> None:
    missing = get_missing_env_vars()
    if missing:
        LOGGER.warning(
            "Startup configuration missing environment variables: %s",
            ", ".join(missing),
        )
    else:
        LOGGER.info("Startup configuration validated: no required environment variables missing.")

    firestore_health = probe_firestore_connection()
    if firestore_health["ok"]:
        LOGGER.info("Firestore startup check passed.")
    else:
        LOGGER.warning("Firestore startup check failed: %s", firestore_health["error_code"])


@app.get("/health", tags=["health"])
async def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "app_running": True,
    }


@app.get("/debug/config-status", tags=["debug"])
async def debug_config_status() -> dict[str, Any]:
    notes: list[str] = []

    firebase_init = can_initialize_firebase()
    firestore_probe = probe_firestore_connection()
    openai_status = probe_openai_connection()
    ffmpeg_status = detect_ffmpeg()

    notes.extend(firebase_init["issues"])
    notes.extend(firestore_probe["issues"])
    notes.extend(openai_status["issues"])
    notes.extend(ffmpeg_status["issues"])

    unique_notes: list[str] = []
    for note in notes:
        if note and note not in unique_notes:
            unique_notes.append(note)

    return {
        "app_running": True,
        "firebase_configured": firebase_init["configured"],
        "firestore_client_initialized": firestore_probe["client_initialized"],
        "firestore_reachable": firestore_probe["reachable"],
        "firestore_error_code": firestore_probe["error_code"],
        "firestore_message": firestore_probe["message"],
        "openai_configured": openai_status["configured"],
        "openai_reachable": openai_status["reachable"],
        "openai_error_code": openai_status["error_code"],
        "openai_message": openai_status["message"],
        "retryable": openai_status["retryable"],
        "ffmpeg_available": ffmpeg_status["available"],
        "ffmpeg_binary": ffmpeg_status["binary"],
        "env_checks": get_debug_env_checks(),
        "notes": unique_notes,
    }
