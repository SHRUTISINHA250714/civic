# CivicAI Karnataka: technical documentation

How the system works, for developers. To set it up, see [README.md](README.md). To host it, see [DEPLOYMENT.md](DEPLOYMENT.md).

1. [Architecture](#1-architecture)
2. [Life of a complaint](#2-life-of-a-complaint)
3. [AI services](#3-ai-services)
4. [Evidence checks](#4-evidence-checks)
5. [Duplicate detection](#5-duplicate-detection)
6. [Routing and priority](#6-routing-and-priority)
7. [Deadlines and escalation](#7-deadlines-and-escalation)
8. [Forecasts](#8-forecasts)
9. [Database](#9-database)
10. [API](#10-api)
11. [Security and limits](#11-security-and-limits)
12. [Known limitations](#12-known-limitations)

## 1. Architecture

| Layer | Technology |
|---|---|
| Website | Next.js 16, React 19, TypeScript, Tailwind CSS 4, Leaflet maps |
| API | FastAPI, SQLAlchemy 2, Alembic migrations |
| Database | PostgreSQL (Neon when hosted) |
| Hosted AI | Groq and Google Gemini |
| Built-in models | ONNX Runtime: `minilm.onnx` for sentence meaning, `civic_yolo11n.onnx` for 9 hazards |
| Hosting | Vercel, one project for the website and one for the API |

```mermaid
flowchart LR
    Browser --> Web["Website (Next.js)"]
    Browser --> API["API (FastAPI)"]
    API --> DB[(Postgres)]
    API --> Groq
    API --> Gemini
    API --> ONNX["Built-in ONNX models"]
    Cron["Daily schedule"] --> API
```

The hosted API runs in Vercel's `cle1` region, next to the database in AWS us-east-2.

**Languages:** citizen pages switch between English and Kannada. The wording is in `frontend/src/lib/kannada.ts`, keyed by the English text. A missing text is shown in English.

**How lists stay fast**
- `GET /complaints` returns one page with only what a card shows. The full complaint loads when it is opened.
- Dashboard numbers come from grouped queries instead of one query per row.
- Each complaint stores its sentence embedding, so duplicate checks do not recompute them.
- Photos are shrunk before upload and stored at 1600 px or less.

## 2. Life of a complaint

```mermaid
stateDiagram-v2
    [*] --> Registered: citizen reports
    Registered --> Accepted: officer accepts
    Accepted --> In_Progress: officer starts work
    In_Progress --> Resolved: proof photo and description
    Resolved --> Closed: citizen confirms and rates
    Resolved --> Reopened: citizen rejects
    Reopened --> In_Progress
    Reopened --> Resolved
```

When a complaint is submitted, the API:

1. Transcribes the recording, if the browser has not already done so.
2. Detects the language and translates to English. The original text is kept.
3. Chooses a category, and from it the department.
4. Sets the priority and deadlines.
5. Checks the photo. If it does not match, the citizen is asked to confirm before the complaint is accepted.
6. Looks for an open duplicate nearby and links the two if they clearly match.
7. Assigns the on-duty officer in the department with the fewest open complaints, and notifies them.

Status changes on a complaint also apply to the reports linked to it, and each reporter is notified.

An officer's proof needs a photo and at least 15 characters describing the work. Notes such as "done" are refused.

## 3. AI services

`backend/app/services/ai_gateway.py` calls the providers in order. If one fails or reaches its limit, it is rested for a while and the next is used.

| Task | First | Second | If neither answers |
|---|---|---|---|
| Text and translation | Groq `gpt-oss-120b` | Gemini | Google Translate, then a built-in dictionary |
| Photo checks | Gemini | Groq `qwen3.8-27b` | Built-in YOLO11 model |
| Speech to text | Groq `whisper-large-v3` | Gemini | The citizen is asked to type |

**Speech.** Whisper writes words even for silence. The app discards text that Whisper's own scores mark as a guess and asks Gemini to listen as well. No hint is sent to Whisper, because in testing an English hint made it translate Kannada wrongly.

**Built-in models.** The hazard model recognises potholes, garbage, fallen trees, streetlights, water leaks, road cracks, damaged signs, graffiti and damaged electric poles.

## 4. Evidence checks

`services/evidence.py` checks every reported photo:

| Check | Passes | Otherwise |
|---|---|---|
| Location: photo GPS against the reported position | Within 500 m, or the photo has no GPS | Manual review. 5 km or more: suspicious |
| Time taken | Within 72 hours, or unknown | Older photos score lower. A future time goes to manual review |
| Content | Shows the reported problem | Citizen confirms, then manual review |
| Reuse: 64-bit image fingerprint | Not used in another complaint | Manual review |
| Quality | Clear and well lit | Partly verified |

The outcome is `VERIFIED`, `PARTIALLY_VERIFIED`, `MANUAL_REVIEW` or `SUSPICIOUS`, with a trust score from 0 to 100: location 35, time 20, content 45. Only severe distance is treated as suspicious. Results are remembered per photo, so checking and then submitting does not use the AI twice.

Officers' proof photos are checked for quality and content. The app reads the photo's GPS and time first, then removes them from the copy it keeps.

## 5. Duplicate detection

Open complaints about the same kind of issue are compared, using the English text:

```
score = 0.50 × text similarity + 0.35 × closeness (within 100 m) + 0.15 × photo similarity
        + 0.05 if within 40 m
```

- **Linked automatically:** score of at least 0.85 and text similarity of at least 0.70.
- **Citizen is asked "Is this the same issue?":** score of at least 0.60 and text similarity of at least 0.50.
- **Kept separate and flagged:** the photo matches, but the place or description differs.

A citizen can join only a complaint within 300 m that is not closed. Every report keeps its own text and photo. The main complaint counts its reporters, which can raise its priority. Reporters linked to the same complaint do not see each other's names.

## 6. Routing and priority

`services/routing.py` applies keyword rules first. Complaints they do not cover are matched to one of 47 categories by meaning. Administrators can change the department and default priority of each category.

Priority combines category risk (35%), danger words (25%), number of reporters (20%), place such as a school or hospital (10%) and confidence in the evidence (10%). Fire, live wires, flooding and injury risk are always Critical.

## 7. Deadlines and escalation

| Priority | First response | Resolution |
|---|---|---|
| Critical | 2 h | 24 h |
| High | 4 h | 48 h |
| Medium | 8 h | 72 h |
| Low | 24 h | 120 h |

These are the defaults. The `sla_policies` table can set them per category and priority. Reopening a complaint starts a new deadline.

- **Warning** at 75% of the time. "May miss deadline" appears from 50% for kinds of complaint that are often delayed.
- **Overdue** up to 12 h: Assistant Executive Engineer. 12 to 24 h: Executive Engineer. Over 24 h: Chief Commissioner. These levels are labels and notifications inside the app; no message is sent to those offices.

Deadlines are checked when a dashboard is opened, at most every 15 minutes, and once a day by schedule.

## 8. Forecasts

Forecasts come from about 1.2 million public BBMP complaints, summarised in `grievance_history.json`. There is no model to train or load.

- **Expected volume:** the average of the last four same weekdays. Tested on past data, two-week totals were off by about 20%.
- **Risk of a long delay:** the share of similar complaints still open after 30 days (AUC 0.85 on data not used to build it).
- **Wards to watch:** wards with more complaints than in the same months a year earlier.

To rebuild from a newer export: `python backend/scripts/build_history.py citizen-grievances.csv`

## 9. Database

```mermaid
erDiagram
    ROLES ||--o{ USERS : has
    USERS ||--o| OFFICERS : "officer profile"
    USERS ||--o{ COMPLAINTS : files
    USERS ||--o{ NOTIFICATIONS : receives
    DEPARTMENTS ||--o{ OFFICERS : employs
    DEPARTMENTS ||--o{ COMPLAINT_CATEGORIES : handles
    COMPLAINT_CATEGORIES ||--o{ COMPLAINTS : classifies
    COMPLAINT_CATEGORIES ||--o{ SLA_POLICIES : "deadlines"
    COMPLAINTS ||--o{ COMPLAINT_IMAGES : has
    COMPLAINTS ||--o{ COMPLAINT_STATUS_HISTORY : tracks
    COMPLAINTS ||--o| AI_PREDICTIONS : has
    COMPLAINTS ||--o| COMPLAINT_EVIDENCE_CHECKS : has
    COMPLAINTS ||--o{ DUPLICATE_COMPLAINT_MAPPINGS : links
```

Three more tables support hosting: `media_files` (photos and recordings), `rate_limits` and `scheduled_jobs`.

Change the tables only through Alembic: `python -m alembic -c backend/alembic.ini upgrade head`. The `backend/migrate_*.py` scripts are from earlier versions and are no longer needed.

## 10. API

All paths start with `/api/v1`. Interactive documentation is at `/docs`.

| Endpoint | Purpose | Who |
|---|---|---|
| `POST /auth/register` | Create a citizen account | Anyone |
| `POST /auth/login` | Sign in | Anyone |
| `GET /auth/me`, `PUT /auth/profile` | Own account | Signed in |
| `POST /auth/forgot-password`, `/auth/reset-password` | Choose a new password by email | Anyone |
| `POST /auth/send-confirmation` | Send a link to confirm the email address | Signed in |
| `POST /auth/confirm-email` | Confirm it | Anyone with the link |
| `GET /complaints` | A page of complaints, with search and tabs | Own, assigned, or all for administrators |
| `POST /complaints` | Submit a complaint | Citizen |
| `GET /complaints/{id}` | Full details | Those involved |
| `POST /complaints/preview-ai` | Category and translation preview | Anyone |
| `POST /complaints/transcribe` | Speech to text | Citizen |
| `POST /complaints/verify-evidence` | Check a photo before sending | Citizen |
| `POST /complaints/check-duplicate` | Look for a similar open complaint | Signed in |
| `GET /complaints/nearby` | Open complaints around a point | Signed in |
| `PUT /complaints/{id}/status` | Accept or start work | Assigned officer |
| `POST /complaints/{id}/resolve` | Submit proof of the work | Assigned officer |
| `POST /complaints/{id}/verify-resolution` | Confirm or reopen | The citizen who reported it |
| `GET /complaints/departments-categories` | Departments and categories | Anyone |
| `GET /complaints/media-stream/{filename}` | Photo or recording | Anyone with the link |
| `GET /dashboard/citizen`, `/officer`, `/admin` | Dashboard numbers | Matching role |
| `POST /dashboard/admin/run-sla-check` | Check deadlines now | Administrator |
| `GET /notifications`, `PUT /notifications/{id}/read`, `PUT /notifications/read-all` | Notifications | Signed in |
| `GET /predictive/overview`, `POST /predictive/estimate` | Forecasts and delay risk | Signed in |
| `/admin-control/...` | Departments, routing, officers and citizens | Administrator |

`GET /health` reports whether the database is reachable, which AI keys are set and whether email is on. The public pages call it when they open, which also wakes the server.

## 11. Security and limits

- Passwords are hashed with bcrypt. Sign-in lasts 24 hours.
- Public registration creates citizens only. Administrators create officers.
- An inactive officer cannot sign in, and an open session ends at the next request. Their open complaints move to on-duty colleagues in the same department, if there are any.
- An officer can never close a complaint. The citizen closes it after seeing the proof, or withdraws a report that nobody else shares.
- Confirmation links last 3 days. Password links last 30 minutes and work once.
- Complaint updates are emailed only to confirmed addresses, never to the demo accounts.
- When hosted, the API refuses to start with the default or a short `SECRET_KEY`.
- Uploads are limited to 10 MB, must be real images or audio, and are renamed.

| Action | Limit |
|---|---|
| Sign in | 10 tries per account and 60 per address, every 5 minutes |
| Register | 20 per address per hour |
| Ask for a password link | 3 per account and 10 per address per hour |
| Submit complaints | 20 per person per hour |
| Speech to text | 20 per person per hour |
| Photo checks | 40 per person per hour |
| Duplicate checks | 60 per person per hour |

## 12. Known limitations

- Email needs an SMTP account (`SMTP_USER` and `SMTP_PASSWORD`). Until it is set, notifications appear only inside the app and there is no "forgot password". SMS and WhatsApp are not supported.
- Phone numbers are not confirmed.
- Officers are assigned by department and workload, not by ward or distance.
- Escalation levels are labels and notices. There is no separate login for senior officers.
- Officer and administrator pages are in English only. On citizen pages, complaint texts, officers' notes and the AI's explanations stay in the language they were written in.
- Photos and recordings can be opened by anyone who has their link. The names are random and not listed anywhere.
- Speech to text can misspell Kannada words, so citizens should read the text before sending.
