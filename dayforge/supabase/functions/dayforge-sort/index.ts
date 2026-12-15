/**
 * =============================================================================
 * FILE: supabase/functions/dayforge-sort/index.ts   (Supabase Edge Function)
 * VERSION: v1 (2026-12-14)
 * =============================================================================
 * PURPOSE
 *   "Sort notes": reads the signed-in person's unsorted notes and asks
 *   Google's Gemini to split each one into items (task, reminder, event,
 *   follow-up, idea, reference, drop) and say where each goes, following
 *   the Playbook (dayforge.playbook, migration 012). It only SUGGESTS: it
 *   writes nothing. The app shows the suggestions for review and makes the
 *   accepted changes itself, with the person's own permissions.
 *
 * REQUEST
 *   POST { today: 'YYYY-MM-DD', now?: 'HH:MM', tz?: 'America/New_York',
 *          note_ids?: uuid[] } with the person's sign-in (supabase-js
 *   functions.invoke sends it). Deployed with verify_jwt = true.
 *   Without note_ids: up to MAX_NOTES of the most recently edited notes
 *   that are unsorted (never sorted, or edited since), skipping pinned,
 *   archived, trashed and already-converted notes.
 *
 * ANSWER
 *   200 { notes: [{ id, title, after }], items: [...], remaining, model }
 *       items: { note_id, quote, kind, activity_key, place_key, title,
 *                details, date, start_time, duration_minutes, quadrant,
 *                size, category, confidence, reason }
 *   503 { error, setup: 'gemini' } when GEMINI_API_KEY isn't set.
 *   502 / 429 when Gemini fails or is busy.
 *
 * SECURITY
 *   - Reads notes, the playbook and feedback with the CALLER'S token, so
 *     row level security applies. No service_role key.
 *   - GEMINI_API_KEY is an Edge Function secret set by the owner in the
 *     Supabase dashboard; never logged or returned.
 *   - Note text leaves Supabase for Google's Gemini API when this runs.
 *
 * ENV
 *   GEMINI_API_KEY (secret, required), GEMINI_MODEL (optional, default
 *   gemini-3.8-flash, the model Dispatch It uses), GEMINI_THINKING_LEVEL
 *   (optional, default low).
 *
 * REVISION HISTORY
 *   v1  2026-12-14  First version.
 * =============================================================================
 */
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

/**
 * The project's publishable API key for calls made as the caller (row level
 * security applies); the legacy SUPABASE_ANON_KEY is only a fallback.
 */
function publishableKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}')
    const key = keys.default || Object.values(keys)[0]
    if (key) return String(key)
  } catch { /* fall through to the legacy key */ }
  return Deno.env.get('SUPABASE_ANON_KEY') || ''
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const MAX_NOTES = 20        // notes per run; the app shows how many remain
const NOTE_CHARS = 2500     // per note, so one huge note can't crowd out the rest
const KINDS = ['task', 'reminder', 'event', 'follow-up', 'idea', 'reference', 'drop']
const QUADRANTS = ['', 'I', 'II', 'III', 'IV']
const SIZES = ['', 'A', 'B', 'C']
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'

type Note = { id: string; title: string | null; content: string; updated_at: string; sorted_at: string | null }
type Entry = {
  kind: string; key: string; title: string; summary: string; details: string; title_pattern: string
  size: string; system: string; target: string; places: string[]; examples: string
}

/** JSON answer with CORS headers. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

/** Clips a string to n characters (undefined/null → ''). */
function clip(v: unknown, n: number): string {
  return String(v ?? '').slice(0, n)
}

/**
 * The standing instructions: MKC's playbook, written out for Gemini.
 * Changing a playbook row in the app changes this text on the next run.
 */
function buildSystem(rules: Entry[], places: Entry[], acts: Entry[], corrections: string[]): string {
  const ruleText = rules.map((r) => `- ${r.title}: ${r.summary}${r.examples ? ` (e.g. ${r.examples})` : ''}`).join('\n')
  const placeText = places.map((p) =>
    `- ${p.key} | ${p.title} | ${p.system === 'core' ? 'MKC Core' : 'DayForge'} | what goes here: ${p.summary}${p.details ? ` | how: ${p.details}` : ''}`).join('\n')
  const actText = acts.map((a) =>
    `- ${a.key} | ${a.title} | means: ${a.summary} | size: ${a.size || 'varies'}${a.title_pattern ? ` | title: "${a.title_pattern}"` : ''}${a.places.length ? ` | usual places: ${a.places.join(', ')}` : ''}${a.details ? ` | details: ${a.details}` : ''}`).join('\n')
  return `You sort MK's quick notes from DayForge into organized items, following the MKC Playbook below. You only suggest; MK reviews every suggestion.

HOUSE RULES
${ruleText}

PLACES (place_key | name | system | guidance)
${placeText}

ACTIVITY TYPES (activity_key | name | guidance)
${actText}

FOR EVERY NOTE
1. Split it into separate items: one per action, reminder, event, follow-up, idea or piece of reference. A bulleted list is usually several items; a paragraph about one thing is one item. Skip filler.
2. kind: "task" (an action to do), "reminder" (keep in mind; a deadline, birthday or renewal with no time slot), "event" (happens at a set time: meeting, appointment), "follow-up" (contact a person), "idea", "reference" (information to keep), "drop" (the note says it is done, cancelled or no longer needed).
3. place_key: copy one key exactly from PLACES, following the house rules. Personal actions stay in DayForge: dayforge-dated when a day or time is given, dayforge-pinned for reminders with no time slot, otherwise dayforge-unscheduled. Business ideas go to that business's Lightbulb; personal ideas to dayforge-ideas. For "drop" use the place the item would have had.
4. activity_key: the activity type whose verb fits best, copied exactly, or "" for ideas, reference and drop.
5. title: follow the naming rule and the activity's title pattern, 70 characters at most, in MK's own words. Fix obvious typos; keep names, numbers and acronyms exactly; never add facts.
6. details: for size B or C, a lean description following the detail rubric, using only what the note says (leave a section out rather than invent it). For size A, "" or one short line of useful context. Never include passwords, card numbers or codes.
7. date (YYYY-MM-DD), start_time (24-hour HH:MM) and duration_minutes: only when the note states or clearly implies them; resolve relative dates against TODAY. Otherwise "", "" and 0.
8. quadrant: "I", "II", "III" or "IV" from the MKC matrix only when the wording signals importance or urgency; otherwise "".
9. size: "A", "B" or "C".
10. category: "work" when it concerns a business, entity or client; otherwise "personal".
11. confidence: 0.9 or more only when the place is clearly right and no other place is reasonable; 0.6 to 0.85 when another place is plausible; under 0.5 when guessing.
12. reason: one short, plain sentence MK will read, saying why this place.
13. quote: the words from the note this item came from, 200 characters at most.
Then for each note give after: "archive" when every part of it became an item or was dropped, "keep" when the note itself is worth keeping as it is (reference, or an idea best left whole).
${corrections.length ? `\nMK CORRECTED THESE BEFORE (follow the same choices for similar items):\n${corrections.join('\n')}\n` : ''}`
}

/** Gemini responseSchema (OpenAPI subset, upper-case types). */
function buildSchema(placeKeys: string[], actKeys: string[], noteIds: string[]) {
  const str = (enumv?: string[]) => (enumv && enumv.length <= 250 ? { type: 'STRING', enum: enumv } : { type: 'STRING' })
  return {
    type: 'OBJECT',
    properties: {
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            note_id: str(noteIds),
            quote: { type: 'STRING' },
            kind: str(KINDS),
            activity_key: str(['', ...actKeys]),
            place_key: str(placeKeys),
            title: { type: 'STRING' },
            details: { type: 'STRING' },
            date: { type: 'STRING' },
            start_time: { type: 'STRING' },
            duration_minutes: { type: 'INTEGER' },
            quadrant: str(QUADRANTS),
            size: str(SIZES),
            category: str(['personal', 'work']),
            confidence: { type: 'NUMBER' },
            reason: { type: 'STRING' },
          },
          required: ['note_id', 'kind', 'place_key', 'title', 'confidence', 'reason'],
        },
      },
      notes: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { note_id: str(noteIds), after: str(['archive', 'keep']) },
          required: ['note_id', 'after'],
        },
      },
    },
    required: ['items', 'notes'],
  }
}

/**
 * One structured-output call to Gemini. Retries once without the thinking
 * setting if the model turns it down (same approach as Dispatch It).
 * @returns {{ ok: true, data } | { ok: false, status, message }}
 */
async function askGemini(system: string, prompt: string, schema: unknown) {
  const key = Deno.env.get('GEMINI_API_KEY') || ''
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.8-flash'
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: schema,
      temperature: 0.2,
      maxOutputTokens: 12000,
      ...(/^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: Deno.env.get('GEMINI_THINKING_LEVEL') || 'low' } } : {}),
    },
  }
  /** One POST with a 50-second limit. */
  const call = async () => {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 50_000)
    try {
      return await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
      })
    } finally {
      clearTimeout(t)
    }
  }
  let res: Response
  try {
    res = await call()
    if (res.status === 400) {
      const text = await res.clone().text()
      const gc = body.generationConfig as Record<string, unknown>
      if (/thinking/i.test(text) && gc.thinkingConfig) {
        delete gc.thinkingConfig
        res = await call()
      }
    }
  } catch {
    return { ok: false as const, status: 502, message: "Gemini didn't answer in time. Try again in a moment.", model }
  }
  if (res.status === 429) return { ok: false as const, status: 429, message: 'Gemini is busy right now. Try again in a minute.', model }
  if (!res.ok) return { ok: false as const, status: 502, message: `Gemini answered with an error (${res.status}).`, model }
  try {
    const env = await res.json()
    const cand = env?.candidates?.[0]
    const text = ((cand?.content?.parts as { text?: string; thought?: boolean }[]) || [])
      .filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim()
      .replace(/^```(?:json)?\s*/i, '').replace(/```$/, '')
    return { ok: true as const, data: JSON.parse(text), model }
  } catch {
    return { ok: false as const, status: 502, message: "Gemini's answer couldn't be read. Try again.", model }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const auth = req.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in first' }, 401)
  if (!Deno.env.get('GEMINI_API_KEY')) {
    return json({ error: 'Sorting needs a Gemini key. An admin adds GEMINI_API_KEY in Supabase › Edge Functions › Secrets.', setup: 'gemini' }, 503)
  }

  let input: { today?: string; now?: string; tz?: string; note_ids?: unknown } = {}
  try { input = await req.json() } catch { /* defaults below */ }
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(input.today || '')) ? String(input.today) : new Date().toISOString().slice(0, 10)
  const now = /^\d{2}:\d{2}$/.test(String(input.now || '')) ? String(input.now) : ''
  const tz = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(String(input.tz || '')) ? String(input.tz) : ''
  const wanted = Array.isArray(input.note_ids)
    ? (input.note_ids as unknown[]).map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, MAX_NOTES)
    : null

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
    global: { headers: { Authorization: auth } },
    db: { schema: 'dayforge' },
    auth: { persistSession: false },
  })

  // Notes: pinned, archived, trashed and converted ones are never sorted.
  let q = sb.from('notes').select('id, title, content, updated_at, sorted_at')
    .eq('archived', false).is('trashed_at', null).eq('pinned', false).eq('converted', false)
    .order('updated_at', { ascending: false }).limit(300)
  if (wanted) q = q.in('id', wanted)
  const [notesRes, bookRes, fbRes] = await Promise.all([
    q,
    sb.from('playbook').select('kind, key, title, summary, details, title_pattern, size, system, target, places, examples').eq('active', true).order('sort'),
    sb.from('sort_feedback').select('item, suggested_kind, suggested_place, final_kind, final_place').eq('outcome', 'changed').order('created_at', { ascending: false }).limit(30),
  ])
  if (notesRes.error) return json({ error: 'Could not read your notes.' }, 500)
  if (bookRes.error) return json({ error: bookRes.error.code === '42P01' || bookRes.error.code === 'PGRST205' ? 'The Playbook needs database update 012.' : 'Could not read the Playbook.', setup: bookRes.error.code === '42P01' || bookRes.error.code === 'PGRST205' ? 'migration' : undefined }, 500)

  const unsorted = ((notesRes.data || []) as Note[]).filter((n) =>
    (n.content || '').trim() || (n.title || '').trim()
  ).filter((n) => wanted || !n.sorted_at || Date.parse(n.updated_at) > Date.parse(n.sorted_at) + 1000)
  const batch = unsorted.slice(0, MAX_NOTES)
  const remaining = unsorted.length - batch.length
  if (!batch.length) return json({ notes: [], items: [], remaining: 0, model: '' })

  const book = (bookRes.data || []) as Entry[]
  const places = book.filter((e) => e.kind === 'place')
  const acts = book.filter((e) => e.kind === 'activity')
  const rules = book.filter((e) => e.kind === 'rule')
  if (!places.length) return json({ error: 'The Playbook has no places yet. Add at least one place first.' }, 409)
  const placeKeys = places.map((p) => p.key)
  const actKeys = acts.map((a) => a.key)
  const corrections = ((fbRes.data || []) as Record<string, string>[]).map((f) =>
    `- "${clip(f.item, 120)}": suggested ${f.suggested_kind} → ${f.suggested_place}; MK chose ${f.final_kind} → ${f.final_place}`)

  const dayName = new Date(today + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  const prompt = `TODAY: ${dayName}, ${today}${now ? `, now ${now}` : ''}${tz ? ` (${tz})` : ''}

NOTES (JSON):
${JSON.stringify(batch.map((n) => ({ note_id: n.id, title: n.title || '', text: clip(n.content, NOTE_CHARS), last_edited: n.updated_at.slice(0, 10) })))}`

  const ids = batch.map((n) => n.id)
  const answer = await askGemini(buildSystem(rules, places, acts, corrections), prompt, buildSchema(placeKeys, actKeys, ids))
  if (!answer.ok) return json({ error: answer.message }, answer.status)

  // Validate everything Gemini sent before the app sees it.
  const idSet = new Set(ids)
  const placeSet = new Set(placeKeys)
  const actSet = new Set(actKeys)
  const fallback = (kind: string) =>
    kind === 'idea' ? 'dayforge-ideas' : kind === 'reference' ? 'dayforge-reference' : kind === 'reminder' ? 'dayforge-pinned' : 'dayforge-unscheduled'
  const rawItems = Array.isArray(answer.data?.items) ? answer.data.items : []
  const items = rawItems.filter((it: Record<string, unknown>) => idSet.has(String(it.note_id)) && String(it.title || '').trim()).slice(0, 120).map((it: Record<string, unknown>) => {
    const kind = KINDS.includes(String(it.kind)) ? String(it.kind) : 'task'
    let place = String(it.place_key || '')
    if (!placeSet.has(place)) place = placeSet.has(fallback(kind)) ? fallback(kind) : placeKeys[0]
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(it.date || '')) ? String(it.date) : ''
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(it.start_time || '')) ? String(it.start_time) : ''
    const dur = Math.round(Number(it.duration_minutes) || 0)
    return {
      note_id: String(it.note_id),
      quote: clip(it.quote, 200),
      kind,
      activity_key: actSet.has(String(it.activity_key)) ? String(it.activity_key) : '',
      place_key: place,
      title: clip(String(it.title).trim(), 120),
      details: clip(it.details, 2000),
      date,
      start_time: date ? time : '',
      duration_minutes: dur >= 5 && dur <= 720 ? dur : 0,
      quadrant: QUADRANTS.includes(String(it.quadrant)) ? String(it.quadrant) : '',
      size: SIZES.includes(String(it.size)) ? String(it.size) : '',
      category: it.category === 'work' ? 'work' : 'personal',
      confidence: Math.max(0, Math.min(1, Number(it.confidence) || 0)),
      reason: clip(it.reason, 240),
    }
  })
  const afterById = new Map<string, string>()
  for (const n of Array.isArray(answer.data?.notes) ? answer.data.notes : []) {
    if (idSet.has(String(n.note_id))) afterById.set(String(n.note_id), n.after === 'keep' ? 'keep' : 'archive')
  }
  const notes = batch.map((n) => ({ id: n.id, title: n.title || '', after: afterById.get(n.id) || 'archive' }))
  return json({ notes, items, remaining, model: answer.model })
})
