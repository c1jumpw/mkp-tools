/**
 * =============================================================================
 * FILE: src/components/TaskModal.jsx
 * VERSION: v9 (previously v1-v8 — see REVISION HISTORY below)
 * =============================================================================
 * PURPOSE
 *   Full create/edit form for a single task: title, notes, voice note, type,
 *   category, pinned flag, and (if scheduled) date/start time/duration/end
 *   time/recurrence. This is the ONE place all task fields can be changed —
 *   both the Timeline and the UnscheduledTray open this same modal.
 *
 * KEY RESPONSIBILITIES
 *   - Hold local form state, seeded from `task` when editing or from
 *     `defaultDate` when creating new.
 *   - Keep duration (hours+minutes) and end time in sync with EACH OTHER
 *     bidirectionally — changing duration recalculates end time and
 *     vice versa; start time changes preserve duration and shift end time.
 *   - Record, upload, play back, and delete a voice note attached to the
 *     task (see VOICE NOTES section below).
 *   - On save, translate the form's UI-friendly fields (hours+minutes,
 *     end time) back into the single `duration_minutes` value the database
 *     actually stores.
 *
 * PROPS
 *   task         {object|null} Existing task to edit, or null/undefined to
 *                               create a new one.
 *   defaultDate  {string}      'YYYY-MM-DD' to preselect when creating new.
 *   defaultStart {string|null} 'HH:MM' start for a new task (v9: clicking an
 *                               empty slot on the calendar); null = 09:00.
 *   onSave       {function}    (fields) -> Promise; called with the full
 *                               field set to insert/update.
 *   onDelete     {function}    (id) -> Promise; only used when editing.
 *   onClose      {function}    () -> void; dismiss without side effects
 *                               beyond whatever onSave/onDelete already did.
 *
 * VOICE NOTES (v3)
 *   One optional voice note per task, alongside the existing text `notes`
 *   field — recording/transcription UI lives in VoiceNoteRecorder.jsx;
 *   this file owns persistence (Supabase Storage upload/delete via
 *   lib/voiceNotes.js, and saving the resulting pointer/transcript/duration
 *   onto the task row).
 *
 *   REQUIRES AN EXISTING TASK: the audio file's storage path is built from
 *   the task's id (see lib/voiceNotes.js: "<user_id>/<task_id>-<ts>.ext"),
 *   so a brand-new, not-yet-saved task has no id to attach it to. The
 *   recorder is hidden for `isNew` tasks with a hint to save the task
 *   first, then reopen it to add a voice note. This mirrors the existing
 *   "Send to tray" action's isNew restriction for the same underlying
 *   reason (needs a real task id).
 *
 *   IMMEDIATE SAVE ON RECORD/DELETE, NOT ON THE MAIN "SAVE CHANGES" BUTTON:
 *   Unlike every other field in this form (title, notes, schedule, etc.,
 *   which stay as local state until "Save changes" is clicked), a
 *   successful recording or deletion is persisted to the task row
 *   IMMEDIATELY. Rationale: the audio upload/delete is itself already a
 *   real, committed side effect in Supabase Storage — if the modal were
 *   closed without hitting the main Save button afterward, the uploaded
 *   file would become an orphan (or a deletion would appear to have "not
 *   happened" when it actually did). Editing the TRANSCRIPT TEXT of an
 *   existing voice note, by contrast, is just local state like any other
 *   text field and follows the normal Save-button flow — only the
 *   record/delete actions (which touch external storage) auto-persist.
 *
 * EDGE CASES
 *   - Duration/end-time: see handleStartTimeChange/handleDurationPartsChange/
 *     handleEndTimeChange — end-before-start is treated as spanning past
 *     midnight; duration is floored at 5 minutes.
 *   - Voice note: replacing an existing recording uploads the NEW file
 *     first, and only deletes the old one after the new upload succeeds —
 *     so a failed re-record never loses the previous recording.
 *
 * REVISION HISTORY (v4, this version)
 *   Per user feedback: a saved voice note's transcript is now collapsed by
 *   default (behind a "Show transcript" toggle) instead of always taking up
 *   visible space every time the task is reopened — the far more common
 *   need (get the text out to paste elsewhere) is covered by a always-
 *   visible "Copy transcript" button that doesn't require expanding
 *   anything. Also added an always-available "Download audio" action for a
 *   saved voice note (previously the audio could only be played in-app, not
 *   saved out as a file) — this was already true for a just-recorded,
 *   not-yet-saved clip via VoiceNoteRecorder v2, and is now true for
 *   already-saved voice notes too.
 *
 * REVISION HISTORY (v5, this version)
 *   handleDownloadVoiceNote now fetches the raw stored Blob and converts it
 *   to WAV before saving (see lib/wavEncoder.js) — fixes downloaded audio
 *   being opened as a VIDEO file by the OS (a WebM-container quirk), same
 *   fix applied to VoiceNoteRecorder's in-review download in that file's v3.
 *
 * REVISION HISTORY (v6, this version)
 *   Added an Images section (ImageAttachments.jsx, shared with NotesPanel)
 *   for labeled photo attachments, same isNew restriction as voice notes
 *   (image storage paths are built from the task's id).
 *
 * REVISION HISTORY (v7, this version)
 *   - Renamed the Images section to Attachments, now backed by
 *     FileAttachments.jsx (any file type, not just images — see that
 *     file's header for the full rename/broadening story).
 *   - Added autosave (hooks/useAutosave.js) for existing tasks: edits to
 *     title/notes/schedule/etc. now persist automatically a short pause
 *     after typing stops, Google-Docs-style, instead of requiring an
 *     explicit Save click. A small "Saving…"/"Saved" indicator next to the
 *     title reflects this. Every "leave the modal" action now flushes any
 *     pending autosave first (handleRequestClose) so a very recent edit
 *     isn't lost to the debounce window on a quick close. New tasks are
 *     unaffected — autosave only applies once a task actually exists (see
 *     useAutosave's file header for why), so "Add task" remains the way to
 *     create one.
 *   - Modal is now full-screen on mobile (rounded-none, fills the
 *     viewport) and reverts to the original centered card on sm+ screens —
 *     per feedback that the previous fixed max-height felt cramped for
 *     vertical scrolling on small phones. See NotesPanel.jsx/
 *     RoutinesPanel.jsx/AccountModal.jsx/ExportModal.jsx for the same
 *     responsive treatment applied consistently across every modal.
 *
 * REVISION HISTORY (v8, this version)
 *   Fixed the modal's title/close-button row rendering clipped under the
 *   phone's status bar/notch on some devices — a real bug spotted from a
 *   user screenshot of NotesPanel's identical layout. Root cause: v7's
 *   full-screen container used uniform `p-5` padding, which isn't enough
 *   top clearance on notch/dynamic-island devices. Now uses
 *   `pt-[max(1.25rem,env(safe-area-inset-top))]` — 1.25rem is p-5's
 *   original top value, so this is a no-op visually on devices without a
 *   notch, and only grows the top padding where the OS actually reserves
 *   space there. Same fix applied identically to NotesPanel.jsx,
 *   RoutinesPanel.jsx, AccountModal.jsx, and ExportModal.jsx.
 *
 * REVISION HISTORY (v9, 2026-12-09)
 *   Calendar-style redesign, same calm look as Notes and the planner:
 *   close (×) and Save/Add task in a top bar, a large "Add title", chips for
 *   type and Personal/Work, and icon rows (time, repeat, pin, notes, voice,
 *   files) with switches instead of checkboxes. `defaultStart` opens a new
 *   task at the clicked time. Delete now asks first. "Send to tray" is
 *   "Move to Unscheduled". Escape closes (saving first).
 * =============================================================================
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { timeToMinutes, minutesToTime } from '../lib/recurrence'
import { useAuth } from '../context/AuthContext'
import { useAutosave } from '../hooks/useAutosave'
import { uploadVoiceNote, deleteVoiceNoteFile, fetchVoiceNoteObjectUrl, fetchVoiceNoteBlob } from '../lib/voiceNotes'
import { convertToWav } from '../lib/wavEncoder'
import VoiceNoteRecorder from './VoiceNoteRecorder'
import FileAttachments from './FileAttachments'
import Icon from './notes/icons'
import { ConfirmDialog } from './notes/Dialogs'

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MIN_DURATION_MINUTES = 5

function formatDuration(totalSeconds) {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * On/off switch (role="switch").
 * @param {{checked: boolean, onChange: (v: boolean) => void, label: string}} props
 */
function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={'relative w-9 h-5 rounded-full flex-shrink-0 transition-colors ' + (checked ? 'bg-[var(--color-ember)]' : 'bg-[var(--k-border)]')}
    >
      <span className={'absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ' + (checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  )
}

/** One icon row of the editor. */
function Row({ icon, children, top = false }) {
  return (
    <div className="flex gap-4 py-3">
      <span className={'text-[var(--k-muted)] w-6 flex-shrink-0 flex justify-center ' + (top ? 'pt-0.5' : 'items-center')}><Icon name={icon} /></span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

/** Small toggle pill. */
function Pill({ on, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={'h-8 px-3 rounded-full text-sm inline-flex items-center gap-1.5 border transition-colors ' + (on ? 'bg-[var(--k-selected)] border-transparent font-medium' : 'border-[var(--k-border)] text-[var(--k-muted)] hover:bg-[var(--k-hover)]')}
    >
      {children}
    </button>
  )
}

const FIELD = 'h-9 px-2.5 rounded-md bg-transparent border border-[var(--k-border)] text-sm outline-none focus:border-[var(--k-accent)]'

export default function TaskModal({ task, defaultDate, defaultStart = null, onSave, onDelete, onClose }) {
  const { user } = useAuth()
  const isNew = !task
  const [title, setTitle] = useState(task?.title || '')
  const [notes, setNotes] = useState(task?.notes || '')
  const [type, setType] = useState(task?.type || 'todo')
  const [category, setCategory] = useState(task?.category || 'personal')
  const [pinned, setPinned] = useState(task?.pinned || false)
  const [scheduled, setScheduled] = useState(isNew ? !!defaultDate : !!task?.date)
  const [date, setDate] = useState(task?.date || defaultDate || '')
  const [startTime, setStartTime] = useState(task?.start_time?.slice(0, 5) || defaultStart || '09:00')

  const initialDuration = task?.duration_minutes || 30
  const [duration, setDuration] = useState(initialDuration)
  const [durHours, setDurHours] = useState(Math.floor(initialDuration / 60))
  const [durMinutes, setDurMinutes] = useState(initialDuration % 60)
  const [endTime, setEndTime] = useState(
    minutesToTime((timeToMinutes(task?.start_time?.slice(0, 5) || defaultStart || '09:00') + initialDuration) % (24 * 60))
  )

  const [recurrence, setRecurrence] = useState(task?.recurrence || 'none')
  const [recurDays, setRecurDays] = useState(task?.recurrence_days || [])
  const [busy, setBusy] = useState(false)

  // --- Voice note state ---
  // Path/transcript/duration mirror the task row's voice_note_* columns.
  // transcript is editable local state (saved via the normal Save button);
  // path/duration only change via the immediate-save record/delete actions
  // described in the file header comment above.
  const [voiceNotePath, setVoiceNotePath] = useState(task?.voice_note_path || null)
  const [voiceNoteTranscript, setVoiceNoteTranscript] = useState(task?.voice_note_transcript || '')
  const [voiceNoteDuration, setVoiceNoteDuration] = useState(task?.voice_note_duration_seconds || 0)
  const [voiceNoteBusy, setVoiceNoteBusy] = useState(false)
  const [voiceNoteError, setVoiceNoteError] = useState('')
  const [playbackUrl, setPlaybackUrl] = useState(null)
  const [playbackLoading, setPlaybackLoading] = useState(false)
  const [transcriptExpanded, setTranscriptExpanded] = useState(false) // collapsed by default to keep the task view lean
  const [copyStatus, setCopyStatus] = useState('') // '' | 'copied' — transient button feedback

  // Release the playback object URL (if any was fetched) when the modal
  // unmounts, so it doesn't leak — see voiceNotes.js's CALLER RESPONSIBILITY note.
  useEffect(() => {
    return () => {
      if (playbackUrl) URL.revokeObjectURL(playbackUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function toggleDay(i) {
    setRecurDays((prev) => (prev.includes(i) ? prev.filter((d) => d !== i) : [...prev, i].sort()))
  }

  function handleStartTimeChange(newStart) {
    setStartTime(newStart)
    setEndTime(minutesToTime((timeToMinutes(newStart) + duration) % (24 * 60)))
  }

  function handleDurationPartsChange(hours, minutesPart) {
    const total = Math.max(MIN_DURATION_MINUTES, hours * 60 + minutesPart)
    setDurHours(hours)
    setDurMinutes(minutesPart)
    setDuration(total)
    setEndTime(minutesToTime((timeToMinutes(startTime) + total) % (24 * 60)))
  }

  function handleEndTimeChange(newEnd) {
    setEndTime(newEnd)
    let diff = timeToMinutes(newEnd) - timeToMinutes(startTime)
    if (diff <= 0) diff += 24 * 60
    diff = Math.max(MIN_DURATION_MINUTES, diff)
    setDuration(diff)
    setDurHours(Math.floor(diff / 60))
    setDurMinutes(diff % 60)
  }

  /**
   * Assembles the full field payload sent to onSave. Shared by the main
   * Save button, "Send to tray", and (with a `overrides` merge) the voice
   * note record/delete immediate-save paths, so all three stay in sync
   * with the same field set instead of duplicating this object shape.
   */
  function buildFieldsPayload(overrides = {}) {
    return {
      title: title.trim(),
      notes: notes.trim() || null,
      type,
      category,
      pinned,
      date: scheduled ? date : null,
      start_time: scheduled ? startTime : null,
      duration_minutes: scheduled ? Number(duration) : 30,
      recurrence: scheduled ? recurrence : 'none',
      recurrence_days: recurrence === 'weekly' ? recurDays : [],
      voice_note_path: voiceNotePath,
      voice_note_transcript: voiceNoteTranscript.trim() || null,
      voice_note_duration_seconds: voiceNoteDuration || null,
      ...overrides,
    }
  }

  async function handleSendToTray() {
    setBusy(true)
    try {
      await onSave(buildFieldsPayload({ date: null, start_time: null, duration_minutes: 30, recurrence: 'none', recurrence_days: [] }))
      onClose()
    } finally {
      setBusy(false)
    }
  }

  // --- Autosave (existing tasks only — see hooks/useAutosave.js's "NOT
  // USED FOR CREATING NEW ENTRIES" note for why new tasks are excluded).
  // buildFieldsPayload() is called fresh on every render, giving the hook
  // a new object each time — it compares by JSON content, not reference,
  // so this is the correct way to feed it a "current value" rather than a
  // stale snapshot from when the component first mounted.
  const { status: autosaveStatus, flush: flushAutosave } = useAutosave(
    buildFieldsPayload(),
    onSave,
    { enabled: !isNew }
  )

  // Used by every "leave the modal" action (Cancel, the X button, backdrop
  // click) instead of calling onClose directly — flushes any pending
  // debounced autosave first, so an edit made just before closing isn't
  // lost to the debounce window. A no-op when autosave is disabled (isNew)
  // or there's nothing pending (flush() checks internally).
  async function handleRequestClose() {
    await flushAutosave()
    onClose()
  }

  async function handleSave() {
    if (!title.trim()) return
    setBusy(true)
    try {
      await onSave(buildFieldsPayload())
      onClose()
    } finally {
      setBusy(false)
    }
  }

  /**
   * Handles a completed recording from VoiceNoteRecorder: uploads the new
   * audio, deletes the previous one (only after the new upload succeeds —
   * see file header EDGE CASES note), then immediately persists the new
   * pointer/transcript/duration to the task row via onSave (without closing
   * the modal, so the user can keep editing other fields).
   */
  async function handleVoiceRecorded(blob, transcript, durationSeconds) {
    setVoiceNoteError('')
    setVoiceNoteBusy(true)
    const previousPath = voiceNotePath
    try {
      const newPath = await uploadVoiceNote(user.id, task.id, blob)
      if (previousPath) {
        // Best-effort cleanup of the old file — if this fails, the new
        // recording is already safely saved and usable regardless.
        try { await deleteVoiceNoteFile(previousPath) } catch { /* non-fatal */ }
      }
      if (playbackUrl) { URL.revokeObjectURL(playbackUrl); setPlaybackUrl(null) }
      setVoiceNotePath(newPath)
      setVoiceNoteTranscript(transcript)
      setVoiceNoteDuration(durationSeconds)
      await onSave(buildFieldsPayload({
        voice_note_path: newPath,
        voice_note_transcript: transcript.trim() || null,
        voice_note_duration_seconds: durationSeconds,
      }))
    } catch (err) {
      setVoiceNoteError('Could not save the voice note: ' + (err.message || 'unknown error'))
    } finally {
      setVoiceNoteBusy(false)
    }
  }

  async function handleDeleteVoiceNote() {
    if (!voiceNotePath) return
    if (!window.confirm('Delete this voice note? The recording cannot be recovered.')) return
    setVoiceNoteError('')
    setVoiceNoteBusy(true)
    try {
      await deleteVoiceNoteFile(voiceNotePath)
      if (playbackUrl) { URL.revokeObjectURL(playbackUrl); setPlaybackUrl(null) }
      setVoiceNotePath(null)
      setVoiceNoteTranscript('')
      setVoiceNoteDuration(0)
      await onSave(buildFieldsPayload({ voice_note_path: null, voice_note_transcript: null, voice_note_duration_seconds: null }))
    } catch (err) {
      setVoiceNoteError('Could not delete the voice note: ' + (err.message || 'unknown error'))
    } finally {
      setVoiceNoteBusy(false)
    }
  }

  // Lazily fetches the audio for playback on first Play tap (see
  // voiceNotes.js's WHY DOWNLOAD-AND-BLOB note for why this isn't eager).
  async function handlePlayVoiceNote() {
    if (playbackUrl || !voiceNotePath) return
    setPlaybackLoading(true)
    setVoiceNoteError('')
    try {
      const url = await fetchVoiceNoteObjectUrl(voiceNotePath)
      setPlaybackUrl(url)
    } catch (err) {
      setVoiceNoteError('Could not load the recording: ' + (err.message || 'unknown error'))
    } finally {
      setPlaybackLoading(false)
    }
  }

  // Fetches the raw stored blob (regardless of whether playback has already
  // loaded it as an object URL — WAV conversion needs the actual Blob, not
  // just a URL to it) and converts it to WAV before saving, for the same
  // OS/player-compatibility reason as VoiceNoteRecorder's download action
  // (see lib/wavEncoder.js header comment).
  async function handleDownloadVoiceNote() {
    setVoiceNoteError('')
    setPlaybackLoading(true)
    try {
      const originalBlob = await fetchVoiceNoteBlob(voiceNotePath)
      let url, filename
      try {
        const wavBlob = await convertToWav(originalBlob)
        url = URL.createObjectURL(wavBlob)
        filename = `dayforge-voice-note-${task.id}.wav`
      } catch {
        // Conversion failed — fall back to the original format rather than
        // blocking the download entirely.
        url = URL.createObjectURL(originalBlob)
        filename = `dayforge-voice-note-${task.id}.${voiceNotePath.split('.').pop()}`
        setVoiceNoteError('Could not convert to WAV — downloaded in the original recording format instead.')
      }
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      setVoiceNoteError('Could not load the recording: ' + (err.message || 'unknown error'))
    } finally {
      setPlaybackLoading(false)
    }
  }

  // Copies the saved transcript to the clipboard — same "get it out of the
  // app without needing to keep it visible" affordance as the recorder's
  // in-review copy button (see VoiceNoteRecorder.jsx).
  async function copyExistingTranscript() {
    try {
      await navigator.clipboard.writeText(voiceNoteTranscript)
      setCopyStatus('copied')
      setTimeout(() => setCopyStatus(''), 2000)
    } catch {
      setVoiceNoteError('Could not copy to clipboard — your browser may require a manual copy.')
    }
  }

  // Notes box grows with its text.
  const notesRef = useRef(null)
  useLayoutEffect(() => {
    const el = notesRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight + 2, 320) + 'px'
  }, [notes])
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Escape closes (saving first), wherever the focus is; the delete
  // confirmation handles its own Escape.
  const closeRef = useRef(null)
  closeRef.current = confirmDelete ? null : handleRequestClose
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape' && closeRef.current && !e.defaultPrevented) { e.preventDefault(); closeRef.current() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  /** Deletes the task (and its voice note file) after the confirm. */
  async function handleDelete() {
    setConfirmDelete(false)
    if (voiceNotePath) { try { await deleteVoiceNoteFile(voiceNotePath) } catch { /* best-effort */ } }
    await onDelete(task.id)
    onClose()
  }

  const catColor = category === 'work' ? 'var(--cat-work)' : 'var(--cat-personal)'

  return (
    <div className="fixed inset-0 z-50 bg-[var(--k-scrim)] flex items-stretch sm:items-start justify-center sm:pt-[7vh] sm:px-4 sm:pb-6 overflow-y-auto" onClick={handleRequestClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isNew ? 'New task' : 'Edit task'}
        onClick={(e) => e.stopPropagation()}
        className="k-pop bg-[var(--k-elevated)] text-[var(--k-text)] w-full sm:max-w-lg sm:rounded-xl shadow-[var(--k-shadow-lg)] flex flex-col sm:max-h-[86vh]"
        style={{ borderTop: `4px solid ${catColor}` }}
      >
        <div className="flex items-center gap-1 px-2 h-14 flex-shrink-0" style={{ paddingTop: 'env(safe-area-inset-top)', boxSizing: 'content-box' }}>
          <button type="button" onClick={handleRequestClose} aria-label="Close" title="Close" className="k-icon-btn"><Icon name="close" /></button>
          <span className="flex-1 text-xs text-[var(--k-muted)] pl-1" aria-live="polite">
            {!isNew && autosaveStatus === 'saving' && 'Saving…'}
            {!isNew && autosaveStatus === 'saved' && 'Saved'}
            {!isNew && autosaveStatus === 'error' && <span className="text-[var(--k-accent)]">Save failed</span>}
          </span>
          {!isNew && (
            <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Delete task" title="Delete task" className="k-icon-btn"><Icon name="trash" /></button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={busy || !title.trim()}
            className="h-9 px-5 ml-1 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white disabled:opacity-40"
          >
            {isNew ? 'Add task' : 'Save'}
          </button>
        </div>

        <div className="overflow-y-auto px-4 sm:px-6 pb-6">
          <input
            type="text"
            autoFocus={isNew}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && isNew) handleSave() }}
            placeholder="Add title"
            aria-label="Title"
            className="w-full bg-transparent text-[22px] leading-8 py-2 border-b-2 border-[var(--k-border)] focus:border-[var(--color-ember)] outline-none"
          />

          <div className="flex flex-wrap gap-1.5 mt-4" role="group" aria-label="Type">
            {[['todo', 'To-do'], ['reminder', 'Reminder'], ['event', 'Event']].map(([k, l]) => (
              <Pill key={k} on={type === k} onClick={() => setType(k)}>{l}</Pill>
            ))}
            <span className="w-px h-6 bg-[var(--k-border)] mx-1 self-center" aria-hidden="true" />
            {[['personal', 'Personal'], ['work', 'Work']].map(([k, l]) => (
              <Pill key={k} on={category === k} onClick={() => setCategory(k)}>
                <span className="w-2 h-2 rounded-full" style={{ background: k === 'work' ? 'var(--cat-work)' : 'var(--cat-personal)' }} /> {l}
              </Pill>
            ))}
          </div>

          <div className="mt-2 divide-y divide-[var(--k-border)]">
            <Row icon="clock" top>
              <div className="flex items-center gap-3">
                <span className="flex-1 text-sm">Date and time</span>
                <Switch checked={scheduled} onChange={setScheduled} label="Give this a date and time block" />
              </div>
              {scheduled && (
                <div className="mt-3 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" className={FIELD} />
                    <input type="time" value={startTime} onChange={(e) => handleStartTimeChange(e.target.value)} aria-label="Start time" className={FIELD} />
                    <span className="text-sm text-[var(--k-muted)]">to</span>
                    <input type="time" value={endTime} onChange={(e) => handleEndTimeChange(e.target.value)} aria-label="End time" className={FIELD} />
                  </div>
                  <div className="flex items-center gap-1.5 text-sm text-[var(--k-muted)]">
                    <span className="mr-1">Length</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={durHours}
                      onChange={(e) => handleDurationPartsChange(Math.max(0, Number(e.target.value) || 0), durMinutes)}
                      className={FIELD + ' w-16'}
                      aria-label="Duration hours"
                    />
                    <span>h</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      step={5}
                      value={durMinutes}
                      onChange={(e) => handleDurationPartsChange(durHours, Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                      className={FIELD + ' w-16'}
                      aria-label="Duration minutes"
                    />
                    <span>m</span>
                  </div>
                </div>
              )}
            </Row>

            {scheduled && (
              <Row icon="repeat" top>
                <select value={recurrence} onChange={(e) => setRecurrence(e.target.value)} aria-label="Repeats" className={FIELD + ' bg-[var(--k-elevated)]'}>
                  <option value="none">Doesn't repeat</option>
                  <option value="daily">Every day</option>
                  <option value="weekly">Weekly on…</option>
                </select>
                {recurrence === 'weekly' && (
                  <div className="flex gap-1 mt-2.5" role="group" aria-label="Days of the week">
                    {DAY_LABELS.map((d, i) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleDay(i)}
                        aria-pressed={recurDays.includes(i)}
                        aria-label={d}
                        className={
                          'w-9 h-9 text-xs rounded-full border ' +
                          (recurDays.includes(i) ? 'bg-[var(--color-ember)] border-transparent text-white font-semibold' : 'border-[var(--k-border)] text-[var(--k-muted)]')
                        }
                      >
                        {d[0]}
                      </button>
                    ))}
                  </div>
                )}
              </Row>
            )}

            <Row icon="pin">
              <div className="flex items-center gap-3">
                <span className="flex-1 text-sm">Pin as a reminder<span className="block text-xs text-[var(--k-muted)]">Always in view, no time slot</span></span>
                <Switch checked={pinned} onChange={setPinned} label="Pin as a general reminder" />
              </div>
            </Row>

            <Row icon="text" top>
              <textarea
                ref={notesRef}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Add notes"
                aria-label="Notes"
                className="w-full bg-transparent text-sm leading-6 resize-none outline-none"
              />
            </Row>

            {/* Voice note — see file header VOICE NOTES section for the isNew
                restriction and the immediate-save-on-record/delete rationale. */}
            <Row icon="mic" top>
              {isNew ? (
                <p className="text-sm text-[var(--k-muted)]">Voice note: add the task first, then open it again to record one.</p>
              ) : (
                <div>
                  {voiceNoteError && <p className="text-xs text-[var(--k-accent)] mb-2">{voiceNoteError}</p>}
                  {voiceNotePath ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">Voice note · {formatDuration(voiceNoteDuration)}</span>
                        <button type="button" onClick={handleDeleteVoiceNote} disabled={voiceNoteBusy} className="ml-auto text-xs text-[var(--k-muted)] hover:text-[var(--k-text)] disabled:opacity-40">
                          Delete
                        </button>
                      </div>
                      {playbackUrl ? (
                        <audio controls src={playbackUrl} className="w-full h-8" />
                      ) : (
                        <button type="button" onClick={handlePlayVoiceNote} disabled={playbackLoading} className="h-8 px-3 rounded-full border border-[var(--k-border)] text-sm hover:bg-[var(--k-hover)] disabled:opacity-40">
                          {playbackLoading ? 'Loading…' : '▶ Play'}
                        </button>
                      )}
                      <div className="flex items-center gap-3 flex-wrap">
                        <button type="button" onClick={handleDownloadVoiceNote} disabled={playbackLoading} className="text-xs text-[var(--cat-work)] disabled:opacity-40">
                          {playbackLoading ? 'Converting…' : 'Download audio (.wav)'}
                        </button>
                        {voiceNoteTranscript && (
                          <button type="button" onClick={copyExistingTranscript} className="text-xs text-[var(--cat-work)]">
                            {copyStatus === 'copied' ? 'Copied!' : 'Copy transcript'}
                          </button>
                        )}
                        <button type="button" onClick={() => setTranscriptExpanded((v) => !v)} className="text-xs text-[var(--k-muted)] hover:text-[var(--k-text)]">
                          {transcriptExpanded ? 'Hide transcript ▴' : 'Show transcript ▾'}
                        </button>
                      </div>
                      {transcriptExpanded && (
                        <div>
                          <textarea
                            value={voiceNoteTranscript}
                            onChange={(e) => setVoiceNoteTranscript(e.target.value)}
                            rows={2}
                            placeholder="Transcript"
                            className="w-full bg-transparent border border-[var(--k-border)] rounded-md px-2 py-1.5 text-sm resize-none outline-none"
                          />
                          <p className="text-[10px] text-[var(--k-muted)] mt-1">Edits here save like the rest of the task.</p>
                        </div>
                      )}
                      <VoiceNoteRecorder onRecorded={handleVoiceRecorded} disabled={voiceNoteBusy} />
                    </div>
                  ) : (
                    <VoiceNoteRecorder onRecorded={handleVoiceRecorded} disabled={voiceNoteBusy} />
                  )}
                </div>
              )}
            </Row>

            {/* Attachments — FileAttachments.jsx (shared with Notes); needs a saved task. */}
            <Row icon="attach" top>
              {isNew ? (
                <p className="text-sm text-[var(--k-muted)]">Files: add the task first, then open it again to attach them.</p>
              ) : (
                <FileAttachments kind="task" entryId={task.id} />
              )}
            </Row>
          </div>

          {!isNew && task?.date && (
            <button type="button" onClick={handleSendToTray} disabled={busy} className="mt-2 h-9 px-4 rounded-full border border-[var(--k-border)] text-sm hover:bg-[var(--k-hover)] disabled:opacity-40 inline-flex items-center gap-2">
              <Icon name="inbox" size={16} /> Move to Unscheduled
            </button>
          )}
        </div>
      </div>
      {confirmDelete && (
        <ConfirmDialog message={`Delete "${title.trim() || task.title}"? This can't be undone.`} confirmLabel="Delete" onCancel={() => setConfirmDelete(false)} onConfirm={handleDelete} />
      )}
    </div>
  )
}
