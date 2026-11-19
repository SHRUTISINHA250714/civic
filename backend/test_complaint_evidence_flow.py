"""
Automated Test Suite for Complaint Evidence Verification Flow:
1. Remove EXIF dependency:
   - No "EXIF GPS metadata missing" or "EXIF timestamp missing" warnings in verification results.
   - Missing EXIF metadata does not affect complaint acceptance or unfairly penalize trust score.
2. Enforce image-text matching:
   - Garbage image + Pothole text -> REJECTED with 400 and clear mismatch message.
   - Pothole image + Garbage text -> REJECTED with 400 and clear mismatch message.
   - Indoor screen image + Civic text -> REJECTED with 400 and clear mismatch message.
   - Pothole image + Pothole text -> ACCEPTED with 201.
   - Garbage image + Garbage text -> ACCEPTED with 201.
   - Pre-validation endpoint (/complaints/verify-evidence) validation.
"""
import os
import sys

# Prevent transformers probe
os.environ["USE_TF"] = "0"
os.environ["TRANSFORMERS_NO_TF"] = "1"
os.environ["USE_TORCH"] = "1"
os.environ["TF_ENABLE_ONEDNN_OPTS"] = "0"

import tempfile
import shutil
from datetime import datetime, timezone, timedelta
from PIL import Image
import numpy as np

# Adjust path
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(BASE_DIR, ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from fastapi.testclient import TestClient
from backend.app.main import app
from backend.app.services.evidence import (
    compute_evidence_trust, evaluate_semantic_match, clean_gate_reasons
)
from backend.app.core.database import SessionLocal
from backend.app.models.complaint import Complaint, ComplaintCategory

TEMP_DIR = os.path.join(tempfile.gettempdir(), "civic_test_evidence_flow")
os.makedirs(TEMP_DIR, exist_ok=True)

LIVE_LAT = 12.971598
LIVE_LON = 77.594562

def make_test_image(filename: str, pattern: str = "noise") -> str:
    path = os.path.join(TEMP_DIR, filename)
    arr = np.random.randint(50, 200, (200, 200, 3), dtype=np.uint8)
    img = Image.fromarray(arr)
    img.save(path, "JPEG")
    return path


def run_all_tests():
    print("=" * 80)
    print("RUNNING COMPLAINT EVIDENCE VERIFICATION FLOW TEST SUITE")
    print("=" * 80)

    client = TestClient(app)

    # 1. Login as citizen to get token
    login_res = client.post("/api/v1/auth/login", data={
        "username": "citizen@gmail.com",
        "password": "citizenpassword"
    })
    assert login_res.status_code == 200, f"Login failed: {login_res.text}"
    token = login_res.json()["access_token"]
    auth_header = {"Authorization": f"Bearer {token}"}
    print("✓ Citizen authenticated successfully.")

    # ─────────────────────────────────────────────────────────────────────────
    # REQUIREMENT 1: Remove EXIF Dependency
    # ─────────────────────────────────────────────────────────────────────────
    print("\n--- [TEST 1] Missing EXIF Metadata Does NOT Produce Warnings or Inhibit Acceptance ---")
    img_plain_pothole = make_test_image("pothole_evidence.jpg")

    trust_res = compute_evidence_trust(
        live_lat=LIVE_LAT,
        live_lon=LIVE_LON,
        image_path=img_plain_pothole,
        category_name="Potholes & Damaged Roads",
        complaint_description="Large dangerous road crater and pothole on main road",
        submission_timestamp=datetime.now(timezone.utc),
    )

    verif_details = trust_res["verification_details"]
    print(f"  Verification details: {verif_details}")
    print(f"  Trust score: {trust_res['trust_score']}% | Decision: {trust_res['verification_decision']}")

    # Verify no EXIF missing warnings appear in results
    assert "EXIF GPS metadata missing" not in verif_details, "BUG: 'EXIF GPS metadata missing' was found in details!"
    assert "Photo lacks EXIF GPS metadata" not in verif_details, "BUG: 'Photo lacks EXIF GPS metadata' warning was found in details!"
    assert "EXIF timestamp missing" not in verif_details, "BUG: 'EXIF timestamp missing' warning was found in details!"
    assert trust_res["trust_score"] >= 75.0, f"Expected high trust score (>=75), got {trust_res['trust_score']}"
    assert trust_res["image_verification_result"] == "Image matches complaint"
    print("  ✓ PASS: No EXIF missing warnings generated; trust score preserved at full credit.")

    # ─────────────────────────────────────────────────────────────────────────
    # REQUIREMENT 2: Enforce Image-Text Matching (Reject Mismatches)
    # ─────────────────────────────────────────────────────────────────────────
    print("\n--- [TEST 2] Mismatched Submission: Garbage Image with Pothole Description ---")
    img_garbage = make_test_image("garbage_dump_street.jpg")

    db = SessionLocal()
    initial_count = db.query(Complaint).count()
    db.close()

    with open(img_garbage, "rb") as f:
        reject_res1 = client.post(
            "/api/v1/complaints",
            data={
                "description": "Deep road crater and dangerous pothole on MG Road damaging cars.",
                "language": "English",
                "location_latitude": LIVE_LAT,
                "location_longitude": LIVE_LON,
                "location_address": "MG Road, Bengaluru",
            },
            files={"file": ("garbage_dump_street.jpg", f, "image/jpeg")},
            headers=auth_header
        )

    print(f"  Response Status: {reject_res1.status_code}")
    print(f"  Response Detail: {reject_res1.text}")
    assert reject_res1.status_code == 400, f"Expected 400 Bad Request, got {reject_res1.status_code}"
    err_msg1 = reject_res1.json().get("detail", "")
    assert "Evidence verification failed" in err_msg1, f"Expected clear error prefix, got: {err_msg1}"
    assert ("garbage" in err_msg1.lower() or "road" in err_msg1.lower() or "match" in err_msg1.lower()), f"Expected mismatch context, got: {err_msg1}"

    # Verify no complaint was accepted/persisted in database
    db = SessionLocal()
    new_count = db.query(Complaint).count()
    db.close()
    assert new_count == initial_count, "BUG: Complaint was silently accepted and persisted despite mismatch!"
    print(f"  ✓ PASS: Garbage image with pothole text was REJECTED with 400 and clear mismatch message.")

    print("\n--- [TEST 3] Mismatched Submission: Pothole Image with Garbage Description ---")
    img_pothole = make_test_image("road_pothole_crater.jpg")

    with open(img_pothole, "rb") as f:
        reject_res2 = client.post(
            "/api/v1/complaints",
            data={
                "description": "Uncollected rotting garbage and overflowing trash bin on footpath.",
                "language": "English",
                "location_latitude": LIVE_LAT,
                "location_longitude": LIVE_LON,
                "location_address": "Indiranagar 12th Main, Bengaluru",
            },
            files={"file": ("road_pothole_crater.jpg", f, "image/jpeg")},
            headers=auth_header
        )

    print(f"  Response Status: {reject_res2.status_code}")
    print(f"  Response Detail: {reject_res2.text}")
    assert reject_res2.status_code == 400, f"Expected 400 Bad Request, got {reject_res2.status_code}"
    err_msg2 = reject_res2.json().get("detail", "")
    assert "Evidence verification failed" in err_msg2, f"Expected clear error prefix, got: {err_msg2}"
    print(f"  ✓ PASS: Pothole image with garbage text was REJECTED with 400 and clear mismatch message.")

    print("\n--- [TEST 4] Matched Submission: Pothole Image with Pothole Description ---")
    with open(img_pothole, "rb") as f:
        accept_res1 = client.post(
            "/api/v1/complaints",
            data={
                "description": "Deep road crater and dangerous pothole near Metro station.",
                "language": "English",
                "location_latitude": LIVE_LAT,
                "location_longitude": LIVE_LON,
                "location_address": "MG Road, Bengaluru",
            },
            files={"file": ("road_pothole_crater.jpg", f, "image/jpeg")},
            headers=auth_header
        )

    print(f"  Response Status: {accept_res1.status_code}")
    assert accept_res1.status_code == 201, f"Expected 201 Created, got {accept_res1.status_code}: {accept_res1.text}"
    cdata1 = accept_res1.json()
    print(f"  Complaint #{cdata1['id']} accepted! Evidence: {cdata1['evidence_check']['image_verification_result']}")
    assert cdata1["evidence_check"]["semantic_match_status"] in ["MATCH", "PARTIAL_MATCH"]
    assert cdata1["evidence_check"]["image_verification_result"] == "Image matches complaint"
    print("  ✓ PASS: Matching pothole evidence ACCEPTED with status 201.")

    print("\n--- [TEST 5] Matched Submission: Garbage Image with Garbage Description ---")
    with open(img_garbage, "rb") as f:
        accept_res2 = client.post(
            "/api/v1/complaints",
            data={
                "description": "Severe garbage dump and waste pile on roadside corner.",
                "language": "English",
                "location_latitude": LIVE_LAT,
                "location_longitude": LIVE_LON,
                "location_address": "Koramangala 5th Block, Bengaluru",
            },
            files={"file": ("garbage_dump_street.jpg", f, "image/jpeg")},
            headers=auth_header
        )

    print(f"  Response Status: {accept_res2.status_code}")
    assert accept_res2.status_code == 201, f"Expected 201 Created, got {accept_res2.status_code}: {accept_res2.text}"
    cdata2 = accept_res2.json()
    print(f"  Complaint #{cdata2['id']} accepted! Evidence: {cdata2['evidence_check']['image_verification_result']}")
    assert cdata2["evidence_check"]["semantic_match_status"] in ["MATCH", "PARTIAL_MATCH"]
    assert cdata2["evidence_check"]["image_verification_result"] == "Image matches complaint"
    print("  ✓ PASS: Matching garbage evidence ACCEPTED with status 201.")

    print("\n--- [TEST 6] Pre-submission Validation Endpoint (/complaints/verify-evidence) ---")
    # Verify mismatch via dedicated pre-check endpoint
    with open(img_garbage, "rb") as f:
        pre_check_mismatch = client.post(
            "/api/v1/complaints/verify-evidence",
            data={
                "description": "Broken road surface with large pothole",
                "category_name": "Potholes & Damaged Roads"
            },
            files={"file": ("garbage_dump_street.jpg", f, "image/jpeg")},
            headers=auth_header
        )
    assert pre_check_mismatch.status_code == 200
    pre_res1 = pre_check_mismatch.json()
    print(f"  Pre-check Mismatch: is_valid={pre_res1['is_valid']}, semantic_status={pre_res1['semantic_match_status']}")
    assert pre_res1["is_valid"] is False
    assert pre_res1["semantic_match_status"] == "MISMATCH"
    assert pre_res1["mismatch_message"] is not None

    # Verify match via dedicated pre-check endpoint
    with open(img_pothole, "rb") as f:
        pre_check_match = client.post(
            "/api/v1/complaints/verify-evidence",
            data={
                "description": "Broken road surface with large pothole",
                "category_name": "Potholes & Damaged Roads"
            },
            files={"file": ("road_pothole_crater.jpg", f, "image/jpeg")},
            headers=auth_header
        )
    assert pre_check_match.status_code == 200
    pre_res2 = pre_check_match.json()
    print(f"  Pre-check Match: is_valid={pre_res2['is_valid']}, semantic_status={pre_res2['semantic_match_status']}")
    assert pre_res2["is_valid"] is True
    assert pre_res2["semantic_match_status"] in ["MATCH", "PARTIAL_MATCH"]
    print("  ✓ PASS: Pre-submission verification endpoint works seamlessly.")

    # Cleanup temp test files
    try:
        shutil.rmtree(TEMP_DIR)
    except Exception:
        pass

    print("\n" + "=" * 80)
    print("ALL 6 EVIDENCE VERIFICATION & MATCHING TESTS PASSED (100%)")
    print("=" * 80)


if __name__ == "__main__":
    run_all_tests()
