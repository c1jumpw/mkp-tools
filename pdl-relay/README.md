<!--
  README.md — pdl-relay, My PD's Cloudflare Worker
  VERSION HISTORY
    v1  2026-12-07  First version: the relay moves into Git with a deploy workflow (relay v3).
    v2  2026-12-08  STUDY_GEMINI_TIMEOUT_MS (relay v10).
    v3  2026-12-08  figure.js (Vault figures, relay v11).
    v4  2026-12-08  Figures v2 (relay v12): the icon list is shared with pdl/figure.js.
    v5  2026-12-08  Lesson links and caption cues in course files (relay v16, migration 004).
-->

# pdl-relay

The Cloudflare Worker behind My PD (https://mypd.mkcworkspace.com). It lives at
`https://pdl-relay.c1-jumpw.workers.dev`. It is the only part of My PD that holds secrets.
It writes the library, reads and writes the Vault and Study Buddy tables in Supabase, and calls Gemini.

| File | What it is |
|---|---|
| `worker.js` | The Worker: library writes (GitHub), streaming, the uploader scope, Vault, AI routes, `/health` |
| `study.js` | Study Buddy routes (`/study/*`): courses, questions, quizzes, attempts, analytics |
| `migrations/004_study_lesson_cues.sql` | Adds `cues` (caption lines with times) to `pdl_study_lectures`. The course format's lesson-link fields are described in `pdl/README.md` |
| `figure.js` | Vault figure routes (`/figure/generate`, `/figure/import`): the AI writes a figure's content, this file checks it. Its `ICONS` list must match the drawings in `pdl/figure.js` |
| `wrangler.toml` | Deploy settings and the plain variables (`OWNER`, `REPO`, `BRANCH`, `ALLOWED_PREFIXES`, Study limits) |
| `migrations/` | The Supabase SQL for the `pdl_study_*` tables, applied in order (re-runnable) |
| `test/` | Node tests that run the real Worker against fake Supabase and Gemini, plus `mock-relay.mjs` for the app's browser tests |

## Deploying

A push to `main` that touches `pdl-relay/` runs `.github/workflows/pdl-relay.yml`. The workflow first runs the tests, then runs `wrangler deploy`.
You can also run it from the Actions tab: **pdl-relay → Run workflow**.

The workflow needs two repository secrets (Settings → Secrets and variables → Actions):

- `CLOUDFLARE_API_TOKEN`: a token made from the **Edit Cloudflare Workers** template
- `CLOUDFLARE_ACCOUNT_ID`: the account that hosts `pdl-relay`

To undo a bad deploy, use Cloudflare's dashboard: Workers & Pages → pdl-relay → Deployments → roll back. Then fix the code here, because the next push deploys whatever is in Git.

## Settings

- **In `wrangler.toml` (versioned):** `OWNER`, `REPO`, `BRANCH`, `ALLOWED_PREFIXES` (= `pdl/media`), and three daily AI limits:
  - `STUDY_DAILY_LIMIT`: new questions per day, default 150
  - `STUDY_STARTER_DAILY_LIMIT`: the one-time starter bank, default 800
  - `STUDY_EXPLAIN_DAILY_LIMIT`: Ask why answers per day, default 200
  - `STUDY_GEMINI_TIMEOUT_MS`: how long one Gemini call may take before it's abandoned, default 45000 (not set in `wrangler.toml`; the default suits Gemini 3.5 Flash at low thinking)
- **In Cloudflare only (never in this repo or in chat):**
  - Secrets: `GITHUB_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GEMINI_API_KEY`
  - Dashboard variables: `APP_KEY`, `UPLOAD_APP_KEY`
  - `keep_vars = true` stops a deploy from deleting the dashboard variables.
- `APP_KEY` is public by design (it ships in `pdl/index.html`). That is why every route checks sizes and ids, and why AI work is counted per day in `pdl_study_usage`.

## Study Buddy and privacy

- Course transcripts are in `pdl_study_lectures`, and nowhere else. Row level security is on, with no policies. The anon and authenticated roles have no grants, so only this Worker can read the transcripts, using the service key.
- The app asks for questions by lecture number. The relay loads the text itself and sends it to Gemini inside `<source>` tags, marked as data. A question is kept only if its supporting quote is in that lecture's transcript.
- Questions are never deleted. An edit creates a new version and retires the old one, so past attempts still review correctly.

## Tests

```
node --test pdl-relay/test/*.test.mjs
```

The tests import the real `worker.js` and replace `fetch` with fakes. They never reach GitHub, Supabase or Gemini.
To serve the same fake relay to a browser (for the app's tests and guide screenshots), run `node pdl-relay/test/mock-relay.mjs 8787`.

## When you change the relay

- Add a release to `pdl/changelog.json`, with an admin item for relay changes (see `pdl/CLAUDE.md`).
- If you add or change a route, table or setting, update `pdl/system-map.json`.
- Bump `RELAY_VERSION` and the VERSION HISTORY in `worker.js` (and in `study.js` if it changed).
- Put database changes in the next numbered file in `migrations/`, and apply it to Supabase before deploying.
