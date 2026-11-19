"""
Multimodal Vision Verification Service using Hugging Face Inference Provider
Model: Qwen2.5-VL-3B-Instruct (or configurable vision model via .env)
Provides structured validation of civic complaint images against descriptions.
Outputs:
  - verdict: MATCH | MISMATCH | UNCERTAIN
  - detected_issue: str
  - confidence: float
  - explanation: str
"""

import os
import re
import json
import base64
import logging
from io import BytesIO
from typing import Dict, Any, Optional, Tuple
from PIL import Image

import requests
from backend.app.core.config import settings

logger = logging.getLogger("civic.qwen_vision")

DEFAULT_MODEL = "Qwen/Qwen2.5-VL-3B-Instruct"

# Standard civic categories recognized by Karnataka Municipal Authorities
CIVIC_DOMAINS = [
    "Potholes & Damaged Roads",
    "Garbage & Solid Waste",
    "Water Supply & Drainage Leakage",
    "Streetlights & Dark Spots",
    "Electricity & Power Supply",
    "Trees, Parks & Fallen Branches",
    "Sewage & Open Drains",
]


def get_hf_token() -> Optional[str]:
    """Retrieves Hugging Face API Token from settings or environment."""
    return (
        getattr(settings, "HUGGINGFACE_API_KEY", None) or
        getattr(settings, "HF_TOKEN", None) or
        os.environ.get("HUGGINGFACE_API_KEY") or
        os.environ.get("HF_TOKEN")
    )


def encode_image_to_base64(image_path: str, max_dimension: int = 1024) -> Tuple[Optional[str], Optional[str]]:
    """
    Reads image from disk, validates it, downsizes if larger than max_dimension,
    and returns (base64_data_uri, error_string).
    """
    if not image_path or not os.path.exists(image_path):
        return None, "Image file not found on disk."

    try:
        with Image.open(image_path) as img:
            img = img.convert("RGB")
            w, h = img.size
            if max(w, h) > max_dimension:
                scale = max_dimension / max(w, h)
                new_w, new_h = int(w * scale), int(h * scale)
                img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

            buffer = BytesIO()
            img.save(buffer, format="JPEG", quality=85)
            b64_str = base64.b64encode(buffer.getvalue()).decode("utf-8")
            return f"data:image/jpeg;base64,{b64_str}", None
    except Exception as e:
        logger.error(f"Failed to encode image to base64: {e}")
        return None, f"Invalid or unreadable image file: {str(e)}"


def build_verification_prompt(category_name: str, complaint_text: str) -> str:
    """Builds a strict prompt instructing Qwen2.5-VL to produce structured verification JSON."""
    return (
        "You are an expert AI civic infrastructure issue validator for municipal grievance management.\n"
        f"Complaint Category: '{category_name}'\n"
        f"Citizen Description: '{complaint_text}'\n\n"
        "Your task is to determine whether the uploaded evidence photo VISIBLY SUPPORTS the reported civic issue.\n"
        "Analyze the visual features in the image for municipal defects:\n"
        "- Potholes, road craters, cracked asphalt, damaged pavement, cave-ins\n"
        "- Overflowing garbage, uncollected trash heaps, roadside litter, blackspot waste\n"
        "- Water pipeline burst, municipal water leakage, sewage overflow, blocked drains\n"
        "- Streetlights not working, broken lamps, dark spots, damaged electrical poles, wire sparks\n"
        "- Fallen trees, broken branches collapsing on streets\n\n"
        "CRITICAL DECISION CRITERIA:\n"
        "1. Return 'MATCH' if the photo depicts the type of civic defect reported in the complaint.\n"
        "2. Return 'MISMATCH' if the photo depicts an unrelated scene (e.g. garbage image for a pothole complaint, "
        "indoor rooms/living room/monitors, pets, selfies, memes, food, static noise, unrelated vehicles).\n"
        "3. Return 'UNCERTAIN' if the photo is too blurry, extremely dark, ambiguous, distant, or unclear to confirm or refute the issue.\n\n"
        "Respond STRICTLY with a valid JSON object formatted as follows (no markdown outside the JSON):\n"
        "{\n"
        '  "verdict": "MATCH" | "MISMATCH" | "UNCERTAIN",\n'
        '  "detected_issue": "<short description of issue visible in photo>",\n'
        '  "confidence": <float from 0.0 to 1.0>,\n'
        '  "explanation": "<1-2 concise sentences explaining your decision>"\n'
        "}"
    )


def parse_model_response(raw_text: str, default_category: str) -> Dict[str, Any]:
    """
    Robustly parses Qwen2.5-VL response into structured dictionary.
    Handles raw JSON, markdown ```json codeblocks, and text fallbacks.
    """
    clean_text = raw_text.strip()
    
    # Try direct or regex-extracted JSON
    json_candidate = None
    json_match = re.search(r'```(?:json)?\s*(\{.*?\})\s*```', clean_text, re.DOTALL)
    if json_match:
        json_candidate = json_match.group(1)
    else:
        # Search for first { to last }
        start = clean_text.find('{')
        end = clean_text.rfind('}')
        if start != -1 and end != -1 and end > start:
            json_candidate = clean_text[start:end+1]

    if json_candidate:
        try:
            data = json.loads(json_candidate)
            verdict = str(data.get("verdict", "")).strip().upper()
            if verdict in ["MATCH", "MISMATCH", "UNCERTAIN"]:
                conf = float(data.get("confidence", 0.85))
                conf = max(0.0, min(1.0, conf))
                issue = str(data.get("detected_issue", default_category)).strip()
                explanation = str(data.get("explanation", "")).strip()
                return {
                    "verdict": verdict,
                    "confidence": conf,
                    "detected_issue": issue or default_category,
                    "explanation": explanation or f"Qwen2.5-VL returned verdict: {verdict}",
                    "raw_output": clean_text
                }
        except Exception:
            pass

    # Fallback heuristic parser if JSON parsing failed
    upper = clean_text.upper()
    verdict = "UNCERTAIN"
    if "MISMATCH" in upper and "PARTIAL_MATCH" not in upper:
        verdict = "MISMATCH"
    elif "MATCH" in upper and "MISMATCH" not in upper:
        verdict = "MATCH"

    return {
        "verdict": verdict,
        "confidence": 0.70 if verdict != "UNCERTAIN" else 0.50,
        "detected_issue": default_category,
        "explanation": clean_text[:200] if clean_text else f"Parsed {verdict} from model text output.",
        "raw_output": clean_text
    }


def verify_with_qwen_vl(
    image_path: str,
    category_name: str,
    complaint_description: str,
    timeout_seconds: float = 12.0
) -> Dict[str, Any]:
    """
    Core function: Invokes Qwen2.5-VL-3B-Instruct via Hugging Face Inference API / Provider.
    Returns:
      {
        "verdict": "MATCH" | "MISMATCH" | "UNCERTAIN",
        "confidence": float,
        "detected_issue": str,
        "explanation": str,
        "model": str,
        "provider": "huggingface_qwen",
        "is_available": bool,
        "error": Optional[str]
      }
    """
    token = get_hf_token()
    model = getattr(settings, "HUGGINGFACE_VISION_MODEL", DEFAULT_MODEL) or DEFAULT_MODEL

    # Base response skeleton
    result: Dict[str, Any] = {
        "verdict": "UNCERTAIN",
        "confidence": 0.50,
        "detected_issue": category_name or "General Civic",
        "explanation": "Hugging Face vision model not evaluated.",
        "model": model,
        "provider": "huggingface_qwen",
        "is_available": False,
        "error": None
    }

    if not token or "your_" in token or len(token) < 10:
        result["error"] = "HUGGINGFACE_API_KEY is not configured in .env"
        result["explanation"] = "Hugging Face API key not configured. Falling back to local/Gemini vision."
        return result

    # 1. Encode image to data URI
    data_uri, img_err = encode_image_to_base64(image_path)
    if img_err or not data_uri:
        result["verdict"] = "UNCERTAIN"
        result["error"] = img_err
        result["explanation"] = f"Unable to verify photo: {img_err}"
        return result

    # 2. Build prompt
    prompt = build_verification_prompt(category_name, complaint_description)

    # 3. Call Hugging Face Inference Provider
    # Supports HF Inference Providers router, serverless endpoints, and custom model endpoints
    endpoints = [
        f"https://router.huggingface.co/hf-inference/models/{model}/v1/chat/completions",
        "https://router.huggingface.co/v1/chat/completions",
        f"https://api-inference.huggingface.co/models/{model}/v1/chat/completions",
    ]

    payload = {
        "model": model,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": {"url": data_uri}
                    }
                ]
            }
        ],
        "max_tokens": 300,
        "temperature": 0.1,
    }

    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json"
    }

    last_error = None
    for endpoint in endpoints:
        try:
            resp = requests.post(
                endpoint,
                headers=headers,
                json=payload,
                timeout=timeout_seconds
            )
            
            if resp.status_code == 200:
                resp_data = resp.json()
                content = resp_data.get("choices", [{}])[0].get("message", {}).get("content", "")
                parsed = parse_model_response(content, category_name)
                result.update(parsed)
                result["is_available"] = True
                result["error"] = None
                return result
            elif resp.status_code == 402:
                # HF Inference Provider requires prepaid credits
                last_error = "Hugging Face Inference Provider requires credits (HTTP 402)."
                logger.warning("HF Inference Provider HTTP 402 on %s: %s", endpoint, resp.text[:150])
                continue
            elif resp.status_code == 503:
                # Model is currently loading on HF
                last_error = f"Model {model} is currently loading on Hugging Face (HTTP 503)."
                continue
            elif resp.status_code == 429:
                last_error = "Hugging Face Inference rate limit reached (HTTP 429)."
                break
            elif resp.status_code == 400:
                body_txt = resp.text[:180]
                last_error = f"HF returned HTTP 400 ({body_txt})"
                continue
            else:
                last_error = f"HF Inference returned HTTP {resp.status_code}: {resp.text[:150]}"
        except requests.Timeout:
            last_error = f"Hugging Face Inference request timed out after {timeout_seconds}s."
            break
        except Exception as e:
            last_error = f"Hugging Face request failed: {str(e)}"

    # If all endpoints failed
    result["error"] = last_error
    result["is_available"] = False
    result["explanation"] = f"Hugging Face vision check unavailable ({last_error})."
    logger.warning("Qwen2.5-VL verification failed: %s", last_error)
    return result

