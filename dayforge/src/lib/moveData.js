/**
 * =============================================================================
 * FILE: src/lib/moveData.js
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   One-time move of a person's DayForge data from the OLD standalone
 *   Supabase project into DayForge's new home (the `dayforge` schema of the
 *   shared mkp-tools project). Runs in the browser, as the person, so it
 *   needs no admin access to either project: it reads what they're allowed
 *   to read in the old one and writes it as them in the new one.
 *
 * WHAT MOVES
 *   Labels, tasks (with voice notes), completions, routines and their
 *   items, notes, and task/note attachments (rows + the files themselves).
 *   The "seen What's new up to here" marker moves too.
 *
 * HOW
 *   - Rows keep their ids, so links between them (a note's labels, a
 *     task's completions) stay valid. Only user_id changes (the account
 *     has a new id in the new project).
 *   - Files live under "<user id>/..." in private buckets with the same
 *     names in both projects. Each is downloaded from the old project and
 *     uploaded under the new user id; rows are written with the new path.
 *   - Safe to re-run: rows are upserted by id (existing ones are left
 *     alone), uploads that already exist are skipped. If it stops halfway
 *     (connection lost, app closed), the next sign-in simply continues.
 *   - The old project is only read, never changed: it remains a backup.
 *   - Done is recorded on the NEW account (user_metadata[MOVED_META_KEY]),
 *     so it never runs twice, on any device.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - The old project may predate a migration (no note_labels table, no
 *     notes.label_ids / pinned / color): missing tables are skipped and
 *     missing columns are simply absent from the copied rows (the new
 *     table's defaults apply).
 *   - A file that can't be copied (deleted, too large for the connection)
 *     doesn't stop the move; it's counted in `filesFailed` and its row
 *     still moves, pointing at where the file would be.
 *   - Tables are read in pages of PAGE rows, so large accounts work.
 * =============================================================================
 */

import { supabase, getLegacySupabase, LEGACY_PROJECT_REF } from './supabaseClient'

export const MOVED_META_KEY = 'dayforge_moved' // user_metadata: { from, at, counts } once a person's data has been moved (or there was none)
const SEEN_META_KEY = 'dayforge_seen_release' // same key hooks/useOnboarding.js uses
const PAGE = 500
// Postgres / PostgREST codes meaning "this table isn't there".
const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205', 'PGRST204'])

// Copy order respects references: parents before children.
const TABLES = [
  { name: 'note_labels', label: 'labels' },
  { name: 'tasks', label: 'tasks', fileColumn: 'voice_note_path', bucket: 'voice-notes' },
  { name: 'task_completions', label: 'completed days' },
  { name: 'routines', label: 'routines' },
  { name: 'routine_items', label: 'routine steps' },
  { name: 'notes', label: 'notes' },
  { name: 'task_attachments', label: 'task files', fileColumn: 'storage_path', bucket: 'entry-images' },
  { name: 'note_attachments', label: 'note files', fileColumn: 'storage_path', bucket: 'entry-images' },
]

/** Reads every row the signed-in person owns in an old-project table ([] if the table doesn't exist). */
async function readAll(legacy, table) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await legacy.from(table).select('*').order('id').range(from, from + PAGE - 1)
    if (error) {
      if (MISSING_TABLE_CODES.has(error.code)) return []
      throw new Error(`Couldn't read ${table}: ${error.message}`)
    }
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

/** "<old uid>/rest" -> "<new uid>/rest" (paths not under the old uid are kept as they are). */
function rehomePath(path, oldUid, newUid) {
  return path && path.startsWith(oldUid + '/') ? newUid + path.slice(oldUid.length) : path
}

/**
 * Copies one file between projects. Resolves true if it's in the new
 * project afterwards (copied now or already there), false if it couldn't be.
 */
async function copyFile(legacy, bucket, oldPath, newPath) {
  try {
    const { data: blob, error: downErr } = await legacy.storage.from(bucket).download(oldPath)
    if (downErr || !blob) return false
    const { error: upErr } = await supabase.storage.from(bucket).upload(newPath, blob, { contentType: blob.type || undefined, upsert: false })
    if (!upErr) return true
    return /exists|duplicate/i.test(upErr.message || '') || upErr.statusCode === '409'
  } catch {
    return false
  }
}

/**
 * Is there anything to move for this device's old sign-in?
 * @returns {Promise<{id: string, email: string}|null>} the old account, or null when not signed in there
 */
export async function getLegacyUser() {
  const { data } = await getLegacySupabase().auth.getSession()
  const u = data?.session?.user
  return u ? { id: u.id, email: u.email } : null
}

/**
 * Moves everything (see file header). Call with the NEW project's signed-in user.
 * @param {{id: string}} newUser
 * @param {(progress: {step: string, done: number, total: number}) => void} [onProgress]
 * @returns {Promise<{counts: object, files: number, filesFailed: number}>}
 * @throws Error with a readable message if a table can't be read or written
 */
export async function moveMyData(newUser, onProgress = () => {}) {
  const legacy = getLegacySupabase()
  const { data: sessionData } = await legacy.auth.getSession()
  const oldUser = sessionData?.session?.user
  if (!oldUser) throw new Error('Not signed in to the old DayForge on this device.')

  const counts = {}
  let files = 0
  let filesFailed = 0
  const total = TABLES.length + 1
  let done = 0

  for (const t of TABLES) {
    onProgress({ step: `Moving ${t.label}…`, done, total })
    const rows = await readAll(legacy, t.name)
    const out = []
    for (const row of rows) {
      const copy = { ...row, user_id: newUser.id }
      if (t.fileColumn && row[t.fileColumn]) {
        const newPath = rehomePath(row[t.fileColumn], oldUser.id, newUser.id)
        onProgress({ step: `Moving ${t.label}… file ${files + filesFailed + 1}`, done, total })
        if (await copyFile(legacy, t.bucket, row[t.fileColumn], newPath)) files += 1
        else filesFailed += 1
        copy[t.fileColumn] = newPath
      }
      out.push(copy)
    }
    for (let i = 0; i < out.length; i += PAGE) {
      const { error } = await supabase.from(t.name).upsert(out.slice(i, i + PAGE), { onConflict: 'id', ignoreDuplicates: true })
      if (error) throw new Error(`Couldn't save ${t.label}: ${error.message}`)
    }
    counts[t.name] = rows.length
    done += 1
  }

  onProgress({ step: 'Finishing…', done, total })
  const meta = { [MOVED_META_KEY]: { from: LEGACY_PROJECT_REF, at: new Date().toISOString(), counts, files, filesFailed } }
  const seen = oldUser.user_metadata?.[SEEN_META_KEY]
  if (seen?.id) meta[SEEN_META_KEY] = seen
  const { error: metaErr } = await supabase.auth.updateUser({ data: meta })
  if (metaErr) throw new Error(`Everything was copied, but it couldn't be marked as done: ${metaErr.message}`)
  onProgress({ step: 'Done', done: total, total })
  return { counts, files, filesFailed }
}

/** Records "nothing to move" so the check isn't repeated on this account. */
export async function markNothingToMove() {
  await supabase.auth.updateUser({ data: { [MOVED_META_KEY]: { from: null, at: new Date().toISOString() } } })
}
