# Changelog

## December 2026

**Kannada, email and fairer closing**
- Citizen pages can be switched to Kannada, including notifications, categories and deadlines.
- Email support: confirming the address, "forgot password" and complaint updates. It switches on when an SMTP account is set.
- Officers can no longer close a complaint. Only the citizen can, after seeing proof of the work.
- A citizen can no longer withdraw a complaint that other people have joined, because that also closed their reports.
- Inactive officers cannot sign in, and their open complaints move to colleagues on duty.
- The public pages wake the server when they open, so the first sign-in is faster.

**Live on Vercel**
- The website and API run on Vercel's free plan, with the database, photos and recordings in Neon.
- Settings, migrations and a data preparation script are included. See [DEPLOYMENT.md](DEPLOYMENT.md).

**Speed**
- Complaint lists are paged and light. Dashboard queries are grouped, and new indexes support them.
- Duplicate checks use stored embeddings.
- PyTorch, Ultralytics, OpenCV and Scikit-Learn are no longer needed. The two models run on ONNX Runtime.

**AI**
- Groq and Gemini cover for each other for text, photo checks and speech. They replace the Hugging Face Qwen integration, so `VISION_PROVIDER` and `HF_TOKEN` are no longer used.
- Recordings are turned into text that the citizen checks before sending. Silent or unclear recordings no longer produce invented text.
- Forecasts use real records instead of Random Forest models. `/predictive/train`, `/predictive/hotspots` and `/predictive/forecast` are gone.

**Complaints**
- Citizens are asked about possible duplicates instead of only near-certain ones being linked.
- A photo that does not match can be confirmed and sent for an officer to decide, instead of being blocked.
- Several wordings now reach the right department, such as wasted water, electrical boxes and mosquitoes.
- One notice per overdue complaint, and a further one at each escalation level.

**Access**
- Complaints are visible only to those involved. Public registration creates citizens only.
- Sign-in, submissions and AI requests have hourly limits. Location and camera details are removed from stored photos.

**Interface**
- Citizen, officer and administrator pages were redesigned for desktop and mobile, with notifications.

## Earlier entries

These describe the app as it was at the time. Some of it has been replaced since.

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
