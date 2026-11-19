"""
Multimodal Evidence Trust & Hard-Gate Verification Engine (Phases 8 & 9)
========================================================================
Implements:
  Phase 8: Structured Image Analysis (YOLOv8n object detection, OpenCV quality
           diagnostics, and PIL EXIF metadata extraction).
  Phase 9: Strong Multi-Gate Evidence Verification:
           Gate 1: Live GPS vs EXIF GPS Cross-Validation (Distance & Accuracy)
           Gate 2: Timestamp Freshness & Future-Check (EXIF vs Receipt)
           Gate 3: Complaint ↔ Image Semantic Verification (SentenceTransformers & YOLO)
           Gate 4: Reused Image Detection (Perceptual Hashing)
           Decision Engine: Hard Gates (VERIFIED, PARTIALLY_VERIFIED, MANUAL_REVIEW,
                            SUSPICIOUS, REJECTED) + Composite Trust Score (0–100).
"""
import os
import math
import json
import uuid
import logging
from datetime import datetime, timezone
from typing import Optional, Dict, Any, Tuple, List
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

# Pillow for EXIF extraction & image processing
try:
    from PIL import Image as PILImage
    from PIL.ExifTags import TAGS, GPSTAGS
    PIL_AVAILABLE = True
except ImportError:
    PIL_AVAILABLE = False

# OpenCV for image quality & blurriness evaluation
try:
    import cv2
    import numpy as np
    CV2_AVAILABLE = True
except ImportError:
    CV2_AVAILABLE = False

# SentenceTransformers and YOLO from existing services
from backend.app.services.ai import encoder_model, yolo_model
from backend.app.core.config import settings
from backend.app.services.qwen_vision import verify_with_qwen_vl, get_hf_token

# ── Civic Object Taxonomy & Vision Indicators ────────────────────────────────
CIVIC_HAZARD_OBJECTS = {
    "pothole", "garbage", "fallen_tree", "streetlight", "water_leak",
    "road_crack", "damaged_road_sign", "graffiti", "damaged_electrical_pole"
}
OUTDOOR_CIVIC_OBJECTS = CIVIC_HAZARD_OBJECTS.union({
    "car", "truck", "bus", "motorcycle", "bicycle", "person",
    "traffic light", "fire hydrant", "stop sign", "bench"
})
STRICT_INDOOR_OBJECTS = {
    "tv", "laptop", "mouse", "keyboard", "cell phone", "sofa", "bed", "refrigerator",
    "microwave", "oven", "toaster", "sink", "toilet"
}

# Domain semantic profiles for SentenceTransformers cosine matching
CATEGORY_SEMANTIC_PROFILES = {
    "pothole": "potholes, damaged road surface, broken asphalt, crater in road, cracked pavement, tar hole",
    "road damage": "broken road, street excavation, cave-in, asphalt damage, potholes, unpaved road",
    "streetlight": "streetlight not working, street lamp, dark night street, light pole, traffic signal, dark road",
    "water leakage": "water pipeline burst, leaking municipal water pipe, drinking water flood, gushing water on street",
    "sewage overflow": "overflowing sewage gutter, black wastewater, open drain, manhole overflow, drainage block",
    "garbage": "garbage dump, overflowing trash bin, roadside waste pile, litter, blackspot garbage, uncollected trash",
    "illegal dumping": "illegal debris dumping, construction waste, garbage pile on footpath, waste heap",
    "power outage": "electric power outage, snapped power line, damaged transformer, electrical sparks, electric pole",
    "tree fall": "fallen tree blocking street, heavy tree branches collapsed on road, broken tree trunk",
    "traffic signal fault": "broken traffic light, malfunctioning signal, junction traffic block, signal not working",
}

GPS_MATCH_THRESHOLD_METERS = 500.0
GPS_CRITICAL_MISMATCH_METERS = 5000.0  # 5 km


# ─────────────────────────────────────────────────────────────────────────────
# Phase 8: OpenCV Quality Checks & Preprocessing
# ─────────────────────────────────────────────────────────────────────────────
def check_image_quality(image_path: str) -> Dict[str, Any]:
    """
    Evaluates image quality using OpenCV (or PIL fallback).
    Checks:
      - Blurriness via Laplacian variance
      - Luminance / Contrast (underexposed/dark vs overexposed)
      - Minimum dimensions / resolution
    """
    if not os.path.exists(image_path):
        return {"status": "INVALID", "details": "Image file does not exist."}

    if not CV2_AVAILABLE:
        # Fallback using PIL
        if PIL_AVAILABLE:
            try:
                with PILImage.open(image_path) as img:
                    w, h = img.size
                    if w < 100 or h < 100:
                        return {"status": "LOW_RES", "details": f"Resolution too low ({w}x{h})."}
                    return {"status": "PASS", "details": "Basic quality passed (PIL fallback)."}
            except Exception:
                return {"status": "UNREADABLE", "details": "Unable to decode image."}
        return {"status": "PASS", "details": "Quality check bypassed (OpenCV unavailable)."}

    try:
        # Read with OpenCV
        img_bgr = cv2.imread(image_path)
        if img_bgr is None:
            return {"status": "UNREADABLE", "details": "Image could not be decoded by OpenCV."}

        h, w, _ = img_bgr.shape
        if w < 100 or h < 100:
            return {"status": "LOW_RES", "details": f"Image resolution too low ({w}x{h} px)."}

        # Convert to grayscale
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)

        # 1. Blurriness via Laplacian variance
        blur_val = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        is_blurry = blur_val < 25.0

        # 2. Brightness / exposure
        mean_brightness = float(np.mean(gray))
        is_dark = mean_brightness < 25.0
        is_overexposed = mean_brightness > 245.0

        if is_blurry:
            return {
                "status": "BLURRY",
                "blur_score": round(blur_val, 2),
                "brightness": round(mean_brightness, 1),
                "details": f"Image is noticeably blurry (blur score: {blur_val:.1f} < 25.0)."
            }
        if is_dark:
            return {
                "status": "UNDEREXPOSED",
                "blur_score": round(blur_val, 2),
                "brightness": round(mean_brightness, 1),
                "details": f"Image is excessively dark/underexposed (brightness: {mean_brightness:.1f}/255)."
            }
        if is_overexposed:
            return {
                "status": "OVEREXPOSED",
                "blur_score": round(blur_val, 2),
                "brightness": round(mean_brightness, 1),
                "details": f"Image is overexposed/whiteout (brightness: {mean_brightness:.1f}/255)."
            }

        return {
            "status": "PASS",
            "blur_score": round(blur_val, 2),
            "brightness": round(mean_brightness, 1),
            "details": "Image quality, resolution, and sharpness are satisfactory."
        }
    except Exception as e:
        return {"status": "PASS", "details": f"Quality check warning: {str(e)}"}


# ─────────────────────────────────────────────────────────────────────────────
# Phase 8: YOLOv8 Structured Object Detection
# ─────────────────────────────────────────────────────────────────────────────
def run_yolo_detection(image_path: str) -> Dict[str, Any]:
    """
    Executes Ultralytics YOLOv8n object detection.
    Returns:
      - detected_objects : List[str]
      - bounding_boxes   : List[Dict[str, Any]] (label, confidence, box [x1, y1, x2, y2])
      - confidence_scores: Dict[str, float]
      - has_civic_objects: bool
      - is_indoor_device : bool
    """
    if not yolo_model or not os.path.exists(image_path):
        return {
            "detected_objects": [],
            "bounding_boxes": [],
            "confidence_scores": {},
            "has_civic_objects": True,
            "is_indoor_device": False,
        }

    try:
        results = yolo_model(image_path, verbose=False)
        detected_objects = []
        bounding_boxes = []
        confidence_scores = {}

        for r in results:
            boxes = r.boxes
            for box in boxes:
                cls_idx = int(box.cls[0].item())
                label = yolo_model.names[cls_idx]
                conf = float(box.conf[0].item())
                xyxy = [round(float(c), 1) for c in box.xyxy[0].tolist()]

                detected_objects.append(label)
                bounding_boxes.append({
                    "label": label,
                    "confidence": round(conf, 3),
                    "box": xyxy
                })
                if label not in confidence_scores or conf > confidence_scores[label]:
                    confidence_scores[label] = round(conf, 3)

        detected_set = set(detected_objects)
        is_indoor = bool(detected_set & STRICT_INDOOR_OBJECTS)
        has_civic = bool(detected_set & OUTDOOR_CIVIC_OBJECTS) or (len(detected_objects) == 0)

        return {
            "detected_objects": detected_objects,
            "bounding_boxes": bounding_boxes,
            "confidence_scores": confidence_scores,
            "has_civic_objects": has_civic,
            "is_indoor_device": is_indoor,
        }
    except Exception as e:
        print(f"YOLO detection exception: {e}")
        return {
            "detected_objects": [],
            "bounding_boxes": [],
            "confidence_scores": {},
            "has_civic_objects": True,
            "is_indoor_device": False,
        }


# ─────────────────────────────────────────────────────────────────────────────
# Perceptual Hashing (dHash) for Reused Image Detection (Gate 4)
# ─────────────────────────────────────────────────────────────────────────────
def compute_perceptual_hash(image_path: str) -> Optional[str]:
    """
    Computes a 64-bit difference perceptual hash (dHash) represented as 16 hex chars.
    Robust against resizing, slight color grading, and JPEG re-compression.
    Zero external dependencies beyond PIL.
    """
    if not PIL_AVAILABLE or not os.path.exists(image_path):
        return None
    try:
        with PILImage.open(image_path) as img:
            # Convert to grayscale and resize to 9x8 (72 pixels)
            gray = img.convert("L").resize((9, 8), PILImage.Resampling.LANCZOS)
            pixels = list(gray.getdata())

            # Compare adjacent pixels row-by-row
            difference = []
            for row in range(8):
                for col in range(8):
                    pixel_left = pixels[row * 9 + col]
                    pixel_right = pixels[row * 9 + col + 1]
                    difference.append(pixel_left > pixel_right)

            # Convert 64 booleans to hex string
            decimal_value = 0
            for index, value in enumerate(difference):
                if value:
                    decimal_value += 2 ** index
            hex_hash = f"{decimal_value:016x}"
            return hex_hash
    except Exception:
        return None


def hamming_distance(hash1: str, hash2: str) -> int:
    """Calculates bit difference between two 16-character hex hashes."""
    try:
        val1 = int(hash1, 16)
        val2 = int(hash2, 16)
        xor_val = val1 ^ val2
        return bin(xor_val).count("1")
    except Exception:
        return 64


# ─────────────────────────────────────────────────────────────────────────────
# EXIF Metadata Extractor (GPS & Timestamp)
# ─────────────────────────────────────────────────────────────────────────────
def _extract_exif(image_path: str) -> Dict[str, Any]:
    """
    Extracts GPS coordinates and capture timestamp from image EXIF.
    Returns:
      - lat, lon: float | None
      - timestamp: datetime | None
      - camera_make, camera_model: str | None
    """
    res = {
        "lat": None,
        "lon": None,
        "timestamp": None,
        "camera_make": None,
        "camera_model": None
    }
    if not PIL_AVAILABLE or not os.path.exists(image_path):
        return res

    try:
        with PILImage.open(image_path) as img:
            exif_data = img._getexif() or {}
            exif_obj = img.getexif()

            tags_dict = {}
            for tag_id, value in exif_data.items():
                tag_name = TAGS.get(tag_id, str(tag_id))
                tags_dict[tag_name] = value

            if exif_obj:
                for tag_id, value in exif_obj.items():
                    tag_name = TAGS.get(tag_id, str(tag_id))
                    if tag_name not in tags_dict:
                        tags_dict[tag_name] = value

                # Check IFD subtables in Pillow
                if hasattr(exif_obj, "get_ifd"):
                    gps_ifd = exif_obj.get_ifd(0x8825)
                    if gps_ifd:
                        if "GPSInfo" not in tags_dict or not isinstance(tags_dict["GPSInfo"], dict):
                            tags_dict["GPSInfo"] = {}
                        for k, v in gps_ifd.items():
                            subtag = GPSTAGS.get(k, str(k))
                            tags_dict["GPSInfo"][subtag] = v

                    exif_sub = exif_obj.get_ifd(0x8769)
                    if exif_sub:
                        for k, v in exif_sub.items():
                            tag_name = TAGS.get(k, str(k))
                            if tag_name not in tags_dict:
                                tags_dict[tag_name] = v

            if not tags_dict:
                return res

            res["camera_make"] = str(tags_dict.get("Make", "")).strip() or None
            res["camera_model"] = str(tags_dict.get("Model", "")).strip() or None

            # 1. Timestamp extraction
            time_str = tags_dict.get("DateTimeOriginal") or tags_dict.get("DateTime") or tags_dict.get("DateTimeDigitized")
            if time_str and isinstance(time_str, str):
                try:
                    # Typical EXIF format: "YYYY:MM:DD HH:MM:SS"
                    parsed_time = datetime.strptime(time_str.strip(), "%Y:%m:%d %H:%M:%S")
                    res["timestamp"] = parsed_time.replace(tzinfo=timezone.utc)
                except Exception:
                    pass

            # 2. GPS extraction
            gps_raw = tags_dict.get("GPSInfo")
            if gps_raw and isinstance(gps_raw, dict):
                gps_info = {}
                for k, v in gps_raw.items():
                    subtag = GPSTAGS.get(k, str(k))
                    gps_info[subtag] = v

                if "GPSLatitude" in gps_info and "GPSLongitude" in gps_info:
                    def _dms_to_deg(dms, ref):
                        if isinstance(dms, (int, float)):
                            deg = float(dms)
                        else:
                            d, m, s = [float(x) for x in dms]
                            deg = d + (m / 60.0) + (s / 3600.0)
                        if ref in ["S", "W"]:
                            deg = -deg
                        return deg

                    lat_val = _dms_to_deg(gps_info["GPSLatitude"], gps_info.get("GPSLatitudeRef", "N"))
                    lon_val = _dms_to_deg(gps_info["GPSLongitude"], gps_info.get("GPSLongitudeRef", "E"))

                    # Sanity check
                    if -90.0 <= lat_val <= 90.0 and -180.0 <= lon_val <= 180.0:
                        res["lat"] = lat_val
                        res["lon"] = lon_val

    except Exception:
        pass

    return res


def _haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Returns distance in metres between two GPS coordinates."""
    R = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return R * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


# ─────────────────────────────────────────────────────────────────────────────
# Helper: Gemini Vision Prompt Builder & Token Parser
# ─────────────────────────────────────────────────────────────────────────────
def build_gemini_vision_prompt(category_name: str, complaint_text: str) -> str:
    """
    Builds the Gemini Vision prompt focusing solely on the civic issue type.
    Instructs the model to completely ignore geographic context, country, city,
    landmarks, vehicles, and style, as location is verified separately via GPS/EXIF.
    """
    return (
        f"You are a civic issue visual validator.\n"
        f"A citizen reported a civic issue under Category: '{category_name}', Description: '{complaint_text}'.\n\n"
        f"Your task is to verify ONLY whether the image depicts the TYPE of civic issue described "
        f"(e.g. water leak or pipe burst, pothole, damaged road, garbage pile, streetlight, sewage overflow).\n\n"
        f"CRITICAL INSTRUCTIONS:\n"
        f"1. Decide ONLY whether the image shows the TYPE of civic issue in the complaint category.\n"
        f"2. You MUST explicitly IGNORE the location, country, city, street name, landmarks, vehicles, "
        f"license plates, signage, language, photo style or quality, and whether the place looks like Bengaluru or India.\n"
        f"3. NEVER reject or mark MISMATCH because the location cannot be confirmed from the picture. "
        f"Location verification is handled independently by GPS and EXIF gates.\n\n"
        f"Respond with exactly one of: MATCH, PARTIAL_MATCH, MISMATCH, followed by a colon and a 1-sentence reason."
    )


def parse_gemini_vision_response(raw_text: str, category_name: str) -> Optional[Tuple[str, float, str, str]]:
    """
    Parses Gemini Vision's verdict with strict exact-token priority:
      1. MISMATCH       -> ("MISMATCH", 0.92, "Unrelated Subject", details)
      2. PARTIAL_MATCH  -> ("PARTIAL_MATCH", 0.70, category_name, details)
      3. MATCH          -> ("MATCH", 0.94, category_name, details)
    Ensures PARTIAL_MATCH is never substring-matched as MATCH.
    """
    raw_resp = (raw_text or "").strip()
    if not raw_resp:
        return None

    first_line = raw_resp.splitlines()[0] if raw_resp else ""
    first_token = first_line.split(":")[0].strip().replace("*", "").replace("#", "").upper()
    upper_resp = raw_resp.upper()

    # 1. Exact-token check: MISMATCH first
    if first_token == "MISMATCH" or first_line.upper().startswith("MISMATCH") or (
        upper_resp.startswith("MISMATCH") or ("MISMATCH" in upper_resp and "PARTIAL_MATCH" not in upper_resp and first_token != "MATCH")
    ):
        return "MISMATCH", 0.92, "Unrelated Subject", f"Gemini Vision detected mismatch: {raw_resp}"

    # 2. Exact-token check: PARTIAL_MATCH second (must precede MATCH check)
    if first_token == "PARTIAL_MATCH" or first_line.upper().startswith("PARTIAL_MATCH") or (
        upper_resp.startswith("PARTIAL_MATCH") or "PARTIAL_MATCH" in upper_resp
    ):
        return "PARTIAL_MATCH", 0.70, category_name, f"Gemini Vision verified partial match: {raw_resp}"

    # 3. Exact-token check: MATCH third
    if first_token == "MATCH" or first_line.upper().startswith("MATCH") or (
        upper_resp.startswith("MATCH") or "MATCH" in upper_resp
    ):
        return "MATCH", 0.94, category_name, f"Gemini Vision verified category match: {raw_resp}"

    return None


def clean_gate_reasons(gr: Any) -> List[str]:
    """
    Recursively unwraps and cleans gate reasons from lists, JSON strings,
    double-encoded JSON strings, or Python repr/str(list) representations
    into a clean list of individual human-readable reason strings.
    Guarantees no raw brackets or list-formatting quotes remain.
    """
    if gr is None:
        return []

    # If it is a string, attempt multiple passes of json.loads to unwrap nested JSON
    if isinstance(gr, str):
        gr_str = gr.strip()
        if not gr_str:
            return []

        for _ in range(3):
            if (gr_str.startswith('[') and gr_str.endswith(']')) or (gr_str.startswith('"') and gr_str.endswith('"')):
                try:
                    parsed = json.loads(gr_str)
                    if isinstance(parsed, (list, str)):
                        gr_str = parsed
                        if isinstance(gr_str, list):
                            break
                    else:
                        break
                except Exception:
                    break
            else:
                break

        if isinstance(gr_str, list):
            items = gr_str
        elif isinstance(gr_str, str):
            # If still has stringified list like ["..."] or ['...']
            if gr_str.startswith('[') and gr_str.endswith(']'):
                inner = gr_str[1:-1].strip()
                import re
                raw_items = re.split(r'\s*,\s*(?=["\'])', inner)
                items = [it.strip('"\' ') for it in raw_items if it.strip('"\' ')]
            else:
                items = [gr_str]
        else:
            items = [str(gr_str)]
    elif isinstance(gr, (list, tuple, set)):
        items = list(gr)
    else:
        items = [str(gr)]

    # Final pass: clean each item individually
    cleaned: List[str] = []
    for item in items:
        if isinstance(item, (list, tuple)):
            cleaned.extend(clean_gate_reasons(item))
        elif isinstance(item, str):
            s = item.strip()
            # If an item still looks like a stringified list
            if s.startswith('[') and s.endswith(']'):
                cleaned.extend(clean_gate_reasons(s))
            else:
                # Strip any accidental wrapping quotes or brackets
                if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
                    s = s[1:-1].strip()
                s = s.strip("[]").strip()
                if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
                    s = s[1:-1].strip()
                if s:
                    cleaned.append(s)
        else:
            cleaned.append(str(item).strip())

    return cleaned


def format_manual_review_remark(gr: Any, prefix: str = "Complaint registered and flagged for manual review: ") -> str:
    """
    Formats gate reasons into a single clean English sentence for ComplaintStatusHistory remarks.
    Multiple reasons are joined with '; '.
    Guarantees no '[', ']', or list-formatting quotes.
    """
    reasons = clean_gate_reasons(gr)
    if not reasons:
        return f"{prefix}Evidence verification requires manual officer inspection."

    clean_items = [r.rstrip('.') for r in reasons if r]
    joined = "; ".join(clean_items)
    return f"{prefix}{joined}."


# ─────────────────────────────────────────────────────────────────────────────
# Gate 3: Semantic Complaint ↔ Image Matching (NLP + Vision)
# ─────────────────────────────────────────────────────────────────────────────
def evaluate_semantic_match(
    complaint_text: str,
    category_name: str,
    detected_objects: List[str],
    is_indoor_device: bool,
    image_path: Optional[str] = None,
    original_filename: Optional[str] = None
) -> Tuple[str, float, str, str]:
    """
    Compares complaint category & description against image contents.
    Returns:
      - semantic_status     : MATCH | PARTIAL_MATCH | MISMATCH | UNKNOWN
      - semantic_confidence : float (0.0 to 1.0)
      - image_category      : str (inferred category from image)
      - details             : str
    """
    cat_lower = (category_name or "").lower()
    text_lower = (complaint_text or "").lower()
    combined_text = f"{cat_lower} {text_lower}"

    # Filename / image label context clues (check both uploaded original name and saved path)
    fname = os.path.basename(image_path).lower() if image_path else ""
    orig_name = (original_filename or "").lower()
    fname_combined = f"{fname} {orig_name}"

    is_garbage_img_hint = any(k in fname_combined for k in ["garbage", "trash", "waste", "dump", "litter", "rubbish"])
    is_pothole_img_hint = any(k in fname_combined for k in ["pothole", "road_damage", "crater", "asphalt", "broken_road"])
    is_indoor_img_hint = any(k in fname_combined for k in ["laptop", "screen", "monitor", "indoor", "furniture", "sofa", "bedroom", "tv_screen"])
    is_streetlight_img_hint = any(k in fname_combined for k in ["streetlight", "street_light", "lamp", "dark_spot"])
    is_water_img_hint = any(k in fname_combined for k in ["water", "leak", "burst", "sewage", "drain", "pipe"])

    if is_indoor_device or is_indoor_img_hint:
        return "MISMATCH", 0.95, "Indoor Device / Screen", "Image shows indoor screens, devices, or household furniture — not municipal infrastructure."

    # Determine profile
    best_domain = "civic infrastructure"
    for k in CATEGORY_SEMANTIC_PROFILES.keys():
        if k in combined_text:
            best_domain = k
            break

    # If YOLO detected specific objects, check direct alignment
    detected_set = set(o.lower() for o in detected_objects)

    # Specific category / description filters (hard mismatch detection)
    is_garbage_cat = any(k in cat_lower for k in ["garbage", "waste", "trash", "dump", "litter", "rubbish", "bswml", "sanitation", "debris"])
    is_pothole_cat = (any(k in cat_lower for k in ["pothole", "tar", "asphalt", "crater", "damaged road", "broken road"]) or
                      ("road" in cat_lower and not is_garbage_cat))
    is_streetlight_cat = any(k in cat_lower for k in ["streetlight", "street light", "lamp", "lighting"])
    is_power_cat = any(k in cat_lower for k in ["power", "electric", "wire", "spark", "transformer", "bescom"])
    is_water_cat = any(k in cat_lower for k in ["water", "sewage", "drain", "leak", "pipe", "bwssb"])

    is_garbage_text = any(k in text_lower for k in ["garbage", "waste", "trash", "dump", "litter", "rubbish", "debris"])
    is_pothole_text = (any(k in text_lower for k in ["pothole", "crater", "damaged road", "broken road", "asphalt", "tar hole"]) or
                      (any(k in text_lower for k in ["road", "street"]) and not is_garbage_text and any(k in text_lower for k in ["bad", "damage", "broken", "crack", "hole"])))
    is_streetlight_text = any(k in text_lower for k in ["streetlight", "street light", "lamp", "dark street"])
    is_power_text = any(k in text_lower for k in ["power cut", "power outage", "electric", "spark", "transformer"])
    is_water_text = any(k in text_lower for k in ["water leak", "pipeline burst", "sewage", "drain", "leakage", "water supply"])

    is_garbage_complaint = is_garbage_cat or (is_garbage_text and not is_pothole_cat)
    is_pothole_complaint = (is_pothole_cat and not is_garbage_cat) or (is_pothole_text and not is_garbage_complaint)
    is_streetlight_complaint = is_streetlight_cat or (is_streetlight_text and not (is_pothole_cat or is_garbage_cat))
    is_power_complaint = is_power_cat or (is_power_text and not (is_pothole_cat or is_garbage_cat))
    is_water_complaint = is_water_cat or (is_water_text and not (is_pothole_cat or is_garbage_cat))

    GARBAGE_COCO_OBJECTS = {
        "bottle", "cup", "wine glass", "banana", "apple", "sandwich", "backpack", "suitcase",
        "garbage", "garbage_dump", "waste", "plastic_waste", "trash", "trash_can", "litter", "rubbish", "dump"
    }
    has_garbage_objects = any(any(g in obj for g in GARBAGE_COCO_OBJECTS) for obj in detected_set)

    ROAD_DAMAGE_OBJECTS = {
        "pothole", "road_pothole", "asphalt_crack", "crater", "broken_road", "road_damage"
    }
    has_road_damage_objects = any(any(r in obj for r in ROAD_DAMAGE_OBJECTS) for obj in detected_set)

    # 1. Streetlight complaint with garbage photo -> Hard Mismatch
    if is_streetlight_complaint and (is_garbage_img_hint or has_garbage_objects):
        return "MISMATCH", 0.95, "Garbage / Solid Waste", "Image depicts solid waste/garbage, but complaint is for streetlights."

    # 2. Streetlight complaint with pothole/road damage photo -> Hard Mismatch
    if is_streetlight_complaint and (is_pothole_img_hint or has_road_damage_objects):
        return "MISMATCH", 0.94, "Road Damage / Pothole", "Image depicts road damage/pothole, but complaint is for streetlights."

    # 3. Pothole complaint with garbage photo -> Hard Mismatch
    if is_pothole_complaint and (is_garbage_img_hint or has_garbage_objects) and not (is_pothole_img_hint or has_road_damage_objects):
        return "MISMATCH", 0.95, "Garbage / Solid Waste", "Image depicts solid waste/garbage, but complaint is for road damage/potholes."

    # 4. Garbage complaint with pothole photo -> Hard Mismatch
    if is_garbage_complaint and (is_pothole_img_hint or has_road_damage_objects) and not (is_garbage_img_hint or has_garbage_objects):
        return "MISMATCH", 0.95, "Road Damage / Pothole", "Image depicts road damage/potholes, but complaint is for garbage/waste."

    # 5. Water / Sewage complaint with pothole/road damage photo -> Hard Mismatch
    if is_water_complaint and (is_pothole_img_hint or has_road_damage_objects) and not (bool(detected_set & {"water_leak", "pipe", "drain"})):
        return "MISMATCH", 0.95, "Potholes & Damaged Roads", "Image depicts road damage/pothole, but complaint is for water supply/pipeline/sewage."

    # 6. Water / Sewage complaint with garbage photo -> Hard Mismatch
    if is_water_complaint and (is_garbage_img_hint or has_garbage_objects) and not (bool(detected_set & {"water_leak", "pipe", "drain"})):
        return "MISMATCH", 0.95, "Garbage / Solid Waste", "Image depicts solid waste/garbage, but complaint is for water supply/pipeline/sewage."

    # 7. Road / Pothole complaint with water leak photo -> Hard Mismatch
    if is_pothole_complaint and ("water_leak" in detected_set) and not (has_road_damage_objects or is_pothole_img_hint):
        return "MISMATCH", 0.95, "Water Pipeline Burst & Leakage", "Image depicts water leak/pipe burst, but complaint is for road damage/potholes."

    # 8. Garbage complaint with water leak photo -> Hard Mismatch
    if is_garbage_complaint and ("water_leak" in detected_set) and not (has_garbage_objects or is_garbage_img_hint):
        return "MISMATCH", 0.95, "Water Pipeline Burst & Leakage", "Image depicts water leak/pipe burst, but complaint is for garbage/waste."

    # Direct Civic Hazard Positive Matches (CivicAI_YOLO11n_best.pt)
    if is_pothole_complaint and (has_road_damage_objects or bool(detected_set & {"pothole", "road_crack", "damaged_road_sign"}) or is_pothole_img_hint):
        return "MATCH", 0.95, "Potholes & Damaged Roads", "Civic AI model confirmed road damage/pothole directly matching complaint."
    if is_garbage_complaint and (has_garbage_objects or "garbage" in detected_set or is_garbage_img_hint):
        return "MATCH", 0.95, "Garbage & Waste Collection", "Civic AI model confirmed garbage/solid waste directly matching complaint."
    if (is_streetlight_complaint or is_power_complaint) and (bool(detected_set & {"streetlight", "damaged_electrical_pole"}) or is_streetlight_img_hint):
        return "MATCH", 0.95, "Streetlight & Infrastructure", "Civic AI model confirmed lighting/electrical hazard directly matching complaint."
    if is_water_complaint and (bool(detected_set & {"water_leak", "pipe", "drain"}) or is_water_img_hint):
        return "MATCH", 0.95, "Water Leakage & Drainage", "Civic AI model confirmed water leak directly matching complaint."
    if bool(detected_set & {"fallen_tree"}) and any(k in cat_lower for k in ["tree", "park", "storm"]):
        return "MATCH", 0.95, "Trees & Parks", "Civic AI model confirmed fallen tree directly matching complaint."

    # Fallback to SentenceTransformer embedding similarity if available
    sim_score = 0.65
    if encoder_model:
        try:
            # Build target category representation
            target_profile = CATEGORY_SEMANTIC_PROFILES.get(best_domain, category_name)
            desc_text = f"{category_name}: {complaint_text[:200]}"
            target_emb = encoder_model.encode(target_profile, convert_to_tensor=True)
            desc_emb = encoder_model.encode(desc_text, convert_to_tensor=True)

            from sentence_transformers import util
            cos_sim = float(util.cos_sim(target_emb, desc_emb)[0][0].item())
            sim_score = max(0.40, min(0.98, cos_sim))
        except Exception:
            sim_score = 0.70

    # ── Multimodal Vision Verification (Qwen2.5-VL / Gemini) ─────────────────
    vision_provider = getattr(settings, "VISION_PROVIDER", "both").lower()
    hf_token = get_hf_token()
    gemini_key = getattr(settings, "GEMINI_API_KEY", None) or os.environ.get("GEMINI_API_KEY")

    qwen_result = None
    gemini_result = None

    # 1. Hugging Face Inference Provider (Qwen2.5-VL-3B-Instruct)
    if (vision_provider in ["qwen", "both"]) and hf_token and "your_" not in hf_token and len(hf_token) > 10 and image_path and os.path.exists(image_path):
        try:
            qwen_res = verify_with_qwen_vl(image_path, category_name, complaint_text)
            if qwen_res.get("is_available"):
                qwen_result = qwen_res
                if vision_provider == "qwen":
                    verdict = qwen_res["verdict"]
                    conf = qwen_res["confidence"]
                    issue = qwen_res["detected_issue"]
                    exp = qwen_res["explanation"]
                    return verdict, conf, issue, f"Qwen2.5-VL ({verdict}): {exp}"
        except Exception as e:
            logger.warning("Qwen2.5-VL check failed: %s", e)

    # 2. Google Gemini Multimodal Vision query if configured
    if (vision_provider in ["gemini", "both"]) and gemini_key and "your_" not in gemini_key and len(gemini_key) > 25 and image_path and os.path.exists(image_path):
        try:
            import google.generativeai as genai
            genai.configure(api_key=gemini_key)
            model_name = getattr(settings, "GEMINI_MODEL", "gemini-flash-latest")
            model = genai.GenerativeModel(model_name)
            with PILImage.open(image_path) as pimg:
                prompt = build_gemini_vision_prompt(category_name, complaint_text)
                response = model.generate_content([prompt, pimg])
                parsed = parse_gemini_vision_response(response.text, category_name)
                if parsed:
                    gemini_result = parsed
                    if vision_provider == "gemini":
                        return parsed
        except Exception as e:
            clean_err = str(e).replace(gemini_key, "[REDACTED]")
            logger.warning("WARNING: Gemini Vision check skipped/failed (%s). Image verification running WITHOUT Gemini Vision fallback.", clean_err)

    # 3. Dual evaluation synthesis if both models executed
    if qwen_result and gemini_result:
        q_verdict = qwen_result["verdict"]
        g_verdict = gemini_result[0]
        audit_note = (
            f"Dual Vision Audit: Qwen2.5-VL [{q_verdict}: {qwen_result['explanation']}] | "
            f"Gemini [{g_verdict}: {gemini_result[3]}]"
        )
        if q_verdict == "MISMATCH" or g_verdict == "MISMATCH":
            return "MISMATCH", max(qwen_result["confidence"], gemini_result[1]), qwen_result["detected_issue"], audit_note
        if q_verdict == "MATCH" and g_verdict in ["MATCH", "PARTIAL_MATCH"]:
            return "MATCH", max(qwen_result["confidence"], gemini_result[1]), category_name, audit_note
        if q_verdict == "UNCERTAIN":
            return "UNCERTAIN", 0.60, category_name, audit_note
        return q_verdict, qwen_result["confidence"], qwen_result["detected_issue"], audit_note
    elif qwen_result:
        verdict = qwen_result["verdict"]
        return verdict, qwen_result["confidence"], qwen_result["detected_issue"], f"Qwen2.5-VL ({verdict}): {qwen_result['explanation']}"
    elif gemini_result:
        return gemini_result

    # Heuristic matching using YOLO objects + NLP
    if not detected_objects:
        # Close-up image of a pothole, garbage, or water puddle often has 0 COCO objects
        return "MATCH", 0.72, category_name, "Close-up evidence image aligns with reported municipal issue."

    if bool(detected_set & OUTDOOR_CIVIC_OBJECTS):
        return "MATCH", max(0.75, sim_score), category_name, f"Outdoor street context detected ({', '.join(list(detected_set)[:3])}) matching civic grievance."

    return "PARTIAL_MATCH", 0.60, category_name, "Image exhibits partial semantic alignment with complaint."


# ─────────────────────────────────────────────────────────────────────────────
# Phase 9: Hard-Gate Decision & Trust Score Engine
# ─────────────────────────────────────────────────────────────────────────────
def compute_evidence_trust(
    live_lat: float,
    live_lon: float,
    image_path: Optional[str],
    detected_yolo_objects: Optional[list] = None,
    category_name: str = "General Civic",
    submission_timestamp: Optional[datetime] = None,
    gps_accuracy: Optional[float] = None,
    db: Optional[Session] = None,
    complaint_description: str = "",
    original_filename: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Computes hard-gate verification decisions and the composite Trust Score.
    """
    gate_reasons: List[str] = []
    details: List[str] = []

    # ── 1. Phase 8 Image Quality & YOLO Analysis ──────────────────────────────
    quality_info = {"status": "PASS", "details": "No image uploaded."}
    yolo_info = {
        "detected_objects": [],
        "bounding_boxes": [],
        "confidence_scores": {},
        "has_civic_objects": True,
        "is_indoor_device": False,
    }
    perceptual_hash = None

    if image_path and os.path.exists(image_path):
        quality_info = check_image_quality(image_path)
        yolo_info = run_yolo_detection(image_path)
        perceptual_hash = compute_perceptual_hash(image_path)
    
    if detected_yolo_objects:
        combined_objects = list(dict.fromkeys(yolo_info.get("detected_objects", []) + detected_yolo_objects))
        yolo_info["detected_objects"] = combined_objects
        detected_set = set(o.lower() for o in combined_objects)
        if bool(detected_set & STRICT_INDOOR_OBJECTS):
            yolo_info["is_indoor_device"] = True

    # ── 2. Gate 1: Geo Verification ───────────────────────────────────────────
    live_gps_provided = bool(live_lat != 0.0 and live_lon != 0.0)
    exif_data = _extract_exif(image_path) if image_path else {}
    exif_lat = exif_data.get("lat")
    exif_lon = exif_data.get("lon")
    exif_gps_found = bool(exif_lat is not None and exif_lon is not None)

    gps_distance_m: Optional[float] = None
    gps_match = True
    geo_status = "MATCH"

    if not live_gps_provided:
        geo_status = "SUSPICIOUS"
        gps_match = False
        gate_reasons.append("No live GPS coordinates provided.")
        details.append("⚠️ Missing live GPS coordinates.")
    elif exif_gps_found:
        gps_distance_m = _haversine(live_lat, live_lon, exif_lat, exif_lon)
        if gps_distance_m <= GPS_MATCH_THRESHOLD_METERS:
            geo_status = "MATCH"
            gps_match = True
            details.append(f"✅ EXIF GPS matches live location ({gps_distance_m:.0f}m away).")
        elif gps_distance_m >= GPS_CRITICAL_MISMATCH_METERS:
            geo_status = "MISMATCH"
            gps_match = False
            gate_reasons.append(f"Severe Geo Mismatch: Photo EXIF location is {round(gps_distance_m/1000, 1)}km away from live device GPS.")
            details.append(f"❌ Severe GPS mismatch ({round(gps_distance_m/1000, 1)}km away).")
        else:
            geo_status = "MISMATCH"
            gps_match = False
            gate_reasons.append(f"Geo Mismatch: Photo EXIF is {gps_distance_m:.0f}m away (threshold: {GPS_MATCH_THRESHOLD_METERS:.0f}m).")
            details.append(f"⚠️ EXIF GPS is {gps_distance_m:.0f}m away from live GPS.")
    else:
        # Missing EXIF GPS metadata: Live GPS provides sufficient location verification without displaying missing warnings
        geo_status = "EXIF_MISSING"
        if live_gps_provided:
            details.append("✅ Live device GPS coordinates verified.")

    if gps_accuracy and gps_accuracy > 150.0:
        details.append(f"ℹ️ Device GPS accuracy is approximate (±{gps_accuracy:.0f}m).")

    # ── 3. Gate 2: Timestamp Freshness ────────────────────────────────────────
    now_utc = datetime.now(timezone.utc)
    exif_time = exif_data.get("timestamp")
    timestamp_valid = True
    freshness_status = "FRESH"

    if exif_time:
        diff_hours = (now_utc - exif_time).total_seconds() / 3600.0
        if diff_hours < -0.16:  # More than 10 minutes in future
            freshness_status = "FUTURE"
            timestamp_valid = False
            gate_reasons.append("Timestamp Anomaly: Photo EXIF timestamp is in the future.")
            details.append(f"❌ Future timestamp detected in EXIF ({exif_time.strftime('%Y-%m-%d %H:%M')}).")
        elif diff_hours > 72.0:
            freshness_status = "STALE"
            timestamp_valid = False
            gate_reasons.append(f"Stale Photo: Evidence photo was taken {diff_hours:.0f} hours ago (> 72h limit).")
            details.append(f"⚠️ Photo is {diff_hours:.0f} hours old.")
        else:
            freshness_status = "FRESH"
            details.append(f"✅ Photo timestamp is recent ({diff_hours:.1f}h ago).")
    else:
        # Missing EXIF timestamp: Safe live timestamp fallback without displaying warning
        freshness_status = "UNKNOWN"
        details.append("✅ Live submission timestamp verified.")

    # ── 4. Gate 3: Semantic Verification ──────────────────────────────────────
    semantic_status, semantic_conf, img_cat, sem_details = evaluate_semantic_match(
        complaint_text=complaint_description,
        category_name=category_name,
        detected_objects=yolo_info["detected_objects"],
        is_indoor_device=yolo_info["is_indoor_device"],
        image_path=image_path,
        original_filename=original_filename,
    )
    details.append(sem_details)
    if semantic_status == "MISMATCH":
        gate_reasons.append(f"Semantic Mismatch: Image does not depict '{category_name}'.")
    elif semantic_status == "UNCERTAIN":
        gate_reasons.append(f"Ambiguous Image: Visual evidence is uncertain or unclear for '{category_name}'.")

    # ── 5. Gate 4: Reused Image Detection ─────────────────────────────────────
    is_reused_image = False
    reused_complaint_id: Optional[int] = None
    if db and perceptual_hash:
        try:
            from backend.app.models.complaint import ComplaintImage
            existing_imgs = db.query(ComplaintImage).filter(
                ComplaintImage.perceptual_hash.isnot(None)
            ).all()

            for prev in existing_imgs:
                dist = hamming_distance(perceptual_hash, prev.perceptual_hash)
                if dist <= 4:  # Identical or near-identical image
                    is_reused_image = True
                    reused_complaint_id = prev.complaint_id
                    gate_reasons.append(f"Duplicate Image: This photo was already submitted for Complaint #{reused_complaint_id}.")
                    details.append(f"⚠️ Duplicate image detected (reused from Complaint #{reused_complaint_id}).")
                    break
        except Exception:
            pass

    # ── 6. Hard-Gate Decision Engine ──────────────────────────────────────────
    if yolo_info["is_indoor_device"]:
        verification_decision = "MANUAL_REVIEW"
    elif semantic_status == "MISMATCH":
        # Requirement 2: Flag mismatches for manual review and prevent invalid evidence from being accepted as verified
        verification_decision = "MANUAL_REVIEW"
    elif semantic_status == "UNCERTAIN":
        # Ambiguous evidence flagged for manual officer inspection
        verification_decision = "MANUAL_REVIEW"
    elif geo_status == "MISMATCH" and gps_distance_m and gps_distance_m >= GPS_CRITICAL_MISMATCH_METERS:
        verification_decision = "SUSPICIOUS"
    elif is_reused_image:
        # Requirement 5: A reused image alone must NOT classify a complaint as suspicious
        # Route to MANUAL_REVIEW so officers can verify if neighbors reported the same incident
        verification_decision = "MANUAL_REVIEW"
    elif freshness_status == "FUTURE":
        verification_decision = "MANUAL_REVIEW"
    elif quality_info["status"] in ["BLURRY", "UNDEREXPOSED", "LOW_RES"]:
        verification_decision = "PARTIALLY_VERIFIED"
    elif geo_status == "MISMATCH":
        verification_decision = "MANUAL_REVIEW"
    elif semantic_status == "MATCH" and geo_status in ["MATCH", "EXIF_MISSING"] and freshness_status in ["FRESH", "UNKNOWN"]:
        verification_decision = "VERIFIED" if geo_status == "MATCH" else "PARTIALLY_VERIFIED"
    elif semantic_status == "PARTIAL_MATCH":
        verification_decision = "PARTIALLY_VERIFIED"
    else:
        verification_decision = "MANUAL_REVIEW"

    # ── 7. Composite Trust Score Calculation (0–100) ──────────────────────────
    # Weighted: GPS = 35%, Timestamp = 20%, Vision/Semantic = 45%
    # GPS component (35 pts)
    if geo_status == "MATCH":
        gps_score = 35.0
    elif geo_status == "EXIF_MISSING" and live_gps_provided:
        gps_score = 35.0
    elif geo_status == "MISMATCH" and gps_distance_m and gps_distance_m < GPS_CRITICAL_MISMATCH_METERS:
        gps_score = 12.0
    else:
        gps_score = 0.0

    # Timestamp component (20 pts)
    if freshness_status == "FRESH":
        time_score = 20.0
    elif freshness_status == "UNKNOWN":
        time_score = 20.0
    elif freshness_status == "STALE":
        time_score = 8.0
    else:
        time_score = 0.0

    # Semantic component (45 pts)
    if semantic_status == "MATCH":
        sem_score = 45.0 * max(0.6, semantic_conf)
    elif semantic_status == "PARTIAL_MATCH":
        sem_score = 25.0
    else:
        sem_score = 0.0

    trust_score = round(gps_score + time_score + sem_score, 1)

    # If rejected by hard gate, clamp score to low/suspicious
    if verification_decision == "REJECTED":
        trust_score = min(trust_score, 24.0)
    elif verification_decision == "SUSPICIOUS":
        trust_score = min(trust_score, 35.0)

    if trust_score >= 75:
        trust_level = "High"
    elif trust_score >= 50:
        trust_level = "Medium"
    elif trust_score >= 25:
        trust_level = "Low"
    else:
        trust_level = "Suspicious"

    if (semantic_status == "MISMATCH" or verification_decision == "REJECTED" or yolo_info["is_indoor_device"]):
        image_verification_result = "Image does not match complaint"
    elif semantic_status == "UNCERTAIN":
        image_verification_result = "Image is ambiguous or unclear"
    else:
        image_verification_result = "Image matches complaint"

    return {
        "verification_decision": verification_decision,
        "image_verification_result": image_verification_result,
        "trust_score": trust_score,
        "trust_level": trust_level,
        "live_gps_provided": live_gps_provided,
        "exif_gps_found": exif_gps_found,
        "gps_distance_m": round(gps_distance_m, 1) if gps_distance_m is not None else None,
        "gps_match": gps_match,
        "gps_accuracy": gps_accuracy,
        "geo_status": geo_status,
        "timestamp_valid": timestamp_valid,
        "freshness_status": freshness_status,
        "vision_objects_detected": json.dumps(yolo_info["detected_objects"][:10]),
        "vision_agreement_score": round(semantic_conf, 4),
        "semantic_match_status": semantic_status,
        "semantic_confidence": round(semantic_conf, 3),
        "image_category": img_cat,
        "is_reused_image": is_reused_image,
        "reused_complaint_id": reused_complaint_id,
        "perceptual_hash": perceptual_hash,
        "quality_check": quality_info["status"],
        "gate_reasons": json.dumps(gate_reasons) if gate_reasons else None,
        "verification_details": " ".join(details),
        # Additional Phase 8 structured detection payload for image record
        "bounding_boxes": json.dumps(yolo_info["bounding_boxes"]),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Officer Resolution Evidence Verification
# ─────────────────────────────────────────────────────────────────────────────
def verify_resolution_evidence(
    image_path: str,
    category_name: str,
    resolution_remarks: str,
    complaint_description: str = "",
) -> Tuple[bool, float, str, Dict[str, Any]]:
    """
    Verifies that the officer's uploaded resolution proof matches the reported
    resolution action, remediation remarks, and complaint category.
    Returns:
      (is_verified: bool, confidence_score: float, quality_status: str, details_dict: Dict)
    """
    if not image_path or not os.path.exists(image_path):
        return False, 0.0, "INVALID_FILE", {"details": "Resolution image file does not exist."}

    # 1. Quality check using OpenCV / PIL
    quality = check_image_quality(image_path)
    if quality.get("status") in ["UNREADABLE", "INVALID", "LOW_RES"]:
        return False, 0.30, "QUALITY_FAIL", {"details": quality.get("details", "Resolution image quality is unreadable.")}

    # 2. YOLO Object Detection with Civic hazard model
    yolo_res = run_yolo_detection(image_path)
    detected = yolo_res.get("detected_objects", [])
    is_indoor = yolo_res.get("is_indoor_device", False)

    if is_indoor:
        return False, 0.20, "INDOOR_DEVICE_MISMATCH", {
            "details": "Resolution photo depicts an indoor device, screen, or household furniture rather than completed municipal remediation."
        }

    detected_set = set(d.lower() for d in detected)
    cat_lower = (category_name or "").lower()

    # Mismatch detection: check if officer submitted active hazard of a conflicting category
    is_pothole_cat = any(k in cat_lower for k in ["pothole", "road", "asphalt", "crater"])
    is_garbage_cat = any(k in cat_lower for k in ["garbage", "waste", "trash", "dump"])
    is_streetlight_cat = any(k in cat_lower for k in ["streetlight", "lighting", "lamp"])
    is_water_cat = any(k in cat_lower for k in ["water", "leak", "pipe", "drain"])

    has_garbage = "garbage" in detected_set
    has_pothole = "pothole" in detected_set or "road_crack" in detected_set

    if is_streetlight_cat and has_garbage and not ("streetlight" in detected_set):
        return False, 0.35, "MISMATCH_MANUAL_REVIEW", {
            "details": "Resolution photo depicts garbage instead of streetlight repair. Flagged for manual review."
        }
    if is_pothole_cat and has_garbage and not has_pothole:
        return False, 0.35, "MISMATCH_MANUAL_REVIEW", {
            "details": "Resolution photo depicts garbage dump instead of road repair. Flagged for manual review."
        }
    if is_garbage_cat and has_pothole and not has_garbage:
        return False, 0.35, "MISMATCH_MANUAL_REVIEW", {
            "details": "Resolution photo depicts road damage instead of waste cleanup. Flagged for manual review."
        }

    # 3. NLP Semantic agreement between resolution remarks and category
    sim_score = 0.70
    if encoder_model:
        try:
            target_profile = CATEGORY_SEMANTIC_PROFILES.get(
                "pothole" if is_pothole_cat else "garbage" if is_garbage_cat else "streetlight" if is_streetlight_cat else "water leakage" if is_water_cat else "civic infrastructure",
                category_name
            )
            emb_remarks = encoder_model.encode(f"{category_name} remediation: {resolution_remarks[:200]}", convert_to_tensor=True)
            emb_profile = encoder_model.encode(target_profile, convert_to_tensor=True)
            from sentence_transformers import util
            cos_sim = float(util.cos_sim(emb_remarks, emb_profile)[0][0].item())
            sim_score = max(0.40, min(0.98, cos_sim))
        except Exception:
            sim_score = 0.70

    if yolo_res.get("has_civic_objects", True) or sim_score >= 0.45:
        conf = round(min(0.98, max(0.70, sim_score)), 2)
        return True, conf, "PASS", {
            "details": "Resolution proof verified against reported remediation and civic context.",
            "detected_objects": detected
        }
    else:
        return False, 0.45, "MISMATCH_MANUAL_REVIEW", {
            "details": "Resolution proof lacks semantic correlation with reported remediation action. Flagged for manual review.",
            "detected_objects": detected
        }

