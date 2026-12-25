# Testing guide

> **Use a separate test database.** The automated tests create users, complaints and photos in whatever `DATABASE_URL` points to. Never run them against the live database.

## 1. Automated tests

Run everything from the repository root with the virtual environment active. Set these first, so the tests use a local database and do not spend your AI quota:

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/civic_test"
$env:GROQ_API_KEY = ""
$env:GEMINI_API_KEY = ""
python -m alembic -c backend/alembic.ini upgrade head
python -m backend.app.seed
```

**API tests** cover sign-in, permissions, paging, uploads, duplicates, deadlines, routing and notifications:

```powershell
python -m pytest backend/tests -q
```

**Feature tests** each run on their own, for example `python backend/test_enhancements.py`:

| Script | Checks |
|---|---|
| `test_all_enhancements.py` | Photo checks and recordings for officers |
| `test_civic_ai_yolo11_validation.py` | Hazard model, both sides of photo checking, duplicate scoring |
| `test_civic_fixes_verification.py` | Routing, language detection, deadlines |
| `test_complaint_evidence_flow.py` | Matching and mismatching photos |
| `test_conflict_from_detected_objects.py` | Photos that contradict the text |
| `test_department_routing_boundary.py`, `test_routing_end_to_end.py` | Choosing the right department |
| `test_duplicate_neutral_image.py`, `test_kanglish_duplicate.py`, `test_phase10_duplicate_ux.py` | Duplicate detection and linking |
| `test_enhancements.py`, `test_semantic_match_fix.py` | Priority and photo matching |
| `test_multiword_phrase_translation.py` | Offline Kannada phrases |

**Live-server tests** need the API running in another terminal with the same settings. Use `API_BASE_URL` if it is not at `http://127.0.0.1:8000/api/v1`:

```powershell
python backend/test_e2e.py
python backend/test_multilingual_duplicate.py
python backend/test_officer_translated_only.py
```

**Website checks:**

```powershell
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```

`backend/test_neon_connection.py` checks the connection to whichever database is configured.

## 2. Walk through the app

Start the API and website as described in [README.md](README.md). The seed script prints the demo accounts.

### Citizen: report a problem
1. Sign in as the citizen and choose **Report an issue**.
2. Record a sentence, for example "There is a big pothole near the bus stop". The text appears in the description. Correct it if needed.
3. Add a photo of a pothole, set the location with **Use my location** or on the map, and submit.

Expect: a message naming BBMP, the complaint at stage 2 of 6, and a deadline.

### Citizen: Kannada
Choose **ಕನ್ನಡ** at the top of any public or citizen page. The choice is remembered on that device.

### Citizen: a photo that does not match
Describe a pothole but attach a photo of garbage.

Expect: "This photo does not seem to show the problem you described". You can change the photo, or send it anyway for an officer to decide.

### Citizen: a problem already reported
Report the same problem within 100 m, in different words.

Expect: "Is this the same issue?". Joining adds you to the existing complaint. You can also keep yours separate.

### Officer: do the work
1. Sign in as the officer of that department and open the task.
2. Read the translation, then choose **Show original text** and play the recording.
3. Accept the task and start work.
4. Submit a proof photo and a description. "done" on its own is refused.

Expect: the citizen gets a notification and sees the before and after photos.

### Citizen: confirm or reopen
1. Reopen the complaint with a comment. The officer gets it back with a new deadline.
2. After the officer resubmits, confirm and give a rating. The complaint closes.

### Administrator
1. **Map:** try the filters and select a marker.
2. **Forecasts:** check the 14-day chart and the risk of a long delay for a ward.
3. **Routing rules:** change a category's default priority. It applies to new complaints.
4. **Officers:** add an officer, sign in with that account, then set it inactive. The officer is signed out and cannot sign in again, and their open complaints move to colleagues on duty.

## 3. Which department?

| Description | Department |
|---|---|
| Large pothole on 100ft road Indiranagar | BBMP |
| Streetlight not working and the road is dark | BBMP |
| Mosquitoes breeding in stagnant water | BBMP |
| Electric wire snapped and transformer sparking | BESCOM |
| Water pipe burst, or water being wasted | BWSSB |
| Sewage overflowing from a manhole | BWSSB |
| Garbage not collected for a week | BSWML |
| Plastic burning on the roadside | BSWML |

`backend/tests/routing_cases.json` has 48 such cases, in several languages.

## 4. Permissions and unusual cases

| Try | Expect |
|---|---|
| An officer opens another department's complaint | Refused |
| A citizen opens someone else's complaint | Refused, unless their reports are linked |
| A citizen marks a complaint as resolved | Refused |
| An officer sets a complaint to Closed through the API | Refused |
| A citizen withdraws a complaint that others have joined | Refused |
| An inactive officer signs in | "This officer account is inactive" |
| Registering as an officer or administrator | Not possible |
| Uploading a file that is not an image as the photo | "The photo is corrupted or unreadable" |
| Sending a silent recording | "We could not hear any speech" |
| Submitting more than 20 complaints in an hour | Refused until the hour passes |
| Opening a dashboard after the sign-in expires | Sent back to the sign-in page |

## 5. After deploying

1. `/health` on the API shows `"status": "ok"` and both AI keys as `true`.
2. The website opens and each role can sign in.
3. A recording is turned into text, and a photo check gives an answer.
4. Photos on older complaints load.
5. If email is set up, `/health` shows `"email": true`. Register with a real address, confirm it, submit a complaint and check that the update arrives.
