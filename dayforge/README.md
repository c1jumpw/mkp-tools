# DayForge

A personal time-blocking and forecasting app: dump tasks quickly, drag them into a day's timeline, keep pinned reminders always in view, mark tasks as personal or work, set up recurring tasks, and save reusable routine templates (e.g. "Morning Routine") you can drop into any day.

Your data is stored in a real database (Supabase), not browser localStorage — so it follows you across your phone, tablet, and laptop.

## What's included

- **Quick add** — dump a list of tasks, one per line, into an unscheduled tray
- **Timeline** — a day view (5am–11pm) you drag tasks into to block out time
- **Forecast strip** — jump between today and the next 6 days, with a task count preview for each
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

## Notes on the design

Time is stored precisely (exact start time + duration) even though the timeline UI snaps drag-and-drop to the hour — open a task's edit screen to fine-tune it to the exact minute. Recurring tasks are stored once and expanded on the fly, with completion tracked per-date so checking off "Monday's gym session" doesn't affect other weeks.

## Tech stack

- React + Vite + Tailwind CSS v4
- Supabase (Postgres + Auth) for storage
- @dnd-kit for drag-and-drop
