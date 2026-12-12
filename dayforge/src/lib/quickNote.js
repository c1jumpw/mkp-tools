/**
 * =============================================================================
 * FILE: src/lib/quickNote.js
 * VERSION: v3 (2026-12-11)
 * =============================================================================
 * PURPOSE
 *   Settings and small helpers for what a phone shows when DayForge opens
 *   (or comes back after a while): by default two big buttons, + New note
 *   or the most recent note (OpenChooser.jsx), because the usual reason to
 *   open the app on a phone is to jot something down.
 *
 * THE RULE (decided here, carried out by Dashboard.jsx + NotesPanel.jsx)
 *   mode 'ask'    (default, v3) show the two choices over the planner:
 *                 + New note, or the most recent note. "Go to planner"
 *                 (or a tap outside) closes it.
 *   mode 'smart'  reopen the most recently edited note if it was
 *                 edited in the last RECENT_NOTE_MS; otherwise a new note.
 *   mode 'new'    always a new note.
 *   mode 'recent' always the most recently edited note (new if there is none).
 *   mode 'off'    never; DayForge opens on the day view as before.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - The setting is per device (localStorage), since it's about how THIS
 *     phone behaves. If storage is blocked the default applies.
 *   - "Phone" = a touch screen no wider than PHONE_MAX_WIDTH. Tablets and
 *     computers keep opening on the day view.
 *   - Coming back counts only after AWAY_MS in the background (ASK_AWAY_MS
 *     for 'ask', and never while Notes is already open), so hopping to
 *     another app to copy something doesn't pull you out of where you were.
 *   - v3 moved the setting to a new storage key so every phone gets the
 *     two-choice screen once; someone who had turned it Off stays Off.
 *   - The screenshot script marks the device ('capture' under the tour key)
 *     so the editor never covers the screens being captured.
 *   - A new note isn't saved until something is typed (see NotesPanel).
 *   - Archived and trashed notes are never reopened (v2).
 *
 * REVISION HISTORY
 *   v1  2026-12-09  Initial version.
 *   v2  2026-12-09  Keep-style Notes: skip archived and trashed notes.
 *   v3  2026-12-11  New default mode 'ask' (two choices on open), new
 *                   storage key (old 'off' carried over), ASK_AWAY_MS,
 *                   noteHeadline() and editedAgo() for the chooser.
 * =============================================================================
 */

export const QUICK_NOTE_KEY = 'dayforge-open-with' // localStorage (v3): one of QUICK_NOTE_MODES' ids
const LEGACY_KEY = 'dayforge-quick-note' // v1-v2 key; only an 'off' there is carried over
export const QUICK_NOTE_MODES = [
  { id: 'ask', label: 'Ask: new note or my most recent', hint: 'Shows two buttons: + New note, or open the note you edited last.' },
  { id: 'smart', label: 'Recent note, or a new one', hint: 'Reopens a note you edited in the last 15 minutes. Otherwise starts a new note.' },
  { id: 'new', label: 'Always a new note', hint: 'Every open starts a fresh note.' },
  { id: 'recent', label: 'Always my most recent note', hint: 'Every open continues the note you edited last.' },
  { id: 'off', label: 'Off', hint: 'Open on the day view.' },
]
export const DEFAULT_QUICK_NOTE_MODE = 'ask'
export const RECENT_NOTE_MS = 15 * 60 * 1000 // 'smart': how recently a note must have been edited to be reopened
export const AWAY_MS = 60 * 1000 // background time after which coming back counts as "opening" again
export const ASK_AWAY_MS = 5 * 60 * 1000 // the same for 'ask': a choice screen after a minute away would nag
const PHONE_MAX_WIDTH = 820

/** The saved mode for this device (DEFAULT_QUICK_NOTE_MODE if unset or unreadable). */
export function getQuickNoteMode() {
  try {
    const v = localStorage.getItem(QUICK_NOTE_KEY)
    if (QUICK_NOTE_MODES.some((m) => m.id === v)) return v
    if (localStorage.getItem(LEGACY_KEY) === 'off') return 'off' // turned off before v3: keep it off
    return DEFAULT_QUICK_NOTE_MODE
  } catch {
    return DEFAULT_QUICK_NOTE_MODE
  }
}

/** Saves the mode for this device. */
export function setQuickNoteMode(mode) {
  try { localStorage.setItem(QUICK_NOTE_KEY, mode) } catch { /* per-device convenience only */ }
}

/** True on a phone-sized touch device (see ASSUMPTIONS). */
export function isPhone() {
  try {
    return window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= PHONE_MAX_WIDTH
  } catch {
    return false
  }
}

/** True when the screenshot script is driving the app. */
export function isCaptureRun() {
  try { return localStorage.getItem('dayforge-tour-seen') === 'capture' } catch { return false }
}

/**
 * Which note (if any) to reopen under a mode.
 * @param {object[]} notes - all notes
 * @param {'smart'|'new'|'recent'} mode ('ask' is resolved to 'new' or 'recent' by the chooser)
 * @param {number} [now=Date.now()]
 * @returns {object|null} the note to reopen, or null for "start a new note"
 */
export function pickNoteToReopen(notes, mode, now = Date.now()) {
  if (mode === 'new') return null
  let latest = null
  for (const n of notes) {
    if (n.converted) continue // already turned into a task: not something to keep writing in
    if (n.archived || n.trashed_at) continue // put away (v2): reopening it would be a surprise
    const t = Date.parse(n.updated_at || n.created_at) || 0
    if (!latest || t > latest.t) latest = { note: n, t }
  }
  if (!latest) return null
  if (mode === 'recent') return latest.note
  return now - latest.t <= RECENT_NOTE_MS ? latest.note : null
}

/**
 * A note's name for the chooser: its title, else its first non-empty line.
 * @param {object} note
 * @returns {string}
 */
export function noteHeadline(note) {
  const title = (note.title || '').trim()
  if (title) return title
  const line = (note.content || '').split('\n').map((l) => l.trim()).find(Boolean)
  return line || 'Untitled note'
}

/**
 * "Edited just now" / "Edited 12 min ago" / "Edited 3 hr ago" / "Edited Dec 4".
 * @param {object} note
 * @param {number} [now=Date.now()]
 * @returns {string}
 */
export function editedAgo(note, now = Date.now()) {
  const t = Date.parse(note.updated_at || note.created_at)
  if (!t) return ''
  const mins = Math.floor((now - t) / 60000)
  if (mins < 1) return 'Edited just now'
  if (mins < 60) return `Edited ${mins} min ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `Edited ${hrs} hr ago`
  if (hrs < 48) return 'Edited yesterday'
  return 'Edited ' + new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
