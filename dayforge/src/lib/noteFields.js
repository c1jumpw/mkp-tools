/**
 * =============================================================================
 * FILE: src/lib/noteFields.js
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   One place that knows how a note's TITLE and BODY are stored, plus the
 *   small rules for Archive and Trash. Everything that shows, searches,
 *   splits or converts a note goes through here.
 *
 * HOW TITLES ARE STORED (migration 010)
 *   - Notes written since the Keep-style Notes screen have a `title` column
 *     (a string, possibly '' for "no title") and `content` holds only the
 *     body.
 *   - Older notes have `title` = null: their first non-empty line is the
 *     title and the rest is the body, exactly as the old notepad showed
 *     them. They switch to the new form the first time they're edited.
 *   So `title === null/undefined` means "old style", and '' means "a new
 *   note with no title".
 *
 * ARCHIVE AND TRASH (migration 010)
 *   - `archived` (boolean): hidden from Notes, shown under Archive.
 *   - `trashed_at` (timestamp or null): in Trash since then; deleted for
 *     good after TRASH_DAYS. A trashed note counts as trashed even if it was
 *     archived first (restoring it brings it back where it was).
 *
 * EDGE CASES
 *   - Before migration 010 is applied, rows simply lack these columns:
 *     undefined title = old style, undefined archived/trashed_at = neither.
 *   - The "--)" topic separator: the FIRST topic stays with the title the
 *     person typed; every later topic becomes its own note whose first line
 *     is its title (the same convention as the old capture box).
 * =============================================================================
 */

import { TOPIC_SEPARATOR_REGEX } from './notesParsing'

export const TRASH_DAYS = 7 // notes in Trash are deleted for good after this many days
const DAY_MS = 24 * 60 * 60 * 1000
const LEADING_BULLET_REGEX = /^[-•*]\s*/ // "- ", "* " or "• " at the start of a line

/** True for a note saved before titles had their own column. */
export function isLegacyNote(note) {
  return note.title === null || note.title === undefined
}

/**
 * Splits an old-style note's text into title (first non-empty line) and
 * body (everything after it, without the blank lines around it).
 * @param {string} content
 * @returns {{title: string, body: string}}
 */
export function splitLegacyContent(content) {
  const lines = (content || '').split('\n')
  const first = lines.findIndex((l) => l.trim() !== '')
  if (first === -1) return { title: '', body: '' }
  const title = lines[first].trim().replace(LEADING_BULLET_REGEX, '')
  const body = lines.slice(first + 1).join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '')
  return { title, body }
}

/**
 * The title and body to show or edit for any note, old style or new.
 * @param {object} note - a notes row.
 * @returns {{title: string, body: string}}
 */
export function getNoteFields(note) {
  if (isLegacyNote(note)) return splitLegacyContent(note.content)
  return { title: note.title || '', body: note.content || '' }
}

/** Lower-cased title + body, for search. */
export function noteSearchText(note) {
  const { title, body } = getNoteFields(note)
  return (title + '\n' + body).toLowerCase()
}

/** Non-empty body lines without their "- " / "* " markers. */
export function bodyBullets(body) {
  return (body || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(LEADING_BULLET_REGEX, ''))
}

/**
 * What "Convert to task" creates: the title becomes the task title and the
 * body lines become its notes as a "- " list (same result as before titles
 * existed). A note with no title uses its first body line as the title.
 * @param {object} note
 * @returns {{title: string, notes: string|null}}
 */
export function noteToTaskFields(note) {
  const { title, body } = getNoteFields(note)
  const bullets = bodyBullets(body)
  const taskTitle = title.trim() || bullets[0] || (note.content || '').slice(0, 80) || 'Note'
  const rest = title.trim() ? bullets : bullets.slice(1)
  return { title: taskTitle, notes: rest.length ? rest.map((b) => `- ${b}`).join('\n') : null }
}

/**
 * Turns what was typed into one or more notes, splitting the body at each
 * "--)" separator (see this file's header).
 * @param {string} title
 * @param {string} body
 * @returns {{title: string, content: string}[]} empty when nothing was typed.
 */
export function splitIntoNotes(title, body) {
  const segments = (body || '').split(TOPIC_SEPARATOR_REGEX).map((s) => s.trim())
  const out = []
  const firstBody = segments[0] || ''
  if ((title || '').trim() || firstBody) out.push({ title: (title || '').trim(), content: firstBody })
  for (const seg of segments.slice(1)) {
    if (!seg) continue // a trailing or doubled separator
    const { title: t, body: b } = splitLegacyContent(seg)
    out.push({ title: t, content: b })
  }
  return out
}

/** True when the body holds a "--)" separator followed by more text. */
export function hasTopicSeparator(body) {
  return splitIntoNotes('x', body).length > 1
}

/** In Trash (whatever else it is). */
export function isTrashed(note) {
  return !!note.trashed_at
}

/** Archived and not in Trash. */
export function isArchived(note) {
  return !!note.archived && !isTrashed(note)
}

/** Neither archived nor trashed: shows under Notes. */
export function isActiveNote(note) {
  return !note.archived && !isTrashed(note)
}

/** True once a trashed note has been in Trash for TRASH_DAYS. */
export function isTrashExpired(note, now = Date.now()) {
  if (!note.trashed_at) return false
  return now - Date.parse(note.trashed_at) >= TRASH_DAYS * DAY_MS
}

/** Whole days left before a trashed note is deleted for good (0 = today). */
export function trashDaysLeft(note, now = Date.now()) {
  if (!note.trashed_at) return null
  const left = TRASH_DAYS * DAY_MS - (now - Date.parse(note.trashed_at))
  return Math.max(0, Math.ceil(left / DAY_MS))
}

/**
 * "Edited 3:42 PM" today, "Edited Dec 8" this year, "Edited Dec 8, 2025" otherwise.
 * @param {string} iso
 * @returns {string}
 */
export function formatEdited(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return 'Edited ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  }
  return 'Edited ' + d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })
}
