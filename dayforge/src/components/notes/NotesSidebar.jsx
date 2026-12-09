/**
 * =============================================================================
 * FILE: src/components/notes/NotesSidebar.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The Notes screen's side menu: Notes, each label, Unlabeled (when
 *   useful), Edit labels, Archive and Trash.
 *
 * THREE SHAPES
 *   - Wide screens, expanded: 280px with icons and names; the current item
 *     is a rounded tab.
 *   - Wide screens, collapsed (☰ toggles): a narrow rail of round icons,
 *     names as tooltips.
 *   - Phones: a drawer that slides over the notes and closes after a choice
 *     or a tap outside.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - `view` is 'notes' | 'archive' | 'trash' | 'unlabeled' | a label id.
 *   - Unlabeled is only listed when labels exist and some note has none
 *     (or it's the current view), so it's never an empty dead end.
 *   - A long label name is cut with "…" (full name in the tooltip).
 * =============================================================================
 */

import Icon from './icons'

/** DayForge's mark, used as the Notes screen logo. */
export function ForgeMark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#2b2d33" />
      <path d="M8 22 L16 8 L20 8 L14 18 L24 18 L14 26 Z" fill="#E8622C" />
    </svg>
  )
}

/**
 * @param {object} props
 * @param {string} props.view
 * @param {(view: string) => void} props.onSelect
 * @param {object[]} props.labels - sorted.
 * @param {boolean} props.showUnlabeled
 * @param {() => void} props.onEditLabels
 * @param {'expanded'|'rail'|'drawer'} props.mode
 * @param {boolean} [props.open] - drawer only.
 * @param {() => void} [props.onClose] - drawer only.
 */
export default function NotesSidebar({ view, onSelect, labels, showUnlabeled, onEditLabels, mode, open = false, onClose = () => {} }) {
  const items = [
    { key: 'notes', icon: 'bulb', text: 'Notes' },
    ...labels.map((l) => ({ key: l.id, icon: 'label', text: l.name })),
    ...(showUnlabeled ? [{ key: 'unlabeled', icon: 'labelOutline', text: 'Unlabeled' }] : []),
    { key: 'edit-labels', icon: 'pencil', text: 'Edit labels', action: onEditLabels },
    { key: 'archive', icon: 'archive', text: 'Archive' },
    { key: 'trash', icon: 'trash', text: 'Trash' },
  ]

  /** Runs an item: an action (Edit labels) or switching the view. */
  function choose(item) {
    if (item.action) item.action()
    else onSelect(item.key)
    if (mode === 'drawer') onClose()
  }

  const rail = mode === 'rail'
  const list = (
    <nav aria-label="Notes menu" className={'py-2 ' + (rail ? 'w-[72px]' : 'w-[280px]')}>
      <ul>
        {items.map((it) => {
          const current = !it.action && view === it.key
          return (
            <li key={it.key} className={rail ? 'flex justify-center py-0.5' : ''}>
              <button
                type="button"
                onClick={() => choose(it)}
                aria-current={current ? 'page' : undefined}
                title={it.text}
                aria-label={rail ? it.text : undefined}
                className={
                  'flex items-center text-sm font-medium transition-colors ' +
                  (rail
                    ? 'w-12 h-12 justify-center rounded-full '
                    : 'w-full h-12 gap-6 pl-6 pr-4 rounded-r-full text-left ') +
                  (current ? 'bg-[var(--k-selected)] text-[var(--k-text)]' : 'text-[var(--k-text)] hover:bg-[var(--k-hover)]')
                }
              >
                <span className={current ? 'text-[var(--k-text)]' : 'text-[var(--k-muted)]'}><Icon name={it.icon} /></span>
                {!rail && <span className="truncate">{it.text}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )

  if (mode !== 'drawer') return <div className="flex-shrink-0 overflow-y-auto">{list}</div>
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[65] bg-[var(--k-scrim)]" onClick={onClose}>
      <div
        className="absolute inset-y-0 left-0 bg-[var(--k-bg)] shadow-[var(--k-shadow-lg)] overflow-y-auto"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-6 h-16">
          <ForgeMark />
          <span className="text-[20px]">DayForge Notes</span>
        </div>
        {list}
      </div>
    </div>
  )
}
