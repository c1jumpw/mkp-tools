/**
 * =============================================================================
 * FILE: src/components/notes/Popovers.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The small floating panels on the Notes screen:
 *     - Popover: positions a panel next to the button that opened it and
 *       closes it on an outside click/tap or Escape.
 *     - ColorPalette: the row of color circles ("Background options").
 *     - LabelMenu: "Label note" — tick labels, filter them, or create one.
 *     - MenuList: the ⋮ "More" menu items.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Popover uses position: fixed from the opening button's screen
 *     rectangle, flipping above it when there's no room below and staying
 *     8px inside the screen edges. It must NOT sit inside an element with a
 *     CSS transform (that would offset fixed positioning).
 *   - Popover must be rendered inside `.keep-notes` so the --k-* and
 *     --note-* colors resolve.
 *   - LabelMenu never talks to the database; it calls onToggle/onCreate.
 *     Creating a label that already exists (any capitalization) just ticks it.
 * =============================================================================
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './icons'
import { NOTE_COLORS } from '../../lib/noteColors'
import { MAX_LABEL_LENGTH, normalizeLabelName, findLabelByName } from '../../lib/noteLabels'

/**
 * A floating panel anchored to a button.
 * @param {object} props
 * @param {HTMLElement} props.anchor - the button that opened it.
 * @param {() => void} props.onClose
 * @param {'start'|'end'} [props.align='start'] - line up with the button's left or right edge.
 * @param {string} [props.label] - accessible name of the panel.
 * @param {string} [props.role='dialog']
 * @param {React.ReactNode} props.children
 */
export function Popover({ anchor, onClose, align = 'start', label, role = 'dialog', children }) {
  const ref = useRef(null)
  const [pos, setPos] = useState({ top: -9999, left: -9999 })

  // Place it once its own size is known.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return
    const r = anchor.getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    let top = r.bottom + 4
    if (top + h > vh - 8 && r.top - 4 - h > 8) top = r.top - 4 - h // no room below: open upwards
    top = Math.max(8, Math.min(top, vh - h - 8))
    let left = align === 'end' ? r.right - w : r.left
    left = Math.max(8, Math.min(left, vw - w - 8))
    setPos({ top, left })
  }, [anchor, align])

  // Outside click/tap and Escape close it. The opening button is ignored so
  // its own click can toggle the panel shut.
  useEffect(() => {
    function onDown(e) {
      if (ref.current && !ref.current.contains(e.target) && !(anchor && anchor.contains(e.target))) onClose()
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [anchor, onClose])

  return (
    <div
      ref={ref}
      role={role}
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-[80] rounded-lg bg-[var(--k-elevated)] text-[var(--k-text)] shadow-[var(--k-shadow-lg)]"
      style={{ top: pos.top, left: pos.left }}
    >
      {children}
    </div>
  )
}

/**
 * Color circles for a note's background.
 * @param {object} props
 * @param {string|null} props.value - the note's current color key.
 * @param {(key: string) => void} props.onPick
 */
export function ColorPalette({ value, onPick }) {
  const current = value || 'default'
  return (
    <div className="p-2 grid grid-cols-6 gap-1.5 max-w-[calc(100vw-16px)]">
      {NOTE_COLORS.map((c) => {
        const selected = current === c.key
        return (
          <button
            key={c.key}
            type="button"
            title={c.label}
            aria-label={c.label}
            aria-pressed={selected}
            onClick={() => onPick(c.key)}
            className="relative w-9 h-9 rounded-full flex items-center justify-center hover:brightness-95"
            style={{
              background: c.key === 'default' ? 'var(--k-bg)' : `var(--note-${c.key})`,
              border: selected ? '2px solid var(--k-accent)' : `2px solid ${c.key === 'default' ? 'var(--k-border)' : 'transparent'}`,
            }}
          >
            {c.key === 'default' && !selected && <Icon name="noColor" size={18} className="text-[var(--k-muted)]" />}
            {selected && <Icon name="check" size={18} className="text-[var(--k-accent)]" />}
          </button>
        )
      })}
    </div>
  )
}

/**
 * "Label note": tick labels for one note, or create one.
 * @param {object} props
 * @param {object[]} props.labels - all labels, in display order.
 * @param {string[]} props.selectedIds - the note's current label ids.
 * @param {(labelId: string) => void} props.onToggle
 * @param {(name: string) => Promise<void>} props.onCreate - create (or reuse) and apply.
 */
export function LabelMenu({ labels, selectedIds, onToggle, onCreate }) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = new Set(selectedIds)
  const q = query.trim().toLowerCase()
  const shown = q ? labels.filter((l) => l.name.toLowerCase().includes(q)) : labels
  const name = normalizeLabelName(query)
  const exact = name ? findLabelByName(labels, name) : null

  /** Creates the typed label (or ticks the existing one) and clears the box. */
  async function create() {
    if (!name || busy) return
    if (exact) {
      if (!selected.has(exact.id)) onToggle(exact.id)
      setQuery('')
      return
    }
    setBusy(true)
    try {
      await onCreate(name)
      setQuery('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="w-60 py-2 max-w-[calc(100vw-16px)]">
      <p className="px-3 pb-1 text-sm">Label note</p>
      <div className="px-3 flex items-center gap-1">
        <input
          type="text"
          value={query}
          autoFocus
          maxLength={MAX_LABEL_LENGTH}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); create() } }}
          placeholder="Enter label name"
          aria-label="Enter label name"
          className="flex-1 min-w-0 bg-transparent text-sm py-1.5 outline-none"
        />
        <Icon name="search" size={16} className="text-[var(--k-muted)]" />
      </div>
      <ul className="max-h-64 overflow-y-auto mt-1">
        {shown.map((l) => (
          <li key={l.id}>
            <label className="flex items-center gap-3 px-3 py-1.5 text-sm cursor-pointer hover:bg-[var(--k-hover)]">
              <input
                type="checkbox"
                checked={selected.has(l.id)}
                onChange={() => onToggle(l.id)}
                className="w-4 h-4 accent-[var(--k-accent)]"
              />
              <span className="truncate">{l.name}</span>
            </label>
          </li>
        ))}
      </ul>
      {name && !exact && (
        <button
          type="button"
          onClick={create}
          disabled={busy}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm border-t border-[var(--k-border)] hover:bg-[var(--k-hover)] text-left"
        >
          <Icon name="plus" size={16} />
          <span className="truncate">Create "{name}"</span>
        </button>
      )}
      {!labels.length && !name && (
        <p className="px-3 py-2 text-xs text-[var(--k-muted)]">Type a name to make your first label.</p>
      )}
    </div>
  )
}

/**
 * The ⋮ "More" menu.
 * @param {object} props
 * @param {{label: string, onClick: () => void, disabled?: boolean}[]} props.items
 * @param {() => void} props.onDone - closes the menu after a choice.
 */
export function MenuList({ items, onDone }) {
  return (
    <ul className="py-1.5 min-w-44" role="none">
      {items.map((it) => (
        <li key={it.label} role="none">
          <button
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => { onDone(); it.onClick() }}
            className="w-full text-left px-4 py-2 text-sm hover:bg-[var(--k-hover)] disabled:opacity-50 disabled:hover:bg-transparent"
          >
            {it.label}
          </button>
        </li>
      ))}
    </ul>
  )
}
