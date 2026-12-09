/**
 * =============================================================================
 * FILE: src/components/notes/NoteEditor.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   An open note: a Title field, the note text, label chips, attached files,
 *   when it was edited, whether it's saved, and the note's tools (color,
 *   labels, files, archive, pin, more). Purely presentational — NotesPanel
 *   owns the text, autosave and every database call.
 *
 * THREE LOOKS (prop `variant`)
 *   'inline' — a new note typed on a computer: the "Take a note…" bar opens
 *              into this card in place; clicking anywhere outside closes it.
 *   'modal'  — an existing note on a computer: a centered card over a
 *              dimmed screen; clicking outside or Escape closes it.
 *   'full'   — on a phone, any note: full screen, back arrow top-left, pin
 *              and archive top-right, tools along the bottom (thumb reach).
 *
 * TYPING
 *   - Enter in the Title moves to the text; an empty text starts with "- ",
 *     so the outline shortcuts (lib/notesParsing.js) carry on as before.
 *   - The text box grows with its contents (capped on computers; the phone
 *     screen scrolls instead).
 *
 * ASSUMPTIONS / EDGE CASES
 *   - `note` is null for a new note that hasn't been saved yet: tools that
 *     need a saved note (archive, files, more) are disabled until the first
 *     words are typed (NotesPanel creates the row then). Color, pin and
 *     labels work straight away (NotesPanel applies them on creation).
 *   - In Trash the note is read-only, with Restore and Delete forever.
 *   - Popovers render inside this component so clicks in them don't count
 *     as "outside" for the inline variant.
 * =============================================================================
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './icons'
import { Popover, ColorPalette, LabelMenu, MenuList } from './Popovers'
import FileAttachments from '../FileAttachments'
import { noteColorVar } from '../../lib/noteColors'
import { formatEdited } from '../../lib/noteFields'

const STATUS_TEXT = { saving: 'Saving…', saved: 'Saved' }

/**
 * @param {object} props
 * @param {'inline'|'modal'|'full'} props.variant
 * @param {boolean} props.isNew
 * @param {object|null} props.note - the saved row, or null before the first save.
 * @param {string} props.title
 * @param {string} props.body
 * @param {(v: string) => void} props.setTitle
 * @param {(v: string) => void} props.setBody
 * @param {React.RefObject} props.titleRef
 * @param {React.RefObject} props.bodyRef
 * @param {(e: React.KeyboardEvent) => void} props.onBodyKeyDown - outline shortcuts.
 * @param {string|null} props.status - autosave status ('saving'|'saved'|'error'|…).
 * @param {string|null} props.color - color key on show.
 * @param {boolean} props.pinned
 * @param {object[]} props.labels - all labels, sorted.
 * @param {{id: string, name: string}[]} props.labelsShown
 * @param {(labelId: string) => void} props.onToggleLabel
 * @param {(name: string) => Promise<void>} props.onCreateLabel
 * @param {(key: string) => void} props.onSetColor
 * @param {() => void} props.onTogglePin
 * @param {() => void} props.onClose
 * @param {(archived: boolean) => void} props.onArchive
 * @param {() => void} props.onTrash
 * @param {() => void} props.onRestore
 * @param {() => void} props.onDeleteForever
 * @param {() => void} props.onConvert
 * @param {() => void} props.onCopy
 * @param {(labelId: string) => void} props.onLabelClick
 * @param {string} props.error
 */
export default function NoteEditor(props) {
  const {
    variant, isNew, note, title, body, setTitle, setBody, titleRef, bodyRef, onBodyKeyDown,
    status, color, pinned, labels, labelsShown, onToggleLabel, onCreateLabel, onSetColor, onTogglePin,
    onClose, onArchive, onTrash, onRestore, onDeleteForever, onConvert, onCopy, error,
  } = props
  const [menu, setMenu] = useState(null) // { kind: 'color'|'label'|'more', anchor }
  const [filesOpen, setFilesOpen] = useState(false)
  const boxRef = useRef(null)
  const inTrash = !!note?.trashed_at
  const archived = !!note?.archived
  const bg = noteColorVar(color) || (variant === 'inline' ? 'var(--k-bg)' : 'var(--k-elevated)')
  const label = isNew ? 'New note' : 'Edit note'

  // Grow the text box with its contents (see header).
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    el.style.height = 'auto'
    const cap = variant === 'full' ? Infinity : Math.round(window.innerHeight * (variant === 'inline' ? 0.5 : 0.6))
    el.style.height = Math.min(el.scrollHeight + 2, cap) + 'px'
  }, [body, variant, bodyRef])

  // Inline composer: a click/tap anywhere outside it closes (and saves).
  useEffect(() => {
    if (variant !== 'inline') return undefined
    function onDown(e) {
      if (boxRef.current && !boxRef.current.contains(e.target) && !e.target.closest?.('[role="dialog"],[role="status"]')) onClose()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [variant, onClose])

  /** Escape closes the note, unless a menu is open (that menu closes first). */
  function onKeyDown(e) {
    if (e.key === 'Escape' && !menu && variant !== 'full') {
      e.preventDefault()
      onClose()
    }
  }

  /** Enter in the Title goes to the text (starting a "- " outline if it's empty). */
  function onTitleKeyDown(e) {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    const next = body ? body : '- '
    if (!body) setBody(next)
    requestAnimationFrame(() => {
      const el = bodyRef.current
      if (!el) return
      el.focus()
      el.selectionStart = el.selectionEnd = el.value.length
    })
  }

  const toggleMenu = (kind) => (e) => {
    const anchor = e.currentTarget
    setMenu((m) => (m && m.kind === kind ? null : { kind, anchor }))
  }
  const closeMenu = () => setMenu(null)

  const moreItems = [
    { label: 'Delete note', onClick: onTrash, disabled: !note },
    { label: note?.converted ? 'Converted to a task' : 'Convert to task', onClick: onConvert, disabled: !note || note.converted },
    { label: 'Make a copy', onClick: onCopy, disabled: !note },
  ]

  const statusLine = (
    <span className="text-xs text-[var(--k-muted)] whitespace-nowrap">
      {inTrash
        ? 'Note in Trash'
        : status === 'error'
        ? <span className="text-[var(--k-accent)]">Not saved yet · kept on this device</span>
        : [note ? formatEdited(note.updated_at) : '', STATUS_TEXT[status] || ''].filter(Boolean).join(' · ')}
    </span>
  )

  const pinButton = !inTrash && (
    <button
      type="button"
      onClick={onTogglePin}
      aria-label={pinned ? 'Unpin note' : 'Pin note'}
      aria-pressed={!!pinned}
      title={pinned ? 'Unpin note' : 'Pin note'}
      className="k-icon-btn"
    >
      <Icon name="pin" filled={!!pinned} />
    </button>
  )

  const archiveButton = !inTrash && (
    <button
      type="button"
      onClick={() => onArchive(!archived)}
      disabled={!note}
      aria-label={archived ? 'Unarchive' : 'Archive'}
      title={archived ? 'Unarchive' : 'Archive'}
      className="k-icon-btn"
    >
      <Icon name={archived ? 'unarchive' : 'archive'} />
    </button>
  )

  const trashButtons = inTrash && (
    <>
      <button type="button" onClick={onDeleteForever} aria-label="Delete forever" title="Delete forever" className="k-icon-btn">
        <Icon name="deleteForever" />
      </button>
      <button type="button" onClick={onRestore} aria-label="Restore" title="Restore" className="k-icon-btn">
        <Icon name="restore" />
      </button>
    </>
  )

  const tools = !inTrash && (
    <>
      <button type="button" onClick={toggleMenu('color')} aria-label="Background options" title="Background options" aria-expanded={menu?.kind === 'color'} className="k-icon-btn">
        <Icon name="palette" />
      </button>
      <button type="button" onClick={toggleMenu('label')} aria-label="Add label" title="Add label" aria-expanded={menu?.kind === 'label'} className="k-icon-btn">
        <Icon name="label" />
      </button>
      <button
        type="button"
        onClick={() => setFilesOpen((o) => !o)}
        disabled={!note}
        aria-label="Files"
        title={note ? 'Files' : 'Type something first'}
        aria-pressed={filesOpen}
        className="k-icon-btn"
      >
        <Icon name="attach" />
      </button>
    </>
  )

  const moreButton = !inTrash && (
    <button type="button" onClick={toggleMenu('more')} aria-label="More" title="More" aria-expanded={menu?.kind === 'more'} className="k-icon-btn">
      <Icon name="more" />
    </button>
  )

  const chips = (labelsShown.length > 0 || note?.converted) && (
    <div className="flex flex-wrap gap-1.5 px-4 pb-2">
      {labelsShown.map((l) => (
        <span key={l.id} className="text-[11px] leading-[22px] px-2.5 rounded-full bg-[var(--k-chip)] max-w-full truncate">{l.name}</span>
      ))}
      {note?.converted && (
        <span className="text-[11px] leading-[22px] pl-1.5 pr-2.5 rounded-full bg-[var(--k-chip)] inline-flex items-center gap-1">
          <Icon name="check" size={12} /> Task
        </span>
      )}
    </div>
  )

  const files = filesOpen && note && (
    <div className="px-4 pb-3">
      <FileAttachments kind="note" entryId={note.id} />
    </div>
  )

  const fields = (
    <>
      <input
        ref={titleRef}
        type="text"
        value={title}
        readOnly={inTrash}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={onTitleKeyDown}
        placeholder="Title"
        aria-label="Title"
        className={
          'w-full bg-transparent outline-none font-medium px-4 ' +
          (variant === 'full' ? 'text-xl leading-7 pt-2 pb-1' : 'text-[22px] leading-7 pt-4 pb-1 pr-14')
        }
      />
      <textarea
        ref={bodyRef}
        value={body}
        readOnly={inTrash}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={onBodyKeyDown}
        placeholder="Take a note…"
        aria-label="Note"
        rows={variant === 'full' ? 8 : 3}
        className={
          'w-full bg-transparent outline-none resize-none px-4 text-[15px] leading-6 ' +
          (variant === 'full' ? 'pt-1 pb-4 min-h-[40vh]' : 'py-2')
        }
      />
    </>
  )

  const popover = menu && (
    <Popover
      anchor={menu.anchor}
      onClose={closeMenu}
      align={menu.kind === 'more' && variant === 'full' ? 'end' : 'start'}
      label={menu.kind === 'color' ? 'Background options' : menu.kind === 'label' ? 'Label note' : 'More'}
      role={menu.kind === 'more' ? 'menu' : 'dialog'}
    >
      {menu.kind === 'color' && <ColorPalette value={color} onPick={(k) => onSetColor(k)} />}
      {menu.kind === 'label' && (
        <LabelMenu labels={labels} selectedIds={labelsShown.map((l) => l.id)} onToggle={onToggleLabel} onCreate={onCreateLabel} />
      )}
      {menu.kind === 'more' && <MenuList items={moreItems} onDone={closeMenu} />}
    </Popover>
  )

  const errorLine = error && <p className="px-4 pb-2 text-xs text-[var(--k-accent)]">{error}</p>

  // ---- Phone: full screen ----
  if (variant === 'full') {
    return (
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="fixed inset-0 z-[70] flex flex-col text-[var(--k-text)]"
        style={{ background: bg }}
      >
        <div className="flex items-center gap-1 px-1 flex-shrink-0" style={{ paddingTop: 'max(0.25rem, env(safe-area-inset-top))' }}>
          <button type="button" onClick={onClose} aria-label="Close" title="Close" className="k-icon-btn">
            <Icon name="back" />
          </button>
          <div className="flex-1" />
          {pinButton}
          {archiveButton}
          {trashButtons}
        </div>
        <div className="flex-1 overflow-y-auto">
          {fields}
          {chips}
          {files}
          {errorLine}
        </div>
        <div className="flex items-center gap-0.5 px-1 flex-shrink-0 border-t border-[var(--k-chip)]" style={{ paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom))' }}>
          {tools}
          <div className="flex-1 text-center min-w-0 truncate px-1">{statusLine}</div>
          {moreButton}
        </div>
        {popover}
      </div>
    )
  }

  // ---- Computer: inline composer or centered card ----
  const card = (
    <div
      ref={boxRef}
      role="dialog"
      aria-modal={variant === 'modal' ? 'true' : undefined}
      aria-label={label}
      onKeyDown={onKeyDown}
      onClick={(e) => e.stopPropagation()}
      data-colored={noteColorVar(color) ? 'true' : 'false'}
      className={
        'relative w-full max-w-[600px] rounded-lg text-[var(--k-text)] ' +
        (variant === 'modal' ? 'k-pop shadow-[var(--k-shadow-lg)]' : 'mx-auto shadow-[var(--k-shadow)] border border-[var(--k-border)]')
      }
      style={{ background: bg }}
    >
      {pinButton && <div className="absolute top-2 right-2">{pinButton}</div>}
      {fields}
      {chips}
      {files}
      {errorLine}
      <div className="flex justify-end px-4 pb-1">{statusLine}</div>
      <div className="flex items-center gap-0.5 px-2 pb-2">
        {tools}
        {archiveButton}
        {trashButtons}
        {moreButton}
        <div className="flex-1" />
        <button type="button" onClick={onClose} className="px-6 py-2 rounded text-sm font-medium hover:bg-[var(--k-hover)]">
          Close
        </button>
      </div>
      {popover}
    </div>
  )

  if (variant === 'inline') return card
  return (
    <div className="fixed inset-0 z-[60] bg-[var(--k-scrim)] overflow-y-auto flex items-start justify-center px-4 pt-[12vh] pb-10" onClick={onClose}>
      {card}
    </div>
  )
}
