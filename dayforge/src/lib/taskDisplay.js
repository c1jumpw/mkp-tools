/**
 * =============================================================================
 * FILE: src/lib/taskDisplay.js
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   How a task looks on the planner: its category colors (personal = ember,
 *   work = blue, as CSS variables from index.css's --cat-* tokens) and its
 *   time range label.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Unknown categories show as personal.
 *   - A task without a start time has no time range ('').
 * =============================================================================
 */

import { timeToMinutes } from './recurrence'
import { timeLabel } from './calendarDates'

const CAT = {
  work: { fg: 'var(--cat-work)', bg: 'var(--cat-work-bg)' },
  personal: { fg: 'var(--cat-personal)', bg: 'var(--cat-personal-bg)' },
}

/** Category colors for a task: { fg, bg } as CSS values. */
export function catColors(task) {
  return CAT[task.category] || CAT.personal
}

/** "9:00 – 10:30 AM" for a task's start + duration. */
export function taskTimeRange(task) {
  const start = timeToMinutes(task.start_time)
  if (start === null) return ''
  const end = start + (task.duration_minutes || 30)
  return `${timeLabel(start, true)} – ${timeLabel(end, true)}`
}
