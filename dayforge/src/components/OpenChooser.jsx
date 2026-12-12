/**
 * =============================================================================
 * FILE: src/components/OpenChooser.jsx
 * VERSION: v1 (2026-12-11)
 * =============================================================================
 * PURPOSE
 *   What a phone shows when DayForge opens (quick-note mode 'ask', the
 *   default): a sheet over the planner with two big choices, side by side:
 *     + New note            starts a fresh note in the full-screen editor
 *     Most recent note      reopens the note edited last (its color, name,
 *                           first line and when it was edited)
 *   and "Go to planner" underneath. A tap outside or Escape also goes to
 *   the planner.
 *
 * RESPONSIBILITIES
 *   - Presentation only. Dashboard decides when to show it (lib/quickNote.js
 *     rules) and what each choice does (it hands NotesPanel a quickOpen
 *     request with mode 'new' or 'recent').
 *
 * ASSUMPTIONS / EDGE CASES
 *   - `recent` is null when there's no note to continue (none yet, or all
 *     archived, trashed or turned into tasks): New note then fills the row.
 *   - Focus moves to the sheet itself (a modal dialog), so a screen reader
 *     announces it and Tab reaches New note first, without drawing a focus
 *     ring on one tile that would look like a preselected choice.
 *   - Sits above the bottom nav and respects the iPhone home-bar inset.
 *
 * REVISION HISTORY
 *   v1  2026-12-11  First version.
 * =============================================================================
 */
import { useEffect, useRef } from 'react'
import Icon from './notes/icons'
import { noteColorVar } from '../lib/noteColors'
import { editedAgo, noteHeadline } from '../lib/quickNote'

/**
 * The two-choice sheet.
 * @param {object} props
 * @param {object|null} props.recent - the note "Most recent" would open
 * @param {() => void} props.onNew - + New note
 * @param {() => void} props.onRecent - open `recent`
 * @param {() => void} props.onDismiss - Go to planner (also tap outside / Escape)
 */
export default function OpenChooser({ recent, onNew, onRecent, onDismiss }) {
  const sheetRef = useRef(null)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss

  // Focus the sheet; Escape anywhere goes to the planner.
  useEffect(() => {
    sheetRef.current?.focus()
    function onKey(e) { if (e.key === 'Escape') dismissRef.current() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  const color = recent ? noteColorVar(recent.color) : null
  const headline = recent ? noteHeadline(recent) : ''
  // Under a real title, show the note's first line too.
  const firstLine = recent && (recent.title || '').trim()
    ? (recent.content || '').split('\n').map((l) => l.trim()).find(Boolean) || ''
    : ''

  return (
    // .k-ui brings the Keep colors but also paints the page background:
    // keep the root clear so the planner shows through the scrim.
    <div className="k-ui fixed inset-0 z-50 flex items-end" style={{ background: 'transparent' }} data-open-chooser>
      {/* Scrim: a tap outside the sheet goes to the planner. */}
      <div className="absolute inset-0" style={{ background: 'var(--k-scrim)' }} onClick={onDismiss} aria-hidden="true" />
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="open-chooser-title"
        className="relative w-full rounded-t-[28px] px-4 pt-2 outline-none"
        style={{
          background: 'var(--k-elevated)',
          color: 'var(--k-text)',
          boxShadow: 'var(--k-shadow-lg)',
          paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
        }}
      >
        <div className="mx-auto mb-3 h-1 w-8 rounded-full" style={{ background: 'var(--k-border)' }} aria-hidden="true" />
        <h2 id="open-chooser-title" className="px-1 mb-3 text-sm" style={{ color: 'var(--k-muted)' }}>
          {today}
        </h2>

        <div className={'grid gap-3 ' + (recent ? 'grid-cols-2' : 'grid-cols-1')}>
          <button
            type="button"
            onClick={onNew}
            className="h-36 rounded-2xl flex flex-col items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            style={{ background: 'var(--k-selected)' }}
          >
            <span
              className="w-14 h-14 rounded-full flex items-center justify-center"
              style={{ background: 'var(--k-elevated)', color: 'var(--k-accent)', boxShadow: 'var(--k-shadow)' }}
              aria-hidden="true"
            >
              <Icon name="plus" size={32} />
            </span>
            <span className="font-medium">New note</span>
          </button>

          {recent && (
            <button
              type="button"
              onClick={onRecent}
              aria-label={`Most recent note: ${headline}. ${editedAgo(recent)}`}
              className="h-36 rounded-2xl p-3 text-left flex flex-col min-w-0 active:scale-[0.98] transition-transform"
              style={{ background: color || 'var(--k-bg)', border: color ? '1px solid transparent' : '1px solid var(--k-border)' }}
            >
              <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--k-muted)' }}>
                <Icon name="pencil" size={14} /> Most recent
              </span>
              <span className="mt-1 font-medium leading-5 line-clamp-2 break-words">{headline}</span>
              {firstLine && <span className="text-sm leading-5 truncate" style={{ color: 'var(--k-muted)' }}>{firstLine}</span>}
              <span className="mt-auto text-xs" style={{ color: 'var(--k-muted)' }}>{editedAgo(recent)}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="mt-2 w-full h-12 rounded-full text-sm font-medium"
          style={{ color: 'var(--k-accent)' }}
        >
          Go to planner
        </button>
      </div>
    </div>
  )
}
