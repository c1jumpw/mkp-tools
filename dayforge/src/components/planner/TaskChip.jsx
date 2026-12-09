/**
 * =============================================================================
 * FILE: src/components/planner/TaskChip.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The blocks on the calendar grid:
 *     - TaskChip: one task occurrence — colored by category (personal/work),
 *       a done circle, title, time range; click opens it, drag moves it.
 *     - EventChip: a read-only event from a connected calendar (Google).
 *     - AllDayChip: a compact one-line version for the "all day" row.
 *
 * DRAGGING
 *   With a mouse the whole block drags (dnd-kit's 8px activation distance
 *   keeps clicks as clicks). On touch screens only the small grip drags, so
 *   swiping the calendar still scrolls; the grip needs a short press.
 *   A recurring task shows on many days, so the drag id is "<task>@<date>".
 *
 * ASSUMPTIONS / EDGE CASES
 *   - A click right after a drag is ignored (dnd-kit can deliver one).
 *   - What fits depends on the block's height (chipLines): under 40px the
 *     title only; under 64px (about an hour) one line of title plus the
 *     time; taller blocks up to two lines of title plus the time. Text is
 *     never cut through the middle of a line.
 * =============================================================================
 */

import { useRef } from 'react'
import { useDraggable, useDndMonitor } from '@dnd-kit/core'
import Icon from '../notes/icons'
import { timeLabel } from '../../lib/calendarDates'
import { catColors, taskTimeRange } from '../../lib/taskDisplay'

/**
 * How much text a grid block has room for, from its height in px.
 * @param {number} height
 * @returns {{ title: string, showTime: boolean }} title = Tailwind classes for the title line(s).
 */
function chipLines(height) {
  if (height < 40) return { title: 'truncate', showTime: false }
  if (height < 64) return { title: 'truncate', showTime: true }
  return { title: 'line-clamp-2', showTime: true }
}

// The draggable block is a group (it holds real buttons), not one big button.
// A grip handle (touch screens) gets the same drag attributes but keeps
// role="button", since it is the one control that starts the drag.
const DRAG_ATTRS = { role: 'group', roleDescription: 'draggable task' }

/** Suppresses the click dnd-kit may deliver right after a drag ends. */
function useRecentDrag() {
  const last = useRef(0)
  useDndMonitor({ onDragEnd: () => { last.current = Date.now() }, onDragCancel: () => { last.current = Date.now() } })
  return () => Date.now() - last.current < 300
}

/** Round done-toggle shared by the chips. */
function DoneButton({ done, onToggle, color, size = 14 }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onToggle() }}
      aria-label={done ? 'Mark not done' : 'Mark done'}
      className="flex-shrink-0 rounded-full border-[1.5px] flex items-center justify-center mt-[1px]"
      style={{ width: size, height: size, borderColor: color, background: done ? color : 'transparent' }}
    >
      {done && <span style={{ color: 'var(--k-bg)' }}><Icon name="check" size={size - 4} /></span>}
    </button>
  )
}

/**
 * A task on the time grid.
 * @param {object} props
 * @param {object} props.task
 * @param {string} props.iso - the day this occurrence is on.
 * @param {boolean} props.completed
 * @param {() => void} props.onToggle
 * @param {() => void} props.onEdit
 * @param {boolean} props.canHover - mouse: whole block drags; touch: grip only.
 * @param {number} props.height - px, decides how much fits.
 */
export function TaskChip({ task, iso, completed, onToggle, onEdit, canHover, height }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `${task.id}@${iso}`, data: { task, iso }, attributes: DRAG_ATTRS })
  const recentlyDragged = useRecentDrag()
  const c = catColors(task)
  const short = height < 40
  const fit = chipLines(height)
  const dragProps = canHover ? { ...listeners, ...attributes } : {}
  return (
    <div
      ref={setNodeRef}
      {...dragProps}
      onClick={(e) => { e.stopPropagation(); if (!recentlyDragged()) onEdit() }}
      title={`${task.title}\n${taskTimeRange(task)}`}
      className={
        'h-full rounded-md pl-1.5 pr-1 text-[12px] leading-4 overflow-hidden cursor-pointer select-none shadow-sm ' +
        (short ? 'py-0.5' : 'py-1') + (completed ? ' opacity-60' : '') + (isDragging ? ' opacity-50 z-30' : '')
      }
      style={{
        background: c.bg,
        borderLeft: `3px solid ${c.fg}`,
        color: 'var(--k-text)',
        transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
        position: 'relative',
      }}
    >
      <div className="flex items-start gap-1">
        <DoneButton done={completed} onToggle={onToggle} color={c.fg} size={short ? 12 : 14} />
        <div className="min-w-0 flex-1">
          <div className={'font-medium ' + fit.title + (completed ? ' line-through' : '')}>
            {task.title}
            {task.recurrence !== 'none' && <Icon name="repeat" size={11} className="inline ml-1 opacity-70 align-[-1px]" />}
          </div>
          {fit.showTime && <div className="opacity-75 truncate">{taskTimeRange(task)}</div>}
        </div>
        {!canHover && (
          <button
            type="button"
            {...listeners}
            {...attributes}
            role="button"
            onClick={(e) => e.stopPropagation()}
            aria-label={`Drag to move ${task.title}`}
            className="flex-shrink-0 touch-none -mr-0.5 opacity-60"
          >
            <Icon name="grip" size={14} />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * A connected-calendar event on the grid (read-only).
 * @param {object} props
 * @param {object} props.event - { id, title, startMin, endMin, calendarName, color }
 * @param {number} props.height
 * @param {(event: object, anchor: HTMLElement) => void} props.onOpen
 */
export function EventChip({ event, height, onOpen }) {
  const short = height < 40
  const fit = chipLines(height)
  const fg = event.color || 'var(--cat-ext)'
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpen(event, e.currentTarget) }}
      title={`${event.title}\n${timeLabel(event.startMin, true)} – ${timeLabel(event.endMin, true)} · ${event.calendarName || 'Calendar'}`}
      className={'h-full w-full text-left rounded-md pl-1.5 pr-1 text-[12px] leading-4 overflow-hidden ' + (short ? 'py-0.5' : 'py-1')}
      style={{ background: 'var(--cat-ext-bg)', borderLeft: `3px solid ${fg}`, color: 'var(--k-text)', outline: '1px solid var(--k-border)', outlineOffset: '-1px' }}
    >
      <div className={'font-medium ' + fit.title}>
        <Icon name="calendar" size={11} className="inline mr-1 opacity-70 align-[-1px]" />
        {event.title}
      </div>
      {fit.showTime && <div className="opacity-75 truncate">{timeLabel(event.startMin, true)} – {timeLabel(event.endMin, true)}</div>}
    </button>
  )
}

/**
 * One-line chip for the "all day" row: a dated task without a time, or an
 * all-day event.
 * @param {object} props
 * @param {object} [props.task]
 * @param {string} [props.iso]
 * @param {boolean} [props.completed]
 * @param {() => void} [props.onToggle]
 * @param {() => void} [props.onEdit]
 * @param {object} [props.event]
 * @param {(event: object, anchor: HTMLElement) => void} [props.onOpenEvent]
 * @param {boolean} props.canHover
 */
export function AllDayChip({ task, iso, completed, onToggle, onEdit, event, onOpenEvent, canHover }) {
  if (event) {
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onOpenEvent(event, e.currentTarget) }}
        className="w-full text-left truncate rounded px-1.5 py-0.5 text-[12px] font-medium"
        style={{ background: 'var(--cat-ext-bg)', borderLeft: `3px solid ${event.color || 'var(--cat-ext)'}` }}
        title={event.title}
      >
        {event.title}
      </button>
    )
  }
  return <AllDayTask task={task} iso={iso} completed={completed} onToggle={onToggle} onEdit={onEdit} canHover={canHover} />
}

/** The draggable task version of AllDayChip. */
function AllDayTask({ task, iso, completed, onToggle, onEdit, canHover }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `${task.id}@${iso}`, data: { task, iso }, attributes: DRAG_ATTRS })
  const recentlyDragged = useRecentDrag()
  const c = catColors(task)
  const dragProps = canHover ? { ...listeners, ...attributes } : {}
  return (
    <div
      ref={setNodeRef}
      {...dragProps}
      onClick={(e) => { e.stopPropagation(); if (!recentlyDragged()) onEdit() }}
      className={'flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] cursor-pointer select-none ' + (completed ? 'opacity-60' : '') + (isDragging ? ' opacity-50' : '')}
      style={{ background: c.bg, borderLeft: `3px solid ${c.fg}`, transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined, position: 'relative', zIndex: isDragging ? 30 : undefined }}
      title={task.title}
    >
      <DoneButton done={completed} onToggle={onToggle} color={c.fg} size={12} />
      <span className={'truncate font-medium flex-1 min-w-0 ' + (completed ? 'line-through' : '')}>{task.title}</span>
      {!canHover && (
        <button type="button" {...listeners} {...attributes} role="button" onClick={(e) => e.stopPropagation()} aria-label={`Drag to move ${task.title}`} className="touch-none opacity-60">
          <Icon name="grip" size={12} />
        </button>
      )}
    </div>
  )
}
