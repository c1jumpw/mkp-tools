/**
 * =============================================================================
 * FILE: src/components/SortNotes.jsx
 * VERSION: v1 (2026-12-14)
 * =============================================================================
 * PURPOSE
 *   "Sort notes": Gemini reads the notes that haven't been sorted yet,
 *   splits them into items and suggests where each goes, following the
 *   Playbook. This screen shows the suggestions for review:
 *     - each item: what it is (kind), its title, its place, a day and time
 *       when the place is on the planner, the words it came from, why, and
 *       how sure Gemini is; Accept or Skip, both with Undo
 *     - "Accept all the sure ones" for suggestions at or above SURE
 *   When every item of a note is decided, the note is archived with a
 *   "Sorted" label and a closing line saying where each piece went, or kept
 *   (marked sorted) when it is worth keeping as it is.
 *
 * WHERE ACCEPTED ITEMS GO (the place's target, Playbook / migration 012)
 *   dayforge dated | task | pinned   → a DayForge task (lib/sorting.js)
 *   dayforge note:<Label>            → the note itself gets the label (when it
 *                                      is the note's only item), otherwise a
 *                                      new note with that label
 *   core (MKC Core)                  → a row in dayforge.core_queue, waiting
 *                                      until DayForge connects to MKC Core
 *   kind "drop"                      → nothing is made
 *   Every decision is recorded in sort_feedback; changed suggestions teach
 *   Gemini for next time.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - The function only suggests; every write here uses the person's own
 *     permissions (useDayForgeData and RLS).
 *   - Closing with items still undecided leaves those notes unsorted.
 *   - If every item of a note is skipped, the note is kept and marked
 *     sorted, so it doesn't come back tomorrow; editing it makes it
 *     unsorted again.
 *
 * REVISION HISTORY
 *   v1  2026-12-14  First version.
 * =============================================================================
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from './notes/icons'
import { supabase } from '../lib/supabaseClient'
import { toISODate } from '../lib/calendarDates'
import { KINDS, KIND_LABEL, SURE, isUnsorted, sortedFooter, sureness, taskFieldsFor } from '../lib/sorting'

const SURENESS = {
  sure: { label: 'Sure', color: 'var(--color-good, #81c995)' },
  likely: { label: 'Likely', color: 'var(--k-accent)' },
  unsure: { label: 'Unsure', color: 'var(--k-muted)' },
}

/** "Personal › Unscheduled" style name for a place. */
function placeName(p) {
  return p ? p.title.replace(/^DayForge › |^MKC Core › /, '') : ''
}

/**
 * The Sort notes screen.
 * @param {object} props
 * @param {object} props.data - useDayForgeData() result
 * @param {object} props.book - usePlaybook() result
 * @param {boolean} props.isAdmin
 * @param {() => void} props.onClose
 * @param {() => void} props.onOpenPlaybook
 */
export default function SortNotes({ data, book, isAdmin, onClose, onOpenPlaybook }) {
  const [phase, setPhase] = useState('loading') // loading | review | empty | error | setup
  const [message, setMessage] = useState('')
  const [batch, setBatch] = useState({ notes: [], remaining: 0 })
  const [items, setItems] = useState([])
  const [noteState, setNoteState] = useState({}) // noteId -> { status: 'archived'|'kept', prev }
  const [bulkBusy, setBulkBusy] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const itemsRef = useRef(items)
  itemsRef.current = items

  const unsortedCount = useMemo(() => data.notes.filter(isUnsorted).length, [data.notes])
  const today = toISODate(new Date())

  useEffect(() => {
    // The Playbook can open on top of this screen; Escape closes that first.
    function onKey(e) { if (e.key === 'Escape' && !document.querySelector('[data-playbook]')) closeRef.current() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  /** Asks the sorting function for the next batch of suggestions. */
  async function run() {
    setPhase('loading')
    setMessage('')
    setNoteState({})
    const now = new Date()
    const body = {
      today: toISODate(now),
      now: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    }
    try {
      const { data: res, error } = await supabase.functions.invoke('dayforge-sort', { body })
      if (error) {
        let detail = { error: error.message }
        try { detail = (await error.context?.json()) || detail } catch { /* not JSON */ }
        if (detail.setup === 'gemini') { setPhase('setup'); return }
        throw new Error(detail.error || 'Sorting failed.')
      }
      if (!res || !res.notes || !res.notes.length) { setPhase('empty'); return }
      setBatch({ notes: res.notes, remaining: res.remaining || 0 })
      setItems((res.items || []).map((it, i) => ({ ...it, idx: i, orig: { kind: it.kind, place_key: it.place_key }, status: 'pending' })))
      setPhase('review')
    } catch (err) {
      setMessage(err.message || 'Sorting failed.')
      setPhase('error')
    }
  }

  // Start right away when there's something to sort.
  useEffect(() => {
    if (book.setupNeeded) { setPhase('error'); setMessage('Sort notes needs a one-time database update first (migration 012 in Supabase).'); return }
    if (unsortedCount === 0) setPhase('empty')
    else run()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /** Changes fields of one item (before it is accepted). */
  function edit(idx, fields) {
    setItems((prev) => prev.map((it) => (it.idx === idx ? { ...it, ...fields } : it)))
  }

  /** Records what happened to a suggestion; returns the feedback row id. */
  async function feedback(it, outcome) {
    const { data: row } = await supabase.from('sort_feedback').insert({
      note_id: it.note_id,
      item: (it.title || '').slice(0, 400),
      suggested_kind: it.orig.kind,
      suggested_place: it.orig.place_key,
      final_kind: outcome === 'skipped' ? '' : it.kind,
      final_place: outcome === 'skipped' ? '' : it.place_key,
      outcome,
    }).select('id').single()
    return row?.id || null
  }

  /**
   * Makes the item real in its place. Returns what was created (for Undo).
   * @returns {Promise<object|null>}
   */
  async function create(it) {
    if (it.kind === 'drop') return null
    const place = book.byKey.get(it.place_key) || book.byKey.get('dayforge-unscheduled')
    if (!place) throw new Error('That place is no longer in the Playbook.')
    if (place.system === 'core') {
      const { data: row, error } = await supabase.from('core_queue').insert({
        note_id: it.note_id, place_key: place.key, place_name: place.title,
        title: it.title.trim().slice(0, 200), details: (it.details || '').slice(0, 4000), due: it.date || null,
      }).select('id').single()
      if (error) throw new Error(error.message)
      return { table: 'core_queue', id: row.id }
    }
    if ((place.target || '').startsWith('note:')) {
      const label = await data.createNoteLabel(place.target.slice(5) || 'Idea')
      const siblings = itemsRef.current.filter((x) => x.note_id === it.note_id)
      const note = data.notes.find((n) => n.id === it.note_id)
      if (siblings.length === 1 && note) {
        const prevLabels = note.label_ids || []
        await data.setNoteLabelsFor(note.id, [...new Set([...prevLabels, label.id])])
        return { table: 'label', noteId: note.id, prevLabels, keepsNote: true }
      }
      // Same time for both, so the new note counts as sorted whatever the
      // difference between this device's clock and the server's.
      const ts = new Date().toISOString()
      const [row] = await data.addNotesBulk([{ title: it.title.trim(), content: (it.details || it.quote || '').trim() || it.title.trim() }], { label_ids: [label.id], sorted_at: ts, updated_at: ts })
      return { table: 'notes', id: row.id }
    }
    const row = await data.addTask(taskFieldsFor(it, place, today))
    return { table: 'tasks', id: row.id }
  }

  /** Accept one item: create it, record feedback, maybe finish its note. */
  async function accept(it) {
    edit(it.idx, { status: 'busy', err: '' })
    try {
      const created = await create(it)
      const changed = it.kind !== it.orig.kind || it.place_key !== it.orig.place_key
      const fbId = await feedback(it, changed ? 'changed' : 'accepted')
      const next = { ...it, status: 'accepted', created, fbId }
      setItems((prev) => prev.map((x) => (x.idx === it.idx ? next : x)))
      await maybeFinish(it.note_id, next)
    } catch (err) {
      edit(it.idx, { status: 'pending', err: err.message || 'Could not add it.' })
    }
  }

  /** Skip one item. */
  async function skip(it) {
    edit(it.idx, { status: 'busy', err: '' })
    const fbId = await feedback(it, 'skipped').catch(() => null)
    const next = { ...it, status: 'skipped', created: null, fbId }
    setItems((prev) => prev.map((x) => (x.idx === it.idx ? next : x)))
    await maybeFinish(it.note_id, next)
  }

  /**
   * When every item of a note is decided: archive it (with the Sorted label
   * and a closing line) or keep it, and mark it sorted.
   * @param {string} noteId
   * @param {object} justDone - the item just decided (state may lag)
   */
  async function maybeFinish(noteId, justDone) {
    const list = itemsRef.current.map((x) => (x.idx === justDone.idx ? justDone : x)).filter((x) => x.note_id === noteId)
    if (list.some((x) => x.status === 'pending' || x.status === 'busy')) return
    const note = data.notes.find((n) => n.id === noteId)
    if (!note) return
    const meta = batch.notes.find((n) => n.id === noteId)
    const accepted = list.filter((x) => x.status === 'accepted')
    const keep = meta?.after === 'keep' || accepted.some((x) => x.created?.keepsNote) || accepted.length === 0
    const prev = { content: note.content, archived: note.archived, label_ids: note.label_ids || [], sorted_at: note.sorted_at, pinned: note.pinned }
    // Later than the note's last edit even if this device's clock runs behind.
    const stamp = new Date(Math.max(Date.now(), Date.parse(note.updated_at) || 0) + 2000).toISOString()
    try {
      if (keep) {
        await data.updateNote(noteId, { sorted_at: stamp }, { touch: false })
        setNoteState((s) => ({ ...s, [noteId]: { status: 'kept', prev } }))
      } else {
        const label = await data.createNoteLabel('Sorted')
        const done = accepted.filter((x) => x.kind !== 'drop').map((x) => ({ title: x.title, placeTitle: book.byKey.get(x.place_key)?.title || '' }))
        const footer = sortedFooter(done, new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))
        await data.updateNote(noteId, {
          content: `${(note.content || '').replace(/\s+$/, '')}\n\n${footer}`,
          archived: true, pinned: false, sorted_at: stamp,
          label_ids: [...new Set([...(note.label_ids || []), label.id])],
        }, { touch: false })
        setNoteState((s) => ({ ...s, [noteId]: { status: 'archived', prev } }))
      }
    } catch (err) {
      setMessage(`Could not finish the note: ${err.message}`)
    }
  }

  /** Undo one decision; also brings its note back if it was finished. */
  async function undo(it) {
    edit(it.idx, { status: 'busy', err: '' })
    try {
      const c = it.created
      if (c?.table === 'tasks') await data.deleteTask(c.id)
      else if (c?.table === 'notes') await data.deleteNote(c.id)
      else if (c?.table === 'core_queue') await supabase.from('core_queue').delete().eq('id', c.id)
      else if (c?.table === 'label') await data.setNoteLabelsFor(c.noteId, c.prevLabels)
      if (it.fbId) await supabase.from('sort_feedback').delete().eq('id', it.fbId)
      const ns = noteState[it.note_id]
      if (ns) {
        await data.updateNote(it.note_id, ns.prev, { touch: false })
        setNoteState((s) => { const n = { ...s }; delete n[it.note_id]; return n })
      }
      edit(it.idx, { status: 'pending', created: null, fbId: null })
    } catch (err) {
      edit(it.idx, { status: it.status, err: `Undo failed: ${err.message}` })
    }
  }

  /** Accepts every pending suggestion Gemini is sure about, one by one. */
  async function acceptSure() {
    setBulkBusy(true)
    for (const it of itemsRef.current.filter((x) => x.status === 'pending' && x.confidence >= SURE)) {
      // eslint-disable-next-line no-await-in-loop
      await accept(itemsRef.current.find((x) => x.idx === it.idx))
    }
    setBulkBusy(false)
  }

  const pending = items.filter((x) => x.status === 'pending')
  const sureCount = pending.filter((x) => x.confidence >= SURE).length
  const allDone = phase === 'review' && items.length > 0 && !items.some((x) => x.status === 'pending' || x.status === 'busy')
  const placesActive = book.places.filter((p) => p.active)

  return (
    <div className="fixed inset-0 z-[60] bg-[var(--k-scrim)] flex items-stretch sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sort notes"
        onClick={(e) => e.stopPropagation()}
        className="k-pop bg-[var(--k-elevated)] text-[var(--k-text)] w-full sm:max-w-2xl sm:rounded-xl shadow-[var(--k-shadow-lg)] flex flex-col max-h-full sm:h-[88vh]"
        data-sort-notes
      >
        <div className="flex items-center gap-2 px-4 sm:px-6 h-14 flex-shrink-0 border-b border-[var(--k-border)]" style={{ paddingTop: 'env(safe-area-inset-top)', boxSizing: 'content-box' }}>
          <Icon name="sparkle" className="text-[var(--k-accent)]" />
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-medium leading-6">Sort notes</h2>
            {phase === 'review' && (
              <p className="text-xs text-[var(--k-muted)] truncate">{batch.notes.length} {batch.notes.length === 1 ? 'note' : 'notes'} · {items.length} {items.length === 1 ? 'item' : 'items'} · {pending.length} to decide</p>
            )}
          </div>
          {phase === 'review' && sureCount > 0 && (
            <button type="button" onClick={acceptSure} disabled={bulkBusy} className="h-9 px-3 sm:px-4 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white disabled:opacity-50 whitespace-nowrap">
              Accept {sureCount} sure
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="k-icon-btn"><Icon name="close" /></button>
        </div>

        <div className="overflow-y-auto flex-1 px-4 sm:px-6 py-4">
          {message && phase === 'review' && <p className="mb-3 text-sm text-[var(--k-accent)]" role="alert">{message}</p>}

          {phase === 'loading' && (
            <div className="py-16 flex flex-col items-center gap-3 text-center" role="status">
              <span className="w-8 h-8 rounded-full border-2 border-[var(--k-border)] border-t-[var(--k-accent)] animate-spin" aria-hidden="true" />
              <p className="text-sm">Gemini is reading {Math.min(unsortedCount, 20) || 'your'} {unsortedCount === 1 ? 'note' : 'notes'}…</p>
              <p className="text-xs text-[var(--k-muted)]">It follows your Playbook. Nothing changes until you accept.</p>
            </div>
          )}

          {phase === 'empty' && (
            <div className="py-16 text-center">
              <p className="font-medium">All caught up</p>
              <p className="text-sm text-[var(--k-muted)] mt-1">Every note is sorted. New or edited notes show up here.</p>
            </div>
          )}

          {phase === 'setup' && (
            <div className="py-10 max-w-md mx-auto text-sm leading-6">
              <p className="font-medium">Sort notes needs a Gemini key</p>
              {isAdmin ? (
                <ol className="list-decimal pl-5 mt-2 text-[var(--k-muted)]">
                  <li>Open Supabase › project mkp-tools › Edge Functions › Secrets.</li>
                  <li>Add a secret named <code>GEMINI_API_KEY</code> with your Google AI Studio key (the same key Dispatch It uses).</li>
                  <li>Come back and press Try again. No redeploy is needed.</li>
                </ol>
              ) : (
                <p className="mt-2 text-[var(--k-muted)]">An admin adds it once in Supabase. Ask them, then try again.</p>
              )}
              <button type="button" onClick={run} className="mt-4 h-9 px-5 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white">Try again</button>
            </div>
          )}

          {phase === 'error' && (
            <div className="py-12 text-center">
              <p className="text-sm">{message}</p>
              {!book.setupNeeded && <button type="button" onClick={run} className="mt-4 h-9 px-5 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white">Try again</button>}
            </div>
          )}

          {phase === 'review' && batch.notes.map((n) => {
            const own = items.filter((x) => x.note_id === n.id)
            const note = data.notes.find((x) => x.id === n.id)
            const name = n.title || (note?.content || '').split('\n').map((l) => l.trim()).find(Boolean) || 'Untitled note'
            const ns = noteState[n.id]
            return (
              <section key={n.id} className="mb-6" data-sort-note={n.id}>
                <header className="flex items-center gap-2 mb-2">
                  <Icon name="notes" size={16} className="text-[var(--k-muted)]" />
                  <h3 className="flex-1 min-w-0 text-sm font-medium truncate">{name}</h3>
                  {ns && <span className="text-xs text-[var(--k-muted)]">{ns.status === 'archived' ? 'Note archived' : 'Note kept'}</span>}
                </header>
                {!own.length && <p className="text-sm text-[var(--k-muted)]">Gemini found nothing to file in this note.</p>}
                <ul className="flex flex-col gap-2">
                  {own.map((it) => (
                    <li key={it.idx}>
                      <ItemCard it={it} places={placesActive} book={book} onEdit={edit} onAccept={accept} onSkip={skip} onUndo={undo} />
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}

          {allDone && (
            <div className="mt-2 mb-4 rounded-lg bg-[var(--k-hover)] p-4 text-sm">
              <p className="font-medium">This batch is done.</p>
              <p className="text-[var(--k-muted)] mt-1">
                {batch.remaining > 0 ? `${batch.remaining} more ${batch.remaining === 1 ? 'note is' : 'notes are'} waiting.` : 'Sorted notes are in Archive with the label Sorted.'}
              </p>
              <div className="mt-3 flex gap-2">
                {batch.remaining > 0 && <button type="button" onClick={run} className="h-9 px-4 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white">Sort the next batch</button>}
                <button type="button" onClick={onClose} className="h-9 px-4 rounded-full text-sm font-medium hover:bg-[var(--k-elevated)]">Done</button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 px-4 sm:px-6 h-12 flex-shrink-0 border-t border-[var(--k-border)] text-xs text-[var(--k-muted)]" style={{ paddingBottom: 'env(safe-area-inset-bottom)', boxSizing: 'content-box' }}>
          <span className="flex-1 truncate">Suggestions by Gemini, following your Playbook.</span>
          <button type="button" onClick={onOpenPlaybook} className="h-8 px-3 rounded-full font-medium text-[var(--k-accent)] hover:bg-[var(--k-hover)] flex items-center gap-1">
            <Icon name="book" size={16} /> Playbook
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * One suggestion: editable until accepted, then a one-line receipt with Undo.
 * @param {object} props
 */
function ItemCard({ it, places, book, onEdit, onAccept, onSkip, onUndo }) {
  const place = book.byKey.get(it.place_key)
  const busy = it.status === 'busy'
  const s = SURENESS[sureness(it.confidence)]
  const [open, setOpen] = useState(false)

  if (it.status === 'accepted' || it.status === 'skipped') {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-[var(--k-border)] px-3 py-2 text-sm" data-sort-item={it.idx} data-status={it.status}>
        <Icon name={it.status === 'accepted' ? 'check' : 'close'} size={16} className={it.status === 'accepted' ? 'text-[var(--color-good,#81c995)]' : 'text-[var(--k-muted)]'} />
        <span className="flex-1 min-w-0 truncate">
          {it.status === 'skipped' ? <>Skipped: {it.title}</> : it.kind === 'drop' ? <>Dropped: {it.title}</> : <>{it.title} <span className="text-[var(--k-muted)]">→ {placeName(place)}{place?.system === 'core' ? ' (waiting)' : ''}</span></>}
        </span>
        <button type="button" onClick={() => onUndo(it)} disabled={busy} className="h-8 px-3 rounded-full text-xs font-medium text-[var(--k-accent)] hover:bg-[var(--k-hover)] flex items-center gap-1">
          <Icon name="undo" size={14} /> Undo
        </button>
      </div>
    )
  }

  const dated = place?.system !== 'core' && place?.target === 'dated'
  const field = 'rounded-md border border-[var(--k-border)] bg-transparent px-2 h-9 text-sm min-w-0'
  return (
    <article className="rounded-lg border border-[var(--k-border)] p-3" data-sort-item={it.idx} data-status={it.status} aria-busy={busy}>
      <div className="flex items-center gap-2">
        <select value={it.kind} onChange={(e) => onEdit(it.idx, { kind: e.target.value })} aria-label="Kind" className={field + ' w-[7.5rem] flex-shrink-0 font-medium'}>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        <input type="text" value={it.title} onChange={(e) => onEdit(it.idx, { title: e.target.value })} aria-label="Title" className={field + ' flex-1 font-medium'} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <select value={it.place_key} onChange={(e) => onEdit(it.idx, { place_key: e.target.value })} aria-label="Place" className={field + ' flex-1 basis-56'} disabled={it.kind === 'drop'}>
          <optgroup label="DayForge">
            {places.filter((p) => p.system !== 'core').map((p) => <option key={p.key} value={p.key}>{placeName(p)}</option>)}
          </optgroup>
          <optgroup label="MKC Core (waits until connected)">
            {places.filter((p) => p.system === 'core').map((p) => <option key={p.key} value={p.key}>{placeName(p)}</option>)}
          </optgroup>
        </select>
        {dated && it.kind !== 'drop' && (
          <>
            <input type="date" value={it.date || ''} onChange={(e) => onEdit(it.idx, { date: e.target.value })} aria-label="Date" className={field} />
            <input type="time" value={it.start_time || ''} onChange={(e) => onEdit(it.idx, { start_time: e.target.value })} aria-label="Time" className={field + ' w-[7.5rem]'} />
          </>
        )}
      </div>
      {place?.system === 'core' && it.kind !== 'drop' && (
        <p className="text-xs mt-2 text-[var(--k-muted)]">MKC Core: waits in DayForge until it's connected to MKC Core.</p>
      )}
      {it.quote && <p className="text-xs text-[var(--k-muted)] mt-2 italic line-clamp-2">“{it.quote}”</p>}
      <p className="text-xs mt-1 flex items-start gap-1.5">
        <span className="mt-1 w-2 h-2 rounded-full flex-shrink-0" style={{ background: s.color }} aria-hidden="true" />
        <span><b className="font-medium">{s.label}.</b> <span className="text-[var(--k-muted)]">{it.reason}</span></span>
      </p>
      {(it.details || open) && it.kind !== 'drop' && (
        <textarea value={it.details || ''} onChange={(e) => onEdit(it.idx, { details: e.target.value })} aria-label="Details" rows={Math.min(8, Math.max(2, (it.details || '').split('\n').length))} className="mt-2 w-full rounded-md border border-[var(--k-border)] bg-transparent px-2 py-1.5 text-sm" />
      )}
      {it.err && <p className="text-xs text-[var(--k-accent)] mt-1" role="alert">{it.err}</p>}
      <div className="flex items-center gap-2 mt-2">
        {!it.details && !open && it.kind !== 'drop' && (
          <button type="button" onClick={() => setOpen(true)} className="h-8 px-2 rounded-full text-xs text-[var(--k-muted)] hover:bg-[var(--k-hover)]">+ Details</button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={() => onSkip(it)} disabled={busy} className="h-9 px-4 rounded-full text-sm font-medium hover:bg-[var(--k-hover)]">Skip</button>
        <button type="button" onClick={() => onAccept(it)} disabled={busy || !it.title.trim()} className="h-9 px-5 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white disabled:opacity-50">
          {it.kind === 'drop' ? 'Drop' : 'Accept'}
        </button>
      </div>
      <span className="sr-only">{KIND_LABEL[it.kind]}</span>
    </article>
  )
}
