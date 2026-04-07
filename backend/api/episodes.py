from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field

from db import classify_firestore_error, get_db, get_firestore_module
from runtime_checks import load_app_env
from services import llm_service, multilingual_tts_service, render_service, voice_service

BASE_DIR = Path(__file__).resolve().parents[1]
CLIPS_STORAGE_DIR = BASE_DIR / "storage" / "clips"
FINAL_STORAGE_DIR = BASE_DIR / "storage" / "final"
PREVIEWS_STORAGE_DIR = BASE_DIR / "storage" / "previews"
VIDEOS_STORAGE_DIR = BASE_DIR / "storage" / "videos"
load_app_env()

APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")
EPISODES_COLLECTION = "episodes"
LOGGER = logging.getLogger("podcaste.firestore")

router = APIRouter(tags=["episodes"])


class EpisodeCreateRequest(BaseModel):
    topic: str = Field(..., min_length=1)
    audience: str = Field(..., min_length=1)
    tone: str = Field(..., min_length=1)
    duration_minutes: int = Field(..., gt=0)
    user_id: Optional[str] = None
    force_create: bool = False
    language_code: str = "en"
    language_name: str = "English"
    host_engine: Optional[str] = None
    host_voice_id: str = "21m00Tcm4TlvDq8ikWAM"
    guest_engine: Optional[str] = None
    guest_voice_id: str = "pNInz6obpgDQGcFmaJgB"


class EpisodeGenerateAudioRequest(BaseModel):
    language_code: Optional[str] = None
    host_engine: Optional[str] = None
    host_voice_id: Optional[str] = None
    guest_engine: Optional[str] = None
    guest_voice_id: Optional[str] = None


class EpisodePreviewVoiceRequest(BaseModel):
    text: str = Field(..., min_length=1)
    language_code: str = Field(..., min_length=1)
    engine: str = Field(..., min_length=1)
    voice_id: str = Field(..., min_length=1)


class EpisodeStatusResponse(BaseModel):
    id: str
    topic: str
    status: str
    audio_url: str
    language_code: str = "en"
    language_name: str = "English"
    host_engine: str = "gtts"
    host_voice_id: str = ""
    guest_engine: str = "gtts"
    guest_voice_id: str = ""
    script_json: list[dict[str, str]] = Field(default_factory=list)


class EpisodePreviewVoiceResponse(BaseModel):
    preview_url: str


class EpisodeUpdateRequest(BaseModel):
    topic: Optional[str] = Field(default=None, min_length=1)
    audience: Optional[str] = Field(default=None, min_length=1)
    tone: Optional[str] = Field(default=None, min_length=1)
    duration_minutes: Optional[int] = Field(default=None, gt=0)


class EpisodeScriptUpdateRequest(BaseModel):
    script_json: list[dict[str, str]] = Field(default_factory=list)


DEFAULT_HOST_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"
DEFAULT_GUEST_VOICE_ID = "pNInz6obpgDQGcFmaJgB"
DEFAULT_HOST_SARVAM_SPEAKER = "anushka"
DEFAULT_GUEST_SARVAM_SPEAKER = "abhilash"
DEFAULT_HOST_GTTS_SETTING = "en:com"
DEFAULT_GUEST_GTTS_SETTING = "en:co.uk"
SUPPORTED_AUDIO_ENGINES = {"sarvam", "elevenlabs", "gtts", "chatterbox"}
FEMALE_PREVIEW_TEXT = (
    "Welcome to our podcast! I am your host today and we have an amazing topic to discuss."
)
MALE_PREVIEW_TEXT = (
    "Thank you for having me! I am excited to share my expertise on this fascinating topic."
)
FEMALE_PREVIEW_VOICE_IDS = {
    "anushka",
    "kalyani",
    "pavithra",
    "rachel",
    "domi",
    "21m00tc m4tlvdq8ikwam".replace(" ", ""),
    "aznzlk1xvdvuebnxmlld",
}
PREVIEW_TEXTS = {
    "ta-IN": "வணக்கம், நான் உங்கள் AI podcast host. இன்று நாம் ஒரு சுவாரஸ்யமான தலைப்பை பற்றி பேசுவோம்.",
    "te-IN": "నమస్కారం, నేను మీ AI podcast host. ఈరోజు మనం ఒక ఆసక్తికరమైన అంశం గురించి మాట్లాడుకుందాం.",
    "hi-IN": "नमस्ते, मैं आपका AI podcast host हूं। आज हम एक दिलचस्प विषय पर बात करेंगे।",
    "kn-IN": "ನಮಸ್ಕಾರ, ನಾನು ನಿಮ್ಮ AI podcast host. ಇಂದು ನಾವು ಒಂದು ಆಸಕ್ತಿದಾಯಕ ವಿಷಯದ ಬಗ್ಗೆ ಮಾತನಾಡೋಣ.",
    "ml-IN": "നമസ്കാരം, ഞാൻ നിങ്ങളുടെ AI podcast host ആണ്. ഇന്ന് നമ്മൾ ഒരു രസകരമായ വിഷയം ചർച്ച ചെയ്യും.",
    "bn-IN": "নমস্কার, আমি আপনার AI podcast host। আজ আমরা একটি আকর্ষণীয় বিষয় নিয়ে কথা বলব।",
    "mr-IN": "नमस्कार, मी तुमचा AI podcast host आहे. आज आपण एका मनोरंजक विषयावर बोलूया.",
    "en-IN": "Hello, I am your AI podcast host. Today we will discuss a very interesting topic.",
    "en": "Hello, I am your AI podcast host. Today we will discuss a very interesting topic.",
    "en-uk": "Hello, I am your AI podcast host. Today we shall discuss a most fascinating topic.",
    "es": "Hola, soy tu presentador de podcast de IA. Hoy hablaremos sobre un tema muy interesante.",
    "fr": "Bonjour, je suis votre animateur de podcast IA. Aujourd'hui nous discuterons d'un sujet fascinant.",
    "de": "Hallo, ich bin Ihr KI-Podcast-Moderator. Heute werden wir über ein interessantes Thema sprechen.",
    "ja": "こんにちは、私はあなたのAIポッドキャストホストです。今日は興味深いトピックについて話します。",
    "zh": "你好，我是你的AI播客主持人。今天我们将讨论一个非常有趣的话题。",
    "ar": "مرحبا، أنا مضيف البودكاست الذكاء الاصطناعي. اليوم سنناقش موضوعا مثيرا للاهتمام.",
    "ko": "안녕하세요, 저는 AI 팟캐스트 호스트입니다. 오늘 우리는 흥미로운 주제에 대해 이야기하겠습니다.",
    "pt": "Olá, sou o seu apresentador de podcast de IA. Hoje vamos discutir um tema muito interessante.",
}
GTTS_LANG_MAP = {
    "en": ("en", "com"),
    "en-uk": ("en", "co.uk"),
    "en-au": ("en", "com.au"),
    "es": ("es", "es"),
    "fr": ("fr", "fr"),
    "de": ("de", "de"),
    "ja": ("ja", "com"),
    "zh": ("zh-TW", "com"),
    "ar": ("ar", "com"),
    "ko": ("ko", "com"),
    "pt": ("pt", "com.br"),
    "ta": ("ta", "co.in"),
    "te": ("te", "co.in"),
    "hi": ("hi", "co.in"),
}
INDIAN_PREVIEW_LANGUAGE_CODES = {
    "ta": "ta-IN",
    "te": "te-IN",
    "hi": "hi-IN",
    "kn": "kn-IN",
    "ml": "ml-IN",
    "bn": "bn-IN",
    "mr": "mr-IN",
}


def _normalize_preview_language_code(language_code: str) -> str:
    normalized = (language_code or "en").strip() or "en"
    if normalized in PREVIEW_TEXTS:
        return normalized

    normalized_lower = normalized.lower()
    for preview_code in PREVIEW_TEXTS:
        if preview_code.lower() == normalized_lower:
            return preview_code

    base_code = normalized_lower.split("-")[0]
    if base_code in INDIAN_PREVIEW_LANGUAGE_CODES:
        return INDIAN_PREVIEW_LANGUAGE_CODES[base_code]

    return normalized_lower


def _get_gtts_language_and_tld(language_code: str) -> tuple[str, str]:
    normalized = (language_code or "en").strip() or "en"
    normalized_lower = normalized.lower()
    return GTTS_LANG_MAP.get(
        normalized,
        GTTS_LANG_MAP.get(
            normalized_lower,
            GTTS_LANG_MAP.get(normalized_lower.split("-")[0], ("en", "com")),
        ),
    )


def _firestore_http_exception(error: dict[str, Any]) -> HTTPException:
    LOGGER.warning("Firestore request failed: %s", error["error_code"])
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



def _get_firestore_db():
    try:
        return get_db()
    except RuntimeError as exc:
        raise _firestore_http_exception(classify_firestore_error(message=str(exc))) from exc



def _firestore_api():
    try:
        return get_firestore_module()
    except RuntimeError as exc:
        raise _firestore_http_exception(classify_firestore_error(message=str(exc))) from exc



def _raise_firestore_http_exception(exc: Exception, action: str) -> None:
    error = classify_firestore_error(exc)
    raise _firestore_http_exception(error) from exc



def _collection(db: Any):
    return db.collection(EPISODES_COLLECTION)



def _serialize_document(document) -> dict[str, Any]:
    data = document.to_dict() or {}
    data["id"] = document.id
    return jsonable_encoder(data)


def _get_episode_data_with_defaults(db: Any, episode_id: str) -> dict[str, Any]:
    doc = _collection(db).document(episode_id).get()
    if not doc.exists:
        raise HTTPException(status_code=404, detail=f"Episode {episode_id} not found")

    data = doc.to_dict() or {}
    data["id"] = episode_id
    data.setdefault("status", "pending")
    data.setdefault("audio_url", None)
    data.setdefault("video_url", None)
    data.setdefault("topic", "Untitled")
    data.setdefault("script_json", "[]")
    return data


def _get_document_or_404(db: Any, episode_id: str):
    try:
        doc_ref = _collection(db).document(episode_id)
        snapshot = doc_ref.get()
    except Exception as exc:
        _raise_firestore_http_exception(exc, "reading the episode from Firestore")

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
    return doc_ref, snapshot



def _update_document(doc_ref, payload: dict[str, Any], action: str) -> None:
    try:
        doc_ref.update(payload)
    except Exception as exc:
        _raise_firestore_http_exception(exc, action)


def _delete_document(doc_ref, action: str) -> None:
    try:
        doc_ref.delete()
    except Exception as exc:
        _raise_firestore_http_exception(exc, action)


def _find_duplicate_episode(db: Any, topic: str, user_id: str):
    try:
        matches = (
            _collection(db)
            .where("topic", "==", topic)
            .where("user_id", "==", user_id)
            .limit(1)
            .stream()
        )
        return next(matches, None)
    except Exception as exc:
        _raise_firestore_http_exception(exc, "checking for duplicate episodes in Firestore")


def _remove_storage_directory(root: Path, episode_id: str) -> None:
    root_resolved = root.resolve()
    target = (root_resolved / episode_id).resolve()
    if root_resolved not in target.parents:
        raise RuntimeError(f"Refusing to delete path outside storage root: {target}")
    if target.exists():
        shutil.rmtree(target)



def _storage_url(relative_path: Path) -> str:
    return f"{APP_BASE_URL}/storage/{relative_path.as_posix()}"



def _get_language_name(language_code: str, fallback: str = "English") -> str:
    normalized_code = language_code.strip()
    for language in multilingual_tts_service.get_supported_languages():
        if language.get("code") == normalized_code:
            return str(language.get("name") or fallback)
    return fallback


def _get_language_config(language_code: str) -> Optional[dict[str, Any]]:
    normalized_code = language_code.strip()
    for language in multilingual_tts_service.get_supported_languages():
        if language.get("code") == normalized_code:
            return language
    return None


def _default_engine_for_language(language_code: str) -> str:
    normalized_code = language_code.strip().lower()
    if normalized_code.endswith("-in"):
        return "sarvam"
    if normalized_code == "en":
        return "elevenlabs"
    return "gtts"


def _normalize_audio_engine(value: Optional[str], language_code: str) -> str:
    normalized = (value or "").strip().lower()
    if normalized in SUPPORTED_AUDIO_ENGINES:
        return normalized
    return _default_engine_for_language(language_code)


def _default_sarvam_voice(language_code: str, speaker: str) -> str:
    _ = language_code
    return DEFAULT_HOST_SARVAM_SPEAKER if speaker == "HOST" else DEFAULT_GUEST_SARVAM_SPEAKER


def _default_gtts_voice_setting(speaker: str) -> str:
    normalized_speaker = speaker.strip().upper()
    return DEFAULT_HOST_GTTS_SETTING if normalized_speaker == "HOST" else DEFAULT_GUEST_GTTS_SETTING


def _normalize_gtts_voice_setting(voice_setting: str | None, speaker: str) -> str:
    normalized_setting = str(voice_setting or "").strip().lower()
    normalized_speaker = speaker.strip().upper()
    legacy_generic_settings = {
        "",
        "gtts_female",
        "gtts_female_high",
        "gtts_male",
        "gtts_male_deep",
        "en",
        "en-us",
        "en-uk",
        "en-gb",
        "com",
        "co.uk",
        "en:com",
        "en:co.uk",
    }

    if normalized_speaker == "HOST":
        if normalized_setting in legacy_generic_settings:
            return DEFAULT_HOST_GTTS_SETTING
        return str(voice_setting).strip()

    if normalized_setting in legacy_generic_settings:
        return DEFAULT_GUEST_GTTS_SETTING
    return str(voice_setting).strip()


def _default_voice_setting(engine: str, speaker: str, language_code: str) -> str:
    normalized_engine = _normalize_audio_engine(engine, language_code)
    normalized_speaker = speaker.strip().upper()

    if normalized_engine == "sarvam":
        return _default_sarvam_voice(language_code, normalized_speaker)
    if normalized_engine == "elevenlabs":
        return DEFAULT_HOST_VOICE_ID if normalized_speaker == "HOST" else DEFAULT_GUEST_VOICE_ID
    if normalized_engine == "chatterbox":
        return ""
    return _default_gtts_voice_setting(normalized_speaker)


def _ensure_distinct_speaker_voice_settings(
    language_code: str,
    host_engine: str,
    host_voice_id: str,
    guest_engine: str,
    guest_voice_id: str,
) -> tuple[str, str]:
    host_default = _default_voice_setting(host_engine, "HOST", language_code)
    guest_default = _default_voice_setting(guest_engine, "GUEST", language_code)
    normalized_host_engine = _normalize_audio_engine(host_engine, language_code)
    normalized_guest_engine = _normalize_audio_engine(guest_engine, language_code)
    normalized_host_voice = str(host_voice_id or "").strip()
    normalized_guest_voice = str(guest_voice_id or "").strip()

    if normalized_host_engine == "sarvam" and normalized_host_voice.lower() == DEFAULT_GUEST_SARVAM_SPEAKER:
        normalized_host_voice = host_default
    if normalized_guest_engine == "sarvam" and normalized_guest_voice.lower() == DEFAULT_HOST_SARVAM_SPEAKER:
        normalized_guest_voice = guest_default

    if normalized_host_engine == "elevenlabs" and normalized_host_voice == DEFAULT_GUEST_VOICE_ID:
        normalized_host_voice = host_default
    if normalized_guest_engine == "elevenlabs" and normalized_guest_voice == DEFAULT_HOST_VOICE_ID:
        normalized_guest_voice = guest_default

    if (
        normalized_host_engine == normalized_guest_engine
        and normalized_host_voice.strip().lower() == normalized_guest_voice.strip().lower()
    ):
        normalized_host_voice = host_default
        normalized_guest_voice = guest_default

    return normalized_host_voice or host_default, normalized_guest_voice or guest_default



def _optional_stripped(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _valid_audio_override(value: Any) -> Optional[str]:
    text = _optional_stripped(value)
    if text is None:
        return None
    if text.lower() == "string":
        return None
    return text


def _preview_text_for_voice_id(voice_id: str) -> str:
    normalized_voice_id = voice_id.strip().lower()
    if normalized_voice_id in FEMALE_PREVIEW_VOICE_IDS:
        return FEMALE_PREVIEW_TEXT
    return MALE_PREVIEW_TEXT


def _normalize_dialogue_turns(dialogue: Any) -> list[dict[str, str]]:
    if not isinstance(dialogue, list):
        raise RuntimeError("Episode script_json must be a JSON array of dialogue turns.")

    normalized_dialogue: list[dict[str, str]] = []
    for index, turn in enumerate(dialogue):
        if not isinstance(turn, dict):
            raise RuntimeError(f"Dialogue turn at index {index} is invalid.")

        speaker = str(turn.get("speaker", "")).strip().upper()
        line = str(turn.get("line", "")).strip()
        if speaker not in {"HOST", "GUEST"}:
            raise RuntimeError(f"Dialogue turn at index {index} has an invalid speaker.")
        if not line:
            raise RuntimeError(f"Dialogue turn at index {index} has an empty line.")

        normalized_dialogue.append({"speaker": speaker, "line": line})

    if not normalized_dialogue:
        raise RuntimeError("Episode script_json must include at least one dialogue turn.")

    return normalized_dialogue



def _load_dialogue_from_script(script_json: str) -> list[dict[str, str]]:
    if not script_json or not script_json.strip():
        raise RuntimeError("Episode script has not been generated yet.")

    try:
        dialogue = json.loads(script_json)
    except json.JSONDecodeError as exc:
        raise RuntimeError("Episode script_json is not valid JSON.") from exc

    return _normalize_dialogue_turns(dialogue)



def _resolve_audio_settings(
    episode: dict[str, Any],
    payload: Optional[EpisodeGenerateAudioRequest],
) -> tuple[str, str, str, str, str, str]:
    saved_language_code = _optional_stripped(episode.get("language_code")) or "en"
    requested_language_code = _valid_audio_override(payload.language_code) if payload is not None else None
    language_code = requested_language_code or saved_language_code

    saved_language_name = _optional_stripped(episode.get("language_name")) or _get_language_name(
        saved_language_code,
        "English",
    )
    language_name = _get_language_name(language_code, saved_language_name)

    saved_host_engine = _normalize_audio_engine(_optional_stripped(episode.get("host_engine")), saved_language_code)
    saved_guest_engine = _normalize_audio_engine(_optional_stripped(episode.get("guest_engine")), saved_language_code)
    requested_host_engine = _valid_audio_override(payload.host_engine) if payload is not None else None
    requested_guest_engine = _valid_audio_override(payload.guest_engine) if payload is not None else None
    host_engine = _normalize_audio_engine(requested_host_engine or saved_host_engine, language_code)
    guest_engine = _normalize_audio_engine(requested_guest_engine or saved_guest_engine, language_code)

    requested_host_voice_id = _valid_audio_override(payload.host_voice_id) if payload is not None else None
    requested_guest_voice_id = _valid_audio_override(payload.guest_voice_id) if payload is not None else None
    saved_host_voice_id = _optional_stripped(episode.get("host_voice_id"))
    saved_guest_voice_id = _optional_stripped(episode.get("guest_voice_id"))
    host_engine_changed = requested_host_engine is not None and host_engine != saved_host_engine
    guest_engine_changed = requested_guest_engine is not None and guest_engine != saved_guest_engine
    host_voice_id = (
        requested_host_voice_id
        or (None if host_engine_changed else saved_host_voice_id)
        or _default_voice_setting(host_engine, "HOST", language_code)
    )
    guest_voice_id = (
        requested_guest_voice_id
        or (None if guest_engine_changed else saved_guest_voice_id)
        or _default_voice_setting(guest_engine, "GUEST", language_code)
    )

    if host_engine == "sarvam":
        host_voice_id = str(host_voice_id or DEFAULT_HOST_SARVAM_SPEAKER).strip() or DEFAULT_HOST_SARVAM_SPEAKER
    elif host_engine == "elevenlabs":
        host_voice_id = str(host_voice_id or DEFAULT_HOST_VOICE_ID).strip() or DEFAULT_HOST_VOICE_ID
    elif host_engine == "gtts":
        host_voice_id = _normalize_gtts_voice_setting(host_voice_id, "HOST")

    if guest_engine == "sarvam":
        guest_voice_id = str(guest_voice_id or DEFAULT_GUEST_SARVAM_SPEAKER).strip() or DEFAULT_GUEST_SARVAM_SPEAKER
    elif guest_engine == "elevenlabs":
        guest_voice_id = str(guest_voice_id or DEFAULT_GUEST_VOICE_ID).strip() or DEFAULT_GUEST_VOICE_ID
    elif guest_engine == "gtts":
        guest_voice_id = _normalize_gtts_voice_setting(guest_voice_id, "GUEST")

    host_voice_id, guest_voice_id = _ensure_distinct_speaker_voice_settings(
        language_code,
        host_engine,
        host_voice_id,
        guest_engine,
        guest_voice_id,
    )

    return language_code, language_name, host_engine, host_voice_id, guest_engine, guest_voice_id

def _synthesize_turn_audio(
    *,
    speaker: str,
    text: str,
    language_code: str,
    engine: str,
    voice_setting: str,
    output_path: str,
) -> str:
    normalized_code = language_code.strip() or "en"
    normalized_engine = _normalize_audio_engine(engine, normalized_code)
    normalized_speaker = speaker.strip().upper()
    fallback_gtts_setting = _default_voice_setting("gtts", normalized_speaker, normalized_code)

    try:
        if normalized_engine == "chatterbox":
            return voice_service.synthesize_line(text, "chatterbox", voice_setting, output_path)
        if normalized_engine == "sarvam":
            return multilingual_tts_service.synthesize_sarvam(
                text=text,
                language_code=normalized_code,
                speaker=voice_setting or _default_voice_setting("sarvam", normalized_speaker, normalized_code),
                output_path=output_path,
            )
        if normalized_engine == "elevenlabs":
            try:
                return multilingual_tts_service.synthesize_elevenlabs(
                    text=text,
                    voice_id=voice_setting or _default_voice_setting("elevenlabs", normalized_speaker, normalized_code),
                    output_path=output_path,
                )
            except Exception as exc:
                print(f"ElevenLabs failed: {exc}, using gTTS fallback")
                return voice_service.synthesize_gtts(text, fallback_gtts_setting, output_path)
        return voice_service.synthesize_gtts(
            text,
            _normalize_gtts_voice_setting(voice_setting, normalized_speaker),
            output_path,
        )
    except Exception as exc:
        print(f"TTS failed: {exc}, using gTTS fallback")
        return voice_service.synthesize_gtts(text, fallback_gtts_setting, output_path)


def add_silence_after(audio_path: str, seconds: float = 0.5) -> str:
    source_path = Path(audio_path).resolve()
    if not source_path.exists():
        raise RuntimeError(f"Audio file was not found for silence padding: {source_path}")

    fd, temp_output = tempfile.mkstemp(suffix=source_path.suffix or ".mp3")
    os.close(fd)
    ffmpeg_binary = os.getenv("FFMPEG_BINARY", "ffmpeg")

    try:
        result = subprocess.run(
            [
                ffmpeg_binary,
                "-y",
                "-i",
                str(source_path),
                "-af",
                f"apad=pad_dur={max(0.0, float(seconds)):.3f}",
                temp_output,
            ],
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(
                f"FFmpeg silence padding failed: {(result.stderr or result.stdout or '').strip()[-500:]}"
            )

        shutil.move(temp_output, source_path)
        return str(source_path)
    finally:
        Path(temp_output).unlink(missing_ok=True)



def _generate_script_for_episode(doc_ref, episode: dict[str, Any]) -> list[dict[str, str]]:
    topic = str(episode.get("topic", "")).strip()
    audience = str(episode.get("audience", "")).strip()
    tone = str(episode.get("tone", "")).strip()
    duration_minutes = int(episode.get("duration_minutes", 1))
    language_code = str(episode.get("language_code") or "en").strip() or "en"
    language_name = _get_language_name(
        language_code,
        str(episode.get("language_name") or "English"),
    )

    _update_document(doc_ref, {"status": "scripting"}, "updating the episode status in Firestore")

    if language_code.lower() == "en":
        dialogue = llm_service.generate_dialogue(
            topic=topic,
            audience=audience,
            tone=tone,
            duration_minutes=duration_minutes,
        )
    else:
        dialogue = llm_service.generate_multilingual_dialogue(
            topic=topic,
            audience=audience,
            tone=tone,
            duration_minutes=duration_minutes,
            language_code=language_code,
            language_name=language_name,
        )

    _update_document(
        doc_ref,
        {
            "status": "scripting",
            "script_json": json.dumps(dialogue, ensure_ascii=False),
            "language_code": language_code,
            "language_name": language_name,
        },
        "saving the generated script to Firestore",
    )
    return dialogue



def _generate_audio_for_episode(
    doc_ref,
    episode_id: str,
    episode: dict[str, Any],
    payload: Optional[EpisodeGenerateAudioRequest],
) -> dict[str, Any]:
    language_code, language_name, host_engine, host_voice_id, guest_engine, guest_voice_id = _resolve_audio_settings(episode, payload)
    dialogue = _load_dialogue_from_script(str(episode.get("script_json", "")))

    _update_document(doc_ref, {"status": "synthesizing"}, "updating the episode status in Firestore")

    clips_dir = (CLIPS_STORAGE_DIR / episode_id).resolve()
    clips_dir.mkdir(parents=True, exist_ok=True)

    clip_paths: list[str] = []
    for index, turn in enumerate(dialogue):
        speaker = turn["speaker"]
        engine = host_engine if speaker == "HOST" else guest_engine
        voice_setting = host_voice_id if speaker == "HOST" else guest_voice_id
        output_path = (clips_dir / f"turn_{index}.mp3").resolve()
        _synthesize_turn_audio(
            speaker=speaker,
            text=turn["line"],
            language_code=language_code,
            engine=engine,
            voice_setting=voice_setting,
            output_path=str(output_path),
        )
        add_silence_after(str(output_path), 0.5)
        clip_paths.append(str(output_path))

    if not clip_paths:
        raise RuntimeError("No audio clips were created for this episode.")

    _update_document(doc_ref, {"status": "finalizing"}, "updating the episode status in Firestore")
    final_path = render_service.finalize_episode(episode_id=episode_id, clip_paths=clip_paths)
    if not Path(final_path).exists():
        raise RuntimeError("Final podcast audio file was not created.")

    audio_url = f"{APP_BASE_URL}/storage/final/{episode_id}/podcast.mp3"
    update_payload = {
        "status": "done",
        "audio_url": audio_url,
        "language_code": language_code,
        "language_name": language_name,
        "host_engine": host_engine,
        "host_voice_id": host_voice_id,
        "guest_engine": guest_engine,
        "guest_voice_id": guest_voice_id,
    }
    _update_document(doc_ref, update_payload, "saving the final audio URL to Firestore")
    return update_payload


@router.get("/languages")
def list_supported_languages() -> list[dict[str, Any]]:
    return multilingual_tts_service.get_supported_languages()


@router.get("/voices")
def list_distinct_voices() -> list[dict[str, Any]]:
    return multilingual_tts_service.get_voice_sections()


@router.get("/languages/{code}/voices")
def list_language_voices(code: str) -> dict[str, list[dict[str, Any]]]:
    voices = multilingual_tts_service.get_voices_for_language(code)
    if not any(voices.values()):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "success": False,
                "service": "episodes",
                "error_code": "language_not_supported",
                "message": f"Language '{code}' is not supported.",
            },
        )
    return voices


@router.post("/preview-voice")
async def preview_voice(request: dict, db=Depends(get_db)) -> dict[str, Any]:
    try:
        import uuid

        from services.multilingual_tts_service import (
            synthesize_elevenlabs,
            synthesize_gtts,
            synthesize_sarvam,
        )

        _ = db
        app_base_url = os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/")

        engine = str(request.get("engine", "gtts")).strip().lower() or "gtts"
        voice_id = str(request.get("voice_id", "en")).strip() or "en"
        language_code = _normalize_preview_language_code(str(request.get("language_code", "en")))
        text = PREVIEW_TEXTS.get(language_code, PREVIEW_TEXTS["en"])

        preview_id = str(uuid.uuid4())[:8]
        PREVIEWS_STORAGE_DIR.mkdir(parents=True, exist_ok=True)
        output_path = str((PREVIEWS_STORAGE_DIR / f"preview_{preview_id}.mp3").resolve())

        if language_code.endswith("-IN"):
            synthesize_sarvam(text, language_code, voice_id, output_path)
        elif engine == "elevenlabs":
            try:
                synthesize_elevenlabs(text, voice_id, output_path)
            except Exception as exc:
                print(f"ElevenLabs failed: {exc}, using gTTS")
                lang, tld = _get_gtts_language_and_tld(language_code)
                synthesize_gtts(text, lang, output_path, tld=tld, voice_id=voice_id)
        else:
            lang, tld = _get_gtts_language_and_tld(language_code)
            synthesize_gtts(text, lang, output_path, tld=tld, voice_id=voice_id)

        preview_url = f"{app_base_url}/storage/previews/preview_{preview_id}.mp3"
        return {"preview_url": preview_url, "success": True}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/create", status_code=status.HTTP_201_CREATED)
def create_episode(payload: EpisodeCreateRequest, db=Depends(_get_firestore_db)) -> dict[str, Any]:
    firestore_api = _firestore_api()

    topic = payload.topic.strip()
    audience = payload.audience.strip()
    tone = payload.tone.strip()
    user_id = _optional_stripped(payload.user_id)
    language_code = _optional_stripped(payload.language_code) or "en"
    language_name = _optional_stripped(payload.language_name) or _get_language_name(language_code, "English")
    host_engine = _normalize_audio_engine(_optional_stripped(payload.host_engine), language_code)
    guest_engine = _normalize_audio_engine(_optional_stripped(payload.guest_engine), language_code)
    host_voice_id = _optional_stripped(payload.host_voice_id) or _default_voice_setting(host_engine, "HOST", language_code)
    guest_voice_id = _optional_stripped(payload.guest_voice_id) or _default_voice_setting(guest_engine, "GUEST", language_code)

    if user_id and not payload.force_create:
        duplicate_snapshot = _find_duplicate_episode(db, topic, user_id)
        if duplicate_snapshot is not None:
            return {
                "duplicate": True,
                "existing_id": duplicate_snapshot.id,
                "message": "You already have a podcast on this topic",
            }

    try:
        doc_ref = _collection(db).document()
        episode_data = {
            "id": doc_ref.id,
            "topic": topic,
            "audience": audience,
            "tone": tone,
            "duration_minutes": payload.duration_minutes,
            "user_id": user_id or "",
            "language_code": language_code,
            "language_name": language_name,
            "host_engine": host_engine,
            "host_voice_id": host_voice_id,
            "guest_engine": guest_engine,
            "guest_voice_id": guest_voice_id,
            "script_json": "",
            "status": "pending",
            "audio_url": "",
            "created_at": firestore_api.SERVER_TIMESTAMP,
        }
        doc_ref.set(episode_data)
    except Exception as exc:
        _raise_firestore_http_exception(exc, "creating the episode document in Firestore")

    return {
        "id": doc_ref.id,
        "topic": topic,
        "status": "pending",
    }


@router.post("/{episode_id}/generate-script")
def generate_episode_script(episode_id: str, db=Depends(_get_firestore_db)) -> dict[str, Any]:
    doc_ref, snapshot = _get_document_or_404(db, episode_id)
    episode = _serialize_document(snapshot)

    try:
        _generate_script_for_episode(doc_ref, episode)
        _update_document(doc_ref, {"status": "script_ready"}, "updating the episode status in Firestore")
    except HTTPException:
        raise
    except RuntimeError as exc:
        try:
            _update_document(doc_ref, {"status": "error"}, "updating the episode status in Firestore")
        except HTTPException:
            pass
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "stage": "scripting",
                "message": str(exc),
            },
        ) from exc
    except Exception as exc:
        try:
            _update_document(doc_ref, {"status": "error"}, "updating the episode status in Firestore")
        except HTTPException:
            pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "stage": "scripting",
                "message": "Unexpected error during scripting.",
                "error_type": type(exc).__name__,
            },
        ) from exc

    return _serialize_document(doc_ref.get())


@router.put("/{episode_id}/update-script")
def update_episode_script(
    episode_id: str,
    payload: EpisodeScriptUpdateRequest,
    db=Depends(_get_firestore_db),
) -> dict[str, Any]:
    doc_ref, _ = _get_document_or_404(db, episode_id)

    try:
        dialogue = _normalize_dialogue_turns(payload.script_json)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "success": False,
                "service": "episodes",
                "error_code": "invalid_script",
                "message": str(exc),
            },
        ) from exc

    _update_document(
        doc_ref,
        {
            "script_json": json.dumps(dialogue, ensure_ascii=False),
            "status": "script_ready",
        },
        "updating the episode script in Firestore",
    )
    return {
        "success": True,
        "id": episode_id,
        "status": "script_ready",
    }


@router.post("/{episode_id}/generate-audio")
def generate_episode_audio(
    episode_id: str,
    payload: Optional[EpisodeGenerateAudioRequest] = None,
    db=Depends(_get_firestore_db),
) -> dict[str, Any]:
    doc_ref, snapshot = _get_document_or_404(db, episode_id)
    episode = _serialize_document(snapshot)

    try:
        _generate_audio_for_episode(doc_ref, episode_id, episode, payload)
    except HTTPException:
        raise
    except RuntimeError as exc:
        try:
            _update_document(doc_ref, {"status": "error"}, "updating the episode status in Firestore")
        except HTTPException:
            pass
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "stage": "audio",
                "message": str(exc),
            },
        ) from exc
    except Exception as exc:
        try:
            _update_document(doc_ref, {"status": "error"}, "updating the episode status in Firestore")
        except HTTPException:
            pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "stage": "audio",
                "message": "Unexpected error during audio generation.",
                "error_type": type(exc).__name__,
            },
        ) from exc

    return _serialize_document(doc_ref.get())


@router.post("/{episode_id}/generate")
def generate_episode(episode_id: str, db=Depends(_get_firestore_db)) -> dict[str, Any]:
    doc_ref, snapshot = _get_document_or_404(db, episode_id)
    episode = _serialize_document(snapshot)
    stage = "scripting"

    try:
        _generate_script_for_episode(doc_ref, episode)
        episode = _serialize_document(doc_ref.get())

        stage = "audio"
        _generate_audio_for_episode(doc_ref, episode_id, episode, None)
    except HTTPException:
        raise
    except RuntimeError as exc:
        try:
            _update_document(doc_ref, {"status": "error"}, "updating the episode status in Firestore")
        except HTTPException:
            pass
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "stage": stage,
                "message": str(exc),
            },
        ) from exc
    except Exception as exc:
        try:
            _update_document(doc_ref, {"status": "error"}, "updating the episode status in Firestore")
        except HTTPException:
            pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "stage": stage,
                "message": f"Unexpected error during {stage}.",
                "error_type": type(exc).__name__,
            },
        ) from exc

    return _serialize_document(doc_ref.get())


@router.patch("/{episode_id}/update")
def update_episode_metadata(
    episode_id: str,
    payload: EpisodeUpdateRequest,
    db=Depends(_get_firestore_db),
) -> dict[str, Any]:
    doc_ref, snapshot = _get_document_or_404(db, episode_id)
    existing_episode = _serialize_document(snapshot)

    update_payload: dict[str, Any] = {}
    if payload.topic is not None:
        update_payload["topic"] = payload.topic.strip()
    if payload.audience is not None:
        update_payload["audience"] = payload.audience.strip()
    if payload.tone is not None:
        update_payload["tone"] = payload.tone.strip()
    if payload.duration_minutes is not None:
        update_payload["duration_minutes"] = payload.duration_minutes

    if not update_payload:
        return existing_episode

    _update_document(doc_ref, update_payload, "updating the episode metadata in Firestore")
    return _serialize_document(doc_ref.get())


@router.delete("/{episode_id}")
def delete_episode(episode_id: str, db=Depends(_get_firestore_db)) -> dict[str, Any]:
    doc_ref, _ = _get_document_or_404(db, episode_id)

    try:
        _remove_storage_directory(CLIPS_STORAGE_DIR, episode_id)
        _remove_storage_directory(FINAL_STORAGE_DIR, episode_id)
        _remove_storage_directory(VIDEOS_STORAGE_DIR, episode_id)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "success": False,
                "service": "episodes",
                "error_code": "episode_storage_delete_failed",
                "message": str(exc) or "Could not delete episode files.",
            },
        ) from exc

    _delete_document(doc_ref, "deleting the episode document from Firestore")
    return {"success": True, "id": episode_id}


@router.get("/{episode_id}")
async def get_episode(episode_id: str, db=Depends(_get_firestore_db)) -> dict[str, Any]:
    try:
        return _get_episode_data_with_defaults(db, episode_id)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/{episode_id}/status")
async def get_episode_status(episode_id: str, db=Depends(_get_firestore_db)) -> dict[str, Any]:
    try:
        return _get_episode_data_with_defaults(db, episode_id)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("")
def list_episodes(db=Depends(_get_firestore_db)) -> list[dict[str, Any]]:
    firestore_api = _firestore_api()

    try:
        snapshots = (
            _collection(db)
            .order_by("created_at", direction=firestore_api.Query.DESCENDING)
            .stream()
        )
        return [_serialize_document(snapshot) for snapshot in snapshots]
    except Exception as exc:
        _raise_firestore_http_exception(exc, "listing episodes from Firestore")
