/**
 * =============================================================================
 * FILE: src/lib/calendarDates.js
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Date helpers for the calendar-style planner: weeks, month grids, the
 *   day/week titles in the top bar, and "which tasks happen on this day".
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Weeks start on Sunday (US calendars, like Google Calendar's default).
 *   - Everything is local time; dates are compared by calendar day, never by
 *     timestamp, so a daylight-saving change can't shift a day.
 *   - Pinned tasks never appear on the calendar (they live in Pinned).
 * =============================================================================
 */

import { addDays, occursOnDate, toISODate } from './recurrence'

/** Local midnight of the same calendar day. */
export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** True when two dates fall on the same calendar day. */
export function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** The Sunday that starts the week containing `date`. */
export function startOfWeek(date) {
  const d = startOfDay(date)
  return addDays(d, -d.getDay())
}

/** The 7 days (Sun..Sat) of the week containing `date`. */
export function weekDays(date) {
  const start = startOfWeek(date)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

/**
 * The 6x7 grid of days a month view shows (leading/trailing days from the
 * neighbouring months fill the first and last weeks).
 * @param {number} year
 * @param {number} month - 0-11.
 * @returns {Date[]} 42 days.
 */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1)
  const start = addDays(first, -first.getDay())
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

/** "December 2026". */
export function formatMonthYear(date) {
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

/** Top-bar title: "Wednesday, December 9, 2026" (day) or "Dec 6 – 12, 2026" (week). */
export function formatViewTitle(date, view, compact = false) {
  if (view === 'week') {
    const days = weekDays(date)
    const a = days[0]
    const b = days[6]
    const sameMonth = a.getMonth() === b.getMonth()
    const left = a.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    const right = b.toLocaleDateString(undefined, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' })
    return `${left} – ${right}, ${b.getFullYear()}`
  }
  if (compact) return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

/**
 * Tasks shown on one calendar day: timed ones (on the grid) and dated ones
 * without a time (in the "all day" row). Pinned tasks are left out.
 * @param {object[]} tasks
 * @param {Date} date
 * @returns {{timed: object[], untimed: object[]}}
 */
export function tasksOnDay(tasks, date) {
  const timed = []
  const untimed = []
  for (const t of tasks) {
    if (t.pinned || !t.date || !occursOnDate(t, date)) continue
    if (t.start_time) timed.push(t)
    else untimed.push(t)
  }
  return { timed, untimed }
}

/** Minutes since midnight for a Date. */
export function minutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes()
}

/** "HH:MM" for a minutes-since-midnight value (clamped to the day). */
export function hhmm(minutes) {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)))
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** "9 AM" / "12 PM" hour labels. */
export function hourLabel(h) {
  if (h === 0 || h === 24) return '12 AM'
  if (h === 12) return '12 PM'
  return h < 12 ? `${h} AM` : `${h - 12} PM`
}

/** "9:30 AM" from minutes since midnight (":00" dropped for whole hours when short). */
export function timeLabel(minutes, short = false) {
  const h24 = Math.floor(minutes / 60) % 24
  const m = Math.round(minutes % 60)
  const period = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  if (short && m === 0) return `${h12} ${period}`
  return `${h12}:${String(m).padStart(2, '0')} ${period}`
}

export { toISODate, addDays }
