/**
 * =============================================================================
 * FILE: src/components/notes/Dialogs.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Notes-screen dialogs and the message bar:
 *     - ConfirmDialog: "Delete forever?", "Empty trash?", "Delete label?".
 *     - EditLabelsDialog: create, rename and delete labels (replaces the old
 *       "Manage labels" panel from NoteLabelControls.jsx).
 *     - Snackbar: a short message at the bottom ("Note archived") with an
 *       optional Undo.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Rendered inside `.keep-notes` (colors come from --k-*).
 *   - EditLabelsDialog: a rename to an empty or unchanged name reverts the
 *     field; a failed rename reverts too and reports through onError.
 *   - Deleting a label keeps the notes; it's only removed from them.
 *   - Snackbar hides itself after SNACK_MS; a newer message replaces it.
 * =============================================================================
 */

import { useEffect, useRef, useState } from 'react'
import Icon from './icons'
import { MAX_LABEL_LENGTH, normalizeLabelName } from '../../lib/noteLabels'

export const SNACK_MS = 6000

/**
 * A centered dialog over a dimmed screen; closes on Escape or a click outside.
 * @param {object} props
 * @param {string} props.label - accessible name.
 * @param {() => void} props.onClose
 * @param {string} [props.className] - extra classes for the panel.
 * @param {React.ReactNode} props.children
 */
function DialogShell({ label, onClose, className = '', children }) {
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[90] bg-[var(--k-scrim)] flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        className={'k-pop rounded-lg bg-[var(--k-elevated)] text-[var(--k-text)] shadow-[var(--k-shadow-lg)] w-full ' + className}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * Yes/no question.
 * @param {object} props
 * @param {string} props.message
 * @param {string} props.confirmLabel - e.g. 'Delete'.
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onCancel
 */
export function ConfirmDialog({ message, confirmLabel, onConfirm, onCancel }) {
  return (
    <DialogShell label={confirmLabel} onClose={onCancel} className="max-w-sm">
      <p className="px-6 pt-6 pb-4 text-sm leading-6">{message}</p>
      <div className="flex justify-end gap-1 px-3 pb-3">
        <button type="button" onClick={onCancel} className="px-5 py-2 rounded text-sm font-medium hover:bg-[var(--k-hover)]">
          Cancel
        </button>
        <button
          type="button"
          autoFocus
          onClick={onConfirm}
          className="px-5 py-2 rounded text-sm font-medium text-[var(--k-accent)] hover:bg-[var(--k-hover)]"
        >
          {confirmLabel}
        </button>
      </div>
    </DialogShell>
  )
}

/**
 * Create, rename and delete labels.
 * @param {object} props
 * @param {object[]} props.labels - in display order.
 * @param {Map<string, number>} props.counts - label id -> notes carrying it.
 * @param {(name: string) => Promise<object>} props.onCreate
 * @param {(id: string, name: string) => Promise<object>} props.onRename
 * @param {(label: object) => void} props.onAskDelete - opens the confirm dialog.
 * @param {(action: string, err: Error) => void} props.onError
 * @param {() => void} props.onClose
 */
export function EditLabelsDialog({ labels, counts, onCreate, onRename, onAskDelete, onError, onClose }) {
  const [newName, setNewName] = useState('')
  const [drafts, setDrafts] = useState({}) // id -> unsaved text
  const [busy, setBusy] = useState(false)
  const newRef = useRef(null)

  /** Saves the "Create new label" field. */
  async function create() {
    const name = normalizeLabelName(newName)
    if (!name || busy) return
    setBusy(true)
    try {
      await onCreate(name)
      setNewName('')
      newRef.current?.focus()
    } catch (err) {
      onError('create the label', err)
    } finally {
      setBusy(false)
    }
  }

  /** Forgets a label's unsaved text (the field shows the saved name again). */
  function clearDraft(id) {
    setDrafts((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  /** Saves a rename on blur/Enter; empty or unchanged text reverts. */
  async function commit(label) {
    const draft = drafts[label.id]
    if (draft === undefined) return
    const name = normalizeLabelName(draft)
    if (!name || name === label.name) return clearDraft(label.id)
    try {
      await onRename(label.id, name)
    } catch (err) {
      onError('rename the label', err)
    }
    clearDraft(label.id)
  }

  return (
    <DialogShell label="Edit labels" onClose={onClose} className="max-w-[320px]">
      <div className="px-4 pt-4 pb-2">
        <h2 className="text-base font-medium mb-3">Edit labels</h2>
        <div className="flex items-center gap-1 -mx-1">
          <button
            type="button"
            aria-label={newName ? 'Cancel' : 'Create new label'}
            onClick={() => (newName ? setNewName('') : newRef.current?.focus())}
            className="k-icon-btn k-icon-btn--sm"
          >
            <Icon name={newName ? 'close' : 'plus'} size={18} />
          </button>
          <input
            ref={newRef}
            type="text"
            value={newName}
            maxLength={MAX_LABEL_LENGTH}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); create() } }}
            placeholder="Create new label"
            aria-label="Create new label"
            className="flex-1 min-w-0 bg-transparent text-sm py-1.5 border-b border-transparent focus:border-[var(--k-border)] outline-none"
          />
          <button
            type="button"
            aria-label="Save new label"
            onClick={create}
            disabled={!normalizeLabelName(newName) || busy}
            className="k-icon-btn k-icon-btn--sm"
          >
            <Icon name="check" size={18} />
          </button>
        </div>
        <ul className="mt-1 max-h-[50vh] overflow-y-auto -mx-1">
          {labels.map((l) => (
            <li key={l.id} className="group flex items-center gap-1">
              <button
                type="button"
                aria-label={`Delete label ${l.name}`}
                title={`Delete label (${counts.get(l.id) || 0} notes)`}
                onClick={() => onAskDelete(l)}
                className="k-icon-btn k-icon-btn--sm"
              >
                <span className="group-hover:hidden"><Icon name="labelOutline" size={18} /></span>
                <span className="hidden group-hover:inline"><Icon name="trash" size={18} /></span>
              </button>
              <input
                type="text"
                value={drafts[l.id] ?? l.name}
                maxLength={MAX_LABEL_LENGTH}
                onChange={(e) => setDrafts((prev) => ({ ...prev, [l.id]: e.target.value }))}
                onBlur={() => commit(l)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') { e.stopPropagation(); clearDraft(l.id); e.currentTarget.blur() }
                }}
                aria-label={`Rename label ${l.name}`}
                className="flex-1 min-w-0 bg-transparent text-sm py-1.5 border-b border-transparent focus:border-[var(--k-border)] outline-none"
              />
              <span className="k-icon-btn k-icon-btn--sm pointer-events-none" aria-hidden="true">
                <Icon name="pencil" size={16} />
              </span>
            </li>
          ))}
        </ul>
        {!labels.length && (
          <p className="text-xs text-[var(--k-muted)] py-2">
            Labels group your notes, like Work, Ideas or Travel. A note can have several.
          </p>
        )}
      </div>
      <div className="flex justify-end border-t border-[var(--k-border)] px-3 py-2">
        <button type="button" onClick={onClose} className="px-5 py-2 rounded text-sm font-medium hover:bg-[var(--k-hover)]">
          Done
        </button>
      </div>
    </DialogShell>
  )
}

/**
 * Bottom message bar.
 * @param {object} props
 * @param {{text: string, undo?: () => void, id: number}|null} props.snack
 * @param {() => void} props.onDismiss
 */
export function Snackbar({ snack, onDismiss }) {
  useEffect(() => {
    if (!snack) return undefined
    const t = setTimeout(onDismiss, SNACK_MS)
    return () => clearTimeout(t)
  }, [snack, onDismiss])
  if (!snack) return null
  return (
    <div
      role="status"
      className="fixed z-[95] left-3 right-3 sm:right-auto sm:left-6 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:bottom-6 sm:min-w-80 max-w-xl rounded bg-[var(--k-snackbar)] text-[var(--k-snackbar-text)] shadow-[var(--k-shadow-lg)] flex items-center gap-4 pl-4 pr-2 py-2 text-sm k-pop"
    >
      <span className="flex-1">{snack.text}</span>
      {snack.undo && (
        <button
          type="button"
          onClick={() => { snack.undo(); onDismiss() }}
          className="px-3 py-1.5 rounded font-medium text-[var(--k-snackbar-action)] hover:bg-[var(--k-hover)]"
        >
          Undo
        </button>
      )}
      <button type="button" aria-label="Dismiss" onClick={onDismiss} className="p-1.5 rounded-full opacity-70 hover:opacity-100">
        <Icon name="close" size={16} />
      </button>
    </div>
  )
}
