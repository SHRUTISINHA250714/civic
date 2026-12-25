# CivicAI website

The website for [CivicAI Karnataka](../README.md), built with Next.js 16, React 19, TypeScript, Tailwind CSS 4 and Leaflet.

## Run it

Start the API first (see the [main README](../README.md)), then:

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000.

| Setting | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | Address of the API, without a slash at the end |
| `NEXT_PUBLIC_SHOW_DEMO_LOGINS` | `true` lists the demo accounts on the sign-in page. Leave it out when hosted |

Both are built into the site, so rebuild after changing them.

## Pages

| Path | For |
|---|---|
| `/` | Landing page, where anyone can try the complaint analysis |
| `/login`, `/register` | Sign in, or create a citizen account |
| `/citizen/dashboard` | Report, follow, confirm or reopen complaints |
| `/officer/dashboard` | Tasks, evidence, proof of work |
| `/admin/dashboard` | Map, forecasts, routing rules, officers, citizens |

## Shared code

| File | Purpose |
|---|---|
| `src/lib/api.ts` | All API calls, sign-in storage and error messages |
| `src/lib/useComplaints.ts` | Loading complaint lists page by page, and single complaints |
| `src/lib/media.ts` | Shrinks photos while keeping their GPS data for the checks, and sets up recording |
| `src/components/ui.tsx` | Header, buttons, badges, notices, loading states |
| `src/components/AuthShell.tsx` | Layout for the sign-in and register pages |
| `src/components/NotificationBell.tsx` | Notifications |
| `src/components/MapComponent.tsx` | Maps |

## Check before committing

```bash
npx tsc --noEmit
npm run lint
npm run build
```
