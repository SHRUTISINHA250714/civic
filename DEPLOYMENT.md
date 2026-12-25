# Deploying CivicAI Karnataka

Everything runs on free plans: two Vercel projects built from this one repository, and a Neon Postgres database.

| Part | Where | Settings |
|---|---|---|
| Website (Next.js) | Vercel project 1 | Root directory `frontend` |
| API (FastAPI) | Vercel project 2 | Root directory `.`, set up by `vercel.json` and `index.py` |
| Database, photos, recordings | Neon, AWS us-east-2 | The API runs in `cle1`, the same region |
| AI | Groq, then Gemini, then the models in `backend/app/ml_models` | Keys are optional |

## 1. Prepare the database

With `DATABASE_URL` in `.env` pointing at Neon, from the repository root:

```powershell
python -m alembic -c backend/alembic.ini upgrade head     # creates or updates the tables
python -m backend.app.seed                                # new database only: departments, categories, demo users
python backend/scripts/prepare_hosting.py                 # shows what would be copied
python backend/scripts/prepare_hosting.py --apply         # copies local uploads, prepares duplicate checks
```

The demo passwords are published in the README, so change them before the site is public. For each demo account:

```powershell
python backend/scripts/set_password.py admin@civicai.gov.in
```

## 2. Deploy the API

In Vercel: **Add New > Project**, import the repository and keep the root directory as it is. Add these environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | Neon's *pooled* connection string |
| `SECRET_KEY` | Random, 32 characters or more. The API refuses to start with the published default |
| `CRON_SECRET` | Another random value. Protects the daily deadline check |
| `BACKEND_CORS_ORIGINS` | The website's address, for example `https://civic.vercel.app` |
| `GROQ_API_KEY` | From https://console.groq.com/keys |
| `GEMINI_API_KEY` | From https://aistudio.google.com/apikey |

To generate a random value: `python -c "import secrets; print(secrets.token_urlsafe(48))"`

Check `https://<api address>/health`. It should answer `"status": "ok"` and list the AI keys it found.

## 3. Deploy the website

Import the same repository a second time, with the root directory set to `frontend` and one variable:

| Name | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | The API's address, without a slash at the end |

This value is built into the site, so redeploy after changing it. Do the same for the API if `BACKEND_CORS_ORIGINS` changes.

## Staying inside the free limits

- **Vercel** accepts requests up to 4.5 MB. The browser shrinks photos before sending them.
- **Neon** free storage is limited. Photos are stored at 1600 px or less, and `media_files` is the table to watch.
- **Groq and Gemini** limit requests per minute and per day. When one is used up, the next takes over, then the built-in models. Photo checks are remembered, so the same photo is not checked twice. Users have hourly limits.
- **Without any AI key** the app still works, except for turning voice recordings into text.
- **Deadline checks** run when a dashboard is opened, at most every 15 minutes, and once a day by schedule.
