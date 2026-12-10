/**
 * =============================================================================
 * FILE: supabase/functions/dayforge-ical/index.ts   (Supabase Edge Function)
 * VERSION: v2 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Fetches one of the signed-in person's connected calendars (an .ics link,
 *   e.g. Google Calendar's "Secret address in iCal format") and hands it to
 *   DayForge. Browsers can't read those links directly (no CORS), so the
 *   app asks this function instead.
 *
 * REQUEST
 *   POST { connection_id } with the person's sign-in token (supabase-js
 *   functions.invoke sends it). Deployed with verify_jwt = true.
 *
 * SECURITY
 *   - Reads the link with the CALLER'S token, so row level security only
 *     lets a person fetch their own calendars. No service_role key.
 *   - Only https links; local/private network addresses are refused, for
 *     the link and for every redirect it leads to.
 *   - 15-second timeout and a 5 MB size cap.
 *
 * DEPLOY
 *   Deployed from this file to project mkp-tools (gnhrdsndmjswkmcmoamr):
 *   `supabase functions deploy dayforge-ical` or the Supabase MCP tool.
 *
 * REVISION HISTORY
 *   v1  2026-12-09  First version.
 *   v2  2026-12-09  Uses the publishable key (SUPABASE_PUBLISHABLE_KEYS),
 *                   falling back to the legacy anon key. Redirects are
 *                   followed by hand (max 3), each hop checked like the
 *                   original link.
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

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const MAX_BYTES = 5_000_000
const PRIVATE_HOST = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i

/** JSON error/answer with CORS headers. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const auth = req.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in first' }, 401)

  let id = ''
  try {
    id = String((await req.json())?.connection_id || '')
  } catch {
    return json({ error: 'Bad request' }, 400)
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Bad request' }, 400)

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
    global: { headers: { Authorization: auth } },
    db: { schema: 'dayforge' },
    auth: { persistSession: false },
  })
  const { data: conn, error } = await sb.from('calendar_connections').select('url').eq('id', id).maybeSingle()
  if (error) return json({ error: 'Could not read the calendar link' }, 500)
  if (!conn) return json({ error: 'Calendar not found' }, 404)

  let url: URL
  try {
    url = new URL(conn.url.replace(/^webcal:\/\//i, 'https://'))
  } catch {
    return json({ error: 'That calendar link is not valid' }, 400)
  }
  if (url.protocol !== 'https:' || PRIVATE_HOST.test(url.hostname)) return json({ error: 'Only https calendar links work' }, 400)

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15_000)
  // Redirects are followed by hand (up to 3) so each hop gets the same
  // https / no-private-address check as the original link.
  let res!: Response
  try {
    let target = url
    for (let hop = 0; ; hop++) {
      res = await fetch(target, { signal: ctrl.signal, redirect: 'manual', headers: { Accept: 'text/calendar, */*', 'User-Agent': 'DayForge calendar fetch' } })
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!loc) break
      await res.body?.cancel()
      const next = new URL(loc, target)
      if (hop >= 3 || next.protocol !== 'https:' || PRIVATE_HOST.test(next.hostname)) {
        clearTimeout(timer)
        return json({ error: "That calendar link points somewhere DayForge can't read." }, 400)
      }
      target = next
    }
  } catch {
    clearTimeout(timer)
    return json({ error: "The calendar didn't answer. Try again later." }, 502)
  }
  if (!res.ok) {
    clearTimeout(timer)
    const msg = res.status === 404 || res.status === 403
      ? 'That calendar link no longer works (it may have been reset). Paste the current one.'
      : `The calendar answered with an error (${res.status}).`
    return json({ error: msg }, 502)
  }

  // Read with a size cap.
  const reader = res.body!.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BYTES) {
        await reader.cancel()
        return json({ error: 'That calendar is too large to show (over 5 MB).' }, 413)
      }
      chunks.push(value)
    }
  } catch {
    return json({ error: "The calendar didn't finish loading. Try again." }, 502)
  } finally {
    clearTimeout(timer)
  }
  const bytes = new Uint8Array(total)
  let at = 0
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength }
  const text = new TextDecoder().decode(bytes)
  if (!/BEGIN:VCALENDAR/i.test(text)) return json({ error: "That link didn't return a calendar. Check it's the secret iCal address." }, 422)

  return new Response(text, { headers: { ...CORS, 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } })
})
