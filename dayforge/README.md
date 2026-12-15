# DayForge

A personal planner laid out like a calendar: dump tasks quickly, drag them onto a day or week, see your Google Calendar beside them, keep pinned reminders always in view, mark tasks as personal or work, set up recurring tasks, and save reusable routine templates (e.g. "Morning Routine") you can drop into any day.

Your data is stored in a real database (Supabase), not browser localStorage — so it follows you across your phone, tablet, and laptop.

## What's included

- **Planner** — a Google-Calendar-style Day or Week view (whole day, scrolls to now, red now-line), a side menu with a month to jump to any date, and drag-and-drop between hours, days, the all-day row and the Unscheduled panel (with Undo). Click an empty half hour to add a task there. On a phone: the week across the top, pinned chips, a + button and bottom tabs (Day / Unscheduled / Notes)
- **Add a task** — dump a list of tasks, one per line, into Unscheduled (or pin them as reminders)
- **Calendar connections** — show Google Calendar (or any iCal) events on the planner, and show DayForge's timed tasks in Google Calendar through a private link (see below)
- **Pinned reminders** — always-visible items with no time slot
- **Personal / Work tagging** on every task
- **Recurring tasks** — daily, or weekly on chosen days, with per-day completion tracking
- **Routine templates** — build a reusable set of items (e.g. a morning routine) and apply it to any day in one click
- **Notes** — a notes screen of its own, laid out like a notes app: cards in a grid or a list, pinned notes on top, a Title and the note, colors, labels (several per note), Archive, and Trash that empties after 7 days (with Undo). Type freely; dash/star lines build an outline, `--)` splits off a new note, and any note converts into a task when you're ready to act on it
- **File attachments** — attach multiple labeled files (photos, PDFs, documents — any type) to any task or note; images get automatic client-side compression before upload
- **Voice notes** — record audio on a task, with best-effort live transcription in supported browsers, playback, and download
- **Autosave** — editing an existing task saves automatically a short pause after you stop typing, no explicit Save required (new tasks still need "Add task" to be created)
- **Login** — single-user email/password auth via Supabase, so only you can see your data

## 1. Set up Supabase (your database)

1. Go to [supabase.com](https://supabase.com), sign up free, and create a new project.
2. Once it's ready, open **SQL Editor** in the left sidebar → **New query**.
3. Paste the entire contents of [`supabase/schema.sql`](./supabase/schema.sql) from this repo and click **Run**. This creates the tables and locks them down so only you can read/write your own data. (This file is kept up to date with every feature — a fresh install only needs this one script. If you already have a running DayForge database and are updating an existing deployment, check [`supabase/migrations/`](./supabase/migrations) for any incremental scripts you haven't run yet, and run them in filename order.)
4. In your Supabase project, go to **Settings → API**. Copy:
   - **Project URL**
   - **anon public** key
5. By default Supabase requires email confirmation for new accounts. For a single personal-use app, you can turn this off so sign-up works instantly: go to **Authentication → Providers → Email** and disable "Confirm email". (Optional — leave it on if you'd rather confirm via email.)

## 2. Configure the app locally

```bash
npm install
cp .env.example .env
```

Open `.env` and paste in your Supabase Project URL and anon key:

```
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

Run it locally:

```bash
npm run dev
```

Open the URL it prints, click **"First time here? Create your account"**, and sign up with your own email/password. That's your one login for the app.

## 3. Publish the code to your own GitHub repo

This project is not yet pushed anywhere — it's sitting on disk, ready to become your repo.

```bash
cd dayforge
git init
git add .
git commit -m "Initial commit: DayForge"
```

Then on [github.com](https://github.com), create a new **empty** repository (no README/license, so it doesn't conflict) named `dayforge`. GitHub will show you a remote URL like `https://github.com/YOUR-USERNAME/dayforge.git`. Connect and push:

```bash
git remote add origin https://github.com/YOUR-USERNAME/dayforge.git
git branch -M main
git push -u origin main
```

Your `.env` file is excluded by `.gitignore`, so your Supabase keys never get committed — good practice even though the anon key is safe to expose (it's restricted by the row-level security policies in the schema).

## 4. Deploy so it's reachable from any device

The easiest option is **Vercel** (free tier, auto-deploys on every push):

1. Go to [vercel.com](https://vercel.com) and sign in with your GitHub account.
2. Click **Add New → Project**, and import your `dayforge` repo.
3. Vercel auto-detects Vite. Before deploying, add your environment variables under **Environment Variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Click **Deploy**. In under a minute you'll get a live URL like `dayforge-yourname.vercel.app` — open it on your phone, tablet, or any laptop and sign in with the account you created.

From then on, every `git push` to `main` automatically redeploys the live site.

(Netlify or Cloudflare Pages work the same way if you prefer one of those instead.)

## 5. Move to mkcworkspace.com

DayForge's address becomes **https://dayforge.mkcworkspace.com**. The domain's DNS is at GoDaddy, and the domain itself is already added to the Vercel team **C3's projects**.

1. **Put DayForge in the same Vercel team as the domain (recommended).** In the Vercel account that hosts DayForge today: Project → Settings → *Transfer Project* (near the bottom of the General page) → **C3's projects**. Settings, environment variables and deployments move with it. (If you keep it where it is, step 2 still works, but Vercel will first ask you to prove you own the domain with a TXT record — add it at GoDaddy exactly as shown.)
2. **Add the address.** Project → Settings → **Domains** → Add → `dayforge.mkcworkspace.com`. Vercel shows a CNAME record.
3. **Point DNS at it.** GoDaddy → mkcworkspace.com → **DNS** → Add record: Type `CNAME`, Name `dayforge`, Value = what Vercel showed (usually `cname.vercel-dns.com`), TTL 1 hour. Wait for Vercel to say **Valid Configuration** (minutes, occasionally up to an hour).
4. **Tell Supabase.** Supabase → Authentication → **URL Configuration**: Site URL `https://dayforge.mkcworkspace.com`; under Redirect URLs add `https://dayforge.mkcworkspace.com/**`. Keep the old `vercel.app` address in the list until everyone has moved. This is what the email-change and password-reset links use.
5. **Send the old address to the new one (optional).** Vercel → Domains → the old `*.vercel.app` entry → Edit → *Redirect to* `dayforge.mkcworkspace.com` (308).
6. **On each device:** open the new address, sign in once (sign-ins are kept per address), and on a phone add it to the home screen again and remove the old icon. Notes, tasks and the What's new history live on the account, so nothing else changes.

## Where DayForge is hosted (since 2026-12-09)

DayForge is the Vercel project **mkp-tools-dayforge** in the team **C3's projects** (next to the other mkp tools), at **https://dayforge.mkcworkspace.com**. The code stays here in `c1jumpw/mkp-tools`. Vercel's own Git hookup only sees repositories of the GitHub account that signs in to that team (c3jumpw), so GitHub Actions publishes instead: [`.github/workflows/deploy-dayforge.yml`](../.github/workflows/deploy-dayforge.yml) uploads this folder on every push to `main` that touches `dayforge/`, and again after the guides refresh.

- **One-time setup:** a Vercel token for the C3 team saved as the repository secret `VERCEL_TOKEN` (steps at the top of the workflow file). Without it the workflow only warns.
- **Publish by hand:** GitHub → Actions → *Deploy DayForge* → Run workflow.
- **Undo a bad release:** Vercel → mkp-tools-dayforge → Deployments → Instant Rollback.
- **Token expired?** The run fails and GitHub emails you. Make a new token and replace the secret.
- Sections 4 and 5 above describe the original setup (the old project in the C1 Vercel account, now deleted) and are kept for reference.

## Where the database lives (since 2026-12-09)

DayForge uses the shared **mkp-tools** Supabase project (`gnhrdsndmjswkmcmoamr`, c3jumpw's organization), in its own `dayforge` schema (`supabase/schema.sql` v2), next to PingPath, Circuit Book and My PD. The project URL and publishable key are hardcoded in `src/lib/supabaseClient.js`. Sections 1 and 2 above describe a standalone install and are kept for reference.

- The `dayforge` schema is listed under Integrations → Data API → Settings → Exposed schemas. New tables need a grant to `authenticated` (the schema file sets default privileges).
- Authentication → URL Configuration lists `https://dayforge.mkcworkspace.com/**` and `https://mkp-tools.vercel.app/**`.
- People are carried over automatically: at the first sign-in after the change, `Login.jsx` recognises their old email + password, creates the same account in the new project, and `MoveGate` copies their rows and files (`src/lib/moveData.js`). The old project (`lmrbqkhefzbsnfxlszbs`) is only read.
- Accounts are shared across the tools in this project: an email that already has a PingPath account signs in to DayForge with that same password.
- First admin: `insert into dayforge.app_admins (user_id) select id from auth.users where lower(email) = lower('<email>');`

## Admin roles and the change log

- Run `supabase/migrations/009_admin_roles.sql` once (Supabase → SQL Editor). The **first account ever created** becomes the first admin.
- Admins get **⋮ › Admin**: the change log (every release since launch, filters, CSV / JSON download), **Every change** (each code change, from the git history) and **Admins** (add or remove admins by email; the last admin can't be removed).
- After an update, each person sees **What's new** once per account, with only the items meant for them (`[Admins]` lines go to admins only).
- Every change to DayForge gets an entry at the top of `CHANGELOG.md` — the format is at the top of that file. `guides/run.py` (run automatically by GitHub Actions on every push) turns it into `public/guide/changelog.json`, which the app reads.

## Calendar connections (Google Calendar)

Set up once per project; everything is in this folder. **Done in mkp-tools on 2026-12-09** (migration 011 applied, both functions deployed); the steps are for a fresh project or a redeploy after the function code changes.

1. **Database:** run `supabase/migrations/011_calendar_connections.sql` (mirrored in `schema.sql`). It adds `calendar_connections` (each person's pasted iCal links, RLS like every other table), `calendar_feeds` (one private token per person) and `feed_tasks(token)`, a security-definer function that returns that person's timed tasks for the token and nothing else.
2. **Edge Functions** (Supabase → Edge Functions, or the CLI from this folder):
   ```
   npx supabase functions deploy dayforge-ical --project-ref gnhrdsndmjswkmcmoamr
   npx supabase functions deploy dayforge-feed --project-ref gnhrdsndmjswkmcmoamr --no-verify-jwt
   ```
   - `dayforge-ical` (sign-in required): reads the caller's connection with *their* JWT and fetches the calendar server-side (browsers can't fetch Google's .ics because of CORS). https only, private network addresses refused, 15 s timeout, 5 MB cap. The app parses the result with `ical.js` (repeats, exceptions, time zones) in `src/lib/icalEvents.js`.
   - `dayforge-feed` (no sign-in; the token is the key): `GET …/functions/v1/dayforge-feed?token=<uuid>&tz=<zone>` returns an .ics of timed tasks from 30 days back to 180 days ahead. Unknown tokens get an empty calendar. **Make a new link** in the app rotates the token.
   - Neither uses the `service_role` key.
3. People then use **⋮ › Calendar connections**. Until step 1 is done the dialog says it needs migration 011; the planner works either way.

Google refreshes subscribed calendars on its own schedule (usually every few hours, sometimes a day), so DayForge → Google is never instant. That's what two-way sync would fix.

## Playbook and Sort notes (Gemini)

- **Playbook** (side menu): `dayforge.playbook`, one shared rulebook of places (DayForge targets `dated`, `task`, `pinned`, `note:<Label>`; MKC Core targets `space slug › project`), activity types and house rules. Everyone signed in reads it; only admins (`dayforge.is_admin()`) write it, enforced by RLS. Every change is copied to `playbook_history` by a trigger, and the app offers Restore. Seeded by migration 012 from the Notion SOPs (MKC ClickUp Workspace Protocols & Standards, Understanding Activity Types, Entity Objectives by Space) and MKC Core's spaces as of 2026-12-14; re-running the migration only adds missing keys.
- **Sort notes**: the `dayforge-sort` Edge Function (verify_jwt on) reads the caller's unsorted notes (`notes.sorted_at` null or older than `updated_at`; pinned, archived, trashed and converted notes are skipped), the active Playbook rows and the last 30 changed suggestions from `sort_feedback`, then asks Gemini for structured suggestions (20 notes per run). It writes nothing; `src/components/SortNotes.jsx` applies accepted items with the person's own permissions, archives finished notes with the label Sorted and a closing line, and records every decision in `sort_feedback`.
- **MKC Core** items go to `dayforge.core_queue` (status `waiting`) until DayForge is connected to MKC Core (Frontrow Manager's `/api/core-office` door, as Office MKP uses); that connection is the next step.
- **Setup**: migration 012 (done in mkp-tools), deploy `dayforge-sort` (`npx supabase functions deploy dayforge-sort --project-ref gnhrdsndmjswkmcmoamr`), and add the secret `GEMINI_API_KEY` in Supabase › Edge Functions › Secrets (optional `GEMINI_MODEL`, default `gemini-3.8-flash`). The key is set by the owner in the dashboard; never in the repo or a chat.

## Two-way Google sync (planned, not built)

Real two-way sync (edit in either place, both update within seconds) needs Google sign-in with the Calendar API, which needs an OAuth client that only the owner can create. Owner's one-time setup, in the Google Cloud console:

1. Create a project (e.g. *DayForge*) and enable the **Google Calendar API** (APIs & Services → Library).
2. **Google Auth Platform → Branding:** app name DayForge, your support email, app home page `https://dayforge.mkcworkspace.com`, authorized domain `mkcworkspace.com`.
3. **Audience:** User type *External*; then **Publish app** (status *In production*). In *Testing*, Google expires the sign-in after 7 days. Unverified is fine for a personal app (under 100 users); you'll click through a "Google hasn't verified this app" notice once.
4. **Data access:** add the scope `https://www.googleapis.com/auth/calendar.events`.
5. **Clients → Create client → Web application:** authorized JavaScript origin `https://dayforge.mkcworkspace.com`, authorized redirect URI `https://dayforge.mkcworkspace.com/google-callback`.
6. Share the **Client ID** (it's public). Put the **Client secret** and a random 32-byte key yourself in Supabase → Edge Functions → Secrets as `GOOGLE_CLIENT_SECRET` and `GOOGLE_TOKEN_KEY`. Never paste these in chat or the repo.

Then the build: migration 012 (a per-person Google link with the refresh token encrypted by `GOOGLE_TOKEN_KEY`, plus sync state), an Edge Function `dayforge-google` (code exchange, token refresh, incremental sync with Google's sync tokens, create/update/delete in both directions), a **Connect Google** button replacing the iCal paste for Google users, and Google events editable from their popover. The iCal links stay for Outlook/Apple and as a fallback.

## Notes on the design

Time is stored precisely (exact start time + duration) even though the calendar snaps drag-and-drop to the hour (clicking an empty spot picks the half hour) — open a task's edit screen to fine-tune it to the exact minute. Recurring tasks are stored once and expanded on the fly, with completion tracked per-date so checking off "Monday's gym session" doesn't affect other weeks.

## Tech stack

- React + Vite + Tailwind CSS v4
- Supabase (Postgres + Auth) for storage
- @dnd-kit for drag-and-drop
- ical.js for reading connected calendars; Supabase Edge Functions (Deno) for fetching them and serving the DayForge link
