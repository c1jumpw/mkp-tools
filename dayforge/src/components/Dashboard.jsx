/**
 * =============================================================================
 * FILE: src/components/Dashboard.jsx
 * VERSION: v18 (previously v1-v17 — see REVISION HISTORY below)
 * =============================================================================
 * PURPOSE
 *   The main signed-in screen. Since v16 it's a calendar-style planner in
 *   the same calm look as the Notes screen:
 *     - TopBar (planner/TopBar.jsx): Today ‹ ›, the day or week shown,
 *       Day/Week, the Unscheduled panel toggle, light/dark, ⋮ menu.
 *     - SideNav (planner/Navigation.jsx): New task, a mini month, and
 *       Planner · Notes · Routines · Export · Calendars. A rail or a drawer
 *       on smaller screens.
 *     - TimeGrid (planner/TimeGrid.jsx): Day or Week, 24 hours, an all-day
 *       row, a now-line; click a slot to add a task there; drag to move.
 *     - SidePanel (planner/SidePanel.jsx): one "Add a task…" box, Pinned,
 *       Unscheduled (the old Quick add / Pinned / Tray boxes).
 *     - Phones: a week strip, pinned chips, the day, a + button and a
 *       bottom bar (Day · Unscheduled · Notes).
 *   Plus every window that opens from here (task, routines, account,
 *   export, notes, calendars, admin, tour, What's new).
 *
 * KEY RESPONSIBILITIES
 *   - Own the selected date, Day/Week view, layout choices (remembered per
 *     device) and which window is open.
 *   - Work out what each shown day contains (lib/calendarDates.js
 *     tasksOnDay, which expands repeats) and the connected-calendar events
 *     (hooks/useCalendarEvents.js).
 *   - dnd-kit: drop on an hour ("slot:<iso>:<hour>"), on a day's all-day
 *     row ("day:<iso>") or on Unscheduled ("tray"), with Undo.
 *
 * LAYOUT BY WIDTH
 *   < 768px  phone: drawer menu, week strip, bottom bar, Day view only.
 *   768-1023 rail menu; Unscheduled opens over the calendar.
 *   >= 1024  Unscheduled docked on the right (can be hidden).
 *   >= 1280  menu expanded by default.
 *
 * DATA FLOW
 *   useDayForgeData() (Supabase) --> Dashboard --> planner components and
 *   windows, which call back into data.* functions. Dashboard never talks
 *   to Supabase directly.
 *
 * UNDO TOAST (new in v4)
 *   Every drag-and-drop reschedule/unschedule snapshots the task's PREVIOUS
 *   date/start_time/recurrence before applying the change, then shows a
 *   small bottom toast with an "Undo" button for a few seconds. This is a
 *   lighter-weight alternative to a blocking "Are you sure?" dialog on every
 *   single drop (which would make routine drag-and-drop tedious) while still
 *   giving a real safety net against accidental drags — the underlying
 *   scenario reported was drags being misfired during mobile scrolling,
 *   which the TaskBlock.jsx v4 drag-handle fix addresses at the source; this
 *   toast is the backstop for anything that still slips through.
 *   TODO: if a blocking confirm-before-drop is preferred over this toast
 *   after living with it a while, swap the immediate data.updateTask() call
 *   in handleDragEnd for a pending-confirmation state instead — flagging
 *   this as a deliberate UX trade-off, not an oversight.
 *
 * REVISION HISTORY
 *   v1 (initial build) — core layout, DndContext with default sensor config,
 *       Routines/Sign out buttons in header.
 *   v2 — (see supabaseClient.js v2) no changes to this file.
 *   v3 — 8px pointer activation distance (tap-vs-drag fix), onDelete
 *       passthrough, theme toggle, account menu.
 *   v4 (this version), per user's mobile testing feedback batch:
 *     - Added the Undo toast described above for drag-triggered changes.
 *     - Added handleClearPinned / handleClearTray (bulk delete, with a
 *       window.confirm guard each lives in the child component that
 *       triggers it — PinnedReminders.jsx / UnscheduledTray.jsx).
 *     - TouchSensor's `delay`/`tolerance` activationConstraint is no longer
 *       load-bearing for "don't block scrolling" (that's now handled by
 *       TaskBlock.jsx v4's dedicated drag handle + scoped touch-action), but
 *       is kept as a reasonable default for the handle's own long-press feel.
 *   v5 (this version) — added an "Export" header dropdown with "Export this
 *       day" / "Export this week" actions, each generating a standard .ics
 *       calendar file (via lib/icsExport.js) and triggering a browser
 *       download, so the schedule can be imported into Google Calendar,
 *       Outlook, Apple Calendar, etc. See collectEventsForExport() for how
 *       recurring tasks are expanded into concrete per-date events for
 *       export (not re-encoded as iCalendar RRULEs — see icsExport.js for
 *       why).
 *   v6 (this version), per user feedback after using Export:
 *     - Replaced the plain "Export day / Export week" dropdown with a full
 *       ExportModal offering INDEPENDENT category (personal/work) and type
 *       (to-do/reminder/event) checkboxes that combine with AND logic —
 *       see ExportModal.jsx header comment for the UX reasoning (an "event"
 *       filter needs to combine with, not replace, personal/work, since a
 *       task can be a work event just as easily as a personal one).
 *     - Header: added safe-area-aware top padding and flex-wrap on the
 *       action-button row, after mobile testing found the top of the
 *       Routines/Export/+New task buttons hard to tap accurately on some
 *       smaller phones (buttons sat flush against the screen edge/notch
 *       area with no breathing room).
 *   v7 (this version) — passed setEditingTask through to PinnedReminders as
 *       its new onEdit prop, so pinned items can be tapped open to the full
 *       edit modal — previously the only place in the app without this
 *       (Timeline and UnscheduledTray items already supported it).
 *   v8 — added the Notes header button (+ un-sorted-count badge) opening
 *       NotesPanel, a new raw-capture "notepad" feature that sits earlier
 *       in the funnel than the tray (Notepad -> Tray -> Timeline) — see
 *       NotesPanel.jsx and useDayForgeData's notes CRUD.
 *   v9 (this version) — added handleHardRefresh (see its own doc comment
 *       for the cache-busting mechanism) as a new "↻ Refresh app" item in
 *       the account dropdown menu, since mobile browsers — especially a
 *       site added to the home screen — often have no visible way to force
 *       a fresh reload after a new deployment goes out.
 *   v10 — passes note LABELS (categories) through to
 *       NotesPanel: the labels list, its fetch error, and the create/
 *       rename/delete/set-on-note functions from useDayForgeData v4.
 *   v11 — added "Help & guide" to the ⋮ menu: a plain link
 *       to /guide/index.html (public/guide/, the illustrated user + admin
 *       guide, copied into the build as a static page). Same-tab link so
 *       the installed home-screen app opens it in place; the guide has its
 *       own "Back to DayForge" link and follows the theme set here.
 *   v12 (this version) — getting-started tour: <GettingStartedTour> opens
 *       by itself the first time DayForge is used on a device, and once
 *       after each update that adds a What's-new entry (useTourAutoOpen
 *       reads /guide/version.json); "Getting started tour" in the ⋮ menu
 *       replays it any time. The tour's slides and screenshots are
 *       generated by guides/run.py on every update — see that file.
 *   v13 (this version) — roles, change log and What's new:
 *       - useRole() asks Supabase whether this account is an admin
 *         (migration 009). Admins get "Admin" in the ⋮ menu, which opens
 *         <AdminPanel> (change log timeline, every code change, admins list).
 *       - useOnboarding(role) replaces useTourAutoOpen: the tour opens on an
 *         ACCOUNT's first sign-in; after an update <WhatsNewModal> shows the
 *         unseen releases filtered to the person's role, once per account.
 *       - "Full change log" in What's new (admins) jumps to Admin › Change log.
 *   v14 (2026-12-09) — quick note on open: on a phone, opening DayForge or
 *       returning after AWAY_MS in the background opens the Notes panel
 *       straight into the editor (a recent note or a new one — the rule and
 *       the per-device setting live in lib/quickNote.js; NotesPanel v18
 *       carries it out). Skipped while another window (task, routines,
 *       account, export, admin, tour) is open, so nothing in progress is
 *       covered.
 *   v15 (2026-12-09) — Keep-style Notes screen (NotesPanel v19): passes the
 *       archive, trash, restore, copy and empty-trash actions; the Notes
 *       badge counts only notes still under Notes (not archived, trashed or
 *       turned into tasks).
 *   v16 (2026-12-09) — calendar-style planner (see PURPOSE): replaces the
 *       header button row, Quick add, Pinned, Forecast, Timeline and Tray
 *       with TopBar, SideNav, TimeGrid (Day/Week, all-day row, now-line,
 *       click-to-add), SidePanel and the phone layout; the Undo toast uses
 *       the Notes snackbar; "Calendar connections" in the ⋮ menu and the
 *       side menu; connected-calendar events shown on the grid.
 *   v17 (2026-12-11) — open chooser: on a phone, opening DayForge (quick-note
 *       mode 'ask', the new default) shows OpenChooser over the planner:
 *       + New note, or the most recent note; "Go to planner" closes it.
 *       Coming back re-asks only after ASK_AWAY_MS and never while Notes is
 *       already open. Choices reach NotesPanel as an explicit quickOpen.
 *   v18 (2026-12-14) — Playbook (side menu) and Sort notes: usePlaybook()
 *       loads the shared rulebook once; PlaybookPanel shows and edits it
 *       (admins); SortNotes reviews Gemini's suggestions. The number of
 *       unsorted notes reaches the Notes screen and the phone's opening
 *       sheet (a third button there once 3 or more are waiting).
 * =============================================================================
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { DndContext, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { useDayForgeData } from '../hooks/useDayForgeData'
import { useCalendarEvents } from '../hooks/useCalendarEvents'
import { occursOnDate, toISODate, addDays } from '../lib/recurrence'
import { tasksOnDay, weekDays, formatViewTitle, hourLabel, hhmm } from '../lib/calendarDates'
import { buildICS, downloadICS } from '../lib/icsExport'
import TaskModal from './TaskModal'
import RoutinesPanel from './RoutinesPanel'
import AccountModal from './AccountModal'
import ExportModal from './ExportModal'
import NotesPanel from './NotesPanel'
import GettingStartedTour from './GettingStartedTour'
import WhatsNewModal from './WhatsNewModal'
import AdminPanel from './AdminPanel'
import CalendarConnections from './CalendarConnections'
import TopBar, { AccountMenu } from './planner/TopBar'
import TimeGrid from './planner/TimeGrid'
import SidePanel from './planner/SidePanel'
import { SideNav, BottomNav, WeekStrip } from './planner/Navigation'
import EventPopover from './planner/EventPopover'
import Icon from './notes/icons'
import { Snackbar } from './notes/Dialogs'
import { useRole } from '../hooks/useRole'
import { ASK_AWAY_MS, AWAY_MS, getQuickNoteMode, isCaptureRun, isPhone, pickNoteToReopen } from '../lib/quickNote'
import OpenChooser from './OpenChooser'
import PlaybookPanel from './PlaybookPanel'
import SortNotes from './SortNotes'
import { usePlaybook } from '../hooks/usePlaybook'
import { isUnsorted } from '../lib/sorting'
import { useOnboarding } from '../hooks/useOnboarding'

const VIEW_KEY = 'dayforge-planner-view' // 'day' | 'week'
const NAV_KEY = 'dayforge-planner-nav' // 'expanded' | 'rail'
const PANEL_KEY = 'dayforge-planner-panel' // 'open' | 'closed'

/** Reads a per-device preference (null when unset or storage is blocked). */
function readPref(key) {
  try { return localStorage.getItem(key) } catch { return null }
}
/** Stores a per-device preference (ignored when storage is blocked). */
function writePref(key, value) {
  try { localStorage.setItem(key, value) } catch { /* storage blocked: lasts this visit only */ }
}

/** True while a CSS media query matches (updates live). */
function useMedia(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatches(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return matches
}

/** "Wed, Dec 9" for messages. */
function shortDay(iso) {
  return new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export default function Dashboard() {
  const { signOut, user } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const data = useDayForgeData()

  // ---- Layout ----
  const narrow = useMedia('(max-width: 767px)')
  const docked = useMedia('(min-width: 1024px)')
  const wideNav = useMedia('(min-width: 1280px)')
  const canHover = useMedia('(hover: hover) and (pointer: fine)')
  const [viewPref, setViewPref] = useState(() => (readPref(VIEW_KEY) === 'week' ? 'week' : 'day'))
  const view = narrow ? 'day' : viewPref
  const [navPref, setNavPref] = useState(() => readPref(NAV_KEY))
  const navMode = narrow ? 'drawer' : navPref || (wideNav ? 'expanded' : 'rail')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [panelPref, setPanelPref] = useState(() => readPref(PANEL_KEY) || 'open')
  const [overlayPanel, setOverlayPanel] = useState(false) // 768-1023: Unscheduled over the calendar
  const panelVisible = !narrow && (docked ? panelPref === 'open' : overlayPanel)
  const [phoneTab, setPhoneTab] = useState('day') // 'day' | 'unscheduled'

  // ---- What's shown ----
  const [selectedDate, setSelectedDate] = useState(() => new Date())
  const dateISO = toISODate(selectedDate)
  const shownDates = useMemo(() => (view === 'week' ? weekDays(selectedDate) : [selectedDate]), [view, selectedDate])

  // ---- Windows ----
  const [editingTask, setEditingTask] = useState(null)
  const [creatingNew, setCreatingNew] = useState(null) // null | { date, start } for a new task
  const [routinesOpen, setRoutinesOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [calendarsOpen, setCalendarsOpen] = useState(false)
  const [playbookOpen, setPlaybookOpen] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [eventPopover, setEventPopover] = useState(null) // { event, anchor }
  const { role, uncertain: roleUncertain } = useRole()
  const onboarding = useOnboarding(roleUncertain ? null : role)
  const [adminTab, setAdminTab] = useState(null)
  const [snack, setSnack] = useState(null) // { id, text, undo? }

  // ---- Connected calendars (Google etc.) ----
  const calendars = useCalendarEvents(shownDates)

  // ---- Quick note on open (v14; the two-choice sheet since v17) ----
  const [quickOpen, setQuickOpen] = useState(null)
  const [chooserOpen, setChooserOpen] = useState(false)
  const quickBlockedRef = useRef(false)
  quickBlockedRef.current = !!(editingTask || creatingNew || routinesOpen || accountOpen || exportOpen || calendarsOpen || playbookOpen || sortOpen || adminTab || onboarding.tourOpen)
  const notesOpenRef = useRef(false)
  notesOpenRef.current = notesOpen

  /**
   * On open / coming back, on a phone with nothing else open: show the
   * two-choice sheet (mode 'ask') or go straight to a note (other modes).
   */
  function requestQuickNote() {
    const mode = getQuickNoteMode()
    if (mode === 'off' || !isPhone() || isCaptureRun() || quickBlockedRef.current) return
    if (mode === 'ask') {
      if (!notesOpenRef.current) setChooserOpen(true) // already in Notes: nothing to choose
      return
    }
    setNotesOpen(true)
    setQuickOpen({ nonce: Date.now(), mode })
  }

  /** A choice on the sheet: 'new' or 'recent', honoured as asked (explicit). */
  function openFromChooser(mode) {
    setChooserOpen(false)
    setNotesOpen(true)
    setQuickOpen({ nonce: Date.now(), mode, explicit: true })
  }
  const requestQuickNoteRef = useRef(requestQuickNote)
  requestQuickNoteRef.current = requestQuickNote

  // On open: once, as soon as the notes have loaded (the rule needs them).
  const quickFiredRef = useRef(false)
  useEffect(() => {
    if (data.loading || quickFiredRef.current) return
    quickFiredRef.current = true
    requestQuickNoteRef.current()
  }, [data.loading])

  // On coming back: only after AWAY_MS in the background.
  useEffect(() => {
    let hiddenAt = null
    function onVisibility() {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
      const away = getQuickNoteMode() === 'ask' ? ASK_AWAY_MS : AWAY_MS
      if (hiddenAt && Date.now() - hiddenAt >= away && quickFiredRef.current) requestQuickNoteRef.current()
      hiddenAt = null
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // ---- Derived lists ----
  const { timedByIso, untimedByIso } = useMemo(() => {
    const timed = {}
    const untimed = {}
    for (const d of shownDates) {
      const iso = toISODate(d)
      const r = tasksOnDay(data.tasks, d)
      timed[iso] = r.timed
      untimed[iso] = r.untimed
    }
    return { timedByIso: timed, untimedByIso: untimed }
  }, [data.tasks, shownDates])
  const pinnedTasks = data.tasks.filter((t) => t.pinned)
  const unscheduled = data.tasks.filter((t) => !t.pinned && !t.date && t.recurrence === 'none')
  const notesCount = data.notes.filter((n) => !n.converted && !n.archived && !n.trashed_at).length
  const unsortedCount = useMemo(() => data.notes.filter(isUnsorted).length, [data.notes])
  const book = usePlaybook()
  // Phone week strip: which of this week's days have anything on them.
  const busyDays = useMemo(() => {
    const set = new Set()
    for (const d of weekDays(selectedDate)) {
      if (data.tasks.some((t) => !t.pinned && t.date && occursOnDate(t, d))) set.add(toISODate(d))
      if (calendars.hasEventsOn(d)) set.add(toISODate(d))
    }
    return set
    // calendars.hasEventsOn changes with its events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.tasks, selectedDate, calendars.version])

  // ---- Messages with Undo ----
  /** Shows a bottom message; `undo` (optional) is run by its Undo button. */
  function showSnack(text, undo) {
    setSnack({ id: Date.now() + Math.random(), text, undo })
  }

  // ---- Adding ----
  /** "Add a task…" box: one task per line, to Pinned or Unscheduled. */
  async function handleAddRows(rows, pinned) {
    await data.addTasksBulk(rows.map((r) => (pinned ? { ...r, pinned: true } : r)))
  }

  /** New task window, optionally at a day and time (click on the grid). */
  function newTask(date = dateISO, start = null) {
    setCreatingNew({ date, start })
  }

  /** Phone + button: the selected day at the next whole hour. */
  function newTaskNextHour() {
    const isToday = dateISO === toISODate(new Date())
    const h = isToday ? Math.min(23, new Date().getHours() + 1) : 9
    newTask(dateISO, hhmm(h * 60))
  }

  async function handleClearPinned() {
    await data.deleteTasksBulk(pinnedTasks.map((t) => t.id))
  }
  async function handleClearUnscheduled() {
    await data.deleteTasksBulk(unscheduled.map((t) => t.id))
  }

  /**
   * Forces a fresh reload (new URL so nothing cached is reused) — phones
   * with the app on the home screen have no other reload button.
   */
  function handleHardRefresh() {
    const url = new URL(window.location.href)
    url.searchParams.set('_refresh', Date.now().toString())
    window.location.href = url.toString()
  }

  // ---- Export (.ics download; unchanged logic since v6) ----
  /**
   * Every scheduled occurrence across `numDays` days from `startDate`,
   * matching the chosen categories AND types, shaped for buildICS.
   */
  function collectEventsForExport(startDate, numDays, categories, types) {
    const events = []
    for (let i = 0; i < numDays; i++) {
      const d = addDays(startDate, i)
      const iso = toISODate(d)
      const occurring = data.tasks.filter(
        (t) => !t.pinned && t.date && t.start_time && occursOnDate(t, d) && categories.includes(t.category) && types.includes(t.type)
      )
      for (const t of occurring) {
        events.push({
          uid: `${t.id}-${iso}@dayforge.app`,
          title: t.title,
          description: t.notes || undefined,
          category: t.category,
          date: iso,
          startTime: t.start_time.slice(0, 5),
          durationMinutes: t.duration_minutes,
        })
      }
    }
    return events
  }

  /** ExportModal's Download: builds the file and downloads it. */
  function handleExport(range, categories, types) {
    const numDays = range === 'week' ? 7 : 1
    const events = collectEventsForExport(selectedDate, numDays, categories, types)
    const endISO = toISODate(addDays(selectedDate, numDays - 1))
    const label = range === 'week' ? `${dateISO} to ${endISO}` : dateISO
    const filename = range === 'week' ? `dayforge-${dateISO}-to-${endISO}.ics` : `dayforge-${dateISO}.ics`
    downloadICS(filename, buildICS(events, `DayForge — ${label}`))
    setExportOpen(false)
  }

  // ---- Drag and drop ----
  // 8px before a mouse drag starts (clicks stay clicks); a short press on
  // touch grips.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } })
  )

  /** Applies a drop and offers Undo (restores date, time and repeat). */
  function handleDragEnd({ active, over }) {
    if (!over) return
    const task = active.data.current?.task
    if (!task) return
    const before = { date: task.date, start_time: task.start_time, recurrence: task.recurrence }
    const undo = () => data.updateTask(task.id, before).catch(() => showSnack('Could not undo'))
    const id = String(over.id)
    if (id === 'tray') {
      if (!task.date && !task.start_time) return
      data.updateTask(task.id, { date: null, start_time: null, recurrence: 'none' })
      showSnack(`Moved "${task.title}" to Unscheduled`, undo)
      return
    }
    // A repeating task keeps repeating from its new day; a one-off just moves.
    const recurrence = task.date ? task.recurrence : 'none'
    if (id.startsWith('slot:')) {
      const { iso, hour } = over.data.current
      const start = hhmm(hour * 60)
      if (task.date === iso && task.start_time?.slice(0, 5) === start) return
      data.updateTask(task.id, { date: iso, start_time: start, recurrence })
      showSnack(`Moved "${task.title}" to ${hourLabel(hour)}, ${shortDay(iso)}`, undo)
    } else if (id.startsWith('day:')) {
      const { iso } = over.data.current
      if (task.date === iso && !task.start_time) return
      data.updateTask(task.id, { date: iso, start_time: null, recurrence })
      showSnack(`Moved "${task.title}" to ${shortDay(iso)}, no time`, undo)
    }
  }

  // ---- Navigation ----
  const step = view === 'week' ? 7 : 1
  const goToday = () => setSelectedDate(new Date())
  const goPrev = () => setSelectedDate((d) => addDays(d, -step))
  const goNext = () => setSelectedDate((d) => addDays(d, step))

  /** Day/Week, remembered on this device. */
  function changeView(v) {
    setViewPref(v)
    writePref(VIEW_KEY, v)
  }

  /** ☰: drawer on phones, expanded/rail otherwise (remembered). */
  function toggleNav() {
    if (navMode === 'drawer') return setDrawerOpen((o) => !o)
    const next = navMode === 'expanded' ? 'rail' : 'expanded'
    setNavPref(next)
    writePref(NAV_KEY, next)
  }

  /** Unscheduled panel: docked show/hide (remembered) or the overlay. */
  function togglePanel() {
    if (docked) {
      const next = panelPref === 'open' ? 'closed' : 'open'
      setPanelPref(next)
      writePref(PANEL_KEY, next)
    } else {
      setOverlayPanel((o) => !o)
    }
  }

  const navItems = [
    { key: 'planner', icon: 'calendar', text: 'Planner', current: !notesOpen, onClick: () => setNotesOpen(false) },
    { key: 'notes', icon: 'bulb', text: 'Notes', badge: notesCount, onClick: () => setNotesOpen(true) },
    { key: 'routines', icon: 'repeat', text: 'Routines', onClick: () => setRoutinesOpen(true) },
    { key: 'playbook', icon: 'book', text: 'Playbook', onClick: () => setPlaybookOpen(true) },
    { key: 'export', icon: 'download', text: 'Export', onClick: () => setExportOpen(true) },
    { key: 'calendars', icon: 'link', text: 'Calendars', onClick: () => setCalendarsOpen(true) },
  ]

  const accountMenu = (
    <AccountMenu
      role={role}
      actions={{
        account: () => setAccountOpen(true),
        calendars: () => setCalendarsOpen(true),
        admin: () => setAdminTab('log'),
        refresh: handleHardRefresh,
        tour: () => onboarding.openTour(),
        signOut,
      }}
    />
  )

  const sidePanel = (
    <SidePanel
      pinned={pinnedTasks}
      unscheduled={unscheduled}
      dateISO={dateISO}
      isCompletedOn={data.isCompletedOn}
      onToggleDay={data.toggleCompletion}
      onTogglePinned={(t) => data.updateTask(t.id, { completed: !t.completed })}
      onEdit={setEditingTask}
      onDelete={(t) => data.deleteTask(t.id)}
      onAdd={handleAddRows}
      onClearPinned={handleClearPinned}
      onClearUnscheduled={handleClearUnscheduled}
      canHover={canHover}
      allowDrag={!narrow}
    />
  )

  const grid = (
    <TimeGrid
      dates={shownDates}
      timedByIso={timedByIso}
      untimedByIso={untimedByIso}
      eventsByIso={calendars.eventsByIso}
      isCompletedOn={data.isCompletedOn}
      onToggle={data.toggleCompletion}
      onEditTask={setEditingTask}
      onSlotClick={(iso, time) => newTask(iso, time)}
      onEventClick={(event, anchor) => setEventPopover({ event, anchor })}
      onPickDay={(d) => { setSelectedDate(d); changeView('day') }}
      canHover={canHover}
      showHeader={view === 'week' || !narrow}
      scrollKey={`${view}:${toISODate(shownDates[0])}:${phoneTab}`}
    />
  )

  return (
    <div className="k-ui fixed inset-0 flex flex-col" data-planner>
      <TopBar
        narrow={narrow}
        title={formatViewTitle(selectedDate, view)}
        selected={selectedDate}
        view={view}
        onView={changeView}
        onToday={goToday}
        onPrev={goPrev}
        onNext={goNext}
        onPickDate={setSelectedDate}
        onMenu={toggleNav}
        theme={theme}
        onToggleTheme={toggleTheme}
        showPanelToggle={!narrow}
        panelOpen={panelVisible}
        onTogglePanel={togglePanel}
        unscheduledCount={unscheduled.length}
        accountMenu={accountMenu}
      />

      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className="flex flex-1 min-h-0 relative">
          {navMode !== 'drawer' && (
            <SideNav mode={navMode} selected={selectedDate} onPickDate={setSelectedDate} onNewTask={() => newTask(dateISO, '09:00')} items={navItems} />
          )}

          <main className="flex-1 min-w-0 flex flex-col">
            {narrow && phoneTab === 'day' && (
              <>
                <WeekStrip selected={selectedDate} onPick={setSelectedDate} busyDays={busyDays} />
                {pinnedTasks.length > 0 && (
                  <div className="flex gap-1.5 overflow-x-auto px-3 py-2 border-b border-[var(--k-border)] flex-shrink-0" data-pinned-strip>
                    {pinnedTasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setEditingTask(t)}
                        className={'flex-shrink-0 max-w-[60vw] truncate h-8 px-3 rounded-full border border-[var(--k-border)] text-xs inline-flex items-center gap-1.5 ' + (t.completed ? 'line-through text-[var(--k-muted)]' : '')}
                      >
                        <Icon name="pin" size={13} filled /> {t.title}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            {(!narrow || phoneTab === 'day') && <div className="flex-1 min-h-0">{grid}</div>}
            {narrow && phoneTab === 'unscheduled' && <div className="flex-1 min-h-0">{sidePanel}</div>}
          </main>

          {panelVisible && (
            <aside
              className={
                'w-[340px] flex-shrink-0 border-l border-[var(--k-border)] bg-[var(--k-bg)] ' +
                (docked ? '' : 'absolute right-0 inset-y-0 z-40 shadow-[var(--k-shadow-lg)]')
              }
              aria-label="Unscheduled and pinned"
            >
              {sidePanel}
            </aside>
          )}
        </div>
      </DndContext>

      {narrow && (
        <BottomNav
          items={[
            { key: 'day', icon: 'calendar', text: 'Day', current: phoneTab === 'day', onClick: () => setPhoneTab('day') },
            { key: 'unscheduled', icon: 'inbox', text: 'Unscheduled', badge: unscheduled.length, current: phoneTab === 'unscheduled', onClick: () => setPhoneTab('unscheduled') },
            { key: 'notes', icon: 'bulb', text: 'Notes', badge: notesCount, onClick: () => setNotesOpen(true) },
          ]}
        />
      )}
      {narrow && phoneTab === 'day' && (
        <button
          type="button"
          onClick={newTaskNextHour}
          aria-label="New task"
          title="New task"
          className="fixed right-4 z-30 w-14 h-14 rounded-2xl bg-[var(--k-elevated)] shadow-[var(--k-shadow-lg)] flex items-center justify-center text-[var(--color-ember)]"
          style={{ bottom: 'calc(5.25rem + env(safe-area-inset-bottom))' }}
        >
          <Icon name="plus" size={30} />
        </button>
      )}
      {navMode === 'drawer' && (
        <SideNav mode="drawer" open={drawerOpen} onClose={() => setDrawerOpen(false)} selected={selectedDate} onPickDate={setSelectedDate} onNewTask={newTaskNextHour} items={navItems} />
      )}

      {eventPopover && <EventPopover event={eventPopover.event} anchor={eventPopover.anchor} onClose={() => setEventPopover(null)} />}

      {onboarding.tourOpen && <GettingStartedTour onClose={onboarding.closeTour} />}
      {onboarding.whatsNew && !onboarding.tourOpen && (
        <WhatsNewModal
          releases={onboarding.whatsNew}
          role={role}
          onClose={onboarding.closeWhatsNew}
          onOpenChangelog={() => { onboarding.closeWhatsNew(); setAdminTab('log') }}
        />
      )}
      {adminTab && role === 'admin' && (
        <AdminPanel changelog={onboarding.changelog} currentUserId={user?.id} initialTab={adminTab} onClose={() => setAdminTab(null)} />
      )}

      {(editingTask || creatingNew) && (
        <TaskModal
          task={editingTask}
          defaultDate={creatingNew?.date || dateISO}
          defaultStart={creatingNew?.start || null}
          onSave={async (fields) => {
            if (editingTask) await data.updateTask(editingTask.id, fields)
            else await data.addTask(fields)
          }}
          onDelete={data.deleteTask}
          onClose={() => { setEditingTask(null); setCreatingNew(null) }}
        />
      )}
      {routinesOpen && (
        <RoutinesPanel
          routines={data.routines}
          routineItems={data.routineItems}
          onCreateRoutine={data.createRoutine}
          onDeleteRoutine={data.deleteRoutine}
          onAddItem={data.addRoutineItem}
          onDeleteItem={data.deleteRoutineItem}
          onApply={data.applyRoutineToDate}
          dateISO={dateISO}
          onClose={() => setRoutinesOpen(false)}
        />
      )}
      {accountOpen && <AccountModal onClose={() => setAccountOpen(false)} />}
      {exportOpen && <ExportModal onExport={handleExport} onClose={() => setExportOpen(false)} />}
      {calendarsOpen && <CalendarConnections calendars={calendars} onClose={() => setCalendarsOpen(false)} />}
      {notesOpen && (
        <NotesPanel
          notes={data.notes}
          labels={data.noteLabels}
          labelsError={data.noteLabelsError}
          onAddBulk={data.addNotesBulk}
          onUpdate={data.updateNote}
          onDelete={data.deleteNote}
          onDeleteMany={data.deleteNotesBulk}
          onArchive={data.archiveNote}
          onTrash={data.trashNote}
          onRestore={data.restoreNote}
          onCopy={data.copyNote}
          onConvert={data.convertNoteToTask}
          onCreateLabel={data.createNoteLabel}
          onRenameLabel={data.renameNoteLabel}
          onDeleteLabel={data.deleteNoteLabel}
          onSetNoteLabels={data.setNoteLabelsFor}
          quickOpen={quickOpen}
          unsortedCount={unsortedCount}
          onSort={() => setSortOpen(true)}
          onClose={() => { setNotesOpen(false); setQuickOpen(null) }}
        />
      )}
      {chooserOpen && !notesOpen && (
        <OpenChooser
          recent={pickNoteToReopen(data.notes, 'recent')}
          onNew={() => openFromChooser('new')}
          onRecent={() => openFromChooser('recent')}
          unsortedCount={unsortedCount}
          onSort={() => { setChooserOpen(false); setSortOpen(true) }}
          onDismiss={() => setChooserOpen(false)}
        />
      )}
      {sortOpen && (
        <SortNotes
          data={data}
          book={book}
          isAdmin={role === 'admin'}
          onClose={() => setSortOpen(false)}
          onOpenPlaybook={() => setPlaybookOpen(true)}
        />
      )}
      {playbookOpen && <PlaybookPanel book={book} isAdmin={role === 'admin'} onClose={() => setPlaybookOpen(false)} />}
      <Snackbar snack={snack} onDismiss={() => setSnack(null)} />
    </div>
  )
}
