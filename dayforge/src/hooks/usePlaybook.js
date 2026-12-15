/**
 * =============================================================================
 * FILE: src/hooks/usePlaybook.js
 * VERSION: v1 (2026-12-14)
 * =============================================================================
 * PURPOSE
 *   Loads and edits the Playbook (dayforge.playbook, migration 012): the
 *   shared rulebook of places (where things go), activity types and house
 *   rules. Everyone signed in reads it; admins change it. The Sort notes
 *   function reads the same rows as Gemini's instructions.
 *
 * RESPONSIBILITIES
 *   - entries / places / activities / rules, loaded once per open.
 *   - save(entry) inserts or updates; remove(id); history(id) lists past
 *     versions (admins only, from playbook_history); restore(snapshot)
 *     puts an old version back (itself recorded as a change).
 *   - setupNeeded when the tables don't exist yet (migration 012 not run).
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Permissions are enforced by row level security: a non-admin's save
 *     fails with an error even if a button were shown by mistake.
 *   - A restore of a deleted entry re-creates it with its old id and key.
 *
 * REVISION HISTORY
 *   v1  2026-12-14  First version.
 * =============================================================================
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const MISSING_TABLE = new Set(['42P01', 'PGRST205'])
// Columns a person may edit (the rest are kept by the database).
const EDITABLE = ['kind', 'key', 'title', 'summary', 'details', 'title_pattern', 'size', 'system', 'target', 'places', 'examples', 'sort', 'active']

/**
 * A readable label for a place's target, e.g. "a task with a day".
 * @param {object} place - playbook row of kind 'place'
 * @returns {string}
 */
export function placeTargetLabel(place) {
  if (place.system === 'core') return 'Waits for MKC Core'
  const t = place.target || ''
  if (t === 'dated') return 'Task on a day'
  if (t === 'task') return 'Task in Unscheduled'
  if (t === 'pinned') return 'Pinned reminder'
  if (t.startsWith('note:')) return `Note labeled ${t.slice(5)}`
  return 'Task in Unscheduled'
}

/**
 * The Playbook rows and the calls that change them.
 * @returns {{ loading, error, setupNeeded, entries, places, activities, rules, byKey, reload, save, remove, history, restore }}
 */
export function usePlaybook() {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [setupNeeded, setSetupNeeded] = useState(false)

  /** Loads every row (inactive ones too, so admins can switch them back on). */
  const reload = useCallback(async () => {
    setLoading(true)
    const { data, error: err } = await supabase.from('playbook').select('*').order('kind').order('sort').order('title')
    if (err) {
      if (MISSING_TABLE.has(err.code)) setSetupNeeded(true)
      else setError(err.message)
    } else {
      setEntries(data || [])
      setSetupNeeded(false)
      setError(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => { reload() }, [reload])

  /**
   * Adds or changes one entry. Returns the saved row.
   * @param {object} entry - with id to update, without to insert.
   */
  async function save(entry) {
    const fields = {}
    for (const k of EDITABLE) if (entry[k] !== undefined) fields[k] = entry[k]
    const req = entry.id
      ? supabase.from('playbook').update(fields).eq('id', entry.id).select().single()
      : supabase.from('playbook').insert(fields).select().single()
    const { data, error: err } = await req
    if (err) throw new Error(err.code === '42501' ? 'Only admins can change the Playbook.' : err.code === '23505' ? 'That short name (key) is already used.' : err.message)
    setEntries((prev) => (entry.id ? prev.map((e) => (e.id === data.id ? data : e)) : [...prev, data]))
    return data
  }

  /** Removes one entry for good (its history keeps a copy for Restore). */
  async function remove(id) {
    const { error: err } = await supabase.from('playbook').delete().eq('id', id)
    if (err) throw new Error(err.message)
    setEntries((prev) => prev.filter((e) => e.id !== id))
  }

  /**
   * Past versions of one entry, newest first (admins only).
   * @param {string} id
   * @returns {Promise<object[]>} rows of { id, action, snapshot, changed_at }
   */
  async function history(id) {
    const { data, error: err } = await supabase.from('playbook_history')
      .select('id, action, snapshot, changed_at').eq('entry_id', id).order('changed_at', { ascending: false }).limit(30)
    if (err) throw new Error(err.message)
    return data || []
  }

  /**
   * Puts an old version back: updates the entry, or re-creates it if it
   * was removed.
   * @param {object} snapshot - a playbook_history.snapshot
   */
  async function restore(snapshot) {
    const exists = entries.some((e) => e.id === snapshot.id)
    if (exists) return save({ ...snapshot })
    const fields = { id: snapshot.id }
    for (const k of EDITABLE) if (snapshot[k] !== undefined) fields[k] = snapshot[k]
    const { data, error: err } = await supabase.from('playbook').insert(fields).select().single()
    if (err) throw new Error(err.message)
    setEntries((prev) => [...prev, data])
    return data
  }

  const derived = useMemo(() => {
    const byKey = new Map(entries.map((e) => [e.key, e]))
    return {
      byKey,
      places: entries.filter((e) => e.kind === 'place'),
      activities: entries.filter((e) => e.kind === 'activity'),
      rules: entries.filter((e) => e.kind === 'rule'),
    }
  }, [entries])

  return { loading, error, setupNeeded, entries, ...derived, reload, save, remove, history, restore }
}
