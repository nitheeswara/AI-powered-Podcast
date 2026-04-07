from __future__ import annotations

import os
from pathlib import Path

import requests
from dotenv import load_dotenv
from gtts import gTTS

from runtime_checks import load_app_env

BASE_DIR = Path(__file__).resolve().parents[1]
STORAGE_DIR = BASE_DIR / "storage" / "clips"

load_app_env()
load_dotenv()

ELEVENLABS_VOICES = {
    "Rachel": "21m00Tcm4TlvDq8ikWAM",
    "Adam": "pNInz6obpgDQGcFmaJgB",
    "Antoni": "ErXwobaYiN019PkySvjV",
    "Domi": "AZnzlk1XvdvUeBnXmlld",
    "Josh": "TxGEqnHWrfWFTfGW9XjX",
}

SPEAKER_ELEVENLABS_VOICES = {
    "HOST": {
        "Rachel": ELEVENLABS_VOICES["Rachel"],
        "Adam": ELEVENLABS_VOICES["Adam"],
        "Antoni": ELEVENLABS_VOICES["Antoni"],
    },
    "GUEST": {
        "Domi": ELEVENLABS_VOICES["Domi"],
        "Josh": ELEVENLABS_VOICES["Josh"],
    },
}

GTTS_VOICE_MAP = {
    "HOST": {"lang": "en", "voice": "com"},
    "GUEST": {"lang": "en", "voice": "co.uk"},
}

def _normalize_engine(engine: str | None) -> str:
    normalized = (engine or "gtts").strip().lower()
    if normalized in {"chatterbox", "elevenlabs", "gtts"}:
        return normalized
    return "gtts"


def _resolve_elevenlabs_voice(voice_choice: str | None) -> str:
    normalized_choice = (voice_choice or "").strip()
    if not normalized_choice:
        raise RuntimeError("An ElevenLabs voice id or preset voice name is required.")

    if normalized_choice in ELEVENLABS_VOICES.values():
        return normalized_choice

    direct_match = ELEVENLABS_VOICES.get(normalized_choice)
    if direct_match:
        return direct_match

    for name, voice_id in ELEVENLABS_VOICES.items():
        if name.lower() == normalized_choice.lower():
            return voice_id

    raise RuntimeError(f"Unsupported ElevenLabs voice '{normalized_choice}'.")


def _resolve_gtts_voice(speaker: str, voice_choice: str | None) -> str:
    default_voice = GTTS_VOICE_MAP.get(speaker, {}).get("voice", "en")
    return (voice_choice or default_voice).strip() or default_voice


def get_default_voice_setting(speaker: str, engine: str) -> str:
    normalized_engine = _normalize_engine(engine)
    normalized_speaker = speaker.strip().upper()

    if normalized_engine == "elevenlabs":
        voices = SPEAKER_ELEVENLABS_VOICES.get(normalized_speaker, {})
        if voices:
            return next(iter(voices.values()))
        raise RuntimeError(f"No ElevenLabs voice is configured for {normalized_speaker}.")

    if normalized_engine == "chatterbox":
        raise RuntimeError(f"A reference audio path is required for {normalized_speaker} when using Chatterbox.")

    return _resolve_gtts_voice(normalized_speaker, None)


def _resolve_line_voice(speaker: str, engine: str, voice_choice: str | None) -> str:
    normalized_engine = _normalize_engine(engine)
    normalized_speaker = speaker.strip().upper()

    if normalized_engine == "chatterbox":
        resolved_reference_path = (voice_choice or "").strip()
        if not resolved_reference_path:
            raise RuntimeError(
                f"A reference audio path is required for {normalized_speaker} when using Chatterbox."
            )
        return resolved_reference_path

    if normalized_engine == "elevenlabs":
        return _resolve_elevenlabs_voice(voice_choice or get_default_voice_setting(normalized_speaker, normalized_engine))

    return _resolve_gtts_voice(normalized_speaker, voice_choice)


def clone_and_synthesize(text: str, reference_audio_path: str, output_path: str | Path) -> str:
    """
    Clone voice from reference audio and synthesize text.
    Uses Chatterbox - 100% free MIT licensed.
    reference_audio_path: path to user's voice sample (min 5 seconds)
    """
    try:
        from chatterbox.tts import ChatterboxTTS
        import torch
        import torchaudio

        device = "cpu"
        model = ChatterboxTTS.from_pretrained(device=device)

        wav = model.generate(
            text,
            audio_prompt_path=reference_audio_path,
            exaggeration=0.5,
            cfg_weight=0.5,
        )

        destination = Path(output_path)
        destination.parent.mkdir(parents=True, exist_ok=True)

        if hasattr(wav, "detach"):
            wav = wav.detach()
        if hasattr(wav, "cpu"):
            wav = wav.cpu()
        if isinstance(wav, torch.Tensor) and wav.dim() == 1:
            wav = wav.unsqueeze(0)

        torchaudio.save(str(destination), wav, model.sr)
        return str(destination)

    except Exception as exc:
        print(f"Chatterbox failed: {exc}")
        from services.multilingual_tts_service import synthesize_gtts

        return synthesize_gtts(text, "en", str(output_path))


def synthesize_elevenlabs(text: str, voice_id: str, output_path: str | Path) -> str:
    api_key = os.getenv("ELEVENLABS_API_KEY")
    if not api_key:
        raise RuntimeError("ELEVENLABS_API_KEY is not configured.")

    destination = Path(output_path)
    destination.parent.mkdir(parents=True, exist_ok=True)

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    headers = {
        "xi-api-key": api_key,
        "Content-Type": "application/json",
    }
    body = {
        "text": text,
        "model_id": "eleven_monolingual_v1",
        "voice_settings": {
            "stability": 0.5,
            "similarity_boost": 0.75,
        },
    }

    try:
        response = requests.post(url, json=body, headers=headers, timeout=60)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise RuntimeError("ElevenLabs synthesis failed.") from exc

    destination.write_bytes(response.content)
    return str(destination)


def synthesize_gtts(text: str, lang: str | None, output_path: str | Path) -> str:
    destination = Path(output_path)
    destination.parent.mkdir(parents=True, exist_ok=True)

    raw_value = (lang or "en").strip()
    tld = "com"
    resolved_lang = "en"

    if ":" in raw_value:
        candidate_lang, candidate_tld = raw_value.split(":", 1)
        resolved_lang = candidate_lang.strip() or "en"
        tld = candidate_tld.strip() or "com"
    elif raw_value in {"com", "co.uk", "co.in", "com.au", "ca"}:
        resolved_lang = "en"
        tld = raw_value
    elif raw_value.lower() in {"en-gb", "en-uk"}:
        resolved_lang = "en"
        tld = "co.uk"
    elif raw_value.lower() in {"en-us", "en"}:
        resolved_lang = "en"
        tld = "com"
    else:
        resolved_lang = raw_value

    tts = gTTS(text=text, lang=resolved_lang, tld=tld, slow=False)
    tts.save(str(destination))
    return str(destination)


def synthesize_line(text: str, engine: str, voice_setting: str | None, output_path: str | Path) -> str:
    """
    engine: "chatterbox" | "elevenlabs" | "gtts"
    voice_setting:
      - chatterbox: path to reference audio file
      - elevenlabs: voice_id string
      - gtts: language code like "en"
    """
    normalized_engine = _normalize_engine(engine)

    if normalized_engine == "chatterbox":
        return clone_and_synthesize(text, str(voice_setting or "").strip(), output_path)
    if normalized_engine == "elevenlabs":
        return synthesize_elevenlabs(text, _resolve_elevenlabs_voice(voice_setting), output_path)
    return synthesize_gtts(text, voice_setting or "en", output_path)


def synthesize_dialogue(
    episode_id: str,
    dialogue: list[dict[str, Any]],
    host_engine: str = "gtts",
    host_voice: str | None = None,
    guest_engine: str = "gtts",
    guest_voice: str | None = None,
) -> list[str]:
    clip_dir = (STORAGE_DIR / str(episode_id)).resolve()
    clip_dir.mkdir(parents=True, exist_ok=True)

    clip_paths: list[str] = []
    turn_errors: list[str] = []

    for index, turn in enumerate(dialogue, start=1):
        speaker = str(turn.get("speaker", "")).upper()
        line = str(turn.get("line", "")).strip()

        if speaker == "HOST":
            engine = host_engine
            voice_choice = _resolve_line_voice(speaker, engine, host_voice)
        elif speaker == "GUEST":
            engine = guest_engine
            voice_choice = _resolve_line_voice(speaker, engine, guest_voice)
        else:
            message = f"Skipping turn {index}: unsupported speaker '{speaker}'."
            print(message)
            turn_errors.append(message)
            continue

        if not line:
            message = f"Skipping turn {index}: empty line for speaker '{speaker}'."
            print(message)
            turn_errors.append(message)
            continue

        clip_path = (clip_dir / f"turn_{index}.mp3").resolve()

        try:
            saved_path = synthesize_line(line, engine, voice_choice, clip_path)
            clip_paths.append(str(Path(saved_path).resolve()))
        except Exception as exc:
            message = f"Failed to synthesize turn {index} for {speaker}: {exc}"
            print(message)
            turn_errors.append(message)

    if not clip_paths:
        error_message = turn_errors[0] if turn_errors else "No audio clips were generated."
        raise RuntimeError(error_message)

    return clip_paths
