from __future__ import annotations

import os
from typing import Any

from groq import Groq

from runtime_checks import load_app_env

load_app_env()

SUPPORTED_MODES = {"voice_chat", "live_guest"}
ASSISTANT_ROLES = {"host", "ai"}


def _get_client() -> Groq:
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise RuntimeError("GROQ_API_KEY is missing.")

    try:
        return Groq(api_key=api_key)
    except Exception as exc:
        raise RuntimeError(
            "Groq client initialization failed. Check GROQ_API_KEY configuration."
        ) from exc


def _get_system_prompt(mode: str, topic: str) -> str:
    if mode == "voice_chat":
        return (
            "You are an AI podcast co-host. The human is your "
            f"co-host. Have a natural back and forth conversation about {topic}. "
            "Keep responses under 3 sentences. Be engaging and conversational."
        )

    if mode == "live_guest":
        return (
            "You are a professional podcast HOST. The human is "
            f"your GUEST expert. Ask one thoughtful question at a time about {topic}. "
            "Listen to their answer and ask a natural follow-up. Keep questions under 2 sentences."
        )

    raise RuntimeError("Unsupported conversation mode. Expected 'voice_chat' or 'live_guest'.")


def _build_messages(conversation_history: list[dict[str, Any]], mode: str, topic: str) -> list[dict[str, str]]:
    messages: list[dict[str, str]] = [
        {
            "role": "system",
            "content": _get_system_prompt(mode, topic),
        }
    ]

    for turn in conversation_history:
        if not isinstance(turn, dict):
            continue

        role = str(turn.get("role", "")).strip().lower()
        content = str(turn.get("content", "")).strip()
        if not content:
            continue

        if role in ASSISTANT_ROLES:
            messages.append({"role": "assistant", "content": content})
        elif role == "user":
            messages.append({"role": "user", "content": content})

    return messages


def get_ai_response(conversation_history: list[dict[str, Any]], mode: str, topic: str) -> str:
    if mode not in SUPPORTED_MODES:
        raise RuntimeError("Unsupported conversation mode. Expected 'voice_chat' or 'live_guest'.")

    client = _get_client()
    messages = _build_messages(conversation_history, mode, topic)

    try:
        response = client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            temperature=0.7,
            messages=messages,
        )
    except Exception as exc:
        raise RuntimeError("Failed to generate a conversational response with Groq.") from exc

    output_text = (
        (response.choices[0].message.content or "").strip()
        if getattr(response, "choices", None)
        else ""
    )
    if not output_text:
        raise RuntimeError("Groq returned an empty conversational response.")

    return output_text
