from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

import certifi
import requests
from dotenv import load_dotenv

load_dotenv(dotenv_path=Path(__file__).resolve().parents[1] / ".env")

SARVAM_API_KEY = os.getenv("SARVAM_API_KEY")
ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY")
FFMPEG_BINARY = os.getenv("FFMPEG_BINARY", "ffmpeg")

SARVAM_MALE_VOICES = ["abhilash", "hitesh", "arvind", "arjun"]
SARVAM_FEMALE_VOICES = ["anushka", "kalyani", "pavithra", "maitreyi"]
SARVAM_VALID_VOICES = SARVAM_MALE_VOICES + SARVAM_FEMALE_VOICES

ELEVENLABS_VOICES: dict[str, dict[str, str]] = {
    "Rachel": {
        "id": "21m00Tcm4TlvDq8ikWAM",
        "gender": "female",
        "style": "calm female",
        "description": "Calm, clear American female",
    },
    "Domi": {
        "id": "AZnzlk1XvdvUeBnXmlld",
        "gender": "female",
        "style": "warm female",
        "description": "Confident, warm American female",
    },
    "Elli": {
        "id": "MF3mGyEYCl7XYWbV9V6O",
        "gender": "female",
        "style": "energetic female",
        "description": "Young, energetic American female",
    },
    "Gigi": {
        "id": "jBpfuIE2acCO8z3wKNLl",
        "gender": "female",
        "style": "expressive female",
        "description": "Cheerful, expressive female",
    },
    "Adam": {
        "id": "pNInz6obpgDQGcFmaJgB",
        "gender": "male",
        "style": "deep male",
        "description": "Deep, authoritative American male",
    },
    "Antoni": {
        "id": "ErXwobaYiN019PkySvjV",
        "gender": "male",
        "style": "warm male",
        "description": "Well-rounded warm American male",
    },
    "Josh": {
        "id": "TxGEqnHWrfWFTfGW9XjX",
        "gender": "male",
        "style": "casual male",
        "description": "Young, casual American male",
    },
    "Arnold": {
        "id": "VR6AewLTigWG4xSOukaG",
        "gender": "male",
        "style": "crisp male",
        "description": "Crisp, deep American male",
    },
    "Patrick": {
        "id": "ODq5zmih8GrVes37Dizd",
        "gender": "male",
        "style": "broadcast male",
        "description": "Confident broadcasting voice",
    },
}

SARVAM_VOICES: dict[str, dict[str, str]] = {
    "anushka": {
        "name": "Anushka",
        "gender": "female",
        "style": "natural Indian accent",
        "description": "Natural Indian accent",
    },
    "kalyani": {
        "name": "Kalyani",
        "gender": "female",
        "style": "soft Indian accent",
        "description": "Soft Indian accent",
    },
    "pavithra": {
        "name": "Pavithra",
        "gender": "female",
        "style": "clear Indian accent",
        "description": "Clear Indian accent",
    },
    "maitreyi": {
        "name": "Maitreyi",
        "gender": "female",
        "style": "expressive female",
        "description": "Expressive female",
    },
    "abhilash": {
        "name": "Abhilash",
        "gender": "male",
        "style": "deep Indian accent",
        "description": "Deep Indian accent",
    },
    "hitesh": {
        "name": "Hitesh",
        "gender": "male",
        "style": "energetic Indian accent",
        "description": "Energetic Indian accent",
    },
    "arvind": {
        "name": "Arvind",
        "gender": "male",
        "style": "mature male",
        "description": "Mature male",
    },
    "arjun": {
        "name": "Arjun",
        "gender": "male",
        "style": "clear male",
        "description": "Clear Indian male",
    },
}

GTTS_VOICE_PRESETS: dict[str, dict[str, str]] = {
    "en_female": {
        "name": "Emma ♀",
        "gender": "female",
        "style": "female_normal",
        "description": "American accent via gTTS",
        "lang": "en",
        "tld": "com",
    },
    "en_male": {
        "name": "James ♂",
        "gender": "male",
        "style": "male_normal",
        "description": "British accent via gTTS",
        "lang": "en",
        "tld": "co.uk",
    },
    "en_female_au": {
        "name": "Sophie ♀ (Australian)",
        "gender": "female",
        "style": "female_normal",
        "description": "Australian accent via gTTS",
        "lang": "en",
        "tld": "com.au",
    },
    "en_male_in": {
        "name": "Raj ♂ (Indian)",
        "gender": "male",
        "style": "male_normal",
        "description": "Indian accent via gTTS",
        "lang": "en",
        "tld": "co.in",
    },
}

GTTS_VOICE_ALIASES: dict[str, str] = {
    "gtts_female_us": "en_female",
    "gtts_female_uk": "en_female",
    "gtts_male_au": "en_male",
    "gtts_male_ca": "en_male",
}

GTTS_TLD_BY_VOICE_ID: dict[str, str] = {
    "en_female": "com",
    "en_male": "co.uk",
    "en_female_au": "com.au",
    "en_male_in": "co.in",
    **{alias: GTTS_VOICE_PRESETS[target]["tld"] for alias, target in GTTS_VOICE_ALIASES.items()},
}

GTTS_STYLE_FILTERS = {
    "male_deep": "atempo=0.95,asetrate=44100*0.85,aresample=44100",
    "male_normal": "atempo=1.0,asetrate=44100*0.92,aresample=44100",
    "female_high": "atempo=1.05,asetrate=44100*1.1,aresample=44100",
    "female_normal": "atempo=1.0,asetrate=44100*1.0,aresample=44100",
}

SARVAM_LANGUAGE_CODES = (
    ("ta-IN", "Tamil", "🇮🇳"),
    ("te-IN", "Telugu", "🇮🇳"),
    ("hi-IN", "Hindi", "🇮🇳"),
    ("kn-IN", "Kannada", "🇮🇳"),
    ("ml-IN", "Malayalam", "🇮🇳"),
    ("mr-IN", "Marathi", "🇮🇳"),
    ("bn-IN", "Bengali", "🇮🇳"),
    ("gu-IN", "Gujarati", "🇮🇳"),
    ("en-IN", "English (Indian)", "🇮🇳"),
)

GTTS_LANGUAGE_CODES = (
    ("en-uk", "English (British)", "🇬🇧"),
    ("es", "Spanish", "🇪🇸"),
    ("fr", "French", "🇫🇷"),
    ("de", "German", "🇩🇪"),
    ("ja", "Japanese", "🇯🇵"),
    ("zh", "Chinese", "🇨🇳"),
    ("ar", "Arabic", "🇸🇦"),
)

HOST_PREVIEW_TEXT = (
    "Welcome to our podcast! I am your host today and we have an amazing topic to discuss."
)
GUEST_PREVIEW_TEXT = (
    "Thank you for having me! I am excited to share my thoughts on this fascinating subject."
)


def _elevenlabs_voice_payload(name: str) -> dict[str, str]:
    voice = ELEVENLABS_VOICES[name]
    return {
        "id": voice["id"],
        "name": name,
        "gender": voice["gender"],
        "style": voice["style"],
        "description": voice["description"],
    }


def _sarvam_voice_payload(speaker_id: str) -> dict[str, str]:
    voice = SARVAM_VOICES[speaker_id]
    return {
        "id": speaker_id,
        "name": voice["name"],
        "gender": voice["gender"],
        "style": voice["style"],
        "description": voice["description"],
    }


def _gtts_voice_payload(voice_id: str) -> dict[str, str]:
    voice = GTTS_VOICE_PRESETS[voice_id]
    return {
        "id": voice_id,
        "name": voice["name"],
        "gender": voice["gender"],
        "style": voice["style"],
        "description": voice["description"],
        "lang": voice["lang"],
        "tld": voice["tld"],
    }


def _voices_by_gender(voices: list[dict[str, str]]) -> dict[str, list[dict[str, str]]]:
    return {
        "female": [voice for voice in voices if voice.get("gender", "").strip().lower() == "female"],
        "male": [voice for voice in voices if voice.get("gender", "").strip().lower() == "male"],
    }


SUPPORTED_LANGUAGES = [
    *[
        {
            "code": code,
            "name": name,
            "flag": flag,
            "engine": "sarvam",
            "voices": _voices_by_gender([_sarvam_voice_payload(speaker_id) for speaker_id in SARVAM_VOICES]),
        }
        for code, name, flag in SARVAM_LANGUAGE_CODES
    ],
    {
        "code": "en",
        "name": "English (American)",
        "flag": "🇺🇸",
        "engine": "elevenlabs",
        "voices": _voices_by_gender([_elevenlabs_voice_payload(name) for name in ELEVENLABS_VOICES]),
    },
    *[
        {
            "code": code,
            "name": name,
            "flag": flag,
            "engine": "gtts",
            "voices": _voices_by_gender([_gtts_voice_payload(voice_id) for voice_id in GTTS_VOICE_PRESETS]),
        }
        for code, name, flag in GTTS_LANGUAGE_CODES
    ],
]

VOICE_SECTIONS = [
    {
        "section": "English",
        "language_code": "en",
        "language_name": "English",
        "engine": "elevenlabs",
        "voices": [
            _elevenlabs_voice_payload(name)
            for name in ("Rachel", "Domi", "Elli", "Gigi", "Adam", "Antoni", "Josh", "Arnold", "Patrick")
        ],
    },
    {
        "section": "Indian Languages",
        "language_codes": [code for code, _, _ in SARVAM_LANGUAGE_CODES],
        "engine": "sarvam",
        "voices": [_sarvam_voice_payload(speaker_id) for speaker_id in SARVAM_VOICES],
    },
    {
        "section": "gTTS Styled Voices",
        "engine": "gtts",
        "voices": [
            _gtts_voice_payload(voice_id)
            for voice_id in ("en_female", "en_male", "en_female_au", "en_male_in")
        ],
    },
]


def _normalize_gtts_language(lang_code: str) -> str:
    normalized = lang_code.strip().lower()
    return normalized.split("-")[0] or "en"


def _get_ffmpeg_binary() -> str:
    ffmpeg_binary = FFMPEG_BINARY.strip() or "ffmpeg"
    return str(Path(ffmpeg_binary)) if ffmpeg_binary != "ffmpeg" else ffmpeg_binary


def _resolve_elevenlabs_voice(voice_id: str) -> tuple[str, dict[str, str]]:
    normalized = voice_id.strip()
    normalized_lower = normalized.lower()
    for name, voice in ELEVENLABS_VOICES.items():
        if normalized == voice["id"] or normalized_lower == name.lower():
            return voice["id"], {
                "id": voice["id"],
                "name": name,
                "gender": voice["gender"],
                "style": voice["style"],
                "description": voice["description"],
            }
    default_voice = ELEVENLABS_VOICES["Rachel"]
    return default_voice["id"], {
        "id": default_voice["id"],
        "name": "Rachel",
        "gender": default_voice["gender"],
        "style": default_voice["style"],
        "description": default_voice["description"],
    }


def _resolve_sarvam_voice(speaker: str) -> tuple[str, dict[str, str]]:
    normalized = speaker.strip().lower()
    for speaker_id, voice in SARVAM_VOICES.items():
        if normalized == speaker_id or normalized == voice["name"].lower():
            return speaker_id, {
                "id": speaker_id,
                "name": voice["name"],
                "gender": voice["gender"],
                "style": voice["style"],
                "description": voice["description"],
            }
    default_voice = SARVAM_VOICES["anushka"]
    return "anushka", {
        "id": "anushka",
        "name": default_voice["name"],
        "gender": default_voice["gender"],
        "style": default_voice["style"],
        "description": default_voice["description"],
    }


def _resolve_gtts_voice(voice_id: str | None) -> dict[str, str] | None:
    if not voice_id:
        return None
    normalized = voice_id.strip().lower()
    return GTTS_VOICE_PRESETS.get(GTTS_VOICE_ALIASES.get(normalized, normalized))


def _default_gtts_voice_for_gender(gender: str) -> str:
    return "en_male" if gender.strip().lower() == "male" else "en_female"


def get_default_gtts_voice(speaker: str) -> str:
    return "en_female" if speaker.strip().upper() == "HOST" else "en_male"


def get_supported_languages() -> list[dict[str, Any]]:
    return SUPPORTED_LANGUAGES


def get_voices_for_language(lang_code: str) -> dict[str, list[dict[str, Any]]]:
    normalized = lang_code.strip().lower()
    for lang in SUPPORTED_LANGUAGES:
        if str(lang["code"]).strip().lower() == normalized:
            return lang["voices"]
    return {"female": [], "male": []}


def get_voice_sections() -> list[dict[str, Any]]:
    return VOICE_SECTIONS


def get_voice_metadata(language_code: str, voice_id: str, engine: str | None = None) -> dict[str, str]:
    normalized_engine = (engine or "").strip().lower()
    normalized_code = language_code.strip().lower()
    normalized_voice_id = voice_id.strip()

    preset = _resolve_gtts_voice(normalized_voice_id)
    if preset is not None:
        return {
            "id": normalized_voice_id.lower(),
            "name": preset["name"],
            "gender": preset["gender"],
            "style": preset["style"],
            "description": preset["description"],
        }

    if normalized_voice_id in {voice["id"] for voice in ELEVENLABS_VOICES.values()}:
        _, voice = _resolve_elevenlabs_voice(normalized_voice_id)
        return voice

    if normalized_voice_id.lower() in SARVAM_VOICES:
        _, voice = _resolve_sarvam_voice(normalized_voice_id)
        return voice

    if normalized_engine == "elevenlabs" or normalized_code == "en":
        _, voice = _resolve_elevenlabs_voice(voice_id)
        return voice
    if normalized_engine == "sarvam" or normalized_code.endswith("-in"):
        _, voice = _resolve_sarvam_voice(voice_id)
        return voice

    return {
        "id": voice_id.strip() or normalized_code,
        "name": "gTTS Voice",
        "gender": "neutral",
        "style": "female_normal",
        "description": "Standard gTTS voice",
    }


def get_preview_text_for_voice(
    language_code: str,
    voice_id: str,
    engine: str | None = None,
    requested_text: str | None = None,
) -> str:
    normalized_requested_text = (requested_text or "").strip()
    if normalized_requested_text:
        return normalized_requested_text

    gender = get_voice_metadata(language_code, voice_id, engine).get("gender", "neutral").strip().lower()
    if gender == "male":
        return GUEST_PREVIEW_TEXT
    return HOST_PREVIEW_TEXT


def apply_voice_style(audio_path: str, style: str) -> str:
    filter_string = GTTS_STYLE_FILTERS.get(style.strip().lower())
    if not filter_string:
        return audio_path

    source_path = Path(audio_path).resolve()
    styled_path = source_path.with_name(f"{source_path.stem}_styled{source_path.suffix}")
    cmd = [
        _get_ffmpeg_binary(),
        "-y",
        "-i",
        str(source_path),
        "-af",
        filter_string,
        str(styled_path),
    ]

    try:
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode != 0:
            raise RuntimeError(result.stderr.strip() or "Unknown FFmpeg styling error.")
        styled_path.replace(source_path)
        return str(source_path)
    except Exception as exc:
        print(f"FFmpeg voice styling failed: {exc}")
        if styled_path.exists():
            styled_path.unlink(missing_ok=True)
        return str(source_path)


def synthesize_sarvam(
    text: str,
    language_code: str,
    speaker: str,
    output_path: str,
) -> str:
    """Sarvam AI TTS - Best for Indian languages"""
    import base64
    import json

    requested_speaker = str(speaker or "").strip().lower()
    if requested_speaker not in SARVAM_VALID_VOICES:
        requested_speaker = "anushka"
    resolved_speaker, speaker_meta = _resolve_sarvam_voice(requested_speaker)

    try:
        url = "https://api.sarvam.ai/text-to-speech"
        payload = {
            "inputs": [text],
            "target_language_code": language_code,
            "speaker": resolved_speaker,
            "pitch": 0,
            "pace": 1.0,
            "loudness": 1.5,
            "speech_sample_rate": 22050,
            "enable_preprocessing": True,
            "model": "bulbul:v2",
        }
        resp = requests.post(
            url,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={
                "api-subscription-key": SARVAM_API_KEY,
                "Content-Type": "application/json; charset=utf-8",
            },
            verify=certifi.where(),
        )
        resp.raise_for_status()

        audio_b64 = resp.json()["audios"][0]
        audio_bytes = base64.b64decode(audio_b64)

        Path(output_path).parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "wb") as file_handle:
            file_handle.write(audio_bytes)
        return output_path
    except Exception as exc:
        print(f"Sarvam failed: {exc}, falling back to gTTS")
        language_fallback = _normalize_gtts_language(language_code)
        fallback_voice = _default_gtts_voice_for_gender(speaker_meta.get("gender", "female"))
        return synthesize_gtts(text, language_fallback, output_path, voice_id=fallback_voice)


def synthesize_elevenlabs(
    text: str,
    voice_id: str,
    output_path: str,
) -> str:
    """ElevenLabs TTS - Best natural English voices"""
    resolved_voice_id, voice_meta = _resolve_elevenlabs_voice(voice_id)

    try:
        url = f"https://api.elevenlabs.io/v1/text-to-speech/{resolved_voice_id}"
        headers = {
            "xi-api-key": ELEVENLABS_API_KEY,
            "Content-Type": "application/json",
        }
        body = {
            "text": text,
            "model_id": "eleven_multilingual_v2",
            "voice_settings": {
                "stability": 0.5,
                "similarity_boost": 0.75,
                "style": 0.5,
                "use_speaker_boost": True,
            },
        }
        resp = requests.post(url, json=body, headers=headers, verify=certifi.where())
        resp.raise_for_status()

        Path(output_path).parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "wb") as file_handle:
            file_handle.write(resp.content)
        return output_path
    except Exception as exc:
        print(f"ElevenLabs failed: {exc}, falling back to gTTS")
        fallback_voice = _default_gtts_voice_for_gender(voice_meta.get("gender", "female"))
        return synthesize_gtts(text, "en", output_path, voice_id=fallback_voice)


def synthesize_gtts(
    text: str,
    lang_code: str,
    output_path: str,
    tld: str = "com",
    slow: bool = False,
    voice_id: str | None = None,
) -> str:
    """gTTS - Free unlimited fallback with accent-based voice distinction."""
    from gtts import gTTS

    normalized_lang_code = _normalize_gtts_language(lang_code)
    selected_tld = (tld or "com").strip() or "com"
    selected_voice_id = voice_id.strip().lower() if voice_id else None
    if selected_voice_id is None and selected_tld.strip().lower() in {**GTTS_VOICE_PRESETS, **GTTS_VOICE_ALIASES}:
        selected_voice_id = selected_tld.strip().lower()

    preset = _resolve_gtts_voice(selected_voice_id)
    if preset is not None:
        normalized_lang_code = _normalize_gtts_language(str(preset.get("lang") or normalized_lang_code))
        selected_tld = GTTS_TLD_BY_VOICE_ID.get(selected_voice_id or "", str(preset.get("tld") or selected_tld)).strip() or "com"

    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    tts = gTTS(text=text, lang=normalized_lang_code, tld=selected_tld, slow=slow)
    tts.save(output_path)
    return output_path


def synthesize_text(
    text: str,
    language_code: str,
    voice_id: str,
    output_path: str,
) -> str:
    """
    Main synthesizer that picks the right engine
    based on language code and voice id.
    """
    normalized_language_code = language_code.strip()
    voice_metadata = get_voice_metadata(normalized_language_code, voice_id)

    lang_engine = "gtts"
    for lang in SUPPORTED_LANGUAGES:
        if lang["code"] == normalized_language_code:
            lang_engine = lang["engine"]
            break

    normalized_voice_key = voice_id.strip().lower()

    if normalized_voice_key in GTTS_VOICE_PRESETS or normalized_voice_key in GTTS_VOICE_ALIASES:
        lang_engine = "gtts"
    elif voice_id.strip() in {voice["id"] for voice in ELEVENLABS_VOICES.values()}:
        lang_engine = "elevenlabs"
    elif voice_id.strip().lower() in SARVAM_VOICES:
        lang_engine = "sarvam"

    print(f"Synthesizing [{normalized_language_code}] using {lang_engine}: {text[:50]}...")

    if lang_engine == "sarvam":
        return synthesize_sarvam(text, normalized_language_code, voice_id, output_path)
    if lang_engine == "elevenlabs" and ELEVENLABS_API_KEY:
        return synthesize_elevenlabs(text, voice_id, output_path)
    fallback_voice = _default_gtts_voice_for_gender(voice_metadata.get("gender", "female"))
    selected_gtts_voice = voice_id if normalized_voice_key in GTTS_VOICE_PRESETS or normalized_voice_key in GTTS_VOICE_ALIASES else fallback_voice
    return synthesize_gtts(text, normalized_language_code, output_path, voice_id=selected_gtts_voice)
