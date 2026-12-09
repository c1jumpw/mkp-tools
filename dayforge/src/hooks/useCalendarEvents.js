/**
 * =============================================================================
 * FILE: src/hooks/useCalendarEvents.js
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Connected calendars (migration 011):
 *     - Calendars IN: other calendars shown on the planner, read-only. You
 *       paste a private calendar link (e.g. Google Calendar's "Secret
 *       address in iCal format"); the `dayforge-ical` edge function fetches
 *       it (browsers can't read Google's feed directly) and this hook turns
 *       it into events for the days on screen (lib/icalEvents.js).
 *     - DayForge OUT: a private link Google Calendar can subscribe to
 *       ("From URL"), served by the `dayforge-feed` edge function.
 *
 * RETURNS
 *   { setupNeeded, connections, status, eventsByIso, version, hasEventsOn,
 *     addConnection, updateConnection, removeConnection, refresh,
 *     feedUrl, createFeed, resetFeed, removeFeed }
 *
 * WHEN FEEDS ARE FETCHED
 *   On load, when a connection is added or changed, every REFRESH_MS while
 *   open, and when the app comes back to the front after STALE_MS. Each
 *   feed's parsed copy is kept in memory; changing the day or week only
 *   re-expands it (no new download).
 *
 * ASSUMPTIONS / EDGE CASES
 *   - The calendar link is private (anyone with it can read that calendar);
 *     it's stored in the person's own row, protected by row level security,
 *     and only ever sent to our edge function.
 *   - Before migration 011 runs, `setupNeeded` is true and nothing breaks.
 *   - A feed that fails keeps its last good events and reports the error.
 *   - Google refreshes its copy of a subscribed DayForge link on its own
 *     schedule (often 12-24 hours); nothing here can speed that up.
 * =============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, supabaseUrl, DB_SCHEMA } from '../lib/supabaseClient'
import { parseCalendar, expandEvents, bucketByDay } from '../lib/icalEvents'
import { toISODate, startOfDay, addDays } from '../lib/calendarDates'

const REFRESH_MS = 15 * 60 * 1000
const STALE_MS = 5 * 60 * 1000
export const CALENDAR_COLORS = ['#7986cb', '#33b679', '#e67c73', '#f6bf26', '#8e24aa', '#039be5', '#616161']

/** Missing table / not exposed yet (migration 011 not run). */
function isMissingTable(err) {
  return !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message || ''))
}

/** The public URL of the DayForge feed for a token. */
function feedUrlFor(token) {
  if (!token) return null
  const base = supabaseUrl
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  return `${base}/functions/v1/dayforge-feed?token=${token}&tz=${encodeURIComponent(tz)}`
}

/**
 * @param {Date[]} shownDates - the days on screen.
 */
export function useCalendarEvents(shownDates) {
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [connections, setConnections] = useState([])
  const [status, setStatus] = useState({}) // id -> { loading, error, fetchedAt }
  const [version, setVersion] = useState(0) // bumps when parsed feeds change
  const [feed, setFeed] = useState(null) // { token } | null
  const parsedRef = useRef({}) // id -> { parsed, fetchedAt }
  const lastFetchRef = useRef(0)

  /** Loads the connection rows and the feed token. */
  const loadRows = useCallback(async () => {
    const [c, f] = await Promise.all([
      supabase.from('calendar_connections').select('*').order('created_at', { ascending: true }),
      supabase.from('calendar_feeds').select('token').maybeSingle(),
    ])
    if (isMissingTable(c.error)) { setSetupNeeded(true); return [] }
    setSetupNeeded(false)
    const rows = c.data || []
    setConnections(rows)
    if (!f.error) setFeed(f.data || null)
    return rows
  }, [])

  /** Downloads and parses one feed (keeps the old copy on failure). */
  const fetchOne = useCallback(async (conn) => {
    setStatus((s) => ({ ...s, [conn.id]: { ...(s[conn.id] || {}), loading: true } }))
    try {
      const { data, error } = await supabase.functions.invoke('dayforge-ical', { body: { connection_id: conn.id } })
      if (error) {
        let detail = error.message
        try { detail = (await error.context?.json())?.error || detail } catch { /* not JSON */ }
        throw new Error(detail)
      }
      const text = typeof data === 'string' ? data : await new Response(data).text()
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("That link didn't return a calendar. Check it's the secret iCal address.")
      parsedRef.current[conn.id] = { parsed: parseCalendar(text), fetchedAt: Date.now() }
      setStatus((s) => ({ ...s, [conn.id]: { loading: false, error: null, fetchedAt: Date.now() } }))
      setVersion((v) => v + 1)
    } catch (err) {
      setStatus((s) => ({ ...s, [conn.id]: { ...(s[conn.id] || {}), loading: false, error: err.message || 'Could not load this calendar' } }))
    }
  }, [])

  /** Re-downloads every shown calendar. */
  const refresh = useCallback(async (rows) => {
    lastFetchRef.current = Date.now()
    const list = (rows || connections).filter((c) => c.enabled)
    await Promise.all(list.map(fetchOne))
  }, [connections, fetchOne])

  // First load.
  useEffect(() => {
    let cancelled = false
    loadRows().then((rows) => { if (!cancelled && rows.length) refresh(rows) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Every REFRESH_MS, and when the app returns after STALE_MS.
  useEffect(() => {
    const t = setInterval(() => refresh(), REFRESH_MS)
    function onVisible() {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchRef.current > STALE_MS) refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible) }
  }, [refresh])

  // Events for the shown days (recomputed from the parsed copies).
  const isoKey = shownDates.map(toISODate).join(',')
  const eventsByIso = useMemo(() => {
    const out = {}
    for (const d of shownDates) out[toISODate(d)] = { timed: [], allDay: [] }
    if (!shownDates.length) return out
    const from = startOfDay(shownDates[0])
    const to = addDays(startOfDay(shownDates[shownDates.length - 1]), 1)
    connections.forEach((c, i) => {
      const entry = parsedRef.current[c.id]
      if (!c.enabled || !entry) return
      const meta = { id: c.id, name: c.name, color: c.color || CALENDAR_COLORS[i % CALENDAR_COLORS.length] }
      const buckets = bucketByDay(expandEvents(entry.parsed, from, to), shownDates, meta)
      for (const iso of Object.keys(buckets)) {
        out[iso].timed.push(...buckets[iso].timed)
        out[iso].allDay.push(...buckets[iso].allDay)
      }
    })
    return out
    // version tracks parsedRef changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isoKey, connections, version])

  /** Whether any shown calendar has something on a day (phone week dots). */
  const hasEventsOn = useCallback((date) => {
    const from = startOfDay(date)
    const to = addDays(from, 1)
    return connections.some((c) => c.enabled && parsedRef.current[c.id] && expandEvents(parsedRef.current[c.id].parsed, from, to).length > 0)
  }, [connections])

  /** Adds a calendar link and loads it. */
  const addConnection = useCallback(async ({ name, url, color }) => {
    const clean = url.trim().replace(/^webcal:\/\//i, 'https://')
    const { data, error } = await supabase.from('calendar_connections').insert({ name: name.trim(), url: clean, color: color || null }).select().single()
    if (error) throw error
    setConnections((prev) => [...prev, data])
    await fetchOne(data)
    return data
  }, [fetchOne])

  /** Renames, recolors or shows/hides a calendar. */
  const updateConnection = useCallback(async (id, fields) => {
    const { data, error } = await supabase.from('calendar_connections').update(fields).eq('id', id).select().single()
    if (error) throw error
    setConnections((prev) => prev.map((c) => (c.id === id ? data : c)))
    if (fields.enabled && !parsedRef.current[id]) fetchOne(data)
    else setVersion((v) => v + 1)
  }, [fetchOne])

  /** Removes a calendar (its events disappear from DayForge only). */
  const removeConnection = useCallback(async (id) => {
    const { error } = await supabase.from('calendar_connections').delete().eq('id', id)
    if (error) throw error
    delete parsedRef.current[id]
    setConnections((prev) => prev.filter((c) => c.id !== id))
    setVersion((v) => v + 1)
  }, [])

  /** Makes the private DayForge link (one per account). */
  const createFeed = useCallback(async () => {
    const { data, error } = await supabase.from('calendar_feeds').insert({}).select('token').single()
    if (error) throw error
    setFeed(data)
  }, [])

  /** A new link; the old one stops working (e.g. if it was shared by mistake). */
  const resetFeed = useCallback(async () => {
    const { data, error } = await supabase.from('calendar_feeds').update({ token: crypto.randomUUID() }).not('token', 'is', null).select('token').single()
    if (error) throw error
    setFeed(data)
  }, [])

  /** Turns the DayForge link off. */
  const removeFeed = useCallback(async () => {
    const { error } = await supabase.from('calendar_feeds').delete().not('token', 'is', null)
    if (error) throw error
    setFeed(null)
  }, [])

  return {
    setupNeeded,
    connections,
    status,
    eventsByIso,
    version,
    hasEventsOn,
    addConnection,
    updateConnection,
    removeConnection,
    refresh: () => refresh(),
    feedUrl: feedUrlFor(feed?.token),
    hasFeed: !!feed,
    createFeed,
    resetFeed,
    removeFeed,
    schema: DB_SCHEMA,
  }
}
