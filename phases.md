# 🌳 CivicAI Karnataka — Project Phases Architecture & Execution Flowcharts

> This describes the 17 phases the project was built in, updated to how each part works now. For the current reference, see [PROJECT_DOCUMENTATION.md](PROJECT_DOCUMENTATION.md).

This document decomposes the complete **Karnataka AI-Powered Civic Grievance Platform** into **17 sequential and modular phases**. It provides:
1. **Master Project Phases Tree Flowchart** illustrating inter-phase relationships and data flow.
2. **Individual Phase Deep Dives**, each featuring a **dedicated internal logic flowchart**, **how it works (short operational description)**, **key files & technologies**, and **inputs/outputs**.

---

## 🗺️ Master Project Phases Tree Flowchart

```mermaid
flowchart TD
    subgraph Foundation ["🏗️ FOUNDATION & CORE SETUP"]
        P1["Phase 1: Requirements & Domain Modeling"]
        P2["Phase 2: Modular Architecture & Skeleton"]
        P3["Phase 3: Database & RBAC Auth (JWT)"]
        P4["Phase 4: Civic Agencies"]
        
        P1 --> P2
        P2 --> P3
        P3 --> P4
    end

    subgraph Intake ["📥 CITIZEN INTAKE & INGESTION"]
        P5["Phase 5: Multimodal Complaint Collection"]
        P6["Phase 6: Preprocessing & Translation Pipeline"]
        
        P4 --> P5
        P5 --> P6
    end

    subgraph AIIntelligence ["🧠 MULTIMODAL AI INTELLIGENCE LAYER"]
        P7["Phase 7: NLP Classification & Priority"]
        P8["Phase 8: Photo Analysis"]
        P9["Phase 9: Multimodal Evidence Trust Scoring"]
        P10["Phase 10: Spatial & Semantic Duplicate AI"]
        
        P6 --> P7
        P5 --> P8
        P7 --> P9
        P8 --> P9
        P9 --> P10
    end

    subgraph Operations ["⚙️ SMART ROUTING & FIELD OPERATIONS"]
        P11["Phase 11: Karnataka Smart Agency Routing"]
        P12["Phase 12: Field Officer Operational Workflow"]
        P13["Phase 13: Citizen Verification & Reopen Loop"]
        P14["Phase 14: SLA Tracking & Escalation Engine"]
        
        P10 --> P11
        P11 --> P12
        P12 --> P13
        P11 --> P14
        P12 --> P14
        P13 -->|Reopened| P12
    end

    subgraph Analytics ["📊 ANALYTICS, ML & DEPLOYMENT"]
        P15["Phase 15: GIS Mapping & Admin Analytics"]
        P16["Phase 16: Forecasts & Delay Risk"]
        P17["Phase 17: Security, Testing & Deployment"]
        
        P12 --> P15
        P14 --> P15
        P15 --> P16
        P16 --> P17
    end

    classDef foundation fill:#1e293b,stroke:#3b82f6,stroke-width:2px,color:#f8fafc;
    classDef intake fill:#0f172a,stroke:#06b6d4,stroke-width:2px,color:#f8fafc;
    classDef ai fill:#1e1b4b,stroke:#8b5cf6,stroke-width:2px,color:#f8fafc;
    classDef ops fill:#064e3b,stroke:#10b981,stroke-width:2px,color:#f8fafc;
    classDef analytics fill:#312e81,stroke:#ec4899,stroke-width:2px,color:#f8fafc;

    class P1,P2,P3,P4 foundation;
    class P5,P6 intake;
    class P7,P8,P9,P10 ai;
    class P11,P12,P13,P14 ops;
    class P15,P16,P17 analytics;
```

---

## 🔍 Phase-by-Phase Breakdown & Internal Tree Flowcharts

---

### Phase 1: Requirements, Domain Modeling & Specifications

#### Flowchart
```mermaid
flowchart LR
    A["Civic Problem Analysis"] --> B["Identify Key Actors\n(Citizen, Officer, Admin)"]
    B --> C["Define 47 Standard\nCivic Categories"]
    C --> D["Map Karnataka Agencies\n(BBMP, BESCOM, BWSSB, BSWML)"]
    D --> E["Establish Complaint Lifecycle\n(Registered ➔ Resolved ➔ Closed)"]
```

#### How It Works (Short Description)
* Establishes the municipal boundaries, roles, and grievance classifications for Bengaluru and Karnataka.
* Identifies 3 primary roles (**Citizen**, **Field Officer**, **System Admin**) and establishes 47 civic categories across roads, waste, water and electricity.
* Specifies the full ticket lifecycle state machine and data retention requirements.
* **Key Files / Specs**: Domain rules in `PROJECT_DOCUMENTATION.md` & `backend/app/models/`.

---

### Phase 2: System Architecture & Modular Codebase Skeleton

#### Flowchart
```mermaid
flowchart TD
    Client["Next.js 16 Client Portal\n(App Router + Tailwind)"] 
    API["FastAPI Asynchronous Gateway\n(ASGI + CORS + Router Specs)"]
    Storage["Storage & Engine Mounts\n(Uploads + ONNX Models)"]
    
    Client <-->|REST API / JSON| API
    API --> Storage
```

#### How It Works (Short Description)
* Constructs a clean separation between the frontend single-page web app and the asynchronous backend API.
* Sets up CORS policies, environment configurations (`config.py`), central routing `/api/v1`, static media upload folders, and global error handling middleware.
* **Key Files**: `backend/app/main.py`, `backend/app/core/config.py`, `frontend/package.json`.

---

### Phase 3: Database, Users & Role-Based Access Control (RBAC)

#### Flowchart
```mermaid
flowchart TD
    User["User Registration / Login\n(Password Visibility Toggle: Eye / EyeOff)"] --> Auth["Auth Router\n(/api/v1/auth)"]
    Auth --> Hash["Bcrypt Password Hashing\n& Verification"]
    Hash --> JWT["Generate Signed\nJWT Bearer Token"]
    JWT --> Storage["Dual-Storage Client Session\n(localStorage + sessionStorage Fallback)\ntokenStorage.ensureSession(expectedRole)"]
    Storage --> Guards["FastAPI Role Dependencies\n(get_current_active_user)"]
    Guards --> DB[(Neon Serverless Cloud PostgreSQL\nusers, roles, officers, complaints)]
    DB --> Pool["Connection Pool & SSL Engine\npool_pre_ping, pool_recycle=240s,\nsslmode=require, 3-Attempt Startup Retry"]
```

#### How It Works (Short Description)
* Implements relational schema management using SQLAlchemy 2.0 with **Neon serverless cloud PostgreSQL** as the primary production-grade database, with local PostgreSQL retained as a developer fallback.
* Enforces SSL encryption (`sslmode=require`), connection pooling resilience (`pool_pre_ping=True`, `pool_recycle=240`, and a smaller pool when hosted), and an automated 3-attempt exponential startup retry to handle serverless cold starts gracefully.
* Secures citizen and officer identity with Bcrypt password hashing and OAuth2 JWT tokens.
* **Password Visibility Toggle**: Interactive `Eye` / `EyeOff` toggles on all password and confirm-password fields across login and registration interfaces (`/login`, `/register`) to eliminate typing mistakes while maintaining security.
* **Robust Session Persistence**: Client-side dual-storage fallback (`localStorage` + `sessionStorage`) with `tokenStorage.ensureSession(expectedRole)` to guarantee zero session loss, eliminating premature logout redirects when users refresh their browser on Citizen and Officer dashboards.
* Enforces role-based permissions: Citizens can only access their own filings, Officers access assigned field cases, and Admins oversee city-wide operations.
* **Key Files**: `frontend/src/app/login/page.tsx`, `frontend/src/app/register/page.tsx`, `frontend/src/lib/api.ts`, `backend/app/models/user.py`, `backend/app/core/database.py`, `backend/app/routers/auth.py`, `backend/test_neon_connection.py`.

---

### Phase 4: Karnataka Geography & Civic Agency Master Model

#### Flowchart
```mermaid
flowchart TD
    Seed["Database Seeder\n(seed.py)"] --> Agencies["Initialize 4 State Civic Authorities\n(BBMP, BESCOM, BWSSB, BSWML)"]
    Agencies --> Categories["Map 47 Standard Categories\n(1:1 Parity with AI Hierarchy)"]
    Categories --> Staff["Seed Pre-assigned Department Officers\n(Least-Load Balancing Ready)"]
```

#### How It Works (Short Description)
* Seeds the spatial and departmental administrative hierarchy of Karnataka and Bengaluru across the **4 core municipal authorities**:
  1. **BBMP** (*Bruhat Bengaluru Mahanagara Palike*) &rarr; Roads, potholes, footpaths, stormwater drains (`Rajakaluves`), municipal streetlights, trees, lakes, and parks.
  2. **BESCOM** (*Bangalore Electricity Supply Company*) &rarr; Power outages, voltage fluctuations, sparking transformers, snapped wires, and electric utility poles.
  3. **BWSSB** (*Bangalore Water Supply and Sewerage Board*) &rarr; Water supply failures, pipe bursts, contaminated drinking water, and sewage/manhole overflows.
  4. **BSWML** (*Bengaluru Solid Waste Management Limited*) &rarr; Door-to-door collection delays, garbage blackspots, overflowing bins, open trash burning, and C&D waste.
* Enforces **1:1 parity across 47 standardized civic categories** between database records (`complaint_categories`) and code taxonomy (`CATEGORY_HIERARCHY`), resolving historical category drift.
* Creates one demo officer for each department. Administrators can add more.
* **Key Files**: `backend/app/seed.py`, `backend/app/models/department.py`, `backend/app/services/ai.py`.

---

### Phase 5: Citizen Multimodal Complaint Collection

#### Flowchart
```mermaid
flowchart TD
    Citizen["Citizen Input Screen"] --> Forms["Multimodal Form Inputs"]
    Forms --> Photo["Camera / Photo Upload\n(Compulsory Evidence)"]
    Forms --> Addr["Typed Street Address\n(Additional Location Context)"]
    Forms --> GPS["Device GPS Geolocation\n+ Leaflet Map Pin (Live GPS)"]
    Forms --> Text["Text Description (Optional)\n(Kannada / English / Hinglish)"]
    Forms --> Audio["Voice Audio Capture (Optional)\n(Turned into text the citizen can correct)"]
    Photo --> Payload["Multipart Form Submit\nPOST /api/v1/complaints"]
    Addr --> Payload
    GPS --> Payload
    Text --> Payload
    Audio --> Payload
    Payload --> Storage["Audio & Media Storage\n(Preserve Original Audio Clip & Translated Text for Officers)"]
```

#### How It Works (Short Description)
* Provides a citizen-facing portal (`/citizen/dashboard`) supporting multimodal inputs:
  1. **Mandatory Evidence Photo**: Photographic evidence is compulsory for AI verification and hard-gate checks. Submissions without image evidence are rejected at both frontend validation and backend API entry.
  2. **Typed Street Address & Live GPS**: Citizens can type street addresses or landmarks as additional location context while keeping high-precision device GPS capture and Leaflet interactive map pinning unchanged.
  3. **Optional Text & Multilingual Voice**: Text descriptions and voice notes are optional. If text is omitted, the system falls back gracefully to voice transcriptions or structured photo evidence markers.
  4. **Multilingual Audio Preservation**: The original audio recording is securely saved and linked (`audio_url`). Field officers can read the normalized translated text and listen directly to the original citizen audio clip in the Officer Dashboard.
  5. **Citizen Dashboard Performance Optimization**: Solved citizen dashboard loading delays by decoupling primary complaint retrieval from heavy secondary nearby geolocation scans. The backend `GET /api/v1/complaints` leverages SQLAlchemy eager loading (`joinedload` on `category`, `category.department`, `assigned_officer`, and `user`, plus `selectinload` on `images`), eliminating N+1 database queries and enabling instantaneous complaint rendering.
* **Key Files**: `frontend/src/app/citizen/dashboard/page.tsx`, `frontend/src/app/officer/dashboard/page.tsx`, `backend/app/routers/complaints.py`.

---

### Phase 6: Preprocessing & Multilingual Translation Pipeline

#### Flowchart
```mermaid
flowchart TD
    Raw["Raw Input Description\n(Text or Speech Audio)"] --> Detect["Language Detection & Kanglish Guard\n(langdetect + Indic Marker Dictionary)"]
    Detect --> Check{"Verified English > 0.95 &\nZero Indic Markers?"}
    Check -->|No - Needs Translation| Tier1["Tier 1: Groq or Gemini,\nthen Google Translate"]
    Check -->|Yes - True English| Clean["Sanitization & Text Normalization"]
    Tier1 --> ScriptCheck{"Translation Succeeded &\nZero Residual Kannada Script?"}
    ScriptCheck -->|Yes| Clean
    ScriptCheck -->|No / Offline| Tier2["Tier 2: Local Indic Civic Normalizer\n• Longest-First Multi-Word Phrase Matching\n• Stemming & Script Removal"]
    Tier2 --> Clean
    Clean --> DualStore["Dual-Field Preservation in DB:\n• original_description = Citizen Verbatim Text\n• description = Normalized English Translation"]
    DualStore --> Downstream["Feed to NLP Embeddings, Duplicate AI & Officer Queues"]
```

#### How It Works (Short Description)
* Employs an intelligent **2-tier translation and transliteration pipeline** designed specifically for Karnataka's linguistic diversity (Kannada script, Romanized Kanglish, Hinglish, English):
  1. **High-Precision Kanglish / Hinglish Detection Guard**: Prevents Romanized vernacular text from bypassing translation due to false-positive English detection (`langdetect` English confidence must exceed 0.95 with zero Indic marker words).
  2. **Kanglish vs. Genuine English Boundary Precision**: Uses strict word-boundary token matching (`\b[a-zA-Z]+\b`) and a curated Indic lexicon. Genuine English text mentioning local Karnataka locations (e.g., *"There are potholes on MG Road in Bengaluru"*, *"Indiranagar"*, *"Koramangala"*) is accurately preserved as English (`en`) and protected from false Kanglish corruption, while genuine Romanized Kannada (*"roaddalli thumba gundi ide"*) is accurately detected and normalized.
  3. **Tier-1 Online Translation**: Groq translates, with Gemini and then Google Translate as backups.
  4. **Tier-2 Offline Local Dictionary Fallback**: Evaluates longest multi-word Kannada phrases first (e.g. `"ಬೀದಿ ದೀಪ"` &rarr; `"streetlight"`, `"ರಸ್ತೆ ಹಾಳಾಗಿದೆ"` &rarr; `"road is completely damaged"`) before single tokens, eliminating residual native script.
* **Dual-Field Non-Destructive Storage**: Preserves the citizen's original statement verbatim in `original_description` while storing the normalized English text in `description` for AI classification, vector embeddings, and field officer presentation.
* **Key Files**: `backend/app/services/ai.py` (`translate_text`, `is_kanglish_or_indic_text`), `backend/test_kanglish_duplicate.py`, `backend/test_multilingual_duplicate.py`, `backend/test_multiword_phrase_translation.py`.

---

### Phase 7: AI Classification & Priority Prediction Engine

#### Flowchart
```mermaid
flowchart TD
    Text["Normalized English Description"] --> ST["SentenceTransformer Model\n(all-MiniLM-L6-v2)"]
    ST --> Embed["384-Dim Semantic Embedding Vector"]
    Embed --> Sim["Cosine Similarity Matrix against\n47 Category Class Anchors"]
    Sim --> TopClass["Predicted Complaint Category\n+ Confidence Score (0.0-1.0)"]
    
    Text --> EmCheck{"Emergency Override Signals?\n(Fire, Live Wires, Flooding, Injury Risk)"}
    EmCheck -->|Yes - Life/Safety Hazard| EmCrit["CRITICAL Priority Override\n(24h deadline)"]
    
    EmCheck -->|No| Hybrid["Explainable Hybrid Score Engine\n• 35% Category Risk\n• 25% Emergency Signals\n• 20% Impact / Duplicate Count\n• 10% Situation Context\n• 10% AI / Evidence Confidence"]
    TopClass --> Hybrid
    Hybrid --> Priority["Calculated Priority Level:\nCritical (>=0.75) | High (>=0.52) | Medium (>=0.30) | Low (<0.30)"]
    Priority --> Display["Show 'Reported by X people'\nElevate Parent Priority on Linked Reports"]
```

#### How It Works (Short Description)
* Uses SentenceTransformer (`all-MiniLM-L6-v2`) to produce 384-dimensional dense semantic embeddings of the normalized English complaint text.
* Classifies the text into one of **47 standardized civic categories** by calculating maximum cosine similarity against pre-computed category anchor vectors.
* **Deterministic Department Routing Rules & Domain Overrides**: Implements strict precedence rules before vector similarity to prevent misclassifications:
  1. **Roads & Potholes &rarr; BBMP**: Keywords like *"pothole"*, *"crater"*, *"sinkhole"*, *"damaged road"*, *"broken asphalt"* (including landmark-heavy complaints such as *"There are potholes on MG Road in Bengaluru"*) are deterministically classified under BBMP `Potholes & Damaged Roads`.
  2. **Solid Waste & Litter &rarr; BSWML**: Keywords like *"garbage"*, *"trash"*, *"dump"*, *"debris"*, *"rubbish"* route strictly to BSWML categories (`Door-to-Door Garbage Not Collected` or `Illegal Roadside Waste Dumping`).
  3. **Water Supply & Sewerage &rarr; BWSSB**: Keywords like *"pipe burst"*, *"water supply"*, *"manhole"*, *"sewage"* route to BWSSB.
  4. **Streetlights vs. Power Grid**: Municipal illumination faults route to BBMP streetlighting, while high-voltage line snapped, sparking transformers, or grid power outages route to BESCOM.
* **Explainable Hybrid Priority Score (0.0 - 1.0)**: Computes priority using an objective 5-factor weighted formula:
  1. **35% Category Baseline Risk**: Inherited from departmental risk weighting (high-voltage electricity, sewer collapses, water contamination vs. cosmetic issues).
  2. **25% Emergency Signal Score**: Detected hazard keywords (sparks, fumes, sinkhole, toxic, collapsing, explosion).
  3. **20% Duplicate / Citizen Impact Count**: Multi-reporter escalation ($\text{score} = \min(1.0, 0.20 \times \text{impact\_count})$). Displays *"Reported by X people"* on UI cards and automatically elevates parent priority when additional citizens report the same issue.
  4. **10% Situation Context**: Sensitive location modifiers (proximity to hospitals, schools, metro stations, arterial highways, or junctions).
  5. **10% AI / Evidence Confidence**: Model certainty and image verification agreement score.
* **Strict Emergency Priority Overrides**: Submissions indicating immediate life-safety hazards (e.g. `fire`, `live wire / electrocution`, `severe flash flooding / drowning`, or `injury risk / open trench`) bypass scoring and are set to `Critical` priority (24h deadline).
* **Key Files**: `backend/app/services/ai.py` (`classify_complaint`, `predict_priority`), `backend/app/routers/complaints.py`.

---

### Phase 8: Photo Analysis

#### Flowchart
```mermaid
flowchart TD
    Img["Uploaded photo"] --> Quality["Quality check\n(blur, light, size)"]
    Img --> Meta["Photo details\n(GPS and time taken)"]
    Img --> Hosted["Gemini, with Groq as backup\n'Does this photo show the reported problem?'"]
    Img --> Yolo["Built-in YOLO11 model\n(9 kinds of hazard)"]
    Hosted --> Verdict["MATCH / MISMATCH / UNCERTAIN"]
    Yolo -->|No hosted answer| Verdict
    Quality --> Next["Phase 9: evidence checks"]
    Meta --> Next
    Verdict --> Next
```

#### How It Works (Short Description)
* A hosted vision model compares the photo with the description. Gemini is asked first, then Groq.
* The built-in model `civic_yolo11n.onnx` finds potholes, garbage, fallen trees, streetlights, water leaks, road cracks, damaged signs, graffiti and damaged electric poles. It decides when no hosted model answers.
* Quality limits: blur score below 25, brightness below 25 or above 245, or a side under 100 px.
* Answers are remembered per photo, so checking and then submitting does not use the AI twice.
* **Key Files**: `backend/app/services/ai_gateway.py`, `backend/app/services/evidence.py`, `backend/app/services/onnx_models.py`.

---

### Phase 9: Hard-Gate Multimodal Evidence Verification & Trust Scoring Engine

#### Flowchart
```mermaid
flowchart TD
    subgraph Gate1 ["GATE 1: GEOLOCATION VALIDATION"]
        LiveGPS["Live Device GPS\n(± Accuracy Radius)"] <--> EXIFGPS["Photo EXIF GPS"]
        LiveGPS -->|Haversine <= 500m| GeoMatch["MATCH (+35 pts)"]
        LiveGPS -->|Haversine >= 5000m| GeoCritical["SEVERE MISMATCH\n(SUSPICIOUS)"]
        LiveGPS -->|No EXIF GPS| GeoMissing["EXIF_MISSING\n(No penalty: +35 pts)"]
    end

    subgraph Gate2 ["GATE 2: TIMESTAMP FRESHNESS"]
        ServerTime["Server Receipt (UTC)"] <--> PhotoTime["Photo EXIF Timestamp"]
        ServerTime -->|Age <= 72h| Fresh["FRESH (+20 pts)"]
        ServerTime -->|Age > 72h| Stale["STALE\n(Lower score: +8 pts)"]
        ServerTime -->|Future > 10m| Future["FUTURE ANOMALY\n(MANUAL_REVIEW)"]
    end

    subgraph Gate3 ["GATE 3: DOES THE PHOTO SHOW THE PROBLEM?"]
        NLPDesc["Complaint / Resolution Text & Category"] <--> VisionFeat["Gemini / Groq / YOLO11 Findings"]
        NLPDesc -->|Visuals Match Description| SemMatch["MATCH (+45 pts)"]
        NLPDesc -->|Ambiguous or Blurry Photo| SemUncertain["UNCERTAIN\n(Prompt for Clearer Photo or Manual Review)"]
        NLPDesc -->|Invalid / Unrelated Evidence| SemReview["MISMATCH\n(Citizen confirms, then MANUAL_REVIEW)"]
        NLPDesc -->|Indoor Screen / Monitor| SemIndoor["INDOOR PHOTO\n(MANUAL_REVIEW)"]
    end

    subgraph Gate4 ["GATE 4: REUSED IMAGE & DECOUPLED FRAUD GUARD"]
        CurImg["Current Photo dHash"] <--> PrevImgs["Database Complaint Images"]
        CurImg -->|Hamming Distance <= 4| Reused["REUSED IMAGE\n(MANUAL_REVIEW)"]
    end

    Gate1 --> DecisionEngine{"Hard-Gate Decision Engine"}
    Gate2 --> DecisionEngine
    Gate3 --> DecisionEngine
    Gate4 --> DecisionEngine

    DecisionEngine -->|All Gates Pass| DecVerified["VERIFIED"]
    DecisionEngine -->|Minor Quality / Missing EXIF| DecPartial["PARTIALLY_VERIFIED"]
    DecisionEngine -->|Mismatch / Future / Reused / Unclear| DecReview["MANUAL_REVIEW"]
    DecisionEngine -->|"Severe distance (over 5 km)"| DecSuspicious["SUSPICIOUS"]

    DecisionEngine --> CalcScore["Weighted Trust Score (0 - 100%)\nGPS (35%) + Time (20%) + Semantic (45%)"]
    CalcScore --> Audit["Evidence check panel\non the officer dashboard"]
```

#### How It Works (Short Description)
* Enforces server-side authority with **4 Hard Verification Gates** to prevent spoofed, fraudulent, or recycled submissions:
  1. **Gate 1 (Geospatial Cross-Validation)**: Calculates Haversine distance between reported live device GPS and photo EXIF coordinates. Distance $\le 500\text{m}$ confirms `MATCH`. Distance $\ge 5000\text{m}$ triggers `SUSPICIOUS`. Missing EXIF gracefully falls back to `EXIF_MISSING`.
  2. **Gate 2 (Timestamp Freshness)**: Ensures photo was taken within 72 hours (`FRESH`). Photos older than 72 h are marked `STALE` and score lower. Future timestamps go to `MANUAL_REVIEW`.
  3. **Gate 3 (Multimodal Vision & Two-Sided Image–Text Validation)**: Pre-submission verification endpoint (`POST /api/v1/complaints/verify-evidence`) and core complaint submission cross-evaluate images against description using Gemini, Groq and the built-in YOLO11 model:
     - **`MATCH`**: Image visibly confirms the municipal hazard. Continues normal submission.
     - **`MISMATCH`**: Image depicts an unrelated scene, garbage when pothole was reported, or indoor electronics/screens. The citizen is asked to change the photo or confirm it. A confirmed complaint goes to `MANUAL_REVIEW`, because the AI can be wrong.
     - **`UNCERTAIN`**: Image is ambiguous, distant, or blurry. Prompts citizen to upload a clearer photo or explicitly flag for manual officer review (`MANUAL_REVIEW`).
  4. **Gate 4 (Reused Image Detection & Decoupled Fraud Guard)**: Computes a 64-bit difference perceptual hash (`dHash`). Bitwise Hamming distance $\le 4$ flags duplicate or re-submitted images across complaints, setting `is_reused_image = True` $\to$ `MANUAL_REVIEW`. Reused images alone no longer mark complaints as `SUSPICIOUS`; `SUSPICIOUS` is decoupled and strictly reserved for severe GPS anomalies ($> 5\text{km}$).
* **Officer Dashboard Audio & Proof Streaming**:
  - `GET /api/v1/complaints/media-stream/{filename:path}` provides HTTP 206 Partial Content range streaming for instant audio playback, seeking, and scrubbing across all browsers.
  - Aggregates citizen proof photos and audio recordings across parent complaints and linked duplicate reports so field officers see complete evidence submitted by all reporting citizens.
* **Decision States**: `VERIFIED`, `PARTIALLY_VERIFIED`, `MANUAL_REVIEW`, `SUSPICIOUS`.
* **Composite Trust Score (0–100%)**: Weighted composition: GPS ($35\%$), Timestamp ($20\%$), Semantic Vision ($45\%$). Limited to 35% if `SUSPICIOUS`.
* **Key Files**: `backend/app/services/ai_gateway.py`, `backend/app/services/evidence.py`, `backend/app/routers/complaints.py`, `backend/test_all_enhancements.py`, `backend/test_complaint_evidence_flow.py`.

---

### Phase 10: Multi-Factor Duplicate & Incident Detection Engine

#### Flowchart
```mermaid
flowchart TD
    New["New Incoming Complaint\n(Lat, Lon, Category, Description, Image)"] --> Trans["Tier 1/2 Cross-Lingual Translation & Normalization\n(Kannada, Kanglish, Hinglish ➔ Standard English)"]
    Trans --> Active["Query Active Tickets in Same Category\n(Registered, Accepted, In Progress, Reopened)"]
    Active --> Proximity["Haversine Proximity Filter\n(Spherical Distance <= 100m)"]
    Proximity --> MultiFactor["Multi-Factor Evidence Evaluation\n• 50% Text Similarity (all-MiniLM-L6-v2 Cosine)\n• 35% Location Proximity (within 100m)\n• 15% Image Similarity (64-bit dHash / YOLO Hazards)"]
    
    MultiFactor --> ConflictCheck{"Image Matches BUT\nLocation > 150m OR Text Conflicts?"}
    ConflictCheck -->|Yes - Conflict| ConflictRoute["Route to MANUAL_REVIEW_CONFLICT\n(Decision: MANUAL_REVIEW)\nDO NOT merge, DO NOT mark suspicious"]
    ConflictCheck -->|No Conflict| ScoreCheck{"Composite Score?"}
    
    ScoreCheck -->|Score >= 0.85| Merge["Incident Agreement Confirmed\n• Link to Parent Ticket (duplicate_of_complaint_id)\n• Increment Parent impact_count\n• Re-evaluate & Elevate Parent Priority\n• Preserve All Citizen Data & Photos"]
    ScoreCheck -->|0.60 <= Score < 0.85| Inconclusive["Ask the citizen\n'Is this the same issue?'\n• Yes: join the complaint\n• No: keep separate"]
    ScoreCheck -->|Score < 0.60| Unique["Mark as Unique Ticket"]
```

#### How It Works (Short Description)
* Eliminates redundant work orders for the same incident while safeguarding citizen reporting rights and data integrity.
* **Multi-Factor Composite Scoring Formula**:
  $$\text{CompositeScore} = 0.50 \cdot \text{Sim}_{\text{text}} + 0.35 \cdot \text{Score}_{\text{location}} + 0.15 \cdot \text{Sim}_{\text{image}}$$
  1. **Text Similarity (50% weight)**: Translated English SentenceTransformers cosine similarity (`all-MiniLM-L6-v2`) with token overlap fallback.
  2. **Location Proximity (35% weight)**: Falls evenly from 1 at the same spot to 0 at 100 m, plus a 0.05 bonus within 40 m.
  3. **Image Similarity (15% weight)**: 64-bit dHash perceptual similarity ($1.0 - \text{HammingDistance}/16$) or detected civic hazard overlap.
* **Strict Incident Agreement Threshold**: Links a new report to an active parent master ticket only when combined evidence supports the same incident ($\text{CompositeScore} \ge 0.85$ with text similarity of at least 0.70).
* **Conflict Routing (`MANUAL_REVIEW_CONFLICT`)**: If an image matches an active complaint (e.g. reused photo or identical hazard) but the location conflicts ($>150\text{m}$) or the description conflicts ($\text{Sim}_{\text{text}} < 0.45$), the system **never auto-merges** and **never marks it suspicious**. Instead, it routes the complaint to `MANUAL_REVIEW_CONFLICT` (decision: `MANUAL_REVIEW`) for an officer or administrator to review.
* **Inconclusive Review (`INCONCLUSIVE_REVIEW`)**: If the composite score is borderline ($0.60 \le \text{CompositeScore} < 0.85$), the system does not merge on its own. If the text similarity is at least 0.50, the citizen is asked whether it is the same issue. Otherwise it stays a separate complaint marked `INCONCLUSIVE_REVIEW`.
* **Data Integrity & Escalation**: Citizen reports and photos are preserved in full. Duplicate linking increments the parent ticket's `impact_count`, displays *"Reported by X people"* on dashboards, and dynamically elevates parent priority and SLA timers.
* **Key Files**: `backend/app/services/duplicate.py`, `backend/app/routers/complaints.py`, `backend/test_civic_ai_yolo11_validation.py`, `backend/test_kanglish_duplicate.py`, `backend/test_multilingual_duplicate.py`.

---

### Phase 11: Karnataka Smart Routing Engine

#### Flowchart
```mermaid
flowchart TD
    Ticket["Verified Unique Complaint"] --> Agency["Map Category ➔ Karnataka Agency\n(BBMP / BESCOM / BWSSB / BSWML)"]
    Agency --> Officers["Find On-Duty Officers in the Department"]
    Officers --> LoadCalc["Calculate Active Caseload per Officer"]
    LoadCalc --> Min["Select Officer with Minimum Active Load\narg min(ActiveComplaints)"]
    Min --> Dispatch["Assign Ticket, Set Status = Registered\nSend Notification Alert"]
```

#### How It Works (Short Description)
* Eliminates manual dispatch delays through automated least-active load balancing.
* Identifies the responsible department from the category. Wards are not used for assignment yet.
* Assigns the case to the on-duty field officer with the lowest active caseload.
* Creates audit trail records in `complaint_status_history` and dispatches in-app notifications.
* **Key Files**: `backend/app/services/routing.py`.

---

### Phase 12: Field Officer Operational Workflow

#### Flowchart
```mermaid
flowchart TD
    Reg["Status: Registered\n(Officer Receives Notification)"] --> View["Officer Opens Dashboard Queue\n(/officer/dashboard)"]
    View --> DualCard["What was reported\n• English translation first\n• 'Show original text' and the recording"]
    DualCard --> AuditView["Inspect Evidence Audit\n• Badge: Image matches complaint / Image does not match complaint\n• SLA Time Remaining & Duration Pill"]
    AuditView --> Accept["Officer accepts the task\nStatus ➔ Accepted"]
    Accept --> Prog["Field Crew Dispatched\nStatus ➔ In Progress"]
    Prog --> Fix["Remediation Work Executed on Site"]
    Fix --> ValidReq["Mandatory Resolution Validation Gate\n• Mandatory 'After' Photo Proof (>= 2KB, Valid Dimensions)\n• Mandatory Descriptive Notes (>= 15 chars, explains action)\n• Rejection of empty, placeholder, or meaningless notes"]
    ValidReq --> Resolved["Status ➔ Resolved\nShown to the citizen\nas before and after photos"]
```

#### How It Works (Short Description)
* Provides a mobile-responsive dashboard for field officers (`/officer/dashboard`).
* **Two versions of the description**, translation first:
  1. **Original Complaint**: Displays the exact verbatim text submitted by the citizen (in native Kannada script, Kanglish, Hinglish, or English), along with the preserved audio player when voice evidence is available.
  2. **English Translation**: Displays the AI-normalized English translation for immediate operational triage and work-order assignment without linguistic confusion.
* **Separated Media Proof (Original vs. Repair)**: Media evidence is categorized and presented in distinct panels:
  - **Citizen Evidence (Original)**: Initial incident photo uploaded by the reporting citizen (`image_type == "Reporting"`).
  - **Officer Repair Verification (Completed)**: Post-remediation proof uploaded by the field crew (`image_type == "Resolution"`).
* **Evidence Audit & Semantic Alignment Badge**: Displays the `image_verification_result` badge directly in the officer's case audit panel (*"Image matches complaint"* vs *"Image does not match complaint"*), alerting officers if the citizen's photo contradicts the complaint category.
* **Mandatory After-Resolution Photo Proof**: A complaint cannot be marked `Resolved` without uploading a verified resolution proof image (min 2KB, valid dimensions $\ge 50\times 50\text{px}$, verified image integrity).
* **Mandatory Descriptive Remediation Notes**: Requires descriptive notes explaining the actual physical action taken. Rejects empty notes, short notes ($< 15$ characters), and placeholders (`"done"`, `"fixed"`, `"resolved"`, `"ok"`, `"test"`, `"action taken"`).
* **Key Files**: `frontend/src/app/officer/dashboard/page.tsx`, `backend/app/routers/complaints.py`, `backend/app/routers/officers.py`, `backend/test_civic_fixes_verification.py`.

---

### Phase 13: Citizen Verification & Reopen Feedback Loop

#### Flowchart
```mermaid
flowchart TD
    Res["Ticket Marked 'Resolved' by Officer"] --> Notify["Citizen Receives Review Prompt"]
    Notify --> Inspect["Citizen Inspects Resolution Proof Photo"]
    Inspect --> Decision{"Does Citizen Confirm Fix?"}
    
    Decision -->|Yes - Approved| Close["Status ➔ Closed\nSubmit 1-5 Star Rating & Feedback"]
    Decision -->|No - Rejected| Reopen["Status ➔ Reopened\nIncrement reopen_count"]
    Reopen --> Escalate["Notify the officer, start a new deadline"]
```

#### How It Works (Short Description)
* Places final verification authority in the hands of the reporting citizen.
* Citizens view the "Before" vs "After" photos on their dashboard.
* **Approved**: Ticket status becomes `Closed`, citizen submits a 1–5 star rating and optional comments.
* **Rejected**: Ticket status returns to `Reopened`, increments `reopen_count`, and triggers an urgent re-dispatch alert to the officer.
* **Instant UI Synchronization & Action Guard**: Upon submitting verification (approve or reject), the Citizen Dashboard immediately updates local component state without requiring a manual page refresh. The confirmation prompt is hidden once verification is completed (`citizen_verified == true`), displaying permanent feedback confirmation and preventing accidental duplicate submissions.
* **Key Files**: `frontend/src/app/citizen/dashboard/page.tsx`, `backend/app/routers/complaints.py`, `backend/test_civic_fixes_verification.py`.

---

### Phase 14: SLA Tracking, Early Warning & Progressive Escalation Engine

#### Flowchart
```mermaid
flowchart TD
    Clock["Deadline check\n(when a dashboard opens, and daily)"] --> Calc["Calculate Elapsed Time vs SLA Deadline\n(Critical: 24h | High: 48h | Med: 72h | Low: 120h)"]
    Calc --> Meta["Compute SLA Summary Telemetry\n• sla_duration_hours & sla_duration_str ('24h (Critical)')\n• time_remaining_str ('Xh Ym remaining' / 'Overdue by Xh Ym')\n• resolution_sla_status ('Met SLA' vs 'Breached SLA')\n• is_breached Flag & Dynamic Breach Badges"]
    Meta --> EarlyWarn{"Over 50% elapsed, and often delayed\n(20%+ of past cases over 30 days)?"}
    EarlyWarn -->|Yes| AlertEarly["Shown as 'May miss deadline'"]
    EarlyWarn -->|No| StateCheck{"Elapsed SLA Percentage"}
    
    StateCheck -->|0% to 75%| Norm["SLA Status: Normal"]
    StateCheck -->|75% to 100%| Warn["SLA Status: Warning\nSend Proactive Alert to Officer"]
    StateCheck -->|> 100% Unresolved| Breach["SLA Status: Breached\nSet is_escalated = True\nRender Red 'Breached' Badges"]
    
    Breach --> ProgEsc{"Hours Overdue Progressive Escalation"}
    ProgEsc -->|<= 12 Hours| L1["Level 1: Escalated to Assistant Executive Engineer (AEE)"]
    ProgEsc -->|12 - 24 Hours| L2["Level 2: Escalated to Executive Engineer (EE)"]
    ProgEsc -->|> 24 Hours| L3["Level 3: Escalated to Chief Commissioner & State Monitoring Cell"]
```

#### How It Works (Short Description)
* **Resolution deadlines**: `Critical` 24h, `High` 48h, `Medium` 72h, `Low` 120h. Each can be changed per category in `sla_policies`.
* **Comprehensive SLA Duration & Time Remaining Telemetry**:
  - `sla_duration_hours` & `sla_duration_str`: Explicitly exposes the allocated resolution window (e.g. *"24h (Critical)"*, *"48h (High)"*).
  - `time_remaining_str`: Formats human-readable countdowns (*"14h 32m remaining"* or *"Overdue by 2h 10m"*).
  - `resolution_sla_status`: Evaluates whether historical resolution satisfied the service charter (*"Met SLA"* vs *"Breached SLA"*).
  - `is_breached`: Boolean indicator powering dynamic warning badges on Citizen and Officer dashboard ticket headers.
* **Early warning**: Kinds of complaint that were often delayed in the past are marked from 50% of the allowed time. All others are marked at 75%.
* **Progressive 3-Tier Escalation**: An overdue complaint moves through three levels. These are shown and notified inside the app only:
  * **Level 1** ($\le 12\text{h}$ overdue): Escalated to Assistant Executive Engineer (AEE).
  * **Level 2** ($12\text{–}24\text{h}$ overdue): Escalated to Executive Engineer (EE).
  * **Level 3** ($> 24\text{h}$ overdue): Escalated to Chief Commissioner & Karnataka State Monitoring Cell.
* **Key Files**: `backend/app/services/sla.py`, `backend/app/schemas/complaint.py`, `frontend/src/app/citizen/dashboard/page.tsx`, `frontend/src/app/officer/dashboard/page.tsx`.

---

### Phase 15: GIS Mapping & Operational Analytics Dashboard

#### Flowchart
```mermaid
flowchart TD
    DB[(Active Complaints & Hotspots)] --> Filters["Dynamic Multi-Attribute Filters\n• Agency (BBMP, BESCOM, BWSSB, BSWML)\n• Category (Potholes, Garbage, etc.)\n• Priority (Critical, High, Med, Low)\n• Status (Registered, Accepted, In Progress, Resolved)\n• Date Range (Today, 7d, 30d, All)"]
    Filters --> LayerEngine["Spatial Layer Engine\n• Filtered Complaint Pins with 'Reported by X people'\n• Current Active Hotspots (Empirical density & impact sum)\n• Wards to watch (from past records)"]
    LayerEngine --> LeafletMap["Interactive Spatial Leaflet Map\n(Status pins, hotspots, wards to watch)"]
    LayerEngine --> SideBySide["Side-by-Side Analysis:\nCurrent hotspots and wards to watch"]
```

#### How It Works (Short Description)
* Centralized command-and-control geospatial intelligence center (`/admin/dashboard`).
* **Hotspots and wards to watch**: Shows where open complaints cluster now, and wards where past records point to more complaints.
* **"Reported by X people" Marker Display**: Every marker popup and card reports citizen duplicate impact count (`impact_count`), prioritizing multi-citizen incidents.
* **5 Interactive Filters**: Allows filtering simultaneously by Agency (BBMP, BESCOM, BWSSB, BSWML), Grievance Category, Urgency Priority, Resolution Status, and Date Range, with a Layer Switcher (everything, complaints only, current hotspots only, wards to watch only).
* **Key Files**: `frontend/src/app/admin/dashboard/page.tsx`, `frontend/src/components/MapComponent.tsx`, `backend/app/routers/dashboard.py`.

---

### Phase 16: Forecasts and Delay Risk

#### Flowchart
```mermaid
flowchart TD
    Data["About 1.2 million public BBMP complaints"] --> Build["build_history.py"]
    Build --> Volume["Expected volume\n(average of the last four same weekdays)"]
    Build --> Wards["Wards to watch\n(compared with a year earlier)"]
    Build --> Delay["Risk of a long delay\n(share still open after 30 days)"]
    Volume --> File["grievance_history.json"]
    Wards --> File
    Delay --> File
    File --> Admin["Admin forecasts"]
    File --> Officer["Officer: similar past complaints"]
```

#### How It Works (Short Description)
* A script summarises past complaints into one small file, which the API reads. There is no model to train or load.
* The results were tested on past data that was not used to build them. Two-week totals were off by about 20%, and delay risk reached an AUC of 0.85.
* This replaced the earlier Random Forest models and their retraining endpoint.
* **Key Files**: `backend/scripts/build_history.py`, `backend/app/services/predictive.py`, `backend/app/routers/predictive.py`.

---

### Phase 17: Security, Testing & Deployment

#### Flowchart
```mermaid
flowchart TD
    Code["Code change"] --> Tests["API tests, feature tests,\nwebsite type check and build"]
    Tests --> Push["Push to GitHub"]
    Push --> Migrate["Apply new migrations to Neon"]
    Migrate --> Deploy["Deploy API and website to Vercel"]
    Deploy --> Smoke["Check /health, sign-in,\nspeech and photo checks"]
```

#### How It Works (Short Description)
* **Security**: complaints are visible only to those involved, public registration creates citizens only, requests are limited per person, and stored photos carry no location details.
* **Testing**: 77 API tests and 17 feature test scripts. See [TESTING_GUIDE.md](TESTING_GUIDE.md).
* **Hosting**: website and API on Vercel, database and uploads on Neon. See [DEPLOYMENT.md](DEPLOYMENT.md).
* **Key Files**: `index.py`, `vercel.json`, `backend/alembic/`, `backend/scripts/prepare_hosting.py`, `backend/tests/test_api.py`.

---

## 📊 Summary Matrix: All 17 Phases at a Glance

| Phase # | Phase Name | Primary Technology / Tools | Key Input | Key Output |
|:---:|---|---|---|---|
| **1** | Requirements & Domain | Specification Specs | Civic Problems | 4 Authorities, 47 Categories, Roles, State Rules |
| **2** | System Architecture | FastAPI, Next.js 16 | System Scope | Modular skeleton, CORS, Routing |
| **3** | Database & RBAC | Neon Cloud PostgreSQL, SQLAlchemy 2.0, JWT | User credentials | Neon DB pool, JWT tokens, Password toggles, Session persistence |
| **4** | Karnataka Agencies | Python Seeder (`seed.py`) | Civic structure | 4 Authorities, 47 Categories, demo officers |
| **5** | Multimodal Intake | React 19, Leaflet, MediaAPI | Citizen submission | Multi-part form payload, Fast decoupled complaint rendering |
| **6** | Translation & Clean | Groq / Gemini, Google Translate, local dictionary | Raw KN/HI/EN/mixed | English text, original kept |
| **7** | Category & Priority | Keyword rules, then all-MiniLM-L6-v2 | Clean text | One of 47 categories, priority |
| **8** | Photo Analysis | Gemini / Groq, YOLO11 on ONNX | Evidence photo | Match verdict, hazards, quality |
| **9** | Evidence Trust Scoring | Haversine + EXIF + Two-Sided Validation | GPS, Photo, Text | Composite Trust (0–100%), "Image matches/does not match" badge |
| **10** | Duplicate Detection | Text (50%) + Proximity (35%) + Image (15%) | New complaint | Linked, citizen asked, or separate |
| **11** | Smart Agency Routing | Least-Load Balancing | Verified ticket | Dispatched officer & Status update |
| **12** | Officer Operations | Next.js Dashboard, Resolution Verification | Assigned case | Dual Original/Translated cards, Separated repair images, Verified proof |
| **13** | Citizen Verification | Next.js Dashboard, Rating | Resolution proof | `Closed` (Rating) OR `Reopened`, Instant UI sync |
| **14** | Deadlines & Escalation | Check on dashboard visits and daily | Open complaints | `Normal` &rarr; `Warning` &rarr; `Breached`, 3 escalation levels |
| **15** | GIS Analytics | Leaflet, React | Complaints | Map with filters and hotspots |
| **16** | Forecasts | Summary of past records | About 1.2 million records | Expected volume, wards to watch, delay risk |
| **17** | Testing & Deployment | pytest, Next build, Vercel, Neon | Full codebase | Tested and live |
