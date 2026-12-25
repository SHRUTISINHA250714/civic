# Deploying CivicAI Karnataka

Everything runs on free plans: two Vercel projects built from this one repository, and a Neon Postgres database.

| Part | Where | Settings |
|---|---|---|
| Website (Next.js) | Vercel project 1 | Root directory `frontend` |
| API (FastAPI) | Vercel project 2 | Root directory `.`, set up by `vercel.json` and `index.py` |
| Database, photos, recordings | Neon, AWS us-east-2 | The API runs in `cle1`, the same region |
| AI | Groq and Gemini, then the models in `backend/app/ml_models` | Keys are optional |

**Currently live**

| | Vercel project | Address |
|---|---|---|
| Website | `civicai-karnataka` | https://civicai-karnataka.vercel.app |
| API | `civicai-karnataka-api` | https://civicai-karnataka-api.vercel.app |

The steps below are for setting it up again from nothing. To change the live site, go to [Updating the live site](#updating-the-live-site).

## 1. Prepare the database

With `DATABASE_URL` in `.env` pointing at Neon, from the repository root:

```powershell
python -m alembic -c backend/alembic.ini upgrade head     # creates or updates the tables
python -m backend.app.seed                                # new database only: departments, categories, demo users
python backend/scripts/prepare_hosting.py                 # shows what would be copied
python backend/scripts/prepare_hosting.py --apply         # copies local uploads, prepares duplicate checks
```

The demo passwords are in the seed script, which is public, so change them before the site is public. For each demo account:

```powershell
python backend/scripts/set_password.py admin@civicai.gov.in
```

## 2. Deploy the API

In Vercel: **Add New > Project**, import the repository, call the project `civicai-karnataka-api` and keep the root directory as it is. Add these environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | Neon's *pooled* connection string |
| `SECRET_KEY` | Random, 32 characters or more. The API refuses to start with the published default |
| `CRON_SECRET` | Another random value. Protects the daily deadline check |
| `BACKEND_CORS_ORIGINS` | The website's address, for example `https://civic.vercel.app` |
| `GROQ_API_KEY` | From https://console.groq.com/keys |
| `GEMINI_API_KEY` | From https://aistudio.google.com/apikey |

Optional, for confirming addresses, password resets and complaint updates by email:

| Name | Value |
|---|---|
| `SMTP_USER` | A Gmail address. A separate one for this site is best, as citizens see it as the sender |
| `SMTP_PASSWORD` | An app password from https://myaccount.google.com/apppasswords (needs 2-step verification), not the normal password |
| `SITE_URL` | The website's address, used in links. Not needed if it is the first in `BACKEND_CORS_ORIGINS` |

For another provider, also set `SMTP_HOST`, `SMTP_PORT` (465, SSL) and `EMAIL_FROM`.

To generate a random value: `python -c "import secrets; print(secrets.token_urlsafe(48))"`

Check `https://<api address>/health`. It should answer `"status": "ok"` and list the AI keys it found.

## 3. Deploy the website

Import the same repository a second time as `civicai-karnataka`, with the root directory set to `frontend` and one variable:

| Name | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | The API's address, without a slash at the end |

This value is built into the site, so redeploy after changing it. Do the same for the API if `BACKEND_CORS_ORIGINS` changes.

## Updating the live site

The two projects were deployed from the command line, so **pushing to GitHub does not update them yet**. Choose one:

- **Automatic:** in each Vercel project, open **Settings > Git** and connect the repository. For the website, also set the root directory to `frontend` under **Settings > Build and Deployment**. Every push to `main` then goes live.
- **By hand**, from a clean copy of the repository, after `npx vercel login`:

  ```powershell
  npx vercel link --project civicai-karnataka-api
  npx vercel deploy --prod
  cd frontend
  npx vercel link --project civicai-karnataka
  npx vercel deploy --prod
  ```

If the change includes a new file in `backend/alembic/versions`, run the migration from step 1 first.

**Replacing a key:** change it in **Settings > Environment Variables** and in your own `.env`, then redeploy the API. A new `SECRET_KEY` signs everyone out.

**If something breaks:** in the project's **Deployments** list, choose an earlier deployment and **Instant Rollback**. Errors are under **Logs**.

## Staying inside the free limits

- **Vercel** accepts requests up to 4.5 MB. The browser shrinks photos before sending them.
- **Neon** free storage is limited. Photos are stored at 1600 px or less, and `media_files` is the table to watch.
- **Groq and Gemini** limit requests per minute and per day. When one is used up, the next takes over, then the built-in models. Photo checks are remembered, so the same photo is not checked twice. Users have hourly limits.
- **Without any AI key** the app still works, except for turning voice recordings into text.
- **Deadline checks** run when a dashboard is opened, at most every 15 minutes, and once a day by schedule.
