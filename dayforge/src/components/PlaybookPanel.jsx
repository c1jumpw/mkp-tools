/**
 * =============================================================================
 * FILE: src/components/PlaybookPanel.jsx
 * VERSION: v1 (2026-12-14)
 * =============================================================================
 * PURPOSE
 *   The Playbook screen (side menu › Playbook): MKC's reference for where
 *   things go and how to write them up. Three tabs:
 *     Where things go   places in DayForge and in MKC Core
 *     Activity types    what each verb means, its size, its usual places,
 *                       how to title and detail it
 *     House rules       DayForge or MKC Core, which space, naming, detail
 *                       by size, the MKC matrix, dates, ideas, never-in-a-task
 *   Sort notes hands these same rows to Gemini as its instructions.
 *
 * RESPONSIBILITIES
 *   - Read for everyone; search across all three tabs.
 *   - Admins: add, edit, switch off, remove, and restore from history.
 *     Row level security enforces this (migration 012); the buttons only
 *     mirror it.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - New entries get a key made from the title (unique; the database
 *     refuses a duplicate and the form says so).
 *   - Removing an entry keeps a copy in its history, so it can be restored.
 *   - On a phone the screen is full height; on a computer a wide dialog.
 *
 * REVISION HISTORY
 *   v1  2026-12-14  First version.
 * =============================================================================
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from './notes/icons'
import { ConfirmDialog } from './notes/Dialogs'
import { placeTargetLabel } from '../hooks/usePlaybook'

const TABS = [
  { id: 'place', label: 'Where things go' },
  { id: 'activity', label: 'Activity types' },
  { id: 'rule', label: 'House rules' },
]
const SIZE_LABEL = { A: 'A · Acute', B: 'B · Batch', C: 'C · Complex', varies: 'Size varies' }
const SUMMARY_LABEL = { place: 'What goes here', activity: 'What it means', rule: 'The rule' }
const DETAILS_LABEL = { place: 'How to write it up', activity: 'Details it needs', rule: 'More (optional)' }

/**
 * A short key from a title: "FU · Get update" → "fu-get-update".
 * @param {string} title
 * @returns {string}
 */
function slugify(title) {
  return String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'entry'
}

/**
 * The Playbook screen.
 * @param {object} props
 * @param {ReturnType<import('../hooks/usePlaybook').usePlaybook>} props.book
 * @param {boolean} props.isAdmin
 * @param {() => void} props.onClose
 */
export default function PlaybookPanel({ book, isAdmin, onClose }) {
  const [tab, setTab] = useState('place')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null) // an entry (or a new one) being edited
  const [historyOf, setHistoryOf] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [error, setError] = useState('')
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // Escape closes the editor first, then the screen.
  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Escape') return
      if (removing) return // the confirm dialog handles its own Escape
      if (editing) setEditing(null)
      else if (historyOf) setHistoryOf(null)
      else closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [editing, historyOf, removing])

  const q = query.trim().toLowerCase()
  const matches = (e) => !q || [e.title, e.summary, e.details, e.examples, e.title_pattern].some((t) => (t || '').toLowerCase().includes(q))
  const visible = useMemo(() => book.entries.filter((e) => (isAdmin || e.active) && matches(e)), [book.entries, isAdmin, q]) // eslint-disable-line react-hooks/exhaustive-deps
  const counts = Object.fromEntries(TABS.map((t) => [t.id, visible.filter((e) => e.kind === t.id).length]))
  const shown = visible.filter((e) => e.kind === tab)

  /** Runs a change and shows its error, if any. */
  async function attempt(fn) {
    setError('')
    try { await fn(); return true } catch (err) { setError(err.message || 'That did not work.'); return false }
  }

  /** Starts a new entry of the current tab's kind. */
  function startNew() {
    setEditing({ kind: tab, key: '', title: '', summary: '', details: '', title_pattern: '', size: '', system: 'dayforge', target: tab === 'place' ? 'task' : '', places: [], examples: '', sort: 500, active: true })
  }

  return (
    <div className="fixed inset-0 z-[60] bg-[var(--k-scrim)] flex items-stretch sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Playbook"
        onClick={(e) => e.stopPropagation()}
        className="k-pop bg-[var(--k-elevated)] text-[var(--k-text)] w-full sm:max-w-3xl sm:rounded-xl shadow-[var(--k-shadow-lg)] flex flex-col max-h-full sm:h-[88vh]"
        data-playbook
      >
        <div className="flex items-center gap-2 px-4 sm:px-6 h-14 flex-shrink-0" style={{ paddingTop: 'env(safe-area-inset-top)', boxSizing: 'content-box' }}>
          <Icon name="book" className="text-[var(--k-accent)]" />
          <h2 className="flex-1 text-lg font-medium">Playbook</h2>
          {isAdmin && !book.setupNeeded && (
            <button type="button" onClick={startNew} className="h-9 px-3 rounded-full text-sm font-medium flex items-center gap-1 text-[var(--k-accent)] hover:bg-[var(--k-hover)]">
              <Icon name="plus" size={18} /> Add
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="k-icon-btn"><Icon name="close" /></button>
        </div>

        {book.setupNeeded ? (
          <p className="px-6 pb-6 text-sm text-[var(--k-muted)]">The Playbook needs a one-time database update first (migration 012 in Supabase). After it's run, use ⋮ › Refresh app.</p>
        ) : (
          <>
            <div className="px-4 sm:px-6 flex-shrink-0">
              <p className="text-sm text-[var(--k-muted)] mb-3">Where things go in the MKC, and how to write them up. <b className="font-medium text-[var(--k-text)]">Sort notes</b> follows these rules, so a change here changes how notes are sorted.</p>
              <div className="flex items-center gap-2 h-10 px-3 rounded-lg bg-[var(--k-search)] mb-2">
                <Icon name="search" size={18} className="text-[var(--k-muted)]" />
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the Playbook" aria-label="Search the Playbook" className="flex-1 bg-transparent outline-none text-sm" />
              </div>
              <div role="tablist" aria-label="Playbook sections" className="flex gap-1 border-b border-[var(--k-border)] overflow-x-auto">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={'h-10 px-3 text-sm whitespace-nowrap border-b-2 -mb-px ' + (tab === t.id ? 'border-[var(--k-accent)] text-[var(--k-text)] font-medium' : 'border-transparent text-[var(--k-muted)]')}
                  >
                    {t.label} <span className="text-xs text-[var(--k-muted)]">{counts[t.id]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-y-auto px-4 sm:px-6 pt-3 pb-8 flex-1" role="tabpanel" aria-label={TABS.find((t) => t.id === tab).label}>
              {error && <p className="mb-3 text-sm text-[var(--k-accent)]" role="alert">{error}</p>}
              {book.loading && <p className="text-sm text-[var(--k-muted)]">Loading…</p>}
              {editing && editing.kind === tab && !editing.id && (
                <EntryForm entry={editing} book={book} onCancel={() => setEditing(null)} onSave={async (row) => { if (await attempt(() => book.save(row))) setEditing(null) }} />
              )}
              {!book.loading && !shown.length && !editing && <p className="text-sm text-[var(--k-muted)]">{q ? 'Nothing here matches your search.' : 'Nothing here yet.'}</p>}
              {tab === 'place' ? (
                <>
                  {renderGroup({ title: 'In DayForge', rows: shown.filter((e) => e.system !== 'core') })}
                  {renderGroup({ title: 'In MKC Core', note: "Waits in DayForge's MKC Core list until DayForge is connected to MKC Core.", rows: shown.filter((e) => e.system === 'core') })}
                </>
              ) : (
                renderGroup({ rows: shown })
              )}
            </div>
          </>
        )}
      </div>

      {historyOf && (
        <HistorySheet
          entry={historyOf}
          book={book}
          onClose={() => setHistoryOf(null)}
          onRestore={async (snap) => { if (await attempt(() => book.restore(snap))) setHistoryOf(null) }}
        />
      )}
      {removing && (
        <ConfirmDialog
          message={`Remove "${removing.title}"? It disappears from the Playbook and from Sort notes. A copy stays in its history, so it can be restored.`}
          confirmLabel="Remove"
          onConfirm={async () => { const r = removing; setRemoving(null); await attempt(() => book.remove(r.id)) }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  )

  /**
   * A titled list of entry cards (title is optional). Called as a plain
   * function, not rendered as a component, so an open form keeps its state
   * when this screen re-renders.
   */
  function renderGroup({ title, note, rows }) {
    if (!rows.length) return null
    return (
      <section className="mb-5">
        {title && <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--k-muted)] mb-1">{title}</h3>}
        {note && <p className="text-xs text-[var(--k-muted)] mb-2">{note}</p>}
        <ul className="flex flex-col gap-2">
          {rows.map((e) => (
            <li key={e.id}>
              {editing && editing.id === e.id ? (
                <EntryForm entry={editing} book={book} onCancel={() => setEditing(null)} onSave={async (row) => { if (await attempt(() => book.save(row))) setEditing(null) }} />
              ) : (
                <EntryCard entry={e} book={book} isAdmin={isAdmin} onEdit={() => setEditing({ ...e })} onHistory={() => setHistoryOf(e)} onRemove={() => setRemoving(e)} />
              )}
            </li>
          ))}
        </ul>
      </section>
    )
  }
}

/**
 * One Playbook entry, read-only, with admin buttons.
 * @param {object} props
 */
function EntryCard({ entry: e, book, isAdmin, onEdit, onHistory, onRemove }) {
  const usual = (e.places || []).map((k) => book.byKey.get(k)).filter(Boolean)
  return (
    <article className={'rounded-lg border border-[var(--k-border)] p-3 ' + (e.active ? '' : 'opacity-60')} data-entry={e.key}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <h4 className="font-medium leading-6">
            {/* Places are grouped under In DayForge / In MKC Core, so the prefix is dropped here. */}
            {e.kind === 'place' ? e.title.replace(/^DayForge › |^MKC Core › /, '') : e.title}
            {!e.active && <span className="ml-2 text-xs text-[var(--k-muted)]">(off)</span>}
          </h4>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {e.kind === 'place' && <Chip>{placeTargetLabel(e)}</Chip>}
            {e.size && <Chip>{SIZE_LABEL[e.size] || e.size}</Chip>}
            {e.title_pattern && <Chip mono>{e.title_pattern}</Chip>}
          </div>
        </div>
        {isAdmin && (
          <div className="flex -mr-2 -mt-1">
            <button type="button" onClick={onEdit} aria-label={`Edit ${e.title}`} title="Edit" className="k-icon-btn"><Icon name="pencil" size={18} /></button>
            <button type="button" onClick={onHistory} aria-label={`History of ${e.title}`} title="History" className="k-icon-btn"><Icon name="history" size={18} /></button>
            <button type="button" onClick={onRemove} aria-label={`Remove ${e.title}`} title="Remove" className="k-icon-btn"><Icon name="trash" size={18} /></button>
          </div>
        )}
      </div>
      {e.summary && <p className="text-sm mt-2 leading-5">{e.summary}</p>}
      {e.details && <p className="text-sm mt-1 leading-5 text-[var(--k-muted)]">{e.details}</p>}
      {usual.length > 0 && (
        <p className="text-xs mt-2 text-[var(--k-muted)]">Usually goes to: {usual.map((p) => p.title.replace(/^MKC Core › |^DayForge › /, '')).join(' · ')}</p>
      )}
      {e.examples && <p className="text-xs mt-1 text-[var(--k-muted)] italic">e.g. {e.examples}</p>}
    </article>
  )
}

/** A small rounded label. */
function Chip({ children, mono = false }) {
  return <span className={'inline-flex items-center h-6 px-2 rounded-full text-xs bg-[var(--k-hover)] ' + (mono ? 'font-mono' : '')}>{children}</span>
}

/**
 * Add / edit form for one entry (admins).
 * @param {object} props
 * @param {object} props.entry - the row being edited (no id = new)
 * @param {(row: object) => void} props.onSave
 * @param {() => void} props.onCancel
 */
function EntryForm({ entry, book, onSave, onCancel }) {
  const [f, setF] = useState(() => ({ ...entry, places: entry.places || [] }))
  const set = (k) => (e) => setF((prev) => ({ ...prev, [k]: e && e.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }))
  const noteLabel = (f.target || '').startsWith('note:') ? f.target.slice(5) : ''
  const targetMode = f.system === 'core' ? 'core' : (f.target || '').startsWith('note:') ? 'note' : f.target || 'task'
  const isNew = !entry.id

  /** Saves with a generated key for new entries. */
  function submit(ev) {
    ev.preventDefault()
    if (!f.title.trim()) return
    const row = { ...f, title: f.title.trim() }
    if (isNew) row.key = (f.kind === 'rule' ? 'rule-' : f.kind === 'place' ? (f.system === 'core' ? 'core-' : 'dayforge-') : '') + slugify(f.title)
    if (row.kind !== 'place') { row.system = 'dayforge'; row.target = '' }
    onSave(row)
  }

  const field = 'w-full rounded-md border border-[var(--k-border)] bg-transparent px-2.5 py-2 text-sm'
  return (
    <form onSubmit={submit} className="rounded-lg border-2 border-[var(--k-accent)] p-3 flex flex-col gap-3" aria-label={isNew ? 'New Playbook entry' : `Edit ${entry.title}`}>
      <label className="text-xs text-[var(--k-muted)]">Title
        <input type="text" value={f.title} onChange={set('title')} className={field + ' mt-1 text-[var(--k-text)]'} required maxLength={100} autoFocus />
      </label>
      <label className="text-xs text-[var(--k-muted)]">{SUMMARY_LABEL[f.kind]}
        <textarea value={f.summary} onChange={set('summary')} rows={3} maxLength={1200} className={field + ' mt-1 text-[var(--k-text)]'} />
      </label>
      {f.kind !== 'rule' && (
        <label className="text-xs text-[var(--k-muted)]">{DETAILS_LABEL[f.kind]}
          <textarea value={f.details} onChange={set('details')} rows={2} maxLength={1200} className={field + ' mt-1 text-[var(--k-text)]'} />
        </label>
      )}
      {f.kind === 'place' && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-xs text-[var(--k-muted)]">Lives in
            <select value={f.system} onChange={(e) => setF((p) => ({ ...p, system: e.target.value, target: e.target.value === 'core' ? '' : 'task' }))} className={field + ' mt-1 text-[var(--k-text)]'}>
              <option value="dayforge">DayForge</option>
              <option value="core">MKC Core</option>
            </select>
          </label>
          {f.system === 'core' ? (
            <label className="text-xs text-[var(--k-muted)]">Space › project in MKC Core
              <input type="text" value={f.target} onChange={set('target')} placeholder="jtg › Lightbulb" maxLength={160} className={field + ' mt-1 text-[var(--k-text)]'} />
            </label>
          ) : (
            <label className="text-xs text-[var(--k-muted)]">Becomes
              <select value={targetMode} onChange={(e) => setF((p) => ({ ...p, target: e.target.value === 'note' ? 'note:' + (noteLabel || 'Idea') : e.target.value }))} className={field + ' mt-1 text-[var(--k-text)]'}>
                <option value="task">A task in Unscheduled</option>
                <option value="dated">A task on a day</option>
                <option value="pinned">A pinned reminder</option>
                <option value="note">A note with a label</option>
              </select>
            </label>
          )}
          {targetMode === 'note' && (
            <label className="text-xs text-[var(--k-muted)]">Label
              <input type="text" value={noteLabel} onChange={(e) => setF((p) => ({ ...p, target: 'note:' + e.target.value.slice(0, 40) }))} className={field + ' mt-1 text-[var(--k-text)]'} />
            </label>
          )}
        </div>
      )}
      {f.kind === 'activity' && (
        <>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs text-[var(--k-muted)]">Title pattern
              <input type="text" value={f.title_pattern} onChange={set('title_pattern')} placeholder="FU — person re: topic" maxLength={160} className={field + ' mt-1 text-[var(--k-text)] font-mono'} />
            </label>
            <label className="text-xs text-[var(--k-muted)]">Size
              <select value={f.size} onChange={set('size')} className={field + ' mt-1 text-[var(--k-text)]'}>
                <option value="">—</option>
                <option value="A">A · Acute (under 2 minutes)</option>
                <option value="B">B · Batch (multi-step)</option>
                <option value="C">C · Complex (planning)</option>
                <option value="varies">Varies</option>
              </select>
            </label>
          </div>
          <fieldset className="text-xs text-[var(--k-muted)]">
            <legend>Usually goes to</legend>
            <div className="mt-1 grid sm:grid-cols-2 gap-x-3 gap-y-1 max-h-40 overflow-y-auto">
              {book.places.map((p) => (
                <label key={p.key} className="flex items-center gap-2 text-sm text-[var(--k-text)]">
                  <input
                    type="checkbox"
                    checked={f.places.includes(p.key)}
                    onChange={(e) => setF((prev) => ({ ...prev, places: e.target.checked ? [...prev.places, p.key] : prev.places.filter((k) => k !== p.key) }))}
                  />
                  <span className="truncate">{p.title.replace(/^MKC Core › |^DayForge › /, '')}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      <label className="text-xs text-[var(--k-muted)]">Examples
        <input type="text" value={f.examples} onChange={set('examples')} maxLength={1200} className={field + ' mt-1 text-[var(--k-text)]'} />
      </label>
      <div className="flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={set('active')} /> In use (off hides it and Sort notes ignores it)</label>
        <span className="flex-1" />
        <button type="button" onClick={onCancel} className="h-9 px-4 rounded-full text-sm font-medium hover:bg-[var(--k-hover)]">Cancel</button>
        <button type="submit" className="h-9 px-5 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white">Save</button>
      </div>
    </form>
  )
}

/**
 * Past versions of one entry, with Restore (admins).
 * @param {object} props
 */
function HistorySheet({ entry, book, onClose, onRestore }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    book.history(entry.id).then(setRows).catch((e) => setErr(e.message))
  }, [entry.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fixed inset-0 z-[70] bg-[var(--k-scrim)] flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`History of ${entry.title}`} onClick={(e) => e.stopPropagation()} className="k-pop bg-[var(--k-elevated)] w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl p-4 max-h-[80vh] overflow-y-auto">
        <div className="flex items-center gap-2 mb-2">
          <h3 className="flex-1 font-medium">History: {entry.title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="k-icon-btn"><Icon name="close" /></button>
        </div>
        {err && <p className="text-sm text-[var(--k-accent)]">{err}</p>}
        {!rows && !err && <p className="text-sm text-[var(--k-muted)]">Loading…</p>}
        {rows && !rows.length && <p className="text-sm text-[var(--k-muted)]">No earlier versions yet.</p>}
        <ul className="flex flex-col gap-2">
          {(rows || []).map((h) => (
            <li key={h.id} className="rounded-lg border border-[var(--k-border)] p-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="flex-1 text-xs text-[var(--k-muted)]">
                  {h.action === 'insert' ? 'Added' : h.action === 'delete' ? 'Removed' : 'Before a change'} · {new Date(h.changed_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                </span>
                {h.action !== 'insert' && (
                  <button type="button" onClick={() => onRestore(h.snapshot)} className="h-8 px-3 rounded-full text-sm font-medium text-[var(--k-accent)] hover:bg-[var(--k-hover)]">Restore</button>
                )}
              </div>
              <p className="font-medium mt-1">{h.snapshot.title}</p>
              <p className="text-[var(--k-muted)] mt-0.5 line-clamp-3">{h.snapshot.summary}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
