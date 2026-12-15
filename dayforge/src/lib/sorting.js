/**
 * =============================================================================
 * FILE: src/lib/sorting.js
 * VERSION: v1 (2026-12-14)
 * =============================================================================
 * PURPOSE
 *   Small, pure helpers for Sort notes (SortNotes.jsx): which notes count
 *   as unsorted, the kinds of item and their labels, how sure a suggestion
 *   is, and how an item becomes a row in DayForge (taskFieldsFor) or in the
 *   MKC Core queue.
 *
 * THE UNSORTED RULE (same as supabase/functions/dayforge-sort)
 *   A note is unsorted when it has text, is not pinned, archived, trashed
 *   or already converted, and was never sorted or was edited since
 *   (updated_at more than a second after sorted_at).
 *
 * REVISION HISTORY
 *   v1  2026-12-14  First version.
 * =============================================================================
 */

export const KINDS = [
  { id: 'task', label: 'Task' },
  { id: 'reminder', label: 'Reminder' },
  { id: 'event', label: 'Event' },
  { id: 'follow-up', label: 'Follow-up' },
  { id: 'idea', label: 'Idea' },
  { id: 'reference', label: 'Reference' },
  { id: 'drop', label: 'Drop' },
]
export const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.id, k.label]))
export const SURE = 0.8 // "Accept all the sure ones" takes suggestions at or above this

/**
 * Whether a note is waiting to be sorted.
 * @param {object} n - a notes row
 * @returns {boolean}
 */
export function isUnsorted(n) {
  if (!n || n.pinned || n.archived || n.trashed_at || n.converted) return false
  if (!((n.content || '').trim() || (n.title || '').trim())) return false
  if (!n.sorted_at) return true
  return Date.parse(n.updated_at) > Date.parse(n.sorted_at) + 1000
}

/**
 * How sure a suggestion is, in words.
 * @param {number} c - 0..1
 * @returns {'sure'|'likely'|'unsure'}
 */
export function sureness(c) {
  if (c >= SURE) return 'sure'
  if (c >= 0.5) return 'likely'
  return 'unsure'
}

/**
 * The tasks-table fields for an item headed to a DayForge task place.
 * @param {object} item - the (possibly edited) suggestion
 * @param {object} place - its playbook place
 * @param {string} todayISO - used when a "day" place has no date
 * @returns {object} columns for useDayForgeData().addTask
 */
export function taskFieldsFor(item, place, todayISO) {
  const type = item.kind === 'event' ? 'event' : item.kind === 'reminder' ? 'reminder' : 'todo'
  const base = {
    title: item.title.trim().slice(0, 200),
    notes: (item.details || '').trim() || null,
    type,
    category: item.category === 'work' ? 'work' : 'personal',
    pinned: false,
    date: null,
    start_time: null,
    duration_minutes: item.duration_minutes >= 5 ? item.duration_minutes : 30,
  }
  if (place.target === 'pinned') return { ...base, type: 'reminder', pinned: true }
  if (place.target === 'dated') {
    return { ...base, date: item.date || todayISO, start_time: item.start_time ? item.start_time + ':00' : null }
  }
  return base // 'task': Unscheduled, no day yet
}

/**
 * The line added to the end of a sorted note, saying where its items went.
 * @param {{ title: string, placeTitle: string }[]} done - accepted items
 * @param {string} dateLabel - e.g. "Dec 14"
 * @returns {string}
 */
export function sortedFooter(done, dateLabel) {
  if (!done.length) return `— Sorted ${dateLabel}: nothing to keep.`
  const parts = done.map((d) => `${d.title} → ${d.placeTitle.replace(/^DayForge › /, '')}`)
  return `— Sorted ${dateLabel}: ${parts.join('; ')}`
}
