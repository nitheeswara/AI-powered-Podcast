from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from dotenv import dotenv_values, load_dotenv

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
LOGGER = logging.getLogger("podcaste.openai")
REQUIRED_ENV_VARS = (
    "OPENAI_API_KEY",
    "APP_BASE_URL",
    "FIREBASE_CREDENTIALS_PATH",
)


def load_app_env() -> None:
    load_dotenv(ENV_PATH)


load_app_env()


def _get_env_value(name: str) -> str | None:
    env_value = os.getenv(name)
    if env_value:
        return env_value

    file_values = dotenv_values(ENV_PATH)
    return file_values.get(name)


def get_missing_env_vars(required: tuple[str, ...] = REQUIRED_ENV_VARS) -> list[str]:
    missing: list[str] = []
    for name in required:
        if not _get_env_value(name):
            missing.append(name)
    return missing


def resolve_firebase_credentials_path() -> Path | None:
    credentials_path = _get_env_value("FIREBASE_CREDENTIALS_PATH")
    if not credentials_path:
        return None

    raw_path = Path(credentials_path)
    if raw_path.is_absolute():
        return raw_path

    candidates = [
        BASE_DIR / raw_path,
        BASE_DIR.parent / raw_path,
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate

    return BASE_DIR / raw_path


def inspect_firebase_credentials() -> dict[str, Any]:
    issues: list[str] = []
    credentials_path = resolve_firebase_credentials_path()
    project_id = _get_env_value("FIREBASE_PROJECT_ID")

    if credentials_path is None:
        issues.append("Firebase credentials path is missing.")
        return {
            "configured": False,
            "issues": issues,
            "credentials_present": False,
            "project_id_present": bool(project_id),
            "credentials_path": None,
        }

    if not credentials_path.exists():
        issues.append("Firebase credential file was not found.")
        return {
            "configured": False,
            "issues": issues,
            "credentials_present": False,
            "project_id_present": bool(project_id),
            "credentials_path": str(credentials_path),
        }

    credentials_present = True
    try:
        credentials_data = json.loads(credentials_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        issues.append("Firebase credential file is not valid JSON.")
        credentials_data = {}
    except OSError:
        issues.append("Firebase credential file could not be read.")
        credentials_data = {}

    project_id = project_id or credentials_data.get("project_id")
    if not project_id:
        issues.append("Firebase project ID is missing.")

    if not credentials_data.get("client_email"):
        issues.append("Firebase credential file is missing client_email.")

    return {
        "configured": not issues,
        "issues": issues,
        "credentials_present": credentials_present,
        "project_id_present": bool(project_id),
        "credentials_path": str(credentials_path),
    }


def get_openai_configuration_status() -> dict[str, Any]:
    issues: list[str] = []
    api_key = _get_env_value("OPENAI_API_KEY")
    if not api_key:
        issues.append("OPENAI_API_KEY is missing.")
        return {
            "configured": False,
            "reachable": False,
            "issues": issues,
            "api_key_present": False,
            "error_code": "openai_not_configured",
            "message": "OPENAI_API_KEY is missing.",
            "retryable": False,
        }

    try:
        from openai import OpenAI

        OpenAI(api_key=api_key)
    except Exception:
        issues.append("OpenAI client initialization failed.")
        return {
            "configured": False,
            "reachable": False,
            "issues": issues,
            "api_key_present": True,
            "error_code": "openai_client_init_failed",
            "message": "OpenAI client initialization failed.",
            "retryable": False,
        }

    return {
        "configured": True,
        "reachable": False,
        "issues": [],
        "api_key_present": True,
        "error_code": None,
        "message": "",
        "retryable": False,
    }


def _get_openai_request_id(exc: Exception) -> str | None:
    request_id = getattr(exc, "request_id", None)
    if request_id:
        return str(request_id)

    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None)
    if headers:
        header_value = headers.get("x-request-id") or headers.get("request-id")
        if header_value:
            return str(header_value)

    return None


def _get_openai_error_details(exc: Exception) -> tuple[int | None, str | None, str]:
    status_code = getattr(exc, "status_code", None)
    body = getattr(exc, "body", None)
    provider_code: str | None = None
    provider_message = str(exc).strip()

    if isinstance(body, dict):
        error_body = body.get("error")
        if isinstance(error_body, dict):
            raw_code = error_body.get("code") or error_body.get("type")
            if raw_code:
                provider_code = str(raw_code)
            raw_message = error_body.get("message")
            if isinstance(raw_message, str) and raw_message.strip():
                provider_message = raw_message.strip()

    return status_code, provider_code, provider_message


def _classify_openai_probe_error(exc: Exception) -> dict[str, Any]:
    status_code, provider_code, provider_message = _get_openai_error_details(exc)
    message_lower = provider_message.lower()
    code_lower = (provider_code or "").lower()
    request_id = _get_openai_request_id(exc)

    try:
        from openai import (
            APIConnectionError,
            APIStatusError,
            APITimeoutError,
            AuthenticationError,
            BadRequestError,
            InternalServerError,
            PermissionDeniedError,
            RateLimitError,
            UnprocessableEntityError,
        )
    except Exception:
        return {
            "configured": True,
            "reachable": False,
            "issues": ["OpenAI probe failed unexpectedly."],
            "error_code": "openai_unknown_error",
            "message": "Unexpected OpenAI probe error.",
            "retryable": False,
            "request_id": request_id,
        }

    if isinstance(exc, APITimeoutError) or status_code == 408:
        return {
            "configured": True,
            "reachable": False,
            "issues": ["OpenAI probe timed out."],
            "error_code": "timeout",
            "message": "OpenAI probe timed out.",
            "retryable": True,
            "request_id": request_id,
        }

    if isinstance(exc, APIConnectionError):
        return {
            "configured": True,
            "reachable": False,
            "issues": ["Could not reach OpenAI."],
            "error_code": "api_connection_error",
            "message": "Could not reach OpenAI.",
            "retryable": True,
            "request_id": request_id,
        }

    if isinstance(exc, AuthenticationError) or status_code == 401:
        return {
            "configured": True,
            "reachable": False,
            "issues": ["OpenAI API key is invalid or unauthorized."],
            "error_code": "invalid_api_key",
            "message": "OpenAI API key is invalid or unauthorized.",
            "retryable": False,
            "request_id": request_id,
        }

    if isinstance(exc, PermissionDeniedError) or status_code == 403:
        return {
            "configured": True,
            "reachable": False,
            "issues": ["OpenAI request was denied."],
            "error_code": "permission_denied",
            "message": "OpenAI request was denied.",
            "retryable": False,
            "request_id": request_id,
        }

    if isinstance(exc, RateLimitError) or status_code == 429:
        if "insufficient_quota" in code_lower or "quota" in message_lower:
            return {
                "configured": True,
                "reachable": False,
                "issues": ["OpenAI quota exceeded for this account or project."],
                "error_code": "insufficient_quota",
                "message": "OpenAI quota exceeded for this account or project.",
                "retryable": False,
                "request_id": request_id,
            }

        return {
            "configured": True,
            "reachable": False,
            "issues": ["OpenAI rate limit reached."],
            "error_code": "rate_limit_reached",
            "message": "OpenAI rate limit reached.",
            "retryable": True,
            "request_id": request_id,
        }

    if isinstance(exc, (BadRequestError, UnprocessableEntityError)) or status_code == 400:
        return {
            "configured": True,
            "reachable": False,
            "issues": ["OpenAI rejected the probe request."],
            "error_code": "bad_request",
            "message": "OpenAI rejected the probe request.",
            "retryable": False,
            "request_id": request_id,
        }

    if isinstance(exc, InternalServerError) or (status_code is not None and status_code >= 500):
        return {
            "configured": True,
            "reachable": False,
            "issues": ["OpenAI service error."],
            "error_code": "server_error",
            "message": "OpenAI service error.",
            "retryable": True,
            "request_id": request_id,
        }

    if isinstance(exc, APIStatusError):
        return {
            "configured": True,
            "reachable": False,
            "issues": ["Unexpected OpenAI API status error."],
            "error_code": "openai_unknown_error",
            "message": "Unexpected OpenAI API status error.",
            "retryable": False,
            "request_id": request_id,
        }

    return {
        "configured": True,
        "reachable": False,
        "issues": ["Unexpected OpenAI probe error."],
        "error_code": "openai_unknown_error",
        "message": "Unexpected OpenAI probe error.",
        "retryable": False,
        "request_id": request_id,
    }


def probe_openai_connection() -> dict[str, Any]:
    status = get_openai_configuration_status()
    result = {
        "configured": status["configured"],
        "reachable": False,
        "issues": list(status["issues"]),
        "api_key_present": status["api_key_present"],
        "error_code": status["error_code"],
        "message": status["message"],
        "retryable": status["retryable"],
        "request_id": None,
    }

    if not status["configured"]:
        LOGGER.warning(
            "OpenAI probe skipped: configured=%s error_code=%s retryable=%s",
            result["configured"],
            result["error_code"],
            result["retryable"],
        )
        return result

    try:
        from openai import OpenAI

        client = OpenAI(api_key=_get_env_value("OPENAI_API_KEY"))
        client.models.list(timeout=5)
        result.update(
            {
                "reachable": True,
                "issues": [],
                "error_code": None,
                "message": "",
                "retryable": False,
            }
        )
        LOGGER.info("OpenAI probe ran: reachable=%s", result["reachable"])
        return result
    except Exception as exc:
        classified = _classify_openai_probe_error(exc)
        result.update(classified)
        LOGGER.warning(
            "OpenAI probe failed: error_code=%s retryable=%s request_id=%s",
            result["error_code"],
            result["retryable"],
            result["request_id"] or "n/a",
        )
        return result


def get_openai_status() -> dict[str, Any]:
    return get_openai_configuration_status()


def resolve_ffmpeg_binary() -> Path | None:
    env_binary = _get_env_value("FFMPEG_BINARY")
    if env_binary:
        env_path = Path(env_binary)
        if env_path.exists():
            return env_path

    path_binary = shutil.which("ffmpeg")
    if path_binary:
        return Path(path_binary)

    return None


def detect_ffmpeg() -> dict[str, Any]:
    env_binary = _get_env_value("FFMPEG_BINARY")
    ffmpeg_binary_env_present = bool(env_binary)
    resolved_binary = resolve_ffmpeg_binary()

    if resolved_binary is None:
        return {
            "available": False,
            "binary": "missing",
            "ffmpeg_binary_env_present": ffmpeg_binary_env_present,
            "issues": ["FFmpeg executable was not found via FFMPEG_BINARY or PATH."],
        }

    source = "env" if ffmpeg_binary_env_present and Path(env_binary).exists() else "path"

    try:
        subprocess.run(
            [str(resolved_binary), "-version"],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=10,
        )
        return {
            "available": True,
            "binary": source,
            "ffmpeg_binary_env_present": ffmpeg_binary_env_present,
            "issues": [],
        }
    except FileNotFoundError:
        return {
            "available": False,
            "binary": "missing",
            "ffmpeg_binary_env_present": ffmpeg_binary_env_present,
            "issues": ["FFmpeg executable was not found when probed from Python."],
        }
    except subprocess.TimeoutExpired:
        return {
            "available": False,
            "binary": source,
            "ffmpeg_binary_env_present": ffmpeg_binary_env_present,
            "issues": ["FFmpeg probe timed out."],
        }
    except subprocess.CalledProcessError:
        return {
            "available": False,
            "binary": source,
            "ffmpeg_binary_env_present": ffmpeg_binary_env_present,
            "issues": ["FFmpeg executable was found but did not respond successfully to '-version'."],
        }


def get_ffmpeg_status() -> dict[str, Any]:
    detected = detect_ffmpeg()
    return {
        "available": detected["available"],
        "issues": detected["issues"],
        "binary_path": str(resolve_ffmpeg_binary()) if resolve_ffmpeg_binary() else None,
    }


def get_debug_env_checks() -> dict[str, bool]:
    firebase_info = inspect_firebase_credentials()
    openai_info = get_openai_configuration_status()
    ffmpeg_info = detect_ffmpeg()

    return {
        "firebase_credentials_present": firebase_info["credentials_present"],
        "firebase_project_id_present": firebase_info["project_id_present"],
        "openai_api_key_present": openai_info["api_key_present"],
        "ffmpeg_binary_env_present": ffmpeg_info["ffmpeg_binary_env_present"],
    }


def get_runtime_status() -> dict[str, Any]:
    openai_status = probe_openai_connection()
    ffmpeg_status = detect_ffmpeg()

    return {
        "app_running": True,
        "missing_env_vars": get_missing_env_vars(),
        "openai_configured": openai_status["configured"],
        "openai_reachable": openai_status["reachable"],
        "openai_error_code": openai_status["error_code"],
        "openai_message": openai_status["message"],
        "retryable": openai_status["retryable"],
        "ffmpeg_available": ffmpeg_status["available"],
        "ffmpeg_binary": ffmpeg_status["binary"],
        "env_checks": get_debug_env_checks(),
        "notes": [*openai_status["issues"], *ffmpeg_status["issues"]],
    }
