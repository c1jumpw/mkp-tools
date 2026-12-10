/**
 * =============================================================================
 * FILE: supabase/functions/dayforge-feed/index.ts   (Supabase Edge Function)
 * VERSION: v2 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The private DayForge calendar link that Google Calendar (or Apple,
 *   Outlook…) subscribes to: GET ?token=<uuid>&tz=<IANA zone> returns the
 *   person's timed tasks as an .ics calendar, repeats written out from 30
 *   days ago to 180 days ahead.
 *
 * SECURITY
 *   - Deployed with verify_jwt = false (calendar apps can't sign in); the
 *     unguessable token IS the access check, done by the database function
 *     dayforge.feed_tasks(token) (migration 011). No service_role key.
 *   - An unknown token gets an empty calendar, same as an account with no
 *     tasks, so tokens can't be probed.
 *   - Pinned and unscheduled tasks are never included.
 *
 * FORMAT NOTES
 *   - Times are "floating" (no zone) plus X-WR-TIMEZONE from `tz`, which is
 *     how DayForge itself treats times (local wall-clock), and how the
 *     .ics download (src/lib/icsExport.js) already works.
 *   - One VEVENT per occurrence, UID "<task id>-<date>@dayforge.app", so
 *     calendar apps update events in place between refreshes.
 *   - Google Calendar re-reads subscribed links on its own schedule (often
 *     every 12-24 hours); the refresh hints below are honoured by Apple and
 *     Outlook, ignored by Google.
 *
 * REVISION HISTORY
 *   v1  2026-12-09  First version.
 *   v2  2026-12-09  Uses the publishable key (SUPABASE_PUBLISHABLE_KEYS),
 *                   falling back to the legacy anon key; semicolons in
 *                   titles and notes are escaped correctly.
 * =============================================================================
 */
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

/**
 * The project's publishable API key for calls made as the caller (row level
 * security applies). Supabase provides SUPABASE_PUBLISHABLE_KEYS to every
 * function; the legacy SUPABASE_ANON_KEY is only a fallback, since legacy
 * keys are being retired.
 */
function publishableKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}')
    const key = keys.default || Object.values(keys)[0]
    if (key) return String(key)
  } catch { /* fall through to the legacy key */ }
  return Deno.env.get('SUPABASE_ANON_KEY') || ''
}

const PAST_DAYS = 30
const FUTURE_DAYS = 180

type Task = {
  id: string; title: string; notes: string | null; category: string; type: string; date: string
  start_time: string; duration_minutes: number; recurrence: string; recurrence_days: number[] | null; completed: boolean
}

/** iCalendar text escaping. */
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** Folds a content line to 75 octets (RFC 5545 3.1). */
function fold(line: string): string {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const out: string[] = []
  let cur = ''
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ch } else cur += ch
  }
  out.push(cur)
  return out.join('\r\n ')
}

/** "YYYY-MM-DD" for a UTC-midnight Date (date-only arithmetic). */
function iso(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Today's date in a time zone, as a UTC-midnight Date. */
function todayIn(tz: string): Date {
  let parts: string
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  } catch {
    parts = new Date().toISOString().slice(0, 10)
  }
  return new Date(parts + 'T00:00:00Z')
}

/** Same rule as src/lib/recurrence.js occursOnDate, on date-only values. */
function occursOn(t: Task, day: Date): boolean {
  const start = new Date(t.date + 'T00:00:00Z')
  if (day < start) return false
  if (t.recurrence === 'none') return day.getTime() === start.getTime()
  if (t.recurrence === 'daily') return true
  if (t.recurrence === 'weekly') {
    const days = t.recurrence_days && t.recurrence_days.length ? t.recurrence_days : [start.getUTCDay()]
    return days.includes(day.getUTCDay())
  }
  return false
}

/** Floating DATE-TIME for a day + minutes after midnight (may roll to the next day). */
function stamp(day: Date, minutes: number): string {
  const d = new Date(day.getTime() + minutes * 60_000)
  return d.toISOString().slice(0, 19).replace(/[-:]/g, '')
}

Deno.serve(async (req: Request) => {
  const u = new URL(req.url)
  const token = u.searchParams.get('token') || ''
  const tzParam = u.searchParams.get('tz') || 'UTC'
  const tz = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tzParam) ? tzParam : 'UTC'

  let tasks: Task[] = []
  if (/^[0-9a-f-]{36}$/i.test(token)) {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
      db: { schema: 'dayforge' },
      auth: { persistSession: false },
    })
    const { data, error } = await sb.rpc('feed_tasks', { p_token: token })
    if (error) return new Response('Calendar unavailable, try again later.', { status: 503 })
    tasks = (data || []) as Task[]
  }

  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const today = todayIn(tz)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DayForge//Calendar feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:DayForge',
    `X-WR-TIMEZONE:${tz}`,
    'X-PUBLISHED-TTL:PT1H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ]
  for (let i = -PAST_DAYS; i <= FUTURE_DAYS; i++) {
    const day = new Date(today.getTime() + i * 86_400_000)
    for (const t of tasks) {
      if (!occursOn(t, day)) continue
      const [h, m] = t.start_time.split(':').map(Number)
      const startMin = h * 60 + m
      const done = t.recurrence === 'none' && t.completed
      lines.push(
        'BEGIN:VEVENT',
        `UID:${t.id}-${iso(day)}@dayforge.app`,
        `DTSTAMP:${now}`,
        `DTSTART:${stamp(day, startMin)}`,
        `DTEND:${stamp(day, startMin + Math.max(5, t.duration_minutes || 30))}`,
        fold(`SUMMARY:${esc((done ? '✓ ' : '') + t.title)}`),
        `CATEGORIES:${t.category === 'work' ? 'Work' : 'Personal'}`,
        'TRANSP:OPAQUE',
      )
      if (t.notes) lines.push(fold(`DESCRIPTION:${esc(t.notes)}`))
      lines.push('END:VEVENT')
    }
  }
  lines.push('END:VCALENDAR')

  return new Response(lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="dayforge.ics"',
      'Cache-Control': 'no-cache, max-age=0',
      'Access-Control-Allow-Origin': '*',
    },
  })
})
