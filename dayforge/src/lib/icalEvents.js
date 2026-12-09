/**
 * =============================================================================
 * FILE: src/lib/icalEvents.js
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Turns a calendar feed (an .ics file, e.g. Google Calendar's "secret
 *   address in iCal format") into the events DayForge shows for the days on
 *   screen: repeats expanded, moved/cancelled occurrences applied, time
 *   zones converted to this device's local time, and each event split into
 *   per-day pieces for the calendar grid.
 *
 * FUNCTIONS
 *   parseCalendar(text)                 -> parsed feed (reuse it; parsing is the slow part)
 *   expandEvents(parsed, from, to)      -> occurrences overlapping [from, to)
 *   bucketByDay(occurrences, days, meta) -> { iso: { timed, allDay } }
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Uses ical.js (repeat rules, EXDATE, RECURRENCE-ID overrides, time
 *     zones from the feed's VTIMEZONE blocks).
 *   - Cancelled events and cancelled single occurrences are skipped.
 *   - A repeat is walked from its first date; MAX_STEPS stops runaway rules
 *     (a daily repeat from 10 years ago is ~3,700 steps).
 *   - All-day events use the feed's dates as-is (no time zone shift); a
 *     multi-day one shows on each of its days.
 *   - A timed event crossing midnight shows on both days, clipped.
 * =============================================================================
 */

import ICAL from 'ical.js'
import { toISODate, minutesOfDay, startOfDay, addDays } from './calendarDates'

const MAX_STEPS = 50000

/**
 * Parses an .ics text once.
 * @param {string} text
 * @returns {{name: string|null, events: object[]}} events = master ICAL.Event
 *   objects with their moved/cancelled occurrences attached.
 */
export function parseCalendar(text) {
  const comp = new ICAL.Component(ICAL.parse(text))
  for (const vtz of comp.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(new ICAL.Timezone(vtz)) } catch { /* bad zone: times fall back to floating */ }
  }
  const masters = new Map()
  const exceptions = []
  const singles = []
  for (const v of comp.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(v)
    if (ev.isRecurrenceException()) exceptions.push(ev)
    else if (ev.uid && !masters.has(ev.uid)) masters.set(ev.uid, ev)
    else singles.push(ev)
  }
  for (const ex of exceptions) {
    const master = masters.get(ex.uid)
    if (master) master.relateException(ex)
    else singles.push(ex)
  }
  return { name: comp.getFirstPropertyValue('x-wr-calname') || null, events: [...masters.values(), ...singles] }
}

/** True when an ICAL component is marked cancelled. */
function cancelled(component) {
  return String(component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED'
}

/** One occurrence in plain values. */
function occurrence(item, startTime, endTime, key) {
  const c = item.component
  return {
    key,
    uid: item.uid,
    title: item.summary || '(No title)',
    start: startTime.toJSDate(),
    end: endTime.toJSDate(),
    allDay: startTime.isDate,
    location: item.location || '',
    description: (item.description || '').slice(0, 2000),
    url: c.getFirstPropertyValue('url') || '',
  }
}

/**
 * Occurrences overlapping [from, to).
 * @param {{events: object[]}} parsed
 * @param {Date} from
 * @param {Date} to
 * @returns {object[]}
 */
export function expandEvents(parsed, from, to) {
  const out = []
  for (const ev of parsed.events) {
    try {
      if (!ev.startDate) continue
      if (ev.isRecurring()) {
        const it = ev.iterator()
        let next
        let steps = 0
        while ((next = it.next()) && steps++ < MAX_STEPS) {
          if (next.toJSDate() >= to) break
          const det = ev.getOccurrenceDetails(next)
          if (cancelled(det.item.component)) continue
          const end = det.endDate || det.startDate
          if (end.toJSDate() <= from && !(det.startDate.isDate && det.startDate.toJSDate() >= from)) continue
          out.push(occurrence(det.item, det.startDate, end, `${ev.uid}:${next.toString()}`))
        }
      } else {
        if (cancelled(ev.component)) continue
        const end = ev.endDate || ev.startDate
        const s = ev.startDate.toJSDate()
        const e = end.toJSDate()
        if (s < to && (e > from || (ev.startDate.isDate && s >= from))) out.push(occurrence(ev, ev.startDate, end, `${ev.uid}:${ev.startDate.toString()}`))
      }
    } catch {
      // One malformed event shouldn't hide the rest of the calendar.
    }
  }
  return out
}

/**
 * Splits occurrences into the shown days.
 * @param {object[]} occurrences - from expandEvents.
 * @param {Date[]} days
 * @param {{id: string, name: string, color: string|null}} meta - the connection.
 * @returns {Object<string, {timed: object[], allDay: object[]}>}
 */
export function bucketByDay(occurrences, days, meta) {
  const out = {}
  for (const d of days) out[toISODate(d)] = { timed: [], allDay: [] }
  for (const o of occurrences) {
    const base = { title: o.title, location: o.location, description: o.description, url: o.url, calendarName: meta.name, color: meta.color || null, start: o.start, end: o.end, allDay: o.allDay }
    if (o.allDay) {
      // All-day: [start, end) in whole days (end defaults to the next day).
      const last = o.end > o.start ? addDays(startOfDay(o.end), -1) : startOfDay(o.start)
      for (const d of days) {
        const day = startOfDay(d)
        if (day >= startOfDay(o.start) && day <= last) out[toISODate(d)].allDay.push({ ...base, id: `${meta.id}:${o.key}` })
      }
      continue
    }
    for (const d of days) {
      const dayStart = startOfDay(d)
      const dayEnd = addDays(dayStart, 1)
      if (o.start >= dayEnd || o.end <= dayStart) continue
      const startMin = o.start <= dayStart ? 0 : minutesOfDay(o.start)
      const endMin = o.end >= dayEnd ? 24 * 60 : minutesOfDay(o.end)
      if (endMin <= startMin && o.end > o.start) continue
      out[toISODate(d)].timed.push({ ...base, id: `${meta.id}:${o.key}:${toISODate(d)}`, startMin, endMin: Math.max(endMin, startMin + 15) })
    }
  }
  return out
}
