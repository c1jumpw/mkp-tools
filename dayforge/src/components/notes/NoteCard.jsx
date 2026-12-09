/**
 * =============================================================================
 * FILE: src/components/notes/NoteCard.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   One note in the Notes grid or list: title, a preview of the text (the
 *   "-" / "*" outline shown as bullets), label chips, a "Task" chip once
 *   converted, the note's color as the whole card background, and — on
 *   computers — a pin and a toolbar that appear on hover.
 *
 * BEHAVIOR
 *   - Clicking/tapping the card opens it (onOpen). Buttons, links and chips
 *     inside stop the click so they don't also open it.
 *   - Toolbar per view: Notes/labels -> color, label, archive, more;
 *     Archive -> color, label, unarchive, more; Trash -> delete forever,
 *     restore. Touch screens get no toolbar (everything is in the open
 *     note), which keeps cards compact on a phone.
 *   - Clicking a label chip shows that label's notes.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Long notes are cut after BODY_PREVIEW_LINES lines, and very long lines
 *     after four wrapped lines, with "…" — the open note shows everything.
 *   - A note with neither title nor text shows "Empty note".
 * =============================================================================
 */

import Icon from './icons'
import { noteColorVar } from '../../lib/noteColors'
import { linkifyText } from '../../lib/linkify'
import { BODY_PREVIEW_LINES } from '../../lib/masonry'

/**
 * The body text as preview lines: "- x" as a bullet, "* x" as an indented
 * sub-bullet, anything else as written. Also used by the list view.
 * @param {object} props
 * @param {string} props.body
 * @param {number} [props.maxLines=BODY_PREVIEW_LINES]
 */
export function NoteBodyPreview({ body, maxLines = BODY_PREVIEW_LINES }) {
  const lines = body.replace(/\s+$/, '').split('\n')
  const shown = lines.slice(0, maxLines)
  const cut = lines.length > maxLines
  return (
    <div className="text-sm leading-5 break-words">
      {shown.map((raw, i) => {
        const line = raw.trimEnd()
        if (!line.trim()) return <div key={i} className="h-2.5" />
        const dash = line.match(/^\s*[-•]\s+(.*)$/)
        const star = line.match(/^\s*\*\s+(.*)$/)
        if (dash || star) {
          const text = (dash || star)[1]
          return (
            <div key={i} className={'flex gap-2 ' + (star ? 'pl-4' : '')}>
              <span aria-hidden="true" className="text-[var(--k-muted)] select-none">{star ? '◦' : '•'}</span>
              <span className="line-clamp-4 min-w-0">{linkifyText(text)}</span>
            </div>
          )
        }
        return <div key={i} className="line-clamp-4 whitespace-pre-wrap">{linkifyText(line)}</div>
      })}
      {cut && <div className="text-[var(--k-muted)]">…</div>}
    </div>
  )
}

/**
 * @param {object} props
 * @param {object} props.note - the notes row.
 * @param {string} props.title - from getNoteFields.
 * @param {string} props.body - from getNoteFields.
 * @param {{id: string, name: string}[]} props.labelsShown
 * @param {'notes'|'label'|'archive'|'trash'} props.view
 * @param {boolean} props.canHover - mouse/trackpad: show the hover toolbar and pin.
 * @param {boolean} props.menuOpen - one of this card's menus is open (keep the toolbar visible).
 * @param {(note: object) => void} props.onOpen
 * @param {(note: object) => void} props.onTogglePin
 * @param {(kind: 'color'|'label'|'more', note: object, anchor: HTMLElement) => void} props.onOpenMenu
 * @param {(note: object, archived: boolean) => void} props.onArchive
 * @param {(note: object) => void} props.onRestore
 * @param {(note: object) => void} props.onDeleteForever
 * @param {(labelId: string) => void} props.onLabelClick
 */
export default function NoteCard({
  note,
  title,
  body,
  labelsShown,
  view,
  canHover,
  menuOpen,
  onOpen,
  onTogglePin,
  onOpenMenu,
  onArchive,
  onRestore,
  onDeleteForever,
  onLabelClick,
}) {
  const color = noteColorVar(note.color)
  const inTrash = view === 'trash'
  const showPin = !inTrash && view !== 'archive' && (canHover || note.pinned)
  const stop = (fn) => (e) => { e.stopPropagation(); fn(e) }

  return (
    <article
      data-note-id={note.id}
      tabIndex={0}
      onClick={() => onOpen(note)}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(note) }}
      data-colored={color ? 'true' : 'false'}
      className="k-card group relative cursor-default select-text"
      style={{ background: color || 'var(--k-bg)' }}
    >
      {showPin && (
        <button
          type="button"
          onClick={stop(() => onTogglePin(note))}
          aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
          aria-pressed={!!note.pinned}
          title={note.pinned ? 'Unpin note' : 'Pin note'}
          className={
            'k-icon-btn k-icon-btn--sm absolute top-1 right-1 ' +
            (note.pinned ? 'text-[var(--k-text)]' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')
          }
        >
          <Icon name="pin" size={18} filled={!!note.pinned} />
        </button>
      )}

      <div className={'px-4 pt-3 ' + (canHover ? 'pb-1' : 'pb-3')}>
        {title && <h3 className={'text-base font-medium leading-6 break-words mb-1 ' + (showPin ? 'pr-7' : '')}>{linkifyText(title)}</h3>}
        {body && <NoteBodyPreview body={body} />}
        {!title && !body && <p className="text-[22px] leading-8 text-[var(--k-muted)]">Empty note</p>}

        {(labelsShown.length > 0 || note.converted) && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {labelsShown.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={stop(() => onLabelClick(l.id))}
                title={`Show notes labeled ${l.name}`}
                className="text-[11px] leading-[22px] px-2.5 rounded-full bg-[var(--k-chip)] max-w-full truncate hover:brightness-110"
              >
                {l.name}
              </button>
            ))}
            {note.converted && (
              <span className="text-[11px] leading-[22px] pl-1.5 pr-2.5 rounded-full bg-[var(--k-chip)] inline-flex items-center gap-1">
                <Icon name="check" size={12} /> Task
              </span>
            )}
          </div>
        )}
      </div>

      {canHover && (
        <div
          className={
            'flex items-center gap-0.5 px-1.5 pt-1.5 pb-1 transition-opacity ' +
            (menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100')
          }
        >
          {inTrash ? (
            <>
              <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Delete forever" title="Delete forever" onClick={stop(() => onDeleteForever(note))}>
                <Icon name="deleteForever" size={18} />
              </button>
              <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Restore" title="Restore" onClick={stop(() => onRestore(note))}>
                <Icon name="restore" size={18} />
              </button>
            </>
          ) : (
            <>
              <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Background options" title="Background options" onClick={stop((e) => onOpenMenu('color', note, e.currentTarget))}>
                <Icon name="palette" size={18} />
              </button>
              <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Add label" title="Add label" onClick={stop((e) => onOpenMenu('label', note, e.currentTarget))}>
                <Icon name="label" size={18} />
              </button>
              <button
                type="button"
                className="k-icon-btn k-icon-btn--sm"
                aria-label={note.archived ? 'Unarchive' : 'Archive'}
                title={note.archived ? 'Unarchive' : 'Archive'}
                onClick={stop(() => onArchive(note, !note.archived))}
              >
                <Icon name={note.archived ? 'unarchive' : 'archive'} size={18} />
              </button>
              <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="More" title="More" onClick={stop((e) => onOpenMenu('more', note, e.currentTarget))}>
                <Icon name="more" size={18} />
              </button>
            </>
          )}
        </div>
      )}
    </article>
  )
}
