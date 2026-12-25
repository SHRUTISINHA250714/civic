"""
One place for every hosted AI call: text, vision and speech.

Each task has an ordered list of free-tier providers. A provider that has no key is
skipped; one that times out, is rate-limited or is overloaded is rested for a short
while so later requests go straight to the next one. If every provider fails the caller
gets None and uses its local fallback, so no feature depends on a third party being up.

Plain HTTPS through `requests` keeps the deployment small (no vendor SDKs).
"""
import base64
import json
import logging
import os
import re
import time
from io import BytesIO
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Tuple

import requests

from backend.app.core.config import settings

logger = logging.getLogger(__name__)

GROQ_URL = "https://api.groq.com/openai/v1"
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"

_rested_until: Dict[str, float] = {}


class Result(NamedTuple):
    text: str
    provider: str


class ProviderError(Exception):
    def __init__(self, message: str, rest_seconds: float = 0):
        super().__init__(message)
        self.rest_seconds = rest_seconds


def _key(name: str) -> Optional[str]:
    value = (getattr(settings, name, None) or "").strip()
    return value if len(value) > 20 and "your_" not in value else None


def configured() -> Dict[str, bool]:
    return {"groq": bool(_key("GROQ_API_KEY")), "gemini": bool(_key("GEMINI_API_KEY"))}


def _check(response: requests.Response) -> Dict[str, Any]:
    if response.ok:
        return response.json()
    code = response.status_code
    rest = 0.0
    if code == 429:
        try:
            rest = min(600.0, float(response.headers.get("retry-after") or 60))
        except ValueError:
            rest = 60.0
    elif code >= 500:
        rest = 30.0
    elif code in (401, 403):
        rest = 600.0
    raise ProviderError(f"HTTP {code}", rest)


# ── Providers ────────────────────────────────────────────────────────────────
def _groq_chat(content: Any, model: str, as_json: bool, timeout: float) -> str:
    body: Dict[str, Any] = {
        "model": model,
        "messages": [{"role": "user", "content": content}],
        "temperature": 0.1,
        "max_completion_tokens": 1500,
    }
    if as_json:
        body["response_format"] = {"type": "json_object"}
    data = _check(requests.post(
        f"{GROQ_URL}/chat/completions", json=body, timeout=timeout,
        headers={"Authorization": f"Bearer {_key('GROQ_API_KEY')}"},
    ))
    return data["choices"][0]["message"]["content"] or ""


def _gemini(parts: List[dict], as_json: bool, timeout: float) -> str:
    config: Dict[str, Any] = {"temperature": 0.1}
    if as_json:
        config["responseMimeType"] = "application/json"
    # Each model has its own free quota and is overloaded at different times.
    models = [settings.GEMINI_MODEL, settings.GEMINI_BACKUP_MODEL]
    for model in models:
        response = requests.post(
            f"{GEMINI_URL}/{model}:generateContent",
            json={"contents": [{"parts": parts}], "generationConfig": config},
            headers={"x-goog-api-key": _key("GEMINI_API_KEY")}, timeout=timeout,
        )
        if response.status_code not in (404, 429, 500, 503) or model == models[-1]:
            break
    data = _check(response)
    candidates = data.get("candidates") or []
    if not candidates:
        raise ProviderError("empty response")
    return "".join(p.get("text", "") for p in candidates[0].get("content", {}).get("parts", []))


def _first_success(task: str, attempts: List[Tuple[str, str, Callable[[], str]]]) -> Optional[Result]:
    """`attempts` is [(provider, settings key, call)] in order of preference."""
    for provider, key_name, call in attempts:
        circuit = f"{provider}:{task}"
        if not _key(key_name) or time.time() < _rested_until.get(circuit, 0):
            continue
        try:
            text = call().strip()
            if text:
                return Result(text, provider)
            logger.warning("%s returned nothing for %s", provider, task)
        except requests.RequestException as exc:
            # Only the type is logged: the message can contain request details.
            logger.warning("%s failed for %s: %s", provider, task, type(exc).__name__)
            _rested_until[circuit] = time.time() + 30
        except ProviderError as exc:
            logger.warning("%s failed for %s: %s", provider, task, exc)
            _rested_until[circuit] = time.time() + exc.rest_seconds
        except (KeyError, IndexError, TypeError, ValueError, AttributeError) as exc:
            logger.warning("%s sent an unexpected reply for %s: %s", provider, task, type(exc).__name__)
    return None


# ── Tasks ────────────────────────────────────────────────────────────────────
def generate_text(prompt: str, as_json: bool = False, timeout: float = 8.0) -> Optional[Result]:
    return _first_success("text", [
        ("groq", "GROQ_API_KEY", lambda: _groq_chat(prompt, settings.GROQ_TEXT_MODEL, as_json, timeout)),
        ("gemini", "GEMINI_API_KEY", lambda: _gemini([{"text": prompt}], as_json, timeout)),
    ])


def _photo_as_base64(path: str, max_side: int = 1024) -> str:
    """Re-encoding also strips EXIF, so a photo's GPS position is never sent to a provider."""
    from PIL import Image, ImageOps

    with Image.open(path) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
    image.thumbnail((max_side, max_side))
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=82)
    return base64.b64encode(buffer.getvalue()).decode()


def look_at_photo(path: str, prompt: str, timeout: float = 12.0) -> Optional[Result]:
    """Ask a vision model about a photo. The prompt must ask for JSON."""
    if not any(configured().values()):
        return None
    encoded = _photo_as_base64(path)
    return _first_success("vision", [
        ("gemini", "GEMINI_API_KEY", lambda: _gemini(
            [{"text": prompt}, {"inline_data": {"mime_type": "image/jpeg", "data": encoded}}], True, timeout)),
        ("groq", "GROQ_API_KEY", lambda: _groq_chat([
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{encoded}"}},
        ], settings.GROQ_VISION_MODEL, True, timeout)),
    ])


AUDIO_TYPES = {
    ".webm": "audio/webm", ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4", ".mp4": "audio/mp4", ".flac": "audio/flac",
}


# What people here speak. Anything else detected means Whisper was guessing.
SPEECH_LANGUAGES = {"kannada", "english", "hindi", "urdu", "tamil", "telugu", "malayalam", "marathi"}


def _is_speech(segment: dict) -> bool:
    """Whisper writes words even for silence, but its own scores show that it was guessing."""
    confidence = segment.get("avg_logprob", 0)
    return confidence > -1.0 and not (segment.get("no_speech_prob", 0) > 0.4 and confidence < -0.4)


def transcribe(path: str, timeout: float = 25.0) -> Optional[Result]:
    """
    Speech to text in the language spoken (Kannada, Hindi, English or a mix).
    Result("") means a provider listened and heard no speech; None means none could be reached.
    """
    ext = os.path.splitext(path)[1].lower()
    mime = AUDIO_TYPES.get(ext, "audio/webm")
    with open(path, "rb") as handle:
        audio = handle.read()

    unclear: List[bool] = []

    def groq() -> str:
        data = _check(requests.post(
            f"{GROQ_URL}/audio/transcriptions",
            headers={"Authorization": f"Bearer {_key('GROQ_API_KEY')}"},
            files={"file": (f"voice{ext if ext in AUDIO_TYPES else '.webm'}", audio, mime)},
            data={
                "model": settings.GROQ_SPEECH_MODEL, "response_format": "verbose_json", "temperature": "0",
                # No "prompt": it makes Whisper invent speech in silence, and translate Kannada wrongly.
            },
            timeout=timeout,
        ))
        text = "".join(part.get("text", "") for part in data.get("segments") or [] if _is_speech(part)).strip()
        if not text or str(data.get("language", "")).lower() not in SPEECH_LANGUAGES:
            unclear.append(True)
            raise ProviderError("no clear speech")  # lets Gemini listen as well
        return text

    def gemini() -> str:
        # Asking about speech first matters: told what to expect, the model invents a complaint from silence.
        reply = _gemini([
            {"text": "Listen to this recording. Reply with JSON only: "
                     "{\"speech\": true or false, \"language\": \"...\", \"transcript\": \"...\"}\n"
                     "speech: false if there is silence, noise or music but no clearly spoken words.\n"
                     "language: most speakers use Kannada, Hindi or English, or a mix of them.\n"
                     "transcript: exactly what is said, word for word, in the script of that language. "
                     "Empty if speech is false. Never guess or complete anything."},
            {"inline_data": {"mime_type": mime, "data": base64.b64encode(audio).decode()}},
        ], True, timeout)
        data = parse_json(reply)
        if data is None:
            raise ProviderError("unreadable transcript")
        return str(data.get("transcript") or "") if data.get("speech") else "NO_SPEECH"

    result = _first_success("speech", [("groq", "GROQ_API_KEY", groq), ("gemini", "GEMINI_API_KEY", gemini)])
    if result is None and unclear:
        return Result("", "groq")
    if result and "NO_SPEECH" in result.text:
        return Result("", result.provider)
    return result


def parse_json(text: str) -> Optional[dict]:
    match = re.search(r"\{.*\}", text or "", re.DOTALL)
    if not match:
        return None
    try:
        value = json.loads(match.group(0))
        return value if isinstance(value, dict) else None
    except ValueError:
        return None
