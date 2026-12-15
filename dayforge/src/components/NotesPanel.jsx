/**
 * =============================================================================
 * FILE: src/components/NotesPanel.jsx
 * VERSION: v21 (previously v1-v20 — see REVISION HISTORY below)
 * =============================================================================
 * PURPOSE
 *   The Notes screen: a full-screen, Google-Keep-style notebook for raw
 *   capture — the step BEFORE a task exists (Notes -> Tray once converted ->
 *   Timeline once scheduled).
 *
 * WHAT'S ON IT (v19)
 *   - Top bar: menu button, the current view's name, search, grid/list
 *     toggle, and the way back to the planner.
 *   - Side menu (components/notes/NotesSidebar.jsx): Notes, each label,
 *     Unlabeled, Edit labels, Archive, Trash. A drawer on phones.
 *   - "Take a note…" on computers (opens in place, components/notes/
 *     NoteEditor.jsx 'inline'); a round + button on phones.
 *   - Cards (components/notes/NoteCard.jsx) in staggered columns
 *     (lib/masonry.js) or one list, split into Pinned and Others.
 *   - Opening a note: a centered card on computers, full screen on phones.
 *   - Archive and Trash; Trash empties itself after 7 days
 *     (hooks/useDayForgeData.js). Archive, delete and restore offer Undo.
 *
 * KEPT FROM v1-v18 (behavior people rely on)
 *   - Titles: the Title field; older notes show their first line as the
 *     title until edited (lib/noteFields.js). New notes start with today's
 *     date as the title ("Dec 9, 2026: "), as before.
 *   - Outline typing in the text: "-" / "*" auto-continue on Enter,
 *     space-space flips the level, two skips start a "--)" topic
 *     (lib/notesParsing.js). Closing a note that contains "--)" splits it
 *     into separate notes, the same result the old capture box gave.
 *   - Autosave while typing, on leaving the app, and retry when back
 *     (hooks/useAutosave.js); unsaved text kept on the device (DRAFT_KEY)
 *     and restored next time; Close warns once if a save failed.
 *   - Quick note on open (phones, lib/quickNote.js) via the `quickOpen` prop.
 *   - Labels (several per note), colors, pins, Convert to task, files.
 *
 * PROPS
 *   notes, labels, labelsError                 data (useDayForgeData)
 *   onAddBulk(items, extra)                    create notes ({title, content} or text)
 *   onUpdate(id, fields, {touch})              change a note
 *   onDelete(id) / onDeleteMany(ids)           delete for good (Trash)
 *   onArchive(id, archived), onTrash(id), onRestore(id), onCopy(note)
 *   onConvert(note)                            make a task from it
 *   onCreateLabel(name), onRenameLabel(id, name), onDeleteLabel(id), onSetNoteLabels(id, ids)
 *   quickOpen {nonce, mode, explicit?} | null  open straight to the editor
 *                                              (explicit: chosen on the open sheet)
 *   onClose()                                  back to the planner
 *
 * EDGE CASES
 *   - While a label view is shown, new notes get that label; a deleted
 *     label's view falls back to Notes.
 *   - A note whose label menu is open stays visible even if un-ticking
 *     removes it from the view, until the menu closes.
 *   - Label toggles show instantly (pendingLabels) and build on each other.
 *   - Before migration 010 is applied, saving titles/archive/trash fails
 *     with a message naming the update to run.
 *   - Layout (grid/list) and the side menu's size are remembered per device;
 *     storage blocked = defaults.
 *
 * REVISION HISTORY
 *   v1-v5 — capture box, list, convert/edit/delete, timestamps, files,
 *       full-screen modal on phones.
 *   v6 — compact previews; editing moved to a full-screen editor overlay.
 *   v7, v15, v16 — outline typing shortcuts (Enter continuation, skips,
 *       space-space level flip; see lib/notesParsing.js).
 *   v8, v9 — note colors (stripe, then a transparent wash) and search.
 *   v10 — links in notes are clickable.
 *   v11-v14 — pinning; pin/edit icon placement iterations; date title with
 *       a colon in the capture box.
 *   v17 — labels: filter chips, pills, picker, Manage labels.
 *   v18 (2026-12-09) — quick note on open, new-note editor, safer autosave,
 *       on-device draft backup, Done warns on a failed save.
 *   v19 (2026-12-09) — rebuilt as a Keep-style Notes screen (see WHAT'S ON
 *       IT): Title + note fields, Archive and Trash with Undo, grid/list
 *       toggle, side menu, full-card pastel colors, hover toolbars, Edit
 *       labels dialog. The capture box, filter chips and Manage labels panel
 *       are replaced by the composer, the side menu and Edit labels
 *       (NoteLabelControls.jsx removed). Pin and color changes no longer
 *       count as editing a note.
 *   v20 (2026-12-11) — quickOpen.explicit: a choice made on the open sheet
 *       (OpenChooser) is followed as asked; an unsaved new-note draft no
 *       longer overrides "Most recent".
 *   v21 (2026-12-14) — Sort notes: a "Sort" button with the number of
 *       unsorted notes in the top bar (computer) or under the search bar
 *       (phone, when there are any); onSort / unsortedCount props.
 * =============================================================================
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { applyBulletAutoContinue, applySpaceFlip } from '../lib/notesParsing'
import { useAutosave } from '../hooks/useAutosave'
import { pickNoteToReopen } from '../lib/quickNote'
import {
  getNoteFields,
  splitLegacyContent,
  noteSearchText,
  splitIntoNotes,
  hasTopicSeparator,
  isTrashed,
  isArchived,
  isActiveNote,
  TRASH_DAYS,
} from '../lib/noteFields'
import { columnCount, distribute, estimateCardHeight, CARD_WIDTH, GAP, PHONE_GAP } from '../lib/masonry'
import {
  UNLABELED_FILTER,
  sortLabels,
  getNoteLabelIds,
  getLiveNoteLabels,
  toggleLabelId,
  noteMatchesFilter,
  countNotesByFilter,
  isMissingLabelSchemaError,
} from '../lib/noteLabels'
import Icon from './notes/icons'
import NoteCard from './notes/NoteCard'
import NoteEditor from './notes/NoteEditor'
import NotesSidebar, { ForgeMark } from './notes/NotesSidebar'
import { Popover, ColorPalette, LabelMenu, MenuList } from './notes/Popovers'
import { ConfirmDialog, EditLabelsDialog, Snackbar } from './notes/Dialogs'

// editingId value while the editor holds a note that isn't in the database yet (v18).
const NEW_NOTE_ID = '__new__'
// localStorage: { id, title, content, at } — unsaved editor text, kept until saved (v18; title since v19).
const DRAFT_KEY = 'dayforge-note-draft'
const LAYOUT_KEY = 'dayforge-notes-layout' // 'grid' | 'list'
const SIDEBAR_KEY = 'dayforge-notes-sidebar' // 'expanded' | 'rail'

/** Reads a per-device preference (null when unset or storage is blocked). */
function readPref(key) {
  try { return localStorage.getItem(key) } catch { return null }
}
/** Stores a per-device preference (ignored when storage is blocked). */
function writePref(key, value) {
  try { localStorage.setItem(key, value) } catch { /* storage blocked: the choice lasts this visit only */ }
}

/** Reads the device's unsaved-draft backup, or null. */
function readDraftBackup() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    return d && typeof d.content === 'string' && d.id ? d : null
  } catch {
    return null
  }
}
/** Stores (or with null, clears) the unsaved-draft backup. */
function writeDraftBackup(draft) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    else localStorage.removeItem(DRAFT_KEY)
  } catch { /* storage blocked: autosave still runs */ }
}
/** A backup's title and text (v18 backups have no title: first line is it). */
function backupFields(backup) {
  return 'title' in backup ? { title: backup.title || '', body: backup.content } : splitLegacyContent(backup.content)
}

/** Today's date as a note title start, e.g. "Dec 9, 2026: ". */
function todayTitle() {
  return new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ': '
}

/** True while a CSS media query matches (updates live). */
function useMedia(query) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatches(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return matches
}

/** Width of an element in px, kept current with a ResizeObserver. */
function useWidth(ref) {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [ref])
  return width
}

/** True when a save failed because migration 010's columns aren't there yet. */
function isMissingNotesColumnsError(err) {
  const msg = (err?.message || '') + ' ' + (err?.details || '')
  return err?.code === 'PGRST204' || /(title|archived|trashed_at)/i.test(msg) && /column/i.test(msg)
}

export default function NotesPanel({
  notes,
  labels = [],
  labelsError = null,
  onAddBulk,
  onUpdate,
  onDelete,
  onDeleteMany,
  onArchive,
  onTrash,
  onRestore,
  onCopy,
  onConvert,
  onCreateLabel,
  onRenameLabel,
  onDeleteLabel,
  onSetNoteLabels,
  quickOpen = null,
  unsortedCount = 0,
  onSort,
  onClose,
}) {
  // ---- Screen layout ----
  const narrow = useMedia('(max-width: 639px)') // phone layout
  const wide = useMedia('(min-width: 768px)') // room for a side menu next to the notes
  const canHover = useMedia('(hover: hover) and (pointer: fine)')
  const [layout, setLayout] = useState(() => (readPref(LAYOUT_KEY) === 'list' ? 'list' : 'grid'))
  const [sidebarPref, setSidebarPref] = useState(() => readPref(SIDEBAR_KEY))
  const [drawerOpen, setDrawerOpen] = useState(false)
  const sidebarMode = !wide ? 'drawer' : (sidebarPref || (window.innerWidth >= 1024 ? 'expanded' : 'rail'))
  const gridRef = useRef(null)
  const gridWidth = useWidth(gridRef)

  // ---- What's shown ----
  const [view, setView] = useState('notes') // 'notes' | 'archive' | 'trash' | 'unlabeled' | label id
  const [search, setSearch] = useState('')
  const [showConverted, setShowConverted] = useState(false)

  // ---- Menus, dialogs, messages ----
  const [menu, setMenu] = useState(null) // card menu: { kind: 'color'|'label'|'more', noteId, anchor }
  const [confirm, setConfirm] = useState(null) // { message, confirmLabel, onConfirm }
  const [editLabelsOpen, setEditLabelsOpen] = useState(false)
  const [snack, setSnack] = useState(null) // { id, text, undo? }
  const [error, setError] = useState('') // shown in the open note

  // ---- Editor (v18 mechanics, title added in v19) ----
  const [editingId, setEditingId] = useState(null)
  const [editTitle, setEditTitle] = useState('')
  const [editBody, setEditBody] = useState('')
  const [editSession, setEditSession] = useState(0) // useAutosave resetKey: counts openings
  const [placement, setPlacement] = useState('modal') // 'inline' (composer) | 'modal'; phones always full screen
  const [newExtras, setNewExtras] = useState({ color: null, pinned: false, label_ids: [] }) // tools used on an unsaved new note
  const newExtrasRef = useRef(newExtras)
  const editingIdRef = useRef(null)
  const titleRef = useRef(null)
  const bodyRef = useRef(null)
  const newStartTitleRef = useRef('') // the date title a new note opened with
  const sessionCounterRef = useRef(0)
  const pendingRestoreRef = useRef(null) // { session, title, body }: backed-up text for THAT opening
  const doneFailedOnceRef = useRef(false)
  const editSkipStateRef = useRef({ streak: 0 }) // Enter-skip streak (lib/notesParsing.js)
  const editSpaceStateRef = useRef(0) // space-space streak

  // ---- Labels (v17 optimistic updates) ----
  const pendingLabelsRef = useRef({})
  const [pendingLabels, setPendingLabels] = useState({})
  const sortedLabels = sortLabels(labels)
  const liveIdSet = new Set(labels.map((l) => l.id))
  const activeLabel = labels.find((l) => l.id === view) || null

  // A deleted label can't stay the current view.
  useEffect(() => {
    if (!['notes', 'archive', 'trash', UNLABELED_FILTER].includes(view) && !liveIdSet.has(view)) setView('notes')
  }, [view, labels]) // eslint-disable-line react-hooks/exhaustive-deps -- liveIdSet is derived from labels

  // A different note opening starts fresh typing streaks.
  useEffect(() => {
    editSkipStateRef.current = { streak: 0 }
    editSpaceStateRef.current = 0
  }, [editingId])

  /** A note with its not-yet-saved label set applied. */
  function withPendingLabels(note) {
    const pending = pendingLabels[note.id]
    return pending ? { ...note, label_ids: pending } : note
  }

  /** Shows a message at the bottom of the screen. */
  function showSnack(text, undo) {
    setSnack({ id: Date.now() + Math.random(), text, undo })
  }

  /** Reports a failed action, naming a missing database update when that's the cause. */
  function reportError(action, err) {
    const msg = isMissingLabelSchemaError(err)
      ? 'Labels need a one-time database update first (migration 008 in Supabase).'
      : isMissingNotesColumnsError(err)
      ? 'This needs a one-time database update first (migration 010 in Supabase).'
      : `Could not ${action}: ${err?.message || 'unknown error'}`
    if (editingIdRef.current) setError(msg)
    showSnack(msg)
  }

  // ---- Which notes show ----
  const fieldsById = useMemo(() => {
    const m = new Map()
    for (const n of notes) m.set(n.id, getNoteFields(n))
    return m
  }, [notes])
  const searchLower = search.trim().toLowerCase()
  const inLabelViews = view === 'notes' || view === UNLABELED_FILTER || !!activeLabel
  const convertedCount = notes.filter((n) => isActiveNote(n) && n.converted).length

  const visible = notes.filter((n) => {
    if (n.id === editingId && placement === 'inline' && !narrow) return false // it's in the composer
    if (view === 'trash') { if (!isTrashed(n)) return false }
    else if (view === 'archive') { if (!isArchived(n)) return false }
    else {
      if (!isActiveNote(n)) return false
      if (n.converted && !showConverted) return false
      const keep = menu && menu.kind === 'label' && menu.noteId === n.id
      if (view !== 'notes' && !keep && !noteMatchesFilter(withPendingLabels(n), view, liveIdSet)) return false
    }
    return !searchLower || noteSearchText(n).includes(searchLower)
  })
  if (view === 'trash') visible.sort((a, b) => Date.parse(b.trashed_at) - Date.parse(a.trashed_at))
  const pinned = inLabelViews ? visible.filter((n) => n.pinned) : []
  const others = inLabelViews ? visible.filter((n) => !n.pinned) : visible
  const activeCounts = countNotesByFilter(notes.filter(isActiveNote).map(withPendingLabels), liveIdSet)
  const showUnlabeled = labels.length > 0 && (activeCounts.unlabeled > 0 || view === UNLABELED_FILTER)

  // ---- Masonry columns ----
  const cols = columnCount(gridWidth || 600, narrow, layout)
  const cardWidth = layout === 'list'
    ? Math.min(600, gridWidth || 600)
    : narrow
    ? Math.floor(((gridWidth || 360) - PHONE_GAP) / 2)
    : CARD_WIDTH
  const gap = narrow ? PHONE_GAP : GAP
  const heightOf = (n) => {
    const f = fieldsById.get(n.id) || { title: '', body: '' }
    return estimateCardHeight({ title: f.title, body: f.body, chips: (n.label_ids || []).length + (n.converted ? 1 : 0) }, cardWidth)
  }

  // ---- Note actions ----

  /** Pin/unpin (pinning an archived note brings it back to Notes). */
  async function handleTogglePin(note) {
    const fields = note.pinned ? { pinned: false } : { pinned: true, ...(note.archived ? { archived: false } : {}) }
    try {
      await onUpdate(note.id, fields, { touch: false })
    } catch (err) {
      reportError(note.pinned ? 'unpin' : 'pin', err)
    }
  }

  /** Sets a note's color ('default' clears it). */
  async function handleSetColor(note, key) {
    try {
      await onUpdate(note.id, { color: key === 'default' ? null : key }, { touch: false })
    } catch (err) {
      reportError('set the color', err)
    }
  }

  /** Archive/unarchive with Undo (Undo also restores the pin). */
  async function handleArchive(note, archived) {
    const before = { archived: !!note.archived, pinned: !!note.pinned }
    try {
      await onArchive(note.id, archived)
      showSnack(archived ? 'Note archived' : 'Note unarchived', () =>
        onUpdate(note.id, before, { touch: false }).catch((err) => reportError('undo', err)))
    } catch (err) {
      reportError(archived ? 'archive the note' : 'unarchive the note', err)
    }
  }

  /** Move to Trash with Undo. */
  async function handleTrash(note) {
    const before = { trashed_at: null, pinned: !!note.pinned }
    try {
      await onTrash(note.id)
      showSnack('Note moved to Trash', () => onUpdate(note.id, before, { touch: false }).catch((err) => reportError('undo', err)))
    } catch (err) {
      reportError('delete the note', err)
    }
  }

  /** Take out of Trash with Undo (Undo puts back the original Trash date). */
  async function handleRestore(note) {
    const before = { trashed_at: note.trashed_at }
    try {
      await onRestore(note.id)
      showSnack('Note restored', () => onUpdate(note.id, before, { touch: false }).catch((err) => reportError('undo', err)))
    } catch (err) {
      reportError('restore the note', err)
    }
  }

  /** Delete forever, after asking. */
  function askDeleteForever(note, after) {
    setConfirm({
      message: 'Delete note forever? This can’t be undone.',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirm(null)
        try {
          await onDelete(note.id)
          if (after) after()
        } catch (err) {
          reportError('delete the note', err)
        }
      },
    })
  }

  /** Empty trash, after asking. */
  function askEmptyTrash() {
    const ids = notes.filter(isTrashed).map((n) => n.id)
    if (!ids.length) return
    setConfirm({
      message: `Empty Trash? All ${ids.length} note${ids.length === 1 ? '' : 's'} in Trash will be permanently deleted.`,
      confirmLabel: 'Empty Trash',
      onConfirm: async () => {
        setConfirm(null)
        try {
          await onDeleteMany(ids)
        } catch (err) {
          reportError('empty the Trash', err)
        }
      },
    })
  }

  /** Make a copy. */
  async function handleCopy(note) {
    try {
      await onCopy(note)
      showSnack('Note copied')
    } catch (err) {
      reportError('copy the note', err)
    }
  }

  /** Convert to task (lands in the tray). */
  async function handleConvert(note) {
    try {
      await onConvert(note)
      showSnack('Added to your tray as a task')
    } catch (err) {
      reportError('convert to a task', err)
    }
  }

  // ---- Label actions (v17) ----

  /** Saves a note's new label set, shown immediately and rolled back on failure. */
  async function saveNoteLabels(noteId, nextIds) {
    pendingLabelsRef.current = { ...pendingLabelsRef.current, [noteId]: nextIds }
    setPendingLabels(pendingLabelsRef.current)
    try {
      await onSetNoteLabels(noteId, nextIds)
    } catch (err) {
      reportError('update labels', err)
    } finally {
      // Only clear if no newer toggle replaced this set while it saved.
      if (pendingLabelsRef.current[noteId] === nextIds) {
        const { [noteId]: _done, ...rest } = pendingLabelsRef.current // eslint-disable-line no-unused-vars
        pendingLabelsRef.current = rest
        setPendingLabels(rest)
      }
    }
  }

  /** Adds or removes one label on a note (building on any in-flight change). */
  function handleToggleNoteLabel(note, labelId) {
    const base = pendingLabelsRef.current[note.id] ?? getNoteLabelIds(note)
    saveNoteLabels(note.id, toggleLabelId(base, labelId, liveIdSet))
  }

  /** Creates a label (or reuses a same-named one) and puts it on the note. */
  async function handleCreateAndApply(note, name) {
    let label
    try {
      label = await onCreateLabel(name)
    } catch (err) {
      reportError('create the label', err)
      return
    }
    const base = pendingLabelsRef.current[note.id] ?? getNoteLabelIds(note)
    if (base.includes(label.id)) return
    await saveNoteLabels(note.id, toggleLabelId(base, label.id, new Set([...liveIdSet, label.id])))
  }

  /** Deletes a label after asking (notes are kept). */
  function askDeleteLabel(label) {
    const n = countNotesByFilter(notes.map(withPendingLabels), liveIdSet).byLabel.get(label.id) || 0
    setConfirm({
      message: `Delete the label "${label.name}"? It will be removed from ${n} note${n === 1 ? '' : 's'}; the notes themselves are kept.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirm(null)
        try {
          await onDeleteLabel(label.id)
        } catch (err) {
          reportError('delete the label', err)
        }
      },
    })
  }

  // ---- Editor ----

  /** Points the editor at an id (state + the ref the save function reads). */
  function setEditing(id) {
    editingIdRef.current = id
    setEditingId(id)
  }

  /** Sets the tools used on an unsaved new note (state + ref for the save). */
  function updateNewExtras(next) {
    newExtrasRef.current = next
    setNewExtras(next)
  }

  /** Opens the editor; `restore` = backed-up text to put back after opening. */
  function openEditor(id, title, body, where, restore) {
    const session = ++sessionCounterRef.current
    pendingRestoreRef.current = restore ? { session, ...restore } : null
    doneFailedOnceRef.current = false
    setPlacement(where)
    setEditing(id)
    setEditTitle(title)
    setEditBody(body)
    setEditSession(session)
    setError('')
  }

  /** Opens a saved note, restoring newer unsaved text this device kept for it. */
  function startEdit(note) {
    const { title, body } = getNoteFields(note)
    const backup = readDraftBackup()
    let restore = null
    if (backup && backup.id === note.id) {
      const b = backupFields(backup)
      const newer = (backup.at || 0) > (Date.parse(note.updated_at || note.created_at) || 0)
      if (newer && (b.title !== title || b.body !== body)) restore = b
      else writeDraftBackup(null) // stale copy
    }
    openEditor(note.id, title, body, 'modal', restore)
  }

  /** Opens a new note (nothing is saved until something is typed). */
  function startNew(where) {
    const start = todayTitle()
    const backup = readDraftBackup()
    newStartTitleRef.current = start
    updateNewExtras({ color: null, pinned: false, label_ids: activeLabel ? [activeLabel.id] : [] })
    openEditor(NEW_NOTE_ID, start, '', where, backup && backup.id === NEW_NOTE_ID ? backupFields(backup) : null)
  }

  /** A new note still showing only what it opened with. */
  function isUntouchedNew(title, body) {
    return !body.trim() && (!title.trim() || title.trim() === newStartTitleRef.current.trim())
  }

  /** Saves the editor (creates the note on its first real text). Throws on failure. */
  async function saveEditorContent(payload) {
    const id = editingIdRef.current
    if (!id) return
    if (id === NEW_NOTE_ID) {
      if (isUntouchedNew(payload.title, payload.content)) return
      const ex = newExtrasRef.current
      const extra = {}
      if (ex.color) extra.color = ex.color
      if (ex.pinned) extra.pinned = true
      if (ex.label_ids.length) extra.label_ids = ex.label_ids // only once labels exist (migration 008)
      const created = await onAddBulk([{ title: payload.title.trim(), content: payload.content }], extra)
      if (created && created[0]) setEditing(created[0].id)
      return
    }
    await onUpdate(id, { title: payload.title.trim(), content: payload.content })
  }

  const editingNote = editingId && editingId !== NEW_NOTE_ID ? notes.find((n) => n.id === editingId) || null : null
  const readOnly = !!editingNote?.trashed_at

  const { status: editStatus, flush: flushEdit, hasUnsaved: editorHasUnsaved } = useAutosave(
    { title: editTitle, content: editBody },
    saveEditorContent,
    { enabled: !!editingId && !readOnly, resetKey: editSession, delay: 900 }
  )

  // After an opening: put back restored text (one render later, so autosave
  // sees it as a change), then focus where typing continues.
  useEffect(() => {
    const pending = pendingRestoreRef.current
    if (pending && pending.session === editSession) {
      setEditTitle(pending.title)
      setEditBody(pending.body)
      pendingRestoreRef.current = null
    }
    if (!editingIdRef.current) return
    requestAnimationFrame(() => {
      const el = editingIdRef.current === NEW_NOTE_ID ? titleRef.current : bodyRef.current
      if (!el || el.readOnly) return
      el.focus()
      el.selectionStart = el.selectionEnd = el.value.length
    })
  }, [editSession])

  // Draft backup (v18): keep unsaved text on the device, drop it once saved.
  useEffect(() => {
    if (!editingId || readOnly) return
    if (editStatus === 'saved' && !editorHasUnsaved()) {
      writeDraftBackup(null)
    } else if (editorHasUnsaved() && !(editingId === NEW_NOTE_ID && isUntouchedNew(editTitle, editBody))) {
      writeDraftBackup({ id: editingId, title: editTitle, content: editBody, at: Date.now() })
    }
    // editorHasUnsaved/isUntouchedNew read refs; they don't need to be dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTitle, editBody, editingId, editStatus])

  // Quick note on open (v18): Dashboard asks for the editor right away.
  useEffect(() => {
    if (!quickOpen) return undefined
    let cancelled = false
    ;(async () => {
      if (editingIdRef.current === NEW_NOTE_ID && editorHasUnsaved()) return // mid-way through a new note
      if (editingIdRef.current) await flushEdit()
      if (cancelled) return
      const backup = readDraftBackup()
      // An unsaved new note wins over an automatic reopen, but not over a
      // choice made on the open sheet (v20); New note restores it anyway.
      if (!quickOpen.explicit && backup && backup.id === NEW_NOTE_ID) { startNew('modal'); return }
      const pick = pickNoteToReopen(notes, quickOpen.mode)
      if (pick && pick.id === editingIdRef.current) return
      if (pick) startEdit(pick)
      else startNew('modal')
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickOpen?.nonce])

  /**
   * Close the open note: save, split "--)" topics into their own notes, then
   * close. A failed save warns once and keeps it open (the text is kept on
   * the device); a second Close closes anyway.
   * @returns {Promise<boolean>} true when it closed.
   */
  async function closeEditor() {
    const id = editingIdRef.current
    if (!id) return true
    await flushEdit()
    if (editorHasUnsaved() && !doneFailedOnceRef.current && !(id === NEW_NOTE_ID && isUntouchedNew(editTitle, editBody))) {
      doneFailedOnceRef.current = true
      setError('Couldn’t save just now. Your text is kept on this device and will save when you’re back online. Close again to close it.')
      return false
    }
    const savedId = editingIdRef.current
    if (savedId !== NEW_NOTE_ID && !readOnly && hasTopicSeparator(editBody) && !editorHasUnsaved()) {
      const parts = splitIntoNotes(editTitle, editBody)
      try {
        if (parts.length) await onUpdate(savedId, { title: parts[0].title, content: parts[0].content })
        if (parts.length > 1) {
          const note = notes.find((n) => n.id === savedId)
          await onAddBulk(parts.slice(1), note?.label_ids?.length ? { label_ids: note.label_ids } : {})
          showSnack(`Split into ${parts.length} notes`)
        }
      } catch (err) {
        reportError('split the note', err)
      }
    }
    setError('')
    setEditing(null)
    return true
  }

  // Editor tools: on a saved note they act on it; on an unsaved new note
  // they're remembered and applied when it's created.
  const editorColor = editingNote ? editingNote.color : newExtras.color
  const editorPinned = editingNote ? !!editingNote.pinned : newExtras.pinned
  const editorLabels = editingNote
    ? getLiveNoteLabels(withPendingLabels(editingNote), sortedLabels)
    : sortedLabels.filter((l) => newExtras.label_ids.includes(l.id))

  /** Pin from the open note. */
  function editorTogglePin() {
    if (editingNote) handleTogglePin(editingNote)
    else updateNewExtras({ ...newExtrasRef.current, pinned: !newExtrasRef.current.pinned })
  }
  /** Color from the open note. */
  function editorSetColor(key) {
    if (editingNote) handleSetColor(editingNote, key)
    else updateNewExtras({ ...newExtrasRef.current, color: key === 'default' ? null : key })
  }
  /** Label tick from the open note. */
  function editorToggleLabel(labelId) {
    if (editingNote) return handleToggleNoteLabel(editingNote, labelId)
    const ids = newExtrasRef.current.label_ids
    updateNewExtras({ ...newExtrasRef.current, label_ids: ids.includes(labelId) ? ids.filter((x) => x !== labelId) : [...ids, labelId] })
  }
  /** New label from the open note. */
  async function editorCreateLabel(name) {
    if (editingNote) return handleCreateAndApply(editingNote, name)
    try {
      const label = await onCreateLabel(name)
      const ids = newExtrasRef.current.label_ids
      if (!ids.includes(label.id)) updateNewExtras({ ...newExtrasRef.current, label_ids: [...ids, label.id] })
    } catch (err) {
      reportError('create the label', err)
    }
  }
  /** Archive/Delete/Restore from the open note close it first. */
  const afterClose = (fn) => async () => {
    const note = editingNote
    if (!note) return
    if (await closeEditor()) fn(note)
  }

  // ---- Card menus ----
  const menuNote = menu ? notes.find((n) => n.id === menu.noteId) : null
  const closeMenu = () => setMenu(null)

  /** Opens (or toggles shut) a card's color/label/more menu. */
  function openCardMenu(kind, note, anchor) {
    setMenu((m) => (m && m.noteId === note.id && m.kind === kind ? null : { kind, noteId: note.id, anchor }))
  }

  // ---- View changes ----

  /** Switches view (side menu or a label chip) and clears the search. */
  function selectView(next) {
    setView(next)
    setSearch('')
    setMenu(null)
  }

  /** Grid/list toggle, remembered on this device. */
  function toggleLayout() {
    const next = layout === 'grid' ? 'list' : 'grid'
    setLayout(next)
    writePref(LAYOUT_KEY, next)
  }

  /** ☰: drawer on phones, expanded/rail on wider screens (remembered). */
  function toggleSidebar() {
    if (sidebarMode === 'drawer') return setDrawerOpen((o) => !o)
    const next = sidebarMode === 'expanded' ? 'rail' : 'expanded'
    setSidebarPref(next)
    writePref(SIDEBAR_KEY, next)
  }

  /** Leaves the Notes screen (saving an open note first). */
  async function backToPlanner() {
    if (await closeEditor()) onClose()
  }

  const viewTitle = view === 'archive' ? 'Archive' : view === 'trash' ? 'Trash' : view === UNLABELED_FILTER ? 'Unlabeled' : activeLabel ? activeLabel.name : 'Notes'
  const canCompose = view === 'notes' || !!activeLabel || view === UNLABELED_FILTER
  const editorVariant = narrow ? 'full' : placement === 'inline' ? 'inline' : 'modal'
  const composerOpen = !!editingId && editorVariant === 'inline'

  /** Everything the editor needs (shared by its three looks). */
  function editorProps() {
    return {
      isNew: editingId === NEW_NOTE_ID,
      note: editingNote,
      title: editTitle,
      body: editBody,
      setTitle: setEditTitle,
      setBody: setEditBody,
      titleRef,
      bodyRef,
      onBodyKeyDown: (e) => {
        applyBulletAutoContinue(e, setEditBody, editSkipStateRef)
        applySpaceFlip(e, setEditBody, editSpaceStateRef)
      },
      status: editStatus,
      color: editorColor,
      pinned: editorPinned,
      labels: sortedLabels,
      labelsShown: editorLabels,
      onToggleLabel: editorToggleLabel,
      onCreateLabel: editorCreateLabel,
      onSetColor: editorSetColor,
      onTogglePin: editorTogglePin,
      onClose: closeEditor,
      onArchive: (archived) => afterClose((n) => handleArchive(n, archived))(),
      onTrash: afterClose(handleTrash),
      onRestore: afterClose(handleRestore),
      onDeleteForever: () => editingNote && askDeleteForever(editingNote, () => setEditing(null)),
      onConvert: () => editingNote && handleConvert(editingNote),
      onCopy: () => editingNote && handleCopy(editingNote),
      error,
    }
  }

  // ---- Rendering helpers ----

  /** One card. */
  const renderCard = (n) => {
    const f = fieldsById.get(n.id) || { title: '', body: '' }
    return (
      <NoteCard
        key={n.id}
        note={n}
        title={f.title}
        body={f.body}
        labelsShown={getLiveNoteLabels(withPendingLabels(n), sortedLabels)}
        view={view === 'archive' || view === 'trash' ? view : 'notes'}
        canHover={canHover}
        menuOpen={!!menu && menu.noteId === n.id}
        onOpen={startEdit}
        onTogglePin={handleTogglePin}
        onOpenMenu={openCardMenu}
        onArchive={handleArchive}
        onRestore={handleRestore}
        onDeleteForever={(note) => askDeleteForever(note)}
        onLabelClick={selectView}
      />
    )
  }

  /** A group of cards as masonry columns or one list. */
  const renderGroup = (list) => {
    if (!list.length) return null
    if (layout === 'list') {
      return <div className="flex flex-col mx-auto" style={{ gap, width: cardWidth }}>{list.map(renderCard)}</div>
    }
    const columns = distribute(list, cols, heightOf)
    return (
      <div className="flex justify-center items-start" style={{ gap }}>
        {columns.map((col, i) => (
          <div key={i} className="flex flex-col min-w-0" style={{ gap, width: cardWidth }}>
            {col.map(renderCard)}
          </div>
        ))}
      </div>
    )
  }

  // "Pinned" / "Others": lined up with the first column of cards.
  const gridOffset = layout === 'list' || narrow ? 0 : Math.max(0, (gridWidth - (cols * CARD_WIDTH + (cols - 1) * GAP)) / 2)
  const sectionLabel = (text) => (
    <div className={layout === 'list' ? 'mx-auto' : ''} style={layout === 'list' ? { width: cardWidth } : { paddingLeft: gridOffset + 4 }}>
      <h2 className="w-fit text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--k-muted)] mb-2">{text}</h2>
    </div>
  )

  const emptyState = () => {
    const [icon, text] = searchLower
      ? ['search', 'No matching results.']
      : view === 'archive'
      ? ['archive', 'Your archived notes appear here']
      : view === 'trash'
      ? ['trash', 'No notes in Trash']
      : activeLabel
      ? ['label', 'No notes with this label yet']
      : view === UNLABELED_FILTER
      ? ['labelOutline', 'Every note has a label']
      : ['bulb', 'Notes you add appear here']
    return (
      <div className="flex flex-col items-center text-center text-[var(--k-muted)] pt-[12vh]">
        <span className="opacity-30"><Icon name={icon} size={120} /></span>
        <p className="text-[22px] mt-4">{text}</p>
      </div>
    )
  }

  const searchBox = (
    <div
      className={
        'flex items-center min-w-0 transition-colors focus-within:bg-[var(--k-elevated)] focus-within:shadow-[var(--k-shadow)] ' +
        (narrow ? 'flex-1 h-12 rounded-full bg-[var(--k-search)]' : 'flex-1 max-w-[720px] h-12 rounded-lg bg-[var(--k-search)] px-1')
      }
    >
      {narrow ? (
        <button type="button" onClick={toggleSidebar} aria-label="Main menu" title="Main menu" className="k-icon-btn">
          <Icon name="menu" />
        </button>
      ) : (
        <span className="k-icon-btn pointer-events-none" aria-hidden="true"><Icon name="search" /></span>
      )}
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={narrow ? 'Search your notes' : 'Search'}
        aria-label="Search notes"
        className="flex-1 min-w-0 bg-transparent outline-none text-base px-1 [&::-webkit-search-cancel-button]:hidden"
      />
      {search && (
        <button type="button" onClick={() => setSearch('')} aria-label="Clear search" title="Clear search" className="k-icon-btn">
          <Icon name="close" />
        </button>
      )}
      {narrow && (
        <>
          <button type="button" onClick={toggleLayout} aria-label={layout === 'grid' ? 'List view' : 'Grid view'} title={layout === 'grid' ? 'List view' : 'Grid view'} className="k-icon-btn">
            <Icon name={layout === 'grid' ? 'list' : 'grid'} />
          </button>
          <button type="button" onClick={backToPlanner} aria-label="Back to planner" title="Back to planner" className="k-icon-btn">
            <Icon name="close" />
          </button>
        </>
      )}
    </div>
  )

  return (
    <div className="keep-notes fixed inset-0 z-50 flex flex-col">
      {/* ---- Top bar ---- */}
      {narrow ? (
        <header className="px-3 pb-2 flex-shrink-0" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
          {searchBox}
          {view !== 'notes' && <h1 className="text-lg font-medium px-2 pt-3 truncate">{viewTitle}</h1>}
          {view === 'notes' && onSort && unsortedCount > 0 && (
            <button type="button" onClick={onSort} className="mt-2 ml-1 h-9 px-4 rounded-full text-sm font-medium flex items-center gap-1.5 bg-[var(--k-selected)]" data-sort-button>
              <Icon name="sparkle" size={18} className="text-[var(--k-accent)]" /> Sort {unsortedCount} {unsortedCount === 1 ? 'note' : 'notes'}
            </button>
          )}
        </header>
      ) : (
        <header className="h-16 flex items-center gap-1 px-2 border-b border-[var(--k-border)] flex-shrink-0">
          <button type="button" onClick={toggleSidebar} aria-label="Main menu" title="Main menu" className="k-icon-btn w-12 h-12">
            <Icon name="menu" size={22} />
          </button>
          <div className="flex items-center gap-2 pl-1 pr-4 min-w-0 max-w-[260px]">
            {view === 'notes' && <ForgeMark size={36} />}
            <h1 className="text-[22px] truncate">{viewTitle}</h1>
          </div>
          {searchBox}
          <div className="flex items-center ml-auto pl-2">
            {onSort && (
              <button type="button" onClick={onSort} title="Sort notes with Gemini" className={'h-10 px-4 mr-1 rounded-full text-sm font-medium flex items-center gap-1.5 whitespace-nowrap ' + (unsortedCount ? 'bg-[var(--k-selected)]' : 'hover:bg-[var(--k-hover)] text-[var(--k-muted)]')} data-sort-button>
                <Icon name="sparkle" size={18} className="text-[var(--k-accent)]" /> Sort{unsortedCount ? ` ${unsortedCount}` : ''}
              </button>
            )}
            <button type="button" onClick={toggleLayout} aria-label={layout === 'grid' ? 'List view' : 'Grid view'} title={layout === 'grid' ? 'List view' : 'Grid view'} className="k-icon-btn w-12 h-12">
              <Icon name={layout === 'grid' ? 'list' : 'grid'} size={22} />
            </button>
            <button type="button" onClick={backToPlanner} aria-label="Back to planner" title="Back to planner" className="k-icon-btn w-12 h-12">
              <Icon name="close" size={22} />
            </button>
          </div>
        </header>
      )}

      <div className="flex flex-1 min-h-0">
        {sidebarMode !== 'drawer' && (
          <NotesSidebar view={view} onSelect={selectView} labels={sortedLabels} showUnlabeled={showUnlabeled} onEditLabels={() => setEditLabelsOpen(true)} mode={sidebarMode} />
        )}

        {/* ---- Notes ---- */}
        <main className={'flex-1 min-w-0 overflow-y-auto ' + (narrow ? 'px-2.5 pb-28' : 'px-4 md:px-6 pb-16')}>
          <div ref={gridRef} className="w-full">
            {canCompose && !narrow && (
              <div className="pt-8 pb-8">
                {composerOpen ? (
                  <NoteEditor variant="inline" {...editorProps()} />
                ) : (
                  <button
                    type="button"
                    onClick={() => startNew('inline')}
                    className="block w-full max-w-[600px] mx-auto text-left rounded-lg bg-[var(--k-bg)] border border-[var(--k-border)] shadow-[var(--k-shadow)] px-4 py-3 text-[15px] font-medium text-[var(--k-muted)] hover:text-[var(--k-text)]"
                  >
                    Take a note…
                  </button>
                )}
              </div>
            )}
            {(narrow || !canCompose) && <div className={narrow ? 'pt-1' : 'pt-8'} />}

            {labelsError && isMissingLabelSchemaError(labelsError) && (
              <p className="text-xs text-[var(--k-muted)] text-center mb-4">Labels need a one-time database update (migration 008) before they can be used.</p>
            )}

            {view === 'trash' && (
              <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 mb-6 text-sm italic text-[var(--k-muted)]">
                <span>Notes in Trash are deleted after {TRASH_DAYS} days.</span>
                {notes.some(isTrashed) && (
                  <button type="button" onClick={askEmptyTrash} className="not-italic font-medium text-[var(--k-accent)] px-3 py-1.5 rounded hover:bg-[var(--k-hover)]">
                    Empty Trash
                  </button>
                )}
              </div>
            )}

            {inLabelViews && convertedCount > 0 && (
              <div className="flex justify-center mb-4">
                <button type="button" onClick={() => setShowConverted((s) => !s)} className="text-xs text-[var(--k-muted)] px-3 py-1.5 rounded-full border border-[var(--k-border)] hover:bg-[var(--k-hover)]">
                  {showConverted ? 'Hide notes turned into tasks' : `Show ${convertedCount} note${convertedCount === 1 ? '' : 's'} turned into tasks`}
                </button>
              </div>
            )}

            {visible.length === 0 ? (
              emptyState()
            ) : (
              <>
                {pinned.length > 0 && (
                  <section className="mb-8">
                    {sectionLabel('Pinned')}
                    {renderGroup(pinned)}
                  </section>
                )}
                {others.length > 0 && (
                  <section>
                    {pinned.length > 0 && sectionLabel('Others')}
                    {renderGroup(others)}
                  </section>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* ---- Phone: new note button ---- */}
      {narrow && canCompose && !editingId && (
        <button
          type="button"
          onClick={() => startNew('modal')}
          aria-label="New note"
          title="New note"
          className="fixed right-4 z-[55] w-14 h-14 rounded-2xl bg-[var(--k-elevated)] shadow-[var(--k-shadow-lg)] flex items-center justify-center text-[var(--k-accent)]"
          style={{ bottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
        >
          <Icon name="plus" size={30} />
        </button>
      )}

      {sidebarMode === 'drawer' && (
        <NotesSidebar
          view={view}
          onSelect={selectView}
          labels={sortedLabels}
          showUnlabeled={showUnlabeled}
          onEditLabels={() => setEditLabelsOpen(true)}
          mode="drawer"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
        />
      )}

      {/* ---- Open note (computer card or phone full screen) ---- */}
      {editingId && !composerOpen && <NoteEditor variant={editorVariant} {...editorProps()} />}

      {/* ---- Card menus ---- */}
      {menu && menuNote && (
        <Popover
          anchor={menu.anchor}
          onClose={closeMenu}
          label={menu.kind === 'color' ? 'Background options' : menu.kind === 'label' ? 'Label note' : 'More'}
          role={menu.kind === 'more' ? 'menu' : 'dialog'}
        >
          {menu.kind === 'color' && <ColorPalette value={menuNote.color} onPick={(k) => handleSetColor(menuNote, k)} />}
          {menu.kind === 'label' && (
            <LabelMenu
              labels={sortedLabels}
              selectedIds={getLiveNoteLabels(withPendingLabels(menuNote), sortedLabels).map((l) => l.id)}
              onToggle={(id) => handleToggleNoteLabel(menuNote, id)}
              onCreate={(name) => handleCreateAndApply(menuNote, name)}
            />
          )}
          {menu.kind === 'more' && (
            <MenuList
              onDone={closeMenu}
              items={[
                { label: 'Delete note', onClick: () => handleTrash(menuNote) },
                { label: menuNote.converted ? 'Converted to a task' : 'Convert to task', onClick: () => handleConvert(menuNote), disabled: !!menuNote.converted },
                { label: 'Make a copy', onClick: () => handleCopy(menuNote) },
              ]}
            />
          )}
        </Popover>
      )}

      {editLabelsOpen && (
        <EditLabelsDialog
          labels={sortedLabels}
          counts={countNotesByFilter(notes.map(withPendingLabels), liveIdSet).byLabel}
          onCreate={onCreateLabel}
          onRename={onRenameLabel}
          onAskDelete={askDeleteLabel}
          onError={reportError}
          onClose={() => setEditLabelsOpen(false)}
        />
      )}
      {confirm && <ConfirmDialog message={confirm.message} confirmLabel={confirm.confirmLabel} onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />}
      <Snackbar snack={snack} onDismiss={() => setSnack(null)} />
    </div>
  )
}
