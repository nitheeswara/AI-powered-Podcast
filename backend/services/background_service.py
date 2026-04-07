from __future__ import annotations

import os
import subprocess
from pathlib import Path

import requests
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parents[1]
BACKGROUNDS_STORAGE_DIR = BASE_DIR / "storage" / "backgrounds"
FFMPEG = os.getenv("FFMPEG_BINARY", "ffmpeg")

# Professional podcast studio background images
STUDIO_BACKGROUNDS = {
    "tech": "https://images.unsplash.com/photo-1478737270239-2f02b77fc618?w=1280&h=720&fit=crop",
    "business": "https://images.unsplash.com/photo-1497366216548-37526070297c?w=1280&h=720&fit=crop",
    "science": "https://images.unsplash.com/photo-1532094349884-543559b8c5ec?w=1280&h=720&fit=crop",
    "health": "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=1280&h=720&fit=crop",
    "sports": "https://images.unsplash.com/photo-1461896836934-ffe607ba8211?w=1280&h=720&fit=crop",
    "music": "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=1280&h=720&fit=crop",
    "default": "https://images.unsplash.com/photo-1478737270239-2f02b77fc618?w=1280&h=720&fit=crop",
}


def _select_background_url(topic: str) -> str:
    topic_lower = str(topic or "").lower()

    if any(word in topic_lower for word in ["ai", "tech", "software", "computer", "digital"]):
        return STUDIO_BACKGROUNDS["tech"]
    if any(word in topic_lower for word in ["business", "finance", "money", "startup"]):
        return STUDIO_BACKGROUNDS["business"]
    if any(word in topic_lower for word in ["science", "research", "space", "physics"]):
        return STUDIO_BACKGROUNDS["science"]
    if any(word in topic_lower for word in ["health", "medical", "fitness", "wellness"]):
        return STUDIO_BACKGROUNDS["health"]
    if any(word in topic_lower for word in ["sport", "football", "cricket", "game"]):
        return STUDIO_BACKGROUNDS["sports"]
    if any(word in topic_lower for word in ["music", "art", "culture", "film"]):
        return STUDIO_BACKGROUNDS["music"]
    return STUDIO_BACKGROUNDS["default"]


def get_background_for_episode(episode_id, topic, audience, tone):
    output_path = (BACKGROUNDS_STORAGE_DIR / str(episode_id) / "background.jpg").resolve()

    if output_path.exists():
        return str(output_path)

    _ = audience, tone
    output_path.parent.mkdir(parents=True, exist_ok=True)
    background_url = _select_background_url(str(topic or ""))

    try:
        response = requests.get(background_url, timeout=15)
        response.raise_for_status()
        with output_path.open("wb") as file_handle:
            file_handle.write(response.content)
        print(f"Background saved: {output_path}")
        return str(output_path)
    except Exception as exc:
        print(f"Background download failed: {exc}")
        return _generate_gradient_background(output_path)


def _generate_gradient_background(output_path):
    """Generate dark podcast studio gradient as fallback."""
    destination = Path(output_path).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)

    command = [
        FFMPEG,
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=0x0a0a1a:size=1280x720:rate=1",
        "-frames:v",
        "1",
        str(destination),
    ]
    subprocess.run(command, capture_output=True, text=True)
    return str(destination)
