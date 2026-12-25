# CivicAI Karnataka

A civic complaint system for Bengaluru. Citizens report a problem with a photo, a location and a few words, typed or spoken in Kannada, Hindi, English or a mix. The app works out which department is responsible, assigns an officer, tracks the deadline, and closes the complaint once the citizen confirms the fix.

**Live site:** https://civicai-karnataka.vercel.app

| Document | For |
|---|---|
| [DEPLOYMENT.md](DEPLOYMENT.md) | Hosting, settings and updating the live site |
| [PROJECT_DOCUMENTATION.md](PROJECT_DOCUMENTATION.md) | Architecture, AI checks, database and API |
| [TESTING_GUIDE.md](TESTING_GUIDE.md) | Automated tests and manual walkthroughs |
| [phases.md](phases.md) | The 17 phases the project was built in, with flowcharts |
| [CHANGELOG.md](CHANGELOG.md) | What changed and when |

## Departments

| Department | Code | Handles |
|---|---|---|
| Bruhat Bengaluru Mahanagara Palike | `BBMP` | Roads, potholes, footpaths, streetlights, stormwater drains, trees, parks |
| Bangalore Electricity Supply Company | `BESCOM` | Power cuts, exposed wires, transformers, electric poles |
| Bangalore Water Supply and Sewerage Board | `BWSSB` | Water supply, leaks, sewage, manholes |
| Bengaluru Solid Waste Management Limited | `BSWML` | Garbage collection, dumping, waste burning |

## What it does

**Citizens**
- Report by typing or speaking. A recording is turned into text that can be corrected before sending.
- Get a warning if the photo does not seem to show the problem, and can still send it for an officer to decide.
- Are asked "Is this the same issue?" when a similar complaint is already open nearby.
- Use the site in English or Kannada.
- Get updates in the app, and by email once it is set up.
- Follow progress and the deadline, then confirm the fix with a rating or reopen the complaint.

**Officers**
- See their tasks with the nearest deadline first, with an English translation and the original text and recording.
- Accept, start work, then submit a proof photo and a description of the work.
- See evidence checks, escalation level and how often similar complaints are delayed.

**Administrators**
- See complaints and hotspots on a map, with filters by department, category, priority, status and date.
- See expected complaint volume and wards to watch, based on past records.
- Change routing rules, add officers, and activate or deactivate accounts.

## How it runs

```
Browser ── Next.js website (Vercel) ── FastAPI (Vercel) ── Neon Postgres
                                          │                 complaints, users, photos, recordings
                                          ├─ Groq     text, photo checks, speech to text
                                          ├─ Gemini   text, photo checks, speech to text
                                          └─ ONNX     built-in models, used when neither answers
```

Everything fits in free plans. Groq is tried first for text and speech, Gemini first for photos, and each covers for the other.

## Run it on your computer

You need Python 3.12, Node.js 20.9 or newer, and a Postgres database (local, or a free one from [Neon](https://neon.tech)).

**1. Settings.** Copy `.env.example` to `.env` and fill in `DATABASE_URL`. The AI keys are optional. Never commit `.env`.

**2. API**, from the repository root:

```powershell
python -m venv venv
.\venv\Scripts\activate                                 # macOS or Linux: source venv/bin/activate
pip install -r backend/requirements.txt
python -m alembic -c backend/alembic.ini upgrade head   # creates or updates the tables
python -m backend.app.seed                              # departments, categories and demo accounts
uvicorn backend.app.main:app --reload
```

The API runs at http://127.0.0.1:8000, with interactive documentation at `/docs`.

**3. Website**, in a second terminal:

```powershell
cd frontend
copy .env.example .env.local                            # macOS or Linux: cp
npm install
npm run dev
```

Open http://localhost:3000.

### Demo accounts

The seed script creates one account per role and prints the passwords. Change them on any site that others can reach: `python backend/scripts/set_password.py <email>`.

| Role | Email |
|---|---|
| Administrator | `admin@civicai.gov.in` |
| Citizen | `citizen@gmail.com` |
| Officers | `officer.bbmp@civicai.gov.in`, `officer.bescom@civicai.gov.in`, `officer.bwssb@civicai.gov.in`, `officer.bswml@civicai.gov.in` |

## Project layout

```
backend/app/routers      API endpoints
backend/app/services     AI, routing, duplicates, evidence checks, deadlines, storage
backend/app/models       Database tables
backend/app/ml_models    Built-in models and the forecast summary
backend/alembic          Database migrations
backend/scripts          Hosting preparation, password change, forecast rebuild
backend/tests            API tests
frontend/src/app         Pages: landing, sign-in, citizen, officer, admin
frontend/src/components  Shared interface parts
index.py, vercel.json    Vercel setup for the API
```
