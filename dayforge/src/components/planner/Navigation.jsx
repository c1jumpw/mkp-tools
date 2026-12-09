/**
 * =============================================================================
 * FILE: src/components/planner/Navigation.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Ways around the planner:
 *     - MiniMonth: a small month calendar for jumping to any date.
 *     - WeekStrip: the phone's row of this week's days (with a dot on days
 *       that have something on them).
 *     - SideNav: New task, the mini month and the sections (Planner, Notes,
 *       Routines, Export, Calendars). Expanded, a narrow rail, or a drawer
 *       on phones — the same pattern as the Notes screen.
 *     - BottomNav: the phone's Day · Unscheduled · Notes bar.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Weeks start on Sunday (lib/calendarDates.js).
 *   - Badges hide at 0 and show "99+" past 99.
 *   - The drawer closes after any choice or a tap outside.
 * =============================================================================
 */

import { useState } from 'react'
import Icon from '../notes/icons'
import { ForgeMark } from '../notes/NotesSidebar'
import { monthGrid, formatMonthYear, isSameDay, weekDays, toISODate, addDays } from '../../lib/calendarDates'

/** Count bubble on a nav item (hidden at 0). */
function Badge({ n }) {
  if (!n) return null
  return (
    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--color-ember)] text-white text-[10px] font-semibold flex items-center justify-center">
      {n > 99 ? '99+' : n}
    </span>
  )
}

/**
 * Small month calendar.
 * @param {object} props
 * @param {Date} props.selected
 * @param {(date: Date) => void} props.onPick
 */
export function MiniMonth({ selected, onPick }) {
  const [shown, setShown] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1))
  // Follow the selected date when it moves to another month.
  const key = `${selected.getFullYear()}-${selected.getMonth()}`
  const [lastKey, setLastKey] = useState(key)
  if (key !== lastKey) {
    setLastKey(key)
    setShown(new Date(selected.getFullYear(), selected.getMonth(), 1))
  }
  const days = monthGrid(shown.getFullYear(), shown.getMonth())
  const today = new Date()
  return (
    <div className="px-3 select-none" data-mini-month>
      <div className="flex items-center gap-1 pl-2 mb-1">
        <span className="flex-1 text-sm font-medium">{formatMonthYear(shown)}</span>
        <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Previous month" onClick={() => setShown(new Date(shown.getFullYear(), shown.getMonth() - 1, 1))}>
          <Icon name="chevLeft" size={18} />
        </button>
        <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Next month" onClick={() => setShown(new Date(shown.getFullYear(), shown.getMonth() + 1, 1))}>
          <Icon name="chevRight" size={18} />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] text-[var(--k-muted)] mb-0.5">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 text-center text-[11px]">
        {days.map((d) => {
          const isToday = isSameDay(d, today)
          const isSel = isSameDay(d, selected)
          const out = d.getMonth() !== shown.getMonth()
          return (
            <button
              key={toISODate(d)}
              type="button"
              onClick={() => onPick(d)}
              aria-label={d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
              aria-current={isSel ? 'date' : undefined}
              className={
                'mx-auto w-7 h-7 rounded-full flex items-center justify-center transition-colors ' +
                (isToday ? 'bg-[var(--color-ember)] text-white font-semibold ' : isSel ? 'bg-[var(--k-selected)] font-semibold ' : 'hover:bg-[var(--k-hover)] ') +
                (out && !isToday ? 'text-[var(--k-muted)]' : '')
              }
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Phone week row.
 * @param {object} props
 * @param {Date} props.selected
 * @param {(date: Date) => void} props.onPick
 * @param {Set<string>} props.busyDays - ISO days that have something on them.
 */
export function WeekStrip({ selected, onPick, busyDays }) {
  const days = weekDays(selected)
  const today = new Date()
  return (
    <div className="flex items-center px-1 pb-1 border-b border-[var(--k-border)]" data-week-strip>
      <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Previous week" onClick={() => onPick(addDays(selected, -7))}>
        <Icon name="chevLeft" size={18} />
      </button>
      <div className="flex-1 grid grid-cols-7">
        {days.map((d) => {
          const isToday = isSameDay(d, today)
          const isSel = isSameDay(d, selected)
          return (
            <button
              key={toISODate(d)}
              type="button"
              onClick={() => onPick(d)}
              aria-label={d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
              aria-current={isSel ? 'date' : undefined}
              className="flex flex-col items-center py-1"
            >
              <span className={'text-[10px] font-medium uppercase ' + (isToday ? 'text-[var(--color-ember)]' : 'text-[var(--k-muted)]')}>
                {d.toLocaleDateString(undefined, { weekday: 'narrow' })}
              </span>
              <span
                className={
                  'mt-0.5 w-8 h-8 rounded-full flex items-center justify-center text-sm ' +
                  (isSel && isToday ? 'bg-[var(--color-ember)] text-white font-semibold' : isSel ? 'bg-[var(--k-selected)] font-semibold' : isToday ? 'text-[var(--color-ember)] font-semibold' : '')
                }
              >
                {d.getDate()}
              </span>
              <span className={'mt-0.5 w-1 h-1 rounded-full ' + (busyDays.has(toISODate(d)) ? 'bg-[var(--k-muted)]' : 'bg-transparent')} />
            </button>
          )
        })}
      </div>
      <button type="button" className="k-icon-btn k-icon-btn--sm" aria-label="Next week" onClick={() => onPick(addDays(selected, 7))}>
        <Icon name="chevRight" size={18} />
      </button>
    </div>
  )
}

/**
 * Planner side menu.
 * @param {object} props
 * @param {'expanded'|'rail'|'drawer'} props.mode
 * @param {boolean} [props.open] - drawer only.
 * @param {() => void} [props.onClose] - drawer only.
 * @param {Date} props.selected
 * @param {(date: Date) => void} props.onPickDate
 * @param {() => void} props.onNewTask
 * @param {{key: string, icon: string, text: string, badge?: number, onClick: () => void, current?: boolean}[]} props.items
 */
export function SideNav({ mode, open = false, onClose = () => {}, selected, onPickDate, onNewTask, items }) {
  const rail = mode === 'rail'
  /** Runs a choice and closes the drawer. */
  const run = (fn) => () => { fn(); if (mode === 'drawer') onClose() }

  const body = (
    <div className={'flex flex-col py-3 gap-3 ' + (rail ? 'w-[76px] items-center' : 'w-[264px]')}>
      {rail ? (
        <button type="button" onClick={run(onNewTask)} aria-label="New task" title="New task" className="w-14 h-14 rounded-2xl bg-[var(--k-elevated)] shadow-[var(--k-shadow)] flex items-center justify-center text-[var(--color-ember)] hover:shadow-[var(--k-shadow-lg)]">
          <Icon name="plus" size={26} />
        </button>
      ) : (
        <button type="button" onClick={run(onNewTask)} className="ml-3 self-start h-14 pl-4 pr-6 rounded-2xl bg-[var(--k-elevated)] shadow-[var(--k-shadow)] flex items-center gap-3 text-sm font-medium hover:shadow-[var(--k-shadow-lg)]">
          <span className="text-[var(--color-ember)]"><Icon name="plus" size={26} /></span> New task
        </button>
      )}
      {!rail && <MiniMonth selected={selected} onPick={(d) => { onPickDate(d); if (mode === 'drawer') onClose() }} />}
      <nav aria-label="Planner menu" className={rail ? 'flex flex-col items-center gap-1' : ''}>
        <ul className={rail ? 'flex flex-col items-center gap-1' : ''}>
          {items.map((it) => (
            <li key={it.key}>
              <button
                type="button"
                onClick={run(it.onClick)}
                aria-current={it.current ? 'page' : undefined}
                title={it.text}
                aria-label={rail ? it.text : undefined}
                className={
                  'relative flex items-center text-sm font-medium transition-colors ' +
                  (rail ? 'w-12 h-12 justify-center rounded-full ' : 'w-full h-11 gap-5 pl-6 pr-4 rounded-r-full text-left ') +
                  (it.current ? 'bg-[var(--k-selected)]' : 'hover:bg-[var(--k-hover)]')
                }
              >
                <span className={it.current ? 'text-[var(--k-text)]' : 'text-[var(--k-muted)]'}><Icon name={it.icon} /></span>
                {!rail && <span className="flex-1 truncate">{it.text}</span>}
                {!rail && <Badge n={it.badge} />}
                {rail && it.badge > 0 && <span className="absolute top-1 right-1"><Badge n={it.badge} /></span>}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )

  if (mode !== 'drawer') return <aside className="flex-shrink-0 overflow-y-auto">{body}</aside>
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[65] bg-[var(--k-scrim)]" onClick={onClose}>
      <div className="absolute inset-y-0 left-0 bg-[var(--k-bg)] shadow-[var(--k-shadow-lg)] overflow-y-auto" style={{ paddingTop: 'env(safe-area-inset-top)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-6 h-14">
          <ForgeMark />
          <span className="text-lg">DayForge</span>
        </div>
        {body}
      </div>
    </div>
  )
}

/**
 * Phone bottom bar.
 * @param {object} props
 * @param {{key: string, icon: string, text: string, badge?: number, onClick: () => void, current?: boolean}[]} props.items
 */
export function BottomNav({ items }) {
  return (
    <nav
      aria-label="Planner sections"
      className="flex-shrink-0 grid border-t border-[var(--k-border)] bg-[var(--k-bg)]"
      style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)`, paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          onClick={it.onClick}
          aria-current={it.current ? 'page' : undefined}
          aria-label={it.badge ? `${it.text}, ${it.badge}` : it.text}
          className="flex flex-col items-center gap-1 pt-2 pb-2.5"
        >
          <span className={'relative w-16 h-8 rounded-full flex items-center justify-center transition-colors ' + (it.current ? 'bg-[var(--k-selected)] text-[var(--k-text)]' : 'text-[var(--k-muted)]')}>
            <Icon name={it.icon} size={22} />
            {it.badge > 0 && <span className="absolute -top-1 right-2"><Badge n={it.badge} /></span>}
          </span>
          <span className={'text-xs ' + (it.current ? 'font-semibold' : 'text-[var(--k-muted)]')}>{it.text}</span>
        </button>
      ))}
    </nav>
  )
}
