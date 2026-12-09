/**
 * =============================================================================
 * FILE: src/lib/quickNote.js
 * VERSION: v2 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Settings and small helpers for "open straight to a note": on a phone,
 *   opening DayForge (or coming back to it after a while) goes directly to
 *   the full-screen note editor, because the usual reason to open the app
 *   on a phone is to jot something down.
 *
 * THE RULE (decided here, carried out by Dashboard.jsx + NotesPanel.jsx)
 *   mode 'smart'  (default) reopen the most recently edited note if it was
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
 *   - Coming back counts only after AWAY_MS in the background, so hopping
 *     to another app to copy something doesn't pull you out of where you were.
 *   - The screenshot script marks the device ('capture' under the tour key)
 *     so the editor never covers the screens being captured.
 *   - A new note isn't saved until something is typed (see NotesPanel).
 *   - Archived and trashed notes are never reopened (v2).
 *
 * REVISION HISTORY
 *   v1  2026-12-09  Initial version.
 *   v2  2026-12-09  Keep-style Notes: skip archived and trashed notes.
 * =============================================================================
 */

export const QUICK_NOTE_KEY = 'dayforge-quick-note' // localStorage: one of QUICK_NOTE_MODES' ids
export const QUICK_NOTE_MODES = [
  { id: 'smart', label: 'Recent note, or a new one', hint: 'Reopens a note you edited in the last 15 minutes. Otherwise starts a new note.' },
  { id: 'new', label: 'Always a new note', hint: 'Every open starts a fresh note.' },
  { id: 'recent', label: 'Always my most recent note', hint: 'Every open continues the note you edited last.' },
  { id: 'off', label: 'Off', hint: 'Open on the day view.' },
]
export const DEFAULT_QUICK_NOTE_MODE = 'smart'
export const RECENT_NOTE_MS = 15 * 60 * 1000 // 'smart': how recently a note must have been edited to be reopened
export const AWAY_MS = 60 * 1000 // background time after which coming back counts as "opening" again
const PHONE_MAX_WIDTH = 820

/** The saved mode for this device (DEFAULT_QUICK_NOTE_MODE if unset or unreadable). */
export function getQuickNoteMode() {
  try {
    const v = localStorage.getItem(QUICK_NOTE_KEY)
    return QUICK_NOTE_MODES.some((m) => m.id === v) ? v : DEFAULT_QUICK_NOTE_MODE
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
 * @param {'smart'|'new'|'recent'} mode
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
