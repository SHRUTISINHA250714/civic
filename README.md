# CivicAI Karnataka – Smart Civic Grievance Redressal System

An AI-powered multimodal civic grievance management platform built specifically for the State of Karnataka (Bengaluru). The system enables citizens to report complaints via text, native scripts (Kannada / Hinglish / English), voice, and geotagged imagery. It uses hosted vision, text and speech models (Groq, with Gemini as a backup), a custom YOLO11 hazard model run with ONNX Runtime, multimodal hard-gate evidence verification with two-sided image–text validation, NLP multilingual embeddings, multi-factor duplicate detection, and dynamic routing to assign tickets to the correct state civic authority and track resolution through SLA enforcement.

---

## 🏗️ How It Runs

```
Browser ── Next.js website (Vercel) ── FastAPI (Vercel, cle1) ── Neon Postgres (us-east-2)
                                          │                       complaints, users, photos, recordings
                                          ├─ Groq     text, photo checks, speech to text
                                          ├─ Gemini   backup for the same three
                                          └─ ONNX     built-in sentence and hazard models, last resort
```

* Setup steps for hosting are in [DEPLOYMENT.md](DEPLOYMENT.md).
* **Lists are paged** and carry only what a card shows; the full complaint loads when it is opened.
* **Duplicate checks** compare stored sentence embeddings instead of recomputing them.
* **PyTorch, Ultralytics and Scikit-Learn are no longer needed** to run the app. The models were converted to ONNX.
* Photos lose their embedded GPS and camera details once the evidence checks have read them.

---

## 🏛️ Connected Civic Authorities (4 Departments)

The platform is wired to four core municipal and utility agencies:

| Authority | Code | Domain & Scope |
|---|---|---|
| **Bruhat Bengaluru Mahanagara Palike** | `BBMP` | Roads, potholes, pavements, streetlighting, stormwater drains |
| **Bangalore Electricity Supply Company** | `BESCOM` | Power outages, dangerous exposed wiring, sparking transformers |
| **Bangalore Water Supply and Sewerage Board** | `BWSSB` | Broken water mains, water leakage, sewage overflow, contaminated supply |
| **Bengaluru Solid Waste Management Limited** | `BSWML` | Garbage blackspots, overflowing bins, uncollected waste, illegal waste burning |

---

## 🚀 Key System Features

* **Multilingual NLP Pipeline & Kanglish Boundary Precision**: Automatic detection of Kannada, Kanglish, Hinglish, and English with automated English translation and zero-shot grievance classification. Uses strict word boundaries to preserve genuine English containing Indian location names (e.g. "MG Road", "Indiranagar", "Koramangala") without false transliteration.
* **Deterministic Department Routing**: Rule-based precedence routing grievances accurately to the responsible Karnataka authority (potholes and road damage to BBMP `Potholes & Damaged Roads`, garbage and litter to BSWML, water and sewage to BWSSB, high-voltage power to BESCOM).
* **YOLO11 Hazard Detection (`civic_yolo11n.onnx`)**: Custom-trained civic hazard detection identifying 9 municipal classes (`pothole`, `garbage`, `fallen_tree`, `streetlight`, `water_leak`, `road_crack`, `damaged_road_sign`, `graffiti`, `damaged_electrical_pole`) along with photo quality diagnostics (evaluating blurriness via Laplacian variance, exposure levels, and resolution).
* **4-Gate Evidence Verification Engine**: Multi-gate validation preventing fraudulent submissions:
  1. *Geo*: Live device GPS cross-referenced against EXIF GPS coordinates ($\le 500\text{m}$ match, $\ge 5000\text{m}$ severe mismatch) with device accuracy radius.
  2. *Timestamp Freshness*: Rejects future timestamps ($> 10\text{m}$) and flags stale photos ($> 72\text{h}$).
  3. *Two-Sided Image–Text Validation*: Cross-evaluates images against text/category on both citizen submission and officer resolution (`verify_resolution_evidence`). Mismatches flag for manual review (`MANUAL_REVIEW`, `is_verified = False`), strictly barring invalid or unaligned evidence from being accepted as verified.
  4. *Duplicate Image & Decoupled Fraud Detection*: 64-bit perceptual hashing (`dHash`, Hamming distance $\le 4$) detects recycled photos across complaints, routing reused images to `MANUAL_REVIEW` while reserving `SUSPICIOUS` strictly for severe geospatial anomalies (GPS delta $> 5\text{km}$).
  * *Standardized Verification Badges*: Displays user-facing badges (*"Image matches complaint"* vs *"Image does not match complaint"*).
* **Multi-Factor Duplicate Complaint Detection**: Evaluates text similarity (50%), location proximity (35%), and image similarity (15%) within a 100m radius. Merges new reports into active parent incidents only when combined evidence supports the same incident. Conflicting evidence (e.g. matching image but location $>150\text{m}$ or conflicting text) routes to `MANUAL_REVIEW_CONFLICT` (never auto-merged, never marked suspicious). Borderline scores ($0.60 \le \text{Score} < 0.85$) route to `INCONCLUSIVE_REVIEW` as separate complaints. Citizen data and photos are fully preserved; duplicate linking increments parent `impact_count` and reassesses priority/SLAs.
* **Dynamic SLA Enforcement & Duration Tracking**: Priority-driven timers (Low: 72h, Medium: 48h, High: 24h, Critical: 12h) displaying explicit duration strings, live remaining time countdowns, dynamic red breach warning pills, and resolution compliance (*"Met SLA"* vs *"Breached SLA"*).
* **Bilingual Officer Operations**: Field officers view dual clearly-labeled sections: *"Original Complaint"* (verbatim citizen text + native audio player) and *"English Translation"* (normalized operational triage), with separate inspection of *"Citizen Evidence (Original)"* vs *"Officer Repair Verification (Completed)"*.
* **Citizen Proof Verification & Instant UI Sync**: Citizens inspect officer resolution proof photos to approve closure (with 1–5 star ratings) or trigger automated re-dispatch, with immediate local state synchronization hiding the verification prompt once completed.
* **High-Performance Citizen Dashboard**: Decoupled complaint loading from nearby geo-queries combined with backend SQLAlchemy eager loading (`joinedload` / `selectinload`), eliminating N+1 queries.
* **Security & Session Persistence**: Interactive password visibility toggles (`Eye`/`EyeOff`) and dual-storage fallback (`tokenStorage.ensureSession`) preventing logout drops on page refreshes.
* **Voice Complaints**: A recording is turned into text the citizen can correct before submitting. Officers can still play the original.
* **Planning & Forecasts**: Expected complaint volume, wards to watch and the risk of delay, calculated from the historical grievance records.

---

## 🔄 Recent Updates & Changelog

### December 2026 — Speed, Free Hosting & Redesign
1. **Faster loading**: paged lists, grouped dashboard queries, new database indexes and stored embeddings.
2. **AI providers**: Groq with Gemini as a backup replaces the Hugging Face Qwen integration described in the October entries. `VISION_PROVIDER` and `HF_TOKEN` are no longer used.
3. **Speech to text** for voice complaints.
4. **Possible duplicates ask the citizen** whether it is the same problem, instead of only linking near-certain matches.
5. **New interface** for citizens, officers and administrators, on desktop and mobile.
6. **Access rules**: complaints are visible only to those involved, public registration creates citizens only, and sign-in and AI requests are rate limited.
7. **Alembic migrations** replace the `migrate_*.py` scripts.

### October 2026 — AI-Powered Vision Verification & Officer Audio/Proof Streaming
1. **Hugging Face Qwen2.5-VL-3B-Instruct Integration**: Integrated multimodal complaint verification using Hugging Face Inference Provider router (`Qwen/Qwen2.5-VL-3B-Instruct`), supporting base64 encoding, structured prompt generation, and strict JSON verification outputs.
2. **Dual-Model Vision Architecture (`VISION_PROVIDER="both"`)**: Kept both Hugging Face Qwen2.5-VL and Google Gemini Multimodal Vision integrated simultaneously with seamless fallback to `CivicAI_YOLO11n_best.pt` + SentenceTransformers + OpenCV diagnostics. Toggle between `both`, `qwen`, and `gemini` via `.env`.
3. **Structured Verification Output Contract**: Returns `MATCH`, `MISMATCH`, or `UNCERTAIN` alongside detected municipal defect, confidence score, and clear explanations.
4. **Pre-Submission Validation & Decision Flow**:
   - `MATCH`: Normal submission continues.
   - `MISMATCH`: Blocks submission (HTTP 400) and displays clear explanation of mismatch.
   - `UNCERTAIN`: Warns user about ambiguous/blurry evidence, offering options to upload a clearer photo or flag for manual review.
5. **Officer Dashboard Audio Streaming with HTTP 206 Partial Content**: Added standard HTTP `Range` request handling to `/api/v1/complaints/media-stream/{filename}`, allowing seamless seeking and playback of `.webm` and `.wav` voice notes across all browsers.
6. **Dynamic React Audio Keying & Proof Gallery**: Implemented dynamic key re-mounting on the officer audio player, direct tab play links, and verification status badges on citizen proof photos.
7. **Automated Verification Test Suite**: Added `backend/test_all_enhancements.py` and `backend/test_complaint_evidence_flow.py` covering matching pairs, mismatches, blurry images, indoor screens, and audio range streaming.

### October 2026 — CivicAI YOLO11n Integration & Multi-Factor Verification
1. **Custom Civic YOLO11 Model (`CivicAI_YOLO11n_best.pt`)**: Upgraded from generic COCO to dedicated civic hazard model identifying 9 municipal classes (`pothole`, `garbage`, `fallen_tree`, `streetlight`, `water_leak`, `road_crack`, `damaged_road_sign`, `graffiti`, `damaged_electrical_pole`).
2. **Two-Sided Image–Text Validation**: Validates image content against complaint description on both citizen submission and officer resolution (`verify_resolution_evidence`), flagging mismatches as `MANUAL_REVIEW` and setting `is_verified = False` (never accepting invalid evidence as verified).
3. **Multi-Factor Duplicate Complaint Detection**: Evaluates description similarity ($50\%$), location proximity ($35\%$), and image similarity ($15\%$) together. Links to active parent incidents only when combined evidence supports the same incident.
4. **Conflict & Inconclusive Duplicate Routing**: Conflicting evidence (e.g. matching image but location $>150\text{m}$ or conflicting text) routes to `MANUAL_REVIEW_CONFLICT` without auto-merging or false fraud flagging. Inconclusive scores ($0.60 \le \text{score} < 0.85$) route to `INCONCLUSIVE_REVIEW` as separate complaints.
5. **Data Preservation & Multi-Reporter Escalation**: Citizen reports and photos are preserved; duplicate linking increments parent's `impact_count` and triggers priority/SLA reassessment.
6. **Decoupled Fraud Detection**: Reused image alone routes to `MANUAL_REVIEW`, reserving `SUSPICIOUS` strictly for severe GPS spoofing ($> 5\text{km}$).

### October 2026 — 11 Platform Fixes & Operational Enhancements
1. **Password Visibility Toggle**: Interactive `Eye` / `EyeOff` icons on password and confirm-password fields in `/login` and `/register`.
2. **Citizen Dashboard Performance Optimization**: Decoupled primary complaint fetching from secondary nearby geolocation scans, powered by SQLAlchemy eager loading (`joinedload` on category, department, officer, user and `selectinload` on images).
3. **Deterministic Department Routing**: Rule-based priority guard mapping potholes & road damage (including MG Road complaints) strictly to BBMP `Potholes & Damaged Roads`, and garbage/waste strictly to BSWML.
4. **Kanglish vs. Genuine English Detection Fix**: Token word-boundary matching (`\b[a-zA-Z]+\b`) preserving genuine English text with Indian location entities as `en` without false Indic transliteration.
5. **Dual-Storage Session Persistence on Refresh**: Integrated `tokenStorage.ensureSession(expectedRole)` with `localStorage` + `sessionStorage` fallback, preventing premature logouts on browser refresh.
6. **Comprehensive SLA Duration, Remaining Time & Resolution Status**: Computed `sla_duration_str` (e.g. "12h (Critical)"), live `time_remaining_str`, resolution status (*"Met SLA"* vs *"Breached SLA"*), and dynamic breach warning badges.
7. **Multimodal Duplicate Detection Guard**: Evaluates image evidence *before* duplicate clustering, rejecting complaints with mismatched images (`image_semantic_status == "MISMATCH"`) from linking to existing tickets.
8. **Officer Dashboard Dual Translation Display**: Replaced single text display with dual, clearly-labeled cards for *"Original Complaint"* and *"English Translation"*.
9. **Standardized Image-Complaint Verification Badges**: Exposed `image_verification_result` (*"Image matches complaint"* vs *"Image does not match complaint"*) across complaint cards and audit panels.
10. **Officer Repair Verification Image Separation**: Distinct categorization and UI display of *"Citizen Evidence (Original)"* vs *"Officer Repair Verification (Completed)"*.
11. **Citizen Resolution Verification UI Synchronization**: Instant local state update upon submitting resolution approval/rejection, hiding the "Verify Resolution" action button once completed.

### Infrastructure & Architectural Baseline
* **Database Migration to Neon (Cloud PostgreSQL)**: Serverless cloud PostgreSQL with SSL enforcement (`sslmode=require`), connection pooling (`pool_pre_ping`, `pool_recycle`), and 3-attempt startup retry backoff.
* **Translated-Text Embedding for Spatial Duplicate Detection**: Generated SentenceTransformer embeddings strictly on translated English text across Kannada, Kanglish, Hinglish, and English submissions.
* **Longest-First Multi-Word Kannada Phrase Matching**: Offline local dictionary evaluates multi-word phrases first before token lookup.
* **1:1 Taxonomy & Database Category Parity**: Synchronized all 47 standardized categories between database seeder and AI taxonomy.
* **Compulsory Photographic Evidence & Address Context**: Mandatory image upload enforcement at frontend validation and backend API entry, paired with typed street address / landmark input.

---

## 🔑 Default Test Accounts & Credentials

All default test accounts are seeded via `python -m backend.app.seed`. **They are for local use: change these passwords before hosting the app** (see [DEPLOYMENT.md](DEPLOYMENT.md)).

| Role | Name | Email | Password | Primary Dashboard |
|---|---|---|---|---|
| 👑 **System Administrator** | Karnataka Admin | `admin@civicai.gov.in` | `adminpassword` | [`/admin/dashboard`](http://localhost:3000/admin/dashboard) |
| 👤 **Citizen User** | Rahul Sharma | `citizen@gmail.com` | `citizenpassword` | [`/citizen/dashboard`](http://localhost:3000/citizen/dashboard) |
| 🚧 **BBMP Officer** | Rajesh Kumar | `officer.bbmp@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |
| ⚡ **BESCOM Officer** | Manjunath Swamy | `officer.bescom@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |
| 🚰 **BWSSB Officer** | Anil Gowda | `officer.bwssb@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |
| 🗑️ **BSWML Officer** | Sunitha Murthy | `officer.bswml@civicai.gov.in` | `officerpassword` | [`/officer/dashboard`](http://localhost:3000/officer/dashboard) |

---

## 🛠️ Prerequisites

* **PostgreSQL**: Neon serverless cloud PostgreSQL database (recommended) or local PostgreSQL instance (v12+) running on `localhost:5432`.
* **Python**: Version 3.12.
* **Node.js**: Node.js (v20.9+) and `npm`.

---

## 💻 Quick Start Guide

### 1. Backend Setup (FastAPI)

1. Copy `.env.example` to `.env` and fill it in. Set `DATABASE_URL` (pointing to Neon serverless cloud PostgreSQL or local Postgres):
   ```env
   DATABASE_URL=postgresql://<user>:<password>@<neon-hostname>/civic_karnataka?sslmode=require
   ```
   *(Note: If using local PostgreSQL as developer fallback: `postgresql://user:password@localhost:5432/civic_karnataka` after running `CREATE DATABASE civic_karnataka;`)*
2. Open a terminal in the root project folder:
   ```powershell
   # Create and activate virtual environment (Windows PowerShell)
   python -m venv venv
   .\venv\Scripts\activate

   # Install dependencies
   pip install -r backend/requirements.txt

   # Create or update the tables
   python -m alembic -c backend/alembic.ini upgrade head

   # Seed database with the 4 Karnataka departments, wards, and officers
   python -m backend.app.seed

   # Start FastAPI dev server
   uvicorn backend.app.main:app --reload
   ```
3. Backend API runs at **`http://127.0.0.1:8000`**.
4. Interactive Swagger API Docs: **`http://127.0.0.1:8000/docs`**.

### 2. Frontend Setup (Next.js 16 + Turbopack)

1. Open a second terminal and navigate to `frontend`:
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
2. Frontend portal runs at **`http://localhost:3000`**.

---

## 🧪 Testing & Verification

* **API Tests** (use a separate test database, they create records):
  ```powershell
  python -m pytest backend/tests -q
  ```
* **Interactive Manual Testing Guide**: Full 8-track walkthrough in [TESTING_GUIDE.md](TESTING_GUIDE.md).
* **Complete System Documentation & Architecture**: [PROJECT_DOCUMENTATION.md](PROJECT_DOCUMENTATION.md).
* **17-Phase Implementation Blueprint**: [phases.md](phases.md).
* **AI-Powered Image-Text Verification & Enhancements Suite (All Tests)**:
  ```powershell
  python backend/test_all_enhancements.py
  ```
* **Complaint Evidence Matching Flow Test Suite**:
  ```powershell
  python backend/test_complaint_evidence_flow.py
  ```
* **CivicAI YOLO11n & Multi-Factor Verification Suite (5 Scenarios)**:
  ```powershell
  python backend/test_civic_ai_yolo11_validation.py
  ```
* **11-Fix Comprehensive Verification Suite**:
  ```powershell
  python backend/test_civic_fixes_verification.py
  ```
* **Automated Evidence Hard Gates Test Suite (11 Scenarios)**:
  ```powershell
  python -m backend.test_evidence_gates
  ```
* **Automated End-to-End Test Suite (Phase 1–17)**:
  ```powershell
  python backend/test_e2e.py
  ```
* **Multilingual & Kanglish Duplicate Detection Tests**:
  ```powershell
  python backend/test_kanglish_duplicate.py
  python backend/test_multilingual_duplicate.py
  ```
* **Phase 10 Duplicate Prevention & Impact Tracking Suite**:
  ```powershell
  python backend/test_phase10_duplicate_ux.py
  ```
* **Frontend Production Build Verification**:
  ```powershell
  cd frontend
  npm run build
  ```


  Setup on Mac :
    python3 -m venv venv
    source venv/bin/activate
    pip install -r backend/requirements.txt
    python -m alembic -c backend/alembic.ini upgrade head
    python -m backend.app.seed
    uvicorn backend.app.main:app --reload