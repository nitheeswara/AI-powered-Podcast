from __future__ import annotations

import json
import math
import os
import re
from typing import Any, Callable

from groq import Groq

from runtime_checks import load_app_env

load_app_env()

_ROMANIZED_LANGUAGE_CODES = {"ta-IN", "te-IN", "hi-IN", "kn-IN", "ml-IN", "en-IN"}
_DEFAULT_EXCHANGES = 6
_LONG_FORM_CHUNK_EXCHANGES = 12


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


def _build_chunk_guidance(chunk_index: int | None, total_chunks: int | None) -> str:
    if chunk_index is None or total_chunks is None or total_chunks <= 1:
        return "Write one complete, coherent podcast segment."
    if chunk_index == 1:
        return (
            f"This is chunk {chunk_index} of {total_chunks}. "
            "Open the conversation naturally and establish the discussion."
        )
    if chunk_index == total_chunks:
        return (
            f"This is the final chunk {chunk_index} of {total_chunks}. "
            "Continue naturally and end with a concise wrap-up."
        )
    return (
        f"This is chunk {chunk_index} of {total_chunks}. "
        "Continue the existing discussion naturally without restarting the show."
    )


def _build_system_prompt(
    duration_minutes: int,
    exchange_count: int = _DEFAULT_EXCHANGES,
    chunk_index: int | None = None,
    total_chunks: int | None = None,
) -> str:
    total_lines = exchange_count * 2
    chunk_guidance = _build_chunk_guidance(chunk_index, total_chunks)
    return (
        "You are a podcast script writer. Write a natural back-and-forth "
        "podcast conversation between HOST and GUEST about the given topic.\n"
        "Return ONLY a JSON array like this:\n"
        "[\n"
        '  {"speaker": "HOST", "line": "Welcome to the show..."},\n'
        '  {"speaker": "GUEST", "line": "Thanks for having me..."}\n'
        "]\n"
        "No markdown, no explanation, only the JSON array.\n"
        "Return ONLY a raw JSON array.\n"
        "Do NOT wrap in markdown code blocks.\n"
        "Do NOT add any explanation before or after.\n"
        "Start your response with [ and end with ]\n"
        f"Return exactly {exchange_count} exchanges "
        f"({exchange_count} HOST lines + {exchange_count} GUEST lines = {total_lines} lines total).\n"
        "One exchange means one HOST line followed by one GUEST line.\n"
        "Alternate speakers strictly, starting with HOST.\n"
        "Each line must be under 2 sentences.\n"
        "This is important for audio processing limits.\n"
        f"Write enough lines to fill approximately {duration_minutes} minutes \n"
        "of natural speech for this segment.\n"
        f"{chunk_guidance}\n"
        "Make it engaging and conversational."
    )


def _build_multilingual_language_guidance(language_code: str, language_name: str) -> str:
    if language_code in _ROMANIZED_LANGUAGE_CODES:
        return (
            f"IMPORTANT: Write the ENTIRE script in {language_name}.\n"
            "Write the script using simple romanized text \n"
            "that sounds natural when spoken. Sarvam AI will \n"
            "handle the correct pronunciation automatically.\n"
            f"The dialogue must sound natural in {language_name} \n"
            "as if spoken by native speakers."
        )
    return (
        f"IMPORTANT: Write the ENTIRE script in {language_name}.\n"
        "If the language is Tamil, write in Tamil script.\n"
        "If Telugu, write in Telugu script.\n"
        "If Hindi, write in Devanagari script.\n"
        "If English, write in English.\n"
        f"The dialogue must sound natural in {language_name} \n"
        "as if spoken by native speakers."
    )


def _build_multilingual_system_prompt(
    duration_minutes: int,
    exchange_count: int,
    language_code: str,
    language_name: str,
    chunk_index: int | None = None,
    total_chunks: int | None = None,
) -> str:
    total_lines = exchange_count * 2
    language_guidance = _build_multilingual_language_guidance(language_code, language_name)
    chunk_guidance = _build_chunk_guidance(chunk_index, total_chunks)
    return f"""
You are a podcast script writer. Write a natural
back-and-forth podcast conversation between HOST
and GUEST about the given topic.

{language_guidance}

Return ONLY a JSON array:
[
  {{"speaker": "HOST", "line": "...in {language_name}..."}},
  {{"speaker": "GUEST", "line": "...in {language_name}..."}}
]
No markdown. Start with [ end with ].
Return exactly {exchange_count} exchanges
({exchange_count} HOST lines + {exchange_count} GUEST lines = {total_lines} lines total).
One exchange means one HOST line followed by one GUEST line.
Alternate speakers strictly, starting with HOST.
Each line under 3 sentences.
Write enough lines to fill approximately {duration_minutes} minutes for this segment.
{chunk_guidance}
"""


def _validate_dialogue(dialogue: Any) -> list[dict[str, str]]:
    if not isinstance(dialogue, list):
        raise RuntimeError("Groq returned valid JSON, but it was not a JSON array.")

    normalized_dialogue: list[dict[str, str]] = []
    for index, turn in enumerate(dialogue):
        if not isinstance(turn, dict):
            raise RuntimeError(
                f"Dialogue turn at index {index} is invalid. Each turn must be an object."
            )

        speaker = turn.get("speaker")
        line = turn.get("line")
        if speaker not in {"HOST", "GUEST"}:
            raise RuntimeError(
                f"Dialogue turn at index {index} has an invalid speaker. Expected HOST or GUEST."
            )
        if not isinstance(line, str) or not line.strip():
            raise RuntimeError(
                f"Dialogue turn at index {index} has an invalid line. Expected a non-empty string."
            )

        normalized_dialogue.append({"speaker": speaker, "line": line.strip()})

    return normalized_dialogue


def _parse_dialogue_json(raw_output: str) -> list[dict[str, str]]:
    try:
        return _validate_dialogue(json.loads(raw_output))
    except json.JSONDecodeError:
        start = raw_output.find("[")
        end = raw_output.rfind("]")
        if start == -1 or end == -1 or end <= start:
            raise RuntimeError("Failed to parse Groq response as a JSON dialogue array.")

        try:
            return _validate_dialogue(json.loads(raw_output[start : end + 1]))
        except json.JSONDecodeError as exc:
            raise RuntimeError("Failed to parse Groq response as a JSON dialogue array.") from exc


def _build_continuity_context(previous_turns: list[dict[str, str]]) -> str:
    if not previous_turns:
        return ""

    lines = "\n".join(f'{turn["speaker"]}: {turn["line"]}' for turn in previous_turns)
    return (
        "Continue naturally from the previous chunk.\n"
        "The last lines from the previous chunk were:\n"
        f"{lines}\n"
        "Do not repeat those lines verbatim.\n"
    )


def _request_dialogue_completion(
    client: Groq,
    *,
    system_prompt: str,
    user_prompt: str,
    request_error_message: str,
    empty_error_message: str,
) -> list[dict[str, str]]:
    try:
        response = client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            temperature=0.7,
            messages=[
                {
                    "role": "system",
                    "content": system_prompt,
                },
                {
                    "role": "user",
                    "content": user_prompt,
                },
            ],
        )
    except Exception as exc:
        raise RuntimeError(request_error_message) from exc

    raw_output = (
        (response.choices[0].message.content or "").strip()
        if getattr(response, "choices", None)
        else ""
    )
    if not raw_output:
        raise RuntimeError(empty_error_message)

    raw_output = re.sub(r"^```(?:json)?\s*", "", raw_output)
    raw_output = re.sub(r"\s*```$", "", raw_output)
    raw_output = raw_output.strip()

    return _parse_dialogue_json(raw_output)


def _generate_chunked_dialogue(
    *,
    client: Groq,
    total_duration_minutes: int,
    total_exchanges: int,
    system_prompt_builder: Callable[[int, int, int, int], str],
    user_prompt_builder: Callable[[int, int, int, list[dict[str, str]]], str],
    request_error_message: str,
    empty_error_message: str,
) -> list[dict[str, str]]:
    combined_dialogue: list[dict[str, str]] = []
    total_chunks = max(1, math.ceil(total_exchanges / _LONG_FORM_CHUNK_EXCHANGES))

    for chunk_index, exchange_start in enumerate(
        range(0, total_exchanges, _LONG_FORM_CHUNK_EXCHANGES),
        start=1,
    ):
        exchanges_in_chunk = min(
            _LONG_FORM_CHUNK_EXCHANGES,
            total_exchanges - exchange_start,
        )
        chunk_duration = max(
            1,
            math.ceil(total_duration_minutes * exchanges_in_chunk / total_exchanges),
        )
        previous_turns = combined_dialogue[-4:]

        chunk_dialogue = _request_dialogue_completion(
            client,
            system_prompt=system_prompt_builder(
                chunk_duration,
                exchanges_in_chunk,
                chunk_index,
                total_chunks,
            ),
            user_prompt=user_prompt_builder(
                exchanges_in_chunk,
                chunk_index,
                total_chunks,
                previous_turns,
            ),
            request_error_message=request_error_message,
            empty_error_message=empty_error_message,
        )
        combined_dialogue.extend(chunk_dialogue)

    return combined_dialogue


def generate_dialogue(
    topic: str,
    audience: str,
    tone: str,
    duration_minutes: int,
    language_code: str = "en",
    language_name: str = "English",
) -> list[dict[str, str]]:
    client = _get_client()
    normalized_language_code = (language_code or "en").strip() or "en"
    normalized_language_name = (language_name or "English").strip() or "English"
    exchanges_needed = max(_DEFAULT_EXCHANGES, int(duration_minutes * 2))
    total_chunks = max(1, math.ceil(exchanges_needed / _LONG_FORM_CHUNK_EXCHANGES))
    chunks: list[dict[str, str]] = []
    remaining = exchanges_needed
    chunk_num = 1

    while remaining > 0:
        chunk_size = min(_LONG_FORM_CHUNK_EXCHANGES, remaining)

        if chunk_num == 1:
            context = "Start the podcast with introductions"
        elif remaining <= _LONG_FORM_CHUNK_EXCHANGES:
            context = "This is the final segment, wrap up naturally"
        else:
            context = f"Continue the discussion (segment {chunk_num})"

        chunk_duration = max(1, math.ceil(duration_minutes * chunk_size / exchanges_needed))
        previous_turns = chunks[-4:]
        system_prompt = (
            _build_multilingual_system_prompt(
                chunk_duration,
                chunk_size,
                normalized_language_code,
                normalized_language_name,
                chunk_num,
                total_chunks,
            )
            if normalized_language_code.lower() != "en"
            else _build_system_prompt(
                chunk_duration,
                chunk_size,
                chunk_num,
                total_chunks,
            )
        )
        prompt = (
            f"Topic: {topic}\n"
            f"Audience: {audience}\n"
            f"Tone: {tone}\n"
            f"Language Code: {normalized_language_code}\n"
            f"Language: {normalized_language_name}\n"
            f"Context: {context}\n"
            f"Write exactly {chunk_size} exchanges.\n"
            f"{_build_continuity_context(previous_turns)}"
            "Return ONLY JSON array, no markdown:\n"
            '[{"speaker": "HOST", "line": "..."}, ...]'
        )

        chunk = _request_dialogue_completion(
            client,
            system_prompt=system_prompt,
            user_prompt=prompt,
            request_error_message="Failed to generate podcast dialogue with Groq.",
            empty_error_message="Groq returned an empty response for dialogue generation.",
        )
        chunks.extend(chunk)
        remaining -= chunk_size
        chunk_num += 1

    return chunks


def generate_multilingual_dialogue(
    topic: str,
    audience: str,
    tone: str,
    duration_minutes: int,
    language_code: str,
    language_name: str,
) -> list[dict[str, str]]:
    client = _get_client()

    if duration_minutes > 10:
        total_exchanges = max(_DEFAULT_EXCHANGES, math.ceil(duration_minutes / 2))
        return _generate_chunked_dialogue(
            client=client,
            total_duration_minutes=duration_minutes,
            total_exchanges=total_exchanges,
            system_prompt_builder=lambda chunk_duration, exchanges_in_chunk, chunk_index, total_chunks: _build_multilingual_system_prompt(
                chunk_duration,
                exchanges_in_chunk,
                language_code,
                language_name,
                chunk_index,
                total_chunks,
            ),
            user_prompt_builder=lambda exchanges_in_chunk, chunk_index, total_chunks, previous_turns: (
                f"Topic: {topic}\n"
                f"Audience: {audience}\n"
                f"Tone: {tone}\n"
                f"Language: {language_name}\n"
                f"Total Duration Minutes: {duration_minutes}\n"
                f"Chunk: {chunk_index} of {total_chunks}\n"
                f"Target Exchanges For This Chunk: {exchanges_in_chunk}\n"
                f"{_build_continuity_context(previous_turns)}"
            ).strip(),
            request_error_message=(
                f"Failed to generate multilingual podcast dialogue with Groq for {language_code}."
            ),
            empty_error_message=(
                "Groq returned an empty response for multilingual dialogue generation."
            ),
        )

    user_prompt = f"""
Topic: {topic}
Audience: {audience}
Tone: {tone}
Duration: {duration_minutes} minutes
Language: {language_name}
"""
    return _request_dialogue_completion(
        client,
        system_prompt=_build_multilingual_system_prompt(
            duration_minutes,
            _DEFAULT_EXCHANGES,
            language_code,
            language_name,
        ),
        user_prompt=user_prompt,
        request_error_message=(
            f"Failed to generate multilingual podcast dialogue with Groq for {language_code}."
        ),
        empty_error_message=(
            "Groq returned an empty response for multilingual dialogue generation."
        ),
    )
