# 🧪 Karnataka AI-Powered Civic Grievance Platform

> **Note (December 2026):** Parts of this document describe earlier versions (Hugging Face Qwen, OpenCV, PyTorch, Random Forest models). [README.md](README.md) and [DEPLOYMENT.md](DEPLOYMENT.md) describe how the app works now.

### *Complete End-to-End Testing Manual & Role-by-Role Verification Guide*

---

## 📑 Table of Contents
1. [Prerequisites & Running Services](#1-prerequisites--running-services)
2. [Master Credentials Matrix](#2-master-credentials-matrix)
3. [Test Track 1: Citizen Workflow & Multimodal Intake](#3-test-track-1-citizen-workflow--multimodal-intake)
4. [Test Track 2: Field Officer Operations & Resolution Proof](#4-test-track-2-field-officer-operations--resolution-proof)
5. [Test Track 3: Citizen Verification & Reopen Feedback Loop](#5-test-track-3-citizen-verification--reopen-feedback-loop)
6. [Test Track 4: Executive Administrator, GIS & Phase 16 ML Analytics](#6-test-track-4-executive-administrator-gis--phase-16-ml-analytics)
7. [Test Track 5: Multi-Department Testing Scenarios](#7-test-track-5-multi-department-testing-scenarios)
8. [Test Track 6: Automated End-to-End Terminal Suite](#8-test-track-6-automated-end-to-end-terminal-suite)
9. [Test Track 7: Interactive Swagger REST API Testing](#9-test-track-7-interactive-swagger-rest-api-testing)
10. [Test Track 8: Automated Hard-Gate Evidence Verification Suite](#10-test-track-8-automated-hard-gate-evidence-verification-suite)
11. [Test Track 9: CivicAI YOLO11n & Multi-Factor Verification Suite](#11-test-track-9-civicai-yolo11n--multi-factor-verification-suite)
12. [Test Track 10: AI Vision Evidence Verification & Officer Media Streaming](#12-test-track-10-ai-vision-evidence-verification--officer-media-streaming)
13. [Edge Cases & Security Validation](#13-edge-cases--security-validation)

---

## 1. Prerequisites & Running Services

Before starting manual or automated tests, ensure the platform services are running:

| Component | Target URL | Startup Command (if not running) |
|---|---|---|
| **Frontend Web App** | **`http://localhost:3000`** | `cd frontend && npm run dev` |
| **Backend API Engine** | **`http://127.0.0.1:8000`** | `uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload` |
| **Swagger API Docs** | **`http://127.0.0.1:8000/docs`** | *Automatically available with backend* |

---

## 2. Master Credentials Matrix

All accounts are pre-seeded in the database and ready for immediate login:

| Role / Department | Full Name | Email | Password | Primary Dashboard |
|---|---|---|---|---|
| 👑 **System Administrator** | Karnataka Civic Admin | `admin@civicai.gov.in` | `adminpassword` | [`/admin/dashboard`](http://localhost:3000/admin/dashboard) |
| 🧑‍💼 **Citizen User** | Siddaramaiah K | `citizen@gmail.com` | `citizenpassword` | [`/citizen/dashboard`](http://localhost:3000/citizen/dashboard) |
| 🚧 **BBMP Officer** | Rajesh Kumar (BBMP) | `officer.bbmp@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |
| ⚡ **BESCOM Officer** | Manjunath Swamy (BESCOM) | `officer.bescom@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |
| 🚰 **BWSSB Officer** | Anil Gowda (BWSSB) | `officer.bwssb@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |
| 🗑️ **BSWML Officer** | Sunitha Murthy (BSWML) | `officer.bswml@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |

---

## 3. Test Track 1: Citizen Workflow & Multimodal Intake

### Scenario 1.1: Standard Kannada Multimodal Complaint Submission
1. Open your browser to **`http://localhost:3000/login`**.
2. Enter the Citizen credentials:
   * **Email**: `citizen@gmail.com`
   * **Password**: `citizenpassword`
3. Click **"Sign In"**. You will be directed to `/citizen/dashboard`.
4. In the **"Report Civic Issue"** form:
   * **Language**: Select **Kannada** from the dropdown.
   * **Description**: Enter the following sample Kannada text:
     ```text
     Rasteyalli kachada thumbide mattu dodda gundi ide near Indiranagar 100ft road. Heavy traffic hazard!
     ```
   * **Location**: Click any point on the interactive Leaflet map to drop a pin (or click *"Use Live GPS"*).
   * **Photo Evidence**: Click the upload area and select any sample `.jpg` or `.png` image.
5. Click **"Submit Grievance"**.

#### 🔍 What to Verify:
* ✅ **Zero-Drop Translation**: The backend translates the Kannada text into English while storing the original Kannada text.
* ✅ **AI Classification**: The AI classifies the issue as `Pothole` or `Garbage` and assigns it to **BBMP**.
* ✅ **AI Priority Engine**: Computes priority (`Medium` or `High`) and sets an SLA deadline.
* ✅ **Verification Gate Badge**: Displays the **Hard-Gate Decision Badge** (`VERIFIED`, `PARTIALLY_VERIFIED`, `MANUAL_REVIEW`, `SUSPICIOUS`, or `REJECTED`).
* ✅ **Evidence Trust Card**: Displays a **Composite Trust Score (0–100%)** broken down into GPS proximity (35%), timestamp recency (20%), and CivicAI YOLO11n semantic vision agreement (45%).
* ✅ **High-Accuracy GPS**: Client geolocation accuracy radius (`pos.coords.accuracy`) is sent to the backend and factored into Gate 1 location checks.
* ✅ **Tracking Timeline**: Complaint appears in the Citizen's active list under status **Registered**.

---

### Scenario 1.2: English Submission with Audio Voice Note
1. On the Citizen Dashboard, select **English** or **Voice Note**.
2. Click the **Microphone** icon to start browser voice recording, speak for 3–5 seconds, and click Stop.
3. Type: *"Severe water pipeline burst and flooding on 80 Feet Road Koramangala"*.
4. Select a location pin in Koramangala and submit.

#### 🔍 What to Verify:
* ✅ AI classifies category as `Water Leakage` and routes the case to **BWSSB**.
* ✅ Audio attachment URL is safely persisted and accessible in the complaint media list.

---

## 4. Test Track 2: Field Officer Operations & Resolution Proof

### Scenario 2.1: Officer Ticket Acceptance, Evidence Audit & Field Work
1. Log out (or open an Incognito browser window) and navigate to **`http://localhost:3000/login`**.
2. Sign in as the **BBMP Officer**:
   * **Email**: `officer.bbmp@civicai.gov.in`
   * **Password**: `officerpassword`
3. You will be redirected to the **Officer Dashboard** (`/officer/dashboard`).
4. Locate the newly filed complaint in your assigned queue:
   * **Inspect Evidence Audit Diagnostic Panel**: Click the evidence section to view:
     - **OpenCV Diagnostics**: Laplacian blur variance (threshold $\ge 25.0$), exposure brightness ($25 \le L \le 245$), and minimum resolution ($100 \times 100\text{px}$).
     - **Gate 1 (GPS)**: Client coordinates vs. EXIF coordinates distance delta ($\le 500\text{m}$).
     - **Gate 2 (Timestamp)**: Capture recency ($\le 72\text{h}$) and future clock skew rejection ($> 10\text{m}$).
     - **Gate 3 (Semantic)**: CivicAI YOLO11n detected municipal hazards (9 classes) and SentenceTransformers cross-modal agreement score against complaint text.
     - **Gate 4 (Reused dHash)**: 64-bit perceptual image hash verifying no duplicate recycled photo abuse across past tickets (`MANUAL_REVIEW`).
   * Click **"Accept"** &rarr; Verify status changes to **Accepted** and SLA timer starts counting.
   * Click **"Start Work"** &rarr; Verify status changes to **In Progress**.

---

### Scenario 2.2: Submitting Resolution Proof Photo
1. While the ticket is **In Progress**, click the green **"Submit Resolution Proof"** button.
2. In the modal:
   * **Resolution Remarks**: Enter:
     ```text
     Pothole excavated and patched with 40mm wet mix macadam concrete. Garbage dump cleared by BBMP solid waste team.
     ```
   * **Resolution Proof Image**: Upload an "After" resolution image.
3. Click **"Submit Proof & Mark Resolved"**.

#### 🔍 What to Verify:
* ✅ Status updates from `In Progress` &rarr; **Resolved**.
* ✅ Resolution image is tagged as `image_type: "Resolution"` in the database.
* ✅ Automated Resolution Verification: `verify_resolution_evidence` inspects repair photo against remarks using `CivicAI_YOLO11n_best.pt` and OpenCV diagnostics. Mismatched or invalid evidence is flagged for manual review (`MANUAL_REVIEW`, `is_verified = False`), preventing invalid proof from being accepted as verified.
* ✅ Audit trail records the officer's action and timestamp in `complaint_status_history`.
* ✅ A notification is sent to the citizen alerting them to verify the work.

---

## 5. Test Track 3: Citizen Verification & Reopen Feedback Loop

### Scenario 3.1: Citizen Rejects Inadequate Fix (Reopen Flow)
1. Log back in as the citizen: `citizen@gmail.com` / `citizenpassword`.
2. Open the newly **Resolved** complaint card.
3. Notice the **Citizen Verification Banner** with two actions:
   * Green Button: *"Approve & Close"*
   * Amber Button: *"Reject & Reopen"*
4. Click **"Reject & Reopen"**.
5. Enter rejection feedback remarks:
   ```text
   The road patch is uneven and debris was left on the pedestrian sidewalk. Please clear it.
   ```
6. Submit.

#### 🔍 What to Verify:
* ✅ Ticket status immediately reverts from `Resolved` &rarr; **Reopened**.
* ✅ `reopen_count` increments from `0` &rarr; `1`.
* ✅ Officer receives an escalation alert to re-dispatch field crews.

---

### Scenario 3.2: Officer Re-resolves & Citizen Approves with 5 Stars
1. Log in as `officer.bbmp@civicai.gov.in`, open the reopened ticket, re-submit resolution proof notes (*"Debris cleared and surface leveled"*), and click **Resolve**.
2. Log back in as `citizen@gmail.com`.
3. Click **"Approve & Close"**.
4. Select a **5-Star Rating (★★★★★)** and enter praise remarks (*"Excellent and fast work!"*).
5. Submit.

#### 🔍 What to Verify:
* ✅ Status changes permanently to **Closed**.
* ✅ `citizen_verified` is set to `True` and `citizen_feedback_rating` is set to `5`.
* ✅ SLA timer stops, recording compliant closure.

---

## 6. Test Track 4: Executive Administrator, GIS & Phase 16 ML Analytics

1. Navigate to **`http://localhost:3000/login`**.
2. Sign in as the **System Administrator**:
   * **Email**: `admin@civicai.gov.in`
   * **Password**: `adminpassword`
3. You will land on the **Admin Dashboard** (`/admin/dashboard`).

---

### 🗺️ Tab 1: Operational Overview & GIS Hotspots
* **Executive KPI Cards**:
  * Total City Complaints, Pending vs. Closed Tickets, Reopened Ratio, and Overall SLA Compliance (%).
* **Department Workload Cards**:
  * Real-time active ticket distribution across *BBMP, BESCOM, BWSSB, and BSWML*.
* **Interactive GIS Map**:
  * Leaflet map displaying active complaints across Bengaluru with color-coded status pins and hotspot density rings.
* **Manual SLA Check**:
  * Click **"Run SLA Check Daemon"** to manually trigger warning/breach evaluations across all active complaints.

---

### 🧠 Tab 2: Phase 16 Predictive ML Intelligence & Early Warning
Click the **"Predictive Intelligence (Phase 16)"** tab at the top of the Admin Dashboard:

#### 1. Early Warning Telemetry Cards
* **SLA Breach Risk Model Accuracy**: `84.4%` (`0.922 ROC-AUC`).
* **Resolution Duration Regressor MAE**: `±12.75 Hours`.
* **Highest Risk Zone**: Real-time identification of the most vulnerable zone (e.g. *Bommanahalli* or *Mahadevapura* with risk score `98.0/100`).
* **14-Day City Forecast**: Projected grievance volume for the upcoming two weeks (e.g., `~3,052 grievances`).

#### 2. Interactive ML Risk & Resolution Duration Estimator
Test the real-time machine learning prediction simulator:
1. In the **"Simulate New Grievance Risk"** form:
   * **Category**: Select `Pothole` (or `Water Leakage`, `Power Outage`).
   * **Bengaluru Ward / Zone**: Select `Bommanahalli` (or `Mahadevapura`, `East`).
   * **Priority**: Select `Critical` or `High`.
2. Click **"Run ML Estimation"**.
3. **Observe Results**:
   * **Predicted SLA Breach Risk**: Displays exact percentage probability (e.g., `27.4%`) and badge (`Low`, `Medium`, `High`, `Critical`).
   * **Estimated Resolution Duration**: Displays predicted turnaround hours (e.g., `67.0 Hours / 2.8 Days`).

#### 3. 14-Day Grievance Intake Forecast Graph
* Visualizes the projected daily grievance intake trend using an interactive SVG projection curve with weekend and seasonal modulations.

#### 4. 8-Zone Spatial Hotspot Rankings
* Displays ranked risk cards for all 8 administrative zones (*Bommanahalli, Mahadevapura, East, West, South, Yelahanka, RR Nagar, Dasarahalli*) with active monsoon surge multipliers (+35% to +45%).

#### 5. One-Click Model Retraining
* Click **"Retrain ML Models on Historical Data"** to trigger asynchronous re-fitting over the 128,573 historical records.

---

## 7. Test Track 5: Multi-Department Testing Scenarios

Test how different issue types route to different civic agencies:

| Test Case | Sample Description Text | Expected Department | Assigned Officer Email |
|---|---|---|---|
| **Roads & Potholes** | *"Large pothole and broken asphalt on 100ft road Indiranagar"* | **BBMP** | `officer.bbmp@civicai.gov.in` |
| **Street Lighting** | *"Streetlight not working and road is pitch dark"* | **BBMP** | `officer.bbmp@civicai.gov.in` |
| **Electricity & Power** | *"High voltage electric wire snapped and transformer sparking"* | **BESCOM** | `officer.bescom@civicai.gov.in` |
| **Water & Sewerage** | *"Main water pipe burst flooding road and sewage overflowing"* | **BWSSB** | `officer.bwssb@civicai.gov.in` |
| **Solid Waste (Garbage)**| *"Garbage not collected by auto-tipper and massive blackspot waste pile"* | **BSWML** | `officer.bswml@civicai.gov.in` |
| **Waste Burning** | *"Plastic and garbage burning on roadside with toxic smoke"* | **BSWML** | `officer.bswml@civicai.gov.in` |

---

## 8. Test Track 6: Automated End-to-End Terminal Suite

To run the complete automated integration test suite in your terminal:

```powershell
# In workspace root (c:\Users\Lenovo\Desktop\CIVIC)
.\backend\venv\Scripts\python.exe backend\test_e2e.py
```

### What the Automated Suite Executes:
```
[Step 1] Logging in as Citizen (citizen@gmail.com)... ➔ PASSED
[Step 2] Raising a new Civic Complaint with Kannada text & GPS... ➔ PASSED
[Step 3] Verifying Multimodal Evidence Trust Score... ➔ PASSED
[Step 4] Testing AI Duplicate Detection for nearby complaint... ➔ PASSED
[Step 5] Logging in as Assigned Officer... ➔ PASSED
[Step 6] Officer Accepting Complaint and starting action work... ➔ PASSED
[Step 7] Officer Submitting Resolution Proof Photo... ➔ PASSED
[Step 8] Citizen Verification: Rejecting resolution (Reopen loop)... ➔ PASSED
[Step 9] Officer addressing feedback and re-resolving... ➔ PASSED
[Step 10] Citizen Verification: Approving resolution with 5 stars... ➔ PASSED
[Step 11] Logging in as Admin & checking Master Analytics... ➔ PASSED
[Step 12] Running manual Admin SLA Check Daemon... ➔ PASSED
[Step 13] Testing Phase 16 ML Predictive Intelligence & Forecasts... ➔ PASSED

🎉 ALL END-TO-END TESTS COMPLETED WITH 100% SUCCESS!
```

---

## 9. Test Track 7: Interactive Swagger REST API Testing

1. Open **`http://127.0.0.1:8000/docs`** in your browser.
2. Click the green **"Authorize"** button at the top right:
   * **Username**: `citizen@gmail.com`
   * **Password**: `citizenpassword`
   * Click **Authorize**.
3. Test key endpoints directly:
   * `POST /api/v1/complaints/check-duplicate`: Submit coordinates to test proximity scoring.
   * `GET /api/v1/complaints/{id}/evidence`: Inspect the detailed hard-gate verification diagnostic report, OpenCV quality metrics, gate states, and perceptual dHash.
   * `POST /api/v1/predictive/estimate`: Submit `{ "category": "Pothole", "ward": "Bommanahalli", "priority": "High" }` to inspect raw JSON predictions.
   * `GET /api/v1/predictive/overview`: Inspect live model metrics and telemetry.
   * `GET /api/v1/predictive/forecast`: View day-by-day projected grievance volumes.

---

## 10. Test Track 8: Automated Hard-Gate Evidence Verification Suite

To run the dedicated 11-scenario evidence verification test suite:

```powershell
# In workspace root (c:\Users\Lenovo\Desktop\CIVIC)
python -m backend.test_evidence_gates
```

### The 11 Verification Scenarios Executed:
```
================================================================================
TEST SUITE: Phase 8 & 9 Hard-Gate Evidence Verification & OpenCV Diagnostics
================================================================================

[Scenario 1] Genuine Field Image with Matching EXIF GPS & Timestamp...
   -> Decision: VERIFIED | Trust Score: 95.0% | Status: PASSED (Match: True)

[Scenario 2] GPS Mismatch Gate (EXIF >5000m away from complaint pin)...
   -> Decision: SUSPICIOUS | Trust Score: 25.0% | Status: PASSED (Match: True)

[Scenario 3] Stale Timestamp Gate (EXIF captured 5 days ago)...
   -> Decision: MANUAL_REVIEW | Trust Score: 40.0% | Status: PASSED (Match: True)

[Scenario 4] Future Timestamp Anomaly (EXIF 2 hours in future)...
   -> Decision: MANUAL_REVIEW | Trust Score: 40.0% | Status: PASSED (Match: True)

[Scenario 5] Semantic Category Mismatch (Pothole text vs. Laptop image)...
   -> Decision: SUSPICIOUS | Trust Score: 20.0% | Status: PASSED (Match: True)

[Scenario 6] Reused Image / Recycled Evidence (Duplicate 64-bit dHash)...
   -> Decision: SUSPICIOUS | Trust Score: 30.0% | Status: PASSED (Match: True)

[Scenario 7] Stripped EXIF / Social Media Upload (Missing EXIF headers)...
   -> Decision: PARTIALLY_VERIFIED | Trust Score: 60.0% | Status: PASSED (Match: True)

[Scenario 8] Blurry Low-Quality Photo (OpenCV Laplacian Var < 25.0)...
   -> Decision: MANUAL_REVIEW | Quality: BLURRY | Status: PASSED (Match: True)

[Scenario 9] Underexposed / Dark Photo (Mean Luminance < 25)...
   -> Decision: MANUAL_REVIEW | Quality: UNDEREXPOSED | Status: PASSED (Match: True)

[Scenario 10] Overexposed / Washed-out Photo (Mean Luminance > 245)...
   -> Decision: MANUAL_REVIEW | Quality: OVEREXPOSED | Status: PASSED (Match: True)

[Scenario 11] Sub-Resolution Image (Dimensions < 100x100 pixels)...
   -> Decision: MANUAL_REVIEW | Quality: LOW_RESOLUTION | Status: PASSED (Match: True)

================================================================================
SUMMARY: 11/11 Passed (100.0%) | Failures: 0
================================================================================
```

---

## 11. Test Track 9: CivicAI YOLO11n & Multi-Factor Verification Suite

To run the dedicated 5-scenario test suite validating the YOLO11 model, two-sided image-text validation, multi-factor duplicate scoring, conflict routing, and data preservation:

```powershell
# In workspace root (c:\Users\Lenovo\Desktop\CIVIC)
python backend/test_civic_ai_yolo11_validation.py
```

### The 5 Core Verification Scenarios Executed:
```
================================================================================
TEST SUITE: CivicAI YOLO11n Integration & Multi-Factor Verification
================================================================================

[Requirement 1] CivicAI_YOLO11n_best.pt Model Loading & Civic Hazard Detection...
   -> Detected Hazards: pothole, garbage, fallen_tree, streetlight, water_leak, road_crack, damaged_road_sign, graffiti, damaged_electrical_pole
   -> Status: PASSED

[Requirement 2] Two-Sided Image–Text Validation (Citizen Submission Side)...
   -> Matching Pothole Image: VERIFIED (Trust: 95.0%, is_verified: True)
   -> Mismatched Laptop Image: MANUAL_REVIEW (is_verified: False, Never Accepted as Verified)
   -> Status: PASSED

[Requirement 3] Two-Sided Image–Text Validation (Officer Resolution Side)...
   -> Valid Remediation Proof: VERIFIED (is_verified: True)
   -> Invalid / Unrelated Proof: MANUAL_REVIEW (is_verified: False, Flagged for Review)
   -> Status: PASSED

[Requirement 4] Multi-Factor Duplicate Detection & Citizen Data Integrity...
   -> Weights: Text (50%) + Proximity (35%) + Image (15%)
   -> High Agreement Incident (Score: 0.91 >= 0.85): Linked to Parent Ticket
   -> Parent impact_count Incremented, Priority & SLA Reassessed
   -> Citizen Complaints & Photos Fully Preserved
   -> Status: PASSED

[Requirement 5] Duplicate Conflict Routing & Decoupled Fraud Detection...
   -> Image Match + Location Conflict (>150m): MANUAL_REVIEW_CONFLICT (Decision: MANUAL_REVIEW)
   -> Auto-Merge Prevented: True | False Suspicious Accusation Avoided: True
   -> Reused Image Alone: MANUAL_REVIEW (Decoupled from SUSPICIOUS)
   -> Severe GPS Spoofing (>5km): SUSPICIOUS
   -> Status: PASSED

================================================================================
SUMMARY: 5/5 Requirements Validated Successfully!
================================================================================
```

---

## 12. Test Track 10: AI Vision Evidence Verification & Officer Media Streaming

### Overview & Objectives
Validates AI-powered multimodal image–text complaint verification using Hugging Face Qwen2.5-VL-3B-Instruct and Google Gemini Vision, plus officer dashboard audio range streaming.

### Automated Test Execution
Run both dedicated test suites from your virtual environment:

```powershell
# 1. Comprehensive verification & officer dashboard enhancements suite
python backend/test_all_enhancements.py

# 2. Evidence matching flow suite (matching pairs, mismatches, and pre-check API)
python backend/test_complaint_evidence_flow.py
```

### Manual Test Scenarios

#### Scenario 10.1: Matching Evidence Submission (Positive Path)
1. Log in as Citizen (`citizen@gmail.com` / `citizenpassword`).
2. Enter description: *"Large dangerous road crater and pothole near Indiranagar 100ft road"*.
3. Upload a photo of a road pothole or crater.
4. **Observe Pre-Validation**: The UI displays a green banner: `AI Vision Match Confirmed: Photo matches 'Potholes & Damaged Roads'`.
5. Click **Submit Grievance** ➔ Complaint is accepted with status `201 Created` and `is_valid: true`.

#### Scenario 10.2: Mismatched Evidence Submission (Blocked Path)
1. In the complaint form, enter description: *"Severe pothole on main road damaging car wheels"*.
2. Upload a photo depicting solid waste/garbage heaps or an indoor room.
3. **Observe Pre-Validation**:
   - The UI displays a red warning banner: `⛔ Evidence Mismatch — Submission Blocked`.
   - The primary submission button is disabled.
4. Attempting direct API submission (`POST /api/v1/complaints`) returns `HTTP 400 Bad Request` with:
   `"detail": "Evidence verification failed: Uploaded image does not match the complaint description..."`
5. The invalid complaint is **strictly barred from database persistence**.

#### Scenario 10.3: Ambiguous or Blurry Photo (Uncertain Path)
1. Upload a blurry, dark, or ambiguous photograph.
2. The UI displays an amber warning banner: `⚠️ Ambiguous or Unclear Evidence Photo`.
3. The citizen is provided two explicit actions:
   - **📸 Upload Clearer Photo**: Resets the photo file and re-triggers validation.
   - **🛡️ Flag for Manual Review & Submit**: Submits grievance with `verification_decision: MANUAL_REVIEW` for on-site officer inspection.

#### Scenario 10.4: Officer Dashboard Audio Partial Content Streaming
1. Sign in as BBMP Officer (`officer.bbmp@civicai.gov.in` / `officerpassword`).
2. Click on a complaint submitted with voice evidence (e.g., Complaint #1 or #133).
3. **Observe Audio Player**:
   - Embedded HTML5 `<audio>` player loads immediately with `Accept-Ranges: bytes`.
   - Browser scrub bar permits fast-forward and rewind without buffering stalls (HTTP 206 Partial Content).
   - Click **"Play in Tab ↗"** to verify direct stream playback in a standalone tab.

---

## 13. Edge Cases & Security Validation

| Security / Integrity Check | Test Action | Expected Safe Result |
|---|---|---|
| **Cross-Officer Tampering** | Log in as BWSSB Officer and try to transition a BBMP complaint | ❌ Returns `HTTP 403 Forbidden: Officer is not assigned to this complaint` |
| **Citizen Status Bypass** | Log in as Citizen and try to force status to `Resolved` | ❌ Returns `HTTP 400 Bad Request: Citizens can only close or reopen complaints` |
| **Duplicate Flooding** | Submit two identical complaints within 50m of each other | ℹ️ Multi-factor score $\ge 0.85 \implies$ links second complaint as duplicate, preserves child data, increments parent `impact_count` |
| **Duplicate Geo/Text Conflict** | Submit identical photo but pin $>150\text{m}$ away or conflicting description | ⚠️ Routes to `MANUAL_REVIEW_CONFLICT` (decision: `MANUAL_REVIEW`). Never auto-merges, never falsely marks suspicious |
| **Borderline Duplicate** | Submit complaint with composite duplicate score $0.60 \le \text{Score} < 0.85$ | ℹ️ Routes to `INCONCLUSIVE_REVIEW` as independent ticket for officer review |
| **Tampered / Recycled Image** | Submit a recycled photo from an older complaint without GPS spoofing | ℹ️ Gate 4 flags `is_reused_image = True` $\to$ Decision: `MANUAL_REVIEW` (decoupled from fraud) |
| **Severe GPS Spoofing** | Submit live device GPS $>5000\text{m}$ away from photo EXIF coordinates | 🚨 Gate 1 flags severe distance $\to$ Decision: `SUSPICIOUS` |
| **Citizen Semantic Mismatch** | Submit a complaint for "pothole" with a photo of garbage or indoor screen | ⛔ Pre-check blocks submission; backend returns `HTTP 400 Bad Request`, strictly barred from `VERIFIED` |
| **Officer Proof Mismatch** | Field officer submits an invalid or unrelated resolution proof photo | ⚠️ `verify_resolution_evidence` fails $\to$ Decision: `MANUAL_REVIEW`, `is_verified = False` recorded in audit trail |
| **Blurry / Dark Image** | Upload an unreadable, pitch-dark, or blurry photo | ℹ️ Returns `UNCERTAIN` $\to$ citizen can upload clearer photo or flag for manual review |
| **Audio Range Scrubbing** | Send HTTP `Range: bytes=0-100` to `/media-stream/{filename}` | ✅ Returns `HTTP 206 Partial Content` with `Content-Range: bytes 0-100/...` |
| **SLA Deadline Breach** | Wait for SLA duration to exceed policy limit | ⚠️ System automatically marks ticket `SLA Status: Breached` and flags `is_escalated = True` |

---

## 🏁 Testing Summary Checklist

- [ ] Citizen can log in and submit complaints in Kannada and English.
- [ ] AI automatically categorizes issue and routes to the correct Karnataka agency (**BBMP, BESCOM, BWSSB, BSWML**).
- [ ] Hugging Face Qwen2.5-VL / Gemini Vision validates photo matches complaint text (`MATCH`, `MISMATCH`, `UNCERTAIN`).
- [ ] CivicAI YOLO11n detects 9 municipal hazard classes with direct category matching.
- [ ] OpenCV verifies image quality (Laplacian blur variance, luminance, resolution).
- [ ] Multimodal Hard Gates evaluate EXIF GPS proximity, timestamp recency, semantic matching, and perceptual dHash reuse.
- [ ] Two-Sided Image–Text Validation strictly prevents invalid evidence from being accepted as verified on both citizen and officer submissions (`is_verified = False`).
- [ ] Multi-factor duplicate engine ($50\%$ Text, $35\%$ Proximity, $15\%$ Image) links tickets on incident agreement ($\ge 0.85$).
- [ ] Duplicate conflicts route to `MANUAL_REVIEW_CONFLICT` without auto-merging or false fraud flags.
- [ ] Reused image alone routes to `MANUAL_REVIEW`, reserving `SUSPICIOUS` for severe GPS spoofing ($> 5\text{km}$).
- [ ] Field officers can inspect evidence audit diagnostics, accept, progress, and submit photo resolution proof.
- [ ] Officer Dashboard streams audio voice recordings via HTTP 206 partial content.
- [ ] Citizen verification allows both 1-click approval (5-star rating) and reopen feedback loops.
- [ ] Admin dashboard displays GIS hotspot clustering and SLA compliance dials.
- [ ] Phase 16 ML early warning calculates SLA breach probability and 14-day grievance forecasts.
- [ ] AI-Powered Image-Text Verification suite (`python backend/test_all_enhancements.py`) executes 6/6 tests cleanly.
- [ ] Evidence Matching Flow suite (`python backend/test_complaint_evidence_flow.py`) executes 6/6 tests cleanly.
- [ ] CivicAI YOLO11n & Multi-Factor suite (`python backend/test_civic_ai_yolo11_validation.py`) executes 5/5 tests cleanly.
- [ ] Hard-Gate Evidence test suite (`python -m backend.test_evidence_gates`) executes 11/11 tests cleanly.
- [ ] 11-Fix Comprehensive Verification suite (`python backend/test_civic_fixes_verification.py`) executes 11/11 tests cleanly.
- [ ] Master integration test suite (`test_e2e.py`) executes 13/13 steps cleanly.
