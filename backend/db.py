from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from runtime_checks import inspect_firebase_credentials, load_app_env

load_app_env()

try:
    import firebase_admin
    from firebase_admin import credentials, firestore
    FIREBASE_IMPORT_ERROR: Exception | None = None
except ModuleNotFoundError as exc:
    firebase_admin = None
    credentials = None
    firestore = None
    FIREBASE_IMPORT_ERROR = exc

try:
    from google.api_core.exceptions import (
        DeadlineExceeded,
        FailedPrecondition,
        GoogleAPICallError,
        InternalServerError,
        NotFound as GoogleNotFound,
        PermissionDenied,
        RetryError,
        ServiceUnavailable,
        Unauthenticated,
    )
except ModuleNotFoundError:
    class DeadlineExceeded(Exception):
        pass

    class FailedPrecondition(Exception):
        pass

    class GoogleAPICallError(Exception):
        pass

    class InternalServerError(Exception):
        pass

    class GoogleNotFound(Exception):
        pass

    class PermissionDenied(Exception):
        pass

    class RetryError(Exception):
        pass

    class ServiceUnavailable(Exception):
        pass

    class Unauthenticated(Exception):
        pass

LOGGER = logging.getLogger("podcaste.firestore")


def get_firebase_status() -> dict[str, Any]:
    status = inspect_firebase_credentials()
    issues = list(status["issues"])

    if FIREBASE_IMPORT_ERROR is not None:
        issues.insert(0, "Python package 'firebase-admin' is not installed in the active environment.")

    status["issues"] = issues
    status["configured"] = not issues
    return status


def get_firestore_module():
    if FIREBASE_IMPORT_ERROR is not None or firestore is None:
        raise RuntimeError(
            "Firebase Admin SDK is not installed. Run 'pip install -r backend/requirements.txt'."
        ) from FIREBASE_IMPORT_ERROR
    return firestore


def classify_firestore_error(
    exc: Exception | None = None,
    message: str | None = None,
) -> dict[str, Any]:
    raw_message = (message or str(exc or "")).strip()
    normalized_message = raw_message.lower()

    def _result(
        *,
        error_code: str,
        safe_message: str,
        retryable: bool,
        http_status: int,
        action: str,
    ) -> dict[str, Any]:
        return {
            "ok": False,
            "error_code": error_code,
            "message": safe_message,
            "retryable": retryable,
            "http_status": http_status,
            "action": action,
        }

    if FIREBASE_IMPORT_ERROR is not None:
        return _result(
            error_code="firebase_admin_missing",
            safe_message="Firebase Admin SDK is not installed in the active environment.",
            retryable=False,
            http_status=500,
            action="Install backend requirements before starting the API.",
        )

    if any(
        token in normalized_message
        for token in (
            "service_disabled",
            "api has not been used",
            "firestore api is disabled",
            "cloud firestore api is disabled",
        )
    ):
        return _result(
            error_code="firestore_api_disabled",
            safe_message="Cloud Firestore API is disabled for this project.",
            retryable=False,
            http_status=503,
            action="Enable the Firestore API in Google Cloud and create the Firestore database if it does not exist.",
        )

    if isinstance(exc, (FailedPrecondition, GoogleNotFound)) or any(
        token in normalized_message
        for token in (
            "database does not exist",
            "database not found",
            "create database",
            "create a firestore database",
            "default database",
            "cloud firestore database",
        )
    ):
        return _result(
            error_code="firestore_database_missing",
            safe_message="Cloud Firestore database is not created or not initialized.",
            retryable=False,
            http_status=503,
            action="Create the Firestore database for this project in Firebase or Google Cloud.",
        )

    if isinstance(exc, PermissionDenied):
        return _result(
            error_code="firestore_permission_denied",
            safe_message="Firestore access was denied for the current service account.",
            retryable=False,
            http_status=403,
            action="Grant the service account the required Firestore permissions.",
        )

    if isinstance(exc, Unauthenticated) or any(
        token in normalized_message
        for token in (
            "firebase credential",
            "credentials are invalid",
            "credential file",
            "service account",
            "invalid authentication",
            "invalid_grant",
            "private key",
            "oauth",
            "token",
            "client_email",
        )
    ):
        return _result(
            error_code="firebase_invalid_credentials",
            safe_message="Firebase credentials are invalid or were rejected.",
            retryable=False,
            http_status=401,
            action="Check the service account JSON and Firebase project configuration.",
        )

    if isinstance(exc, (RetryError, DeadlineExceeded, ServiceUnavailable, InternalServerError)) or any(
        token in normalized_message
        for token in (
            "timeout",
            "timed out",
            "temporarily unavailable",
            "service unavailable",
            "connection reset",
            "try again later",
            "unavailable",
        )
    ):
        return _result(
            error_code="firestore_transient_error",
            safe_message="Firestore is temporarily unavailable.",
            retryable=True,
            http_status=503,
            action="Retry in a moment and check Google Cloud service status.",
        )

    if isinstance(exc, GoogleAPICallError):
        return _result(
            error_code="firestore_provider_error",
            safe_message="Firestore request failed at the Google service layer.",
            retryable=False,
            http_status=503,
            action="Check Firestore API status and project setup, then retry.",
        )

    return _result(
        error_code="firestore_unknown_error",
        safe_message="Unknown Firestore error.",
        retryable=False,
        http_status=503,
        action="Review Firestore setup and application logs, then retry.",
    )


def can_initialize_firebase() -> dict[str, Any]:
    status = get_firebase_status()
    if not status["configured"]:
        classified = classify_firestore_error(message=" ".join(status["issues"]))
        LOGGER.warning("Firestore init failed: %s", classified["error_code"])
        return {
            "configured": False,
            "issues": [classified["message"]],
            "error_code": classified["error_code"],
            "message": classified["message"],
            "retryable": classified["retryable"],
        }

    try:
        _initialize_firestore()
        return {
            "configured": True,
            "issues": [],
            "error_code": None,
            "message": "",
            "retryable": False,
        }
    except RuntimeError as exc:
        classified = classify_firestore_error(message=str(exc))
        LOGGER.warning("Firestore init failed: %s", classified["error_code"])
        return {
            "configured": False,
            "issues": [classified["message"]],
            "error_code": classified["error_code"],
            "message": classified["message"],
            "retryable": classified["retryable"],
        }


def _initialize_firestore():
    if FIREBASE_IMPORT_ERROR is not None:
        raise RuntimeError(
            "Firebase Admin SDK is not installed. Run 'pip install -r backend/requirements.txt'."
        ) from FIREBASE_IMPORT_ERROR

    status = get_firebase_status()
    if not status["configured"]:
        raise RuntimeError(" ".join(status["issues"]))

    if firebase_admin._apps:
        return firebase_admin.get_app()

    credentials_path = Path(status["credentials_path"]) if status.get("credentials_path") else None
    try:
        if credentials_path is None:
            raise RuntimeError("Firebase credential file was not found.")
        cred = credentials.Certificate(str(credentials_path))
        return firebase_admin.initialize_app(cred)
    except ValueError:
        return firebase_admin.get_app()
    except FileNotFoundError as exc:
        raise RuntimeError("Firebase credential file was not found.") from exc
    except RuntimeError:
        raise
    except Exception as exc:
        raise RuntimeError(
            "Firebase initialization failed. Check your credential file and project configuration."
        ) from exc


def get_db():
    app = _initialize_firestore()
    try:
        return firestore.client(app=app)
    except Exception as exc:
        raise RuntimeError(
            "Failed to create the Firestore client. Check your Firebase project configuration."
        ) from exc


def probe_firestore_connection() -> dict[str, Any]:
    initialization = can_initialize_firebase()
    if not initialization["configured"]:
        return {
            "ok": False,
            "client_initialized": False,
            "reachable": False,
            "issues": initialization["issues"],
            "error_code": initialization.get("error_code", "firebase_init_failed"),
            "message": initialization.get("message", initialization["issues"][0] if initialization["issues"] else "Firebase initialization failed."),
            "retryable": initialization.get("retryable", False),
        }

    try:
        db = get_db()
        list(db.collection("_config_probe").limit(1).stream())
        return {
            "ok": True,
            "client_initialized": True,
            "reachable": True,
            "issues": [],
            "error_code": None,
            "message": "",
            "retryable": False,
        }
    except Exception as exc:
        classified = classify_firestore_error(exc)
        LOGGER.warning("Firestore probe failed: %s", classified["error_code"])
        return {
            "ok": False,
            "client_initialized": True,
            "reachable": False,
            "issues": [classified["message"]],
            "error_code": classified["error_code"],
            "message": classified["message"],
            "retryable": classified["retryable"],
        }