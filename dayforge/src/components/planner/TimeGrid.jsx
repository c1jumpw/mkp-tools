/**
 * =============================================================================
 * FILE: src/components/planner/TimeGrid.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The calendar body for the Day and Week views (replaces Timeline.jsx):
 *   one column per day, a full 24-hour grid, an "all day" row on top, task
 *   blocks and connected-calendar events laid side by side when they
 *   overlap, and a red line at the current time.
 *
 * INTERACTIONS
 *   - Click/tap an empty half hour -> onSlotClick(iso, 'HH:MM') (new task there).
 *   - Drag a task onto an hour cell (drop id "slot:<iso>:<hour>") or onto a
 *     day's all-day cell ("day:<iso>"); Dashboard's onDragEnd does the rest.
 *   - Click a day's header (week view) -> onPickDay(date).
 *   - On opening (and when `scrollKey` changes) it scrolls to just before
 *     the current time on today, or to the first task / 8 AM on other days.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Overlap lanes come from lib/timelineLayout.js; events are laid out with
 *     tasks so neither covers the other.
 *   - The header and all-day rows reserve the same scrollbar gutter as the
 *     scrolling body so the columns line up.
 *   - The now-line updates every 30 seconds.
 * =============================================================================
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { TaskChip, EventChip, AllDayChip } from './TaskChip'
import { layoutTasks } from '../../lib/timelineLayout'
import { toISODate, isSameDay, minutesOfDay, hhmm, hourLabel } from '../../lib/calendarDates'
import { timeToMinutes } from '../../lib/recurrence'

export const HOUR_PX = 48
const MIN_PX = HOUR_PX / 60
const MIN_BLOCK_PX = 22
const HOURS = Array.from({ length: 24 }, (_, h) => h)

/** One droppable, clickable hour cell (two half-hour click targets). */
function HourCell({ iso, hour, onSlotClick }) {
  const { setNodeRef, isOver } = useDroppable({ id: `slot:${iso}:${hour}`, data: { iso, hour } })
  return (
    <div
      ref={setNodeRef}
      data-slot={`${iso}T${String(hour).padStart(2, '0')}`}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const half = e.clientY - rect.top >= rect.height / 2 ? 30 : 0
        onSlotClick(iso, hhmm(hour * 60 + half))
      }}
      className={'absolute left-0 right-0 border-t border-[var(--k-border)] cursor-cell transition-colors ' + (isOver ? 'bg-[var(--k-press)]' : 'hover:bg-[var(--k-hover)]')}
      style={{ top: hour * HOUR_PX, height: HOUR_PX, borderTopColor: hour === 0 ? 'transparent' : undefined }}
    />
  )
}

/** A day's all-day cell: dated tasks without a time, and all-day events. */
function AllDayCell({ iso, items, events, canHover, isCompletedOn, onToggle, onEditTask, onEventClick }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${iso}`, data: { iso } })
  return (
    <div
      ref={setNodeRef}
      data-allday={iso}
      className={'flex-1 min-w-0 border-l border-[var(--k-border)] px-0.5 py-0.5 space-y-0.5 min-h-[26px] ' + (isOver ? 'bg-[var(--k-hover)]' : '')}
    >
      {events.map((ev) => <AllDayChip key={ev.id} event={ev} onOpenEvent={onEventClick} canHover={canHover} />)}
      {items.map((t) => (
        <AllDayChip
          key={t.id}
          task={t}
          iso={iso}
          canHover={canHover}
          completed={isCompletedOn(t, iso)}
          onToggle={() => onToggle(t, iso)}
          onEdit={() => onEditTask(t)}
        />
      ))}
    </div>
  )
}

/**
 * @param {object} props
 * @param {Date[]} props.dates - 1 (day) or 7 (week) days.
 * @param {Object<string, object[]>} props.timedByIso - tasks with a time, per ISO day.
 * @param {Object<string, object[]>} props.untimedByIso - dated tasks without a time.
 * @param {Object<string, {timed: object[], allDay: object[]}>} [props.eventsByIso] - connected-calendar events.
 * @param {(task: object, iso: string) => boolean} props.isCompletedOn
 * @param {(task: object, iso: string) => void} props.onToggle
 * @param {(task: object) => void} props.onEditTask
 * @param {(iso: string, time: string) => void} props.onSlotClick
 * @param {(event: object, anchor: HTMLElement) => void} props.onEventClick
 * @param {(date: Date) => void} props.onPickDay
 * @param {boolean} props.canHover
 * @param {boolean} props.showHeader - day names above the columns.
 * @param {string} props.scrollKey - changing it re-runs the initial scroll.
 */
export default function TimeGrid({
  dates, timedByIso, untimedByIso, eventsByIso = {}, isCompletedOn, onToggle, onEditTask,
  onSlotClick, onEventClick, onPickDay, canHover, showHeader, scrollKey,
}) {
  const scrollRef = useRef(null)
  const [now, setNow] = useState(() => new Date())

  // Keep the now-line current.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  // Initial scroll: just before now on today, else the first task or 8 AM.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const today = dates.find((d) => isSameDay(d, new Date()))
    let target
    if (today) {
      target = minutesOfDay(new Date()) - 90
    } else {
      const starts = dates.flatMap((d) => (timedByIso[toISODate(d)] || []).map((t) => timeToMinutes(t.start_time)))
      target = (starts.length ? Math.min(...starts) : 8 * 60) - 30
    }
    el.scrollTop = Math.max(0, target * MIN_PX)
    // Only when the view changes, not on every data refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollKey])

  const gutter = 'w-12 sm:w-14 flex-shrink-0'

  return (
    <div className="flex flex-col h-full min-h-0">
      {showHeader && (
        <div className="flex overflow-y-hidden [scrollbar-gutter:stable] flex-shrink-0">
          <div className={gutter} />
          {dates.map((d) => {
            const isToday = isSameDay(d, now)
            return (
              <button
                key={toISODate(d)}
                type="button"
                onClick={() => onPickDay(d)}
                className="flex-1 min-w-0 flex flex-col items-center pt-2 pb-1 group"
                aria-label={d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
              >
                <span className={'text-[11px] font-medium uppercase tracking-wide ' + (isToday ? 'text-[var(--color-ember)]' : 'text-[var(--k-muted)]')}>
                  {d.toLocaleDateString(undefined, { weekday: 'short' })}
                </span>
                <span
                  className={
                    'mt-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[22px] transition-colors ' +
                    (isToday ? 'bg-[var(--color-ember)] text-white' : 'group-hover:bg-[var(--k-hover)]')
                  }
                >
                  {d.getDate()}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* All-day row */}
      <div className="flex overflow-y-hidden [scrollbar-gutter:stable] flex-shrink-0 border-b border-[var(--k-border)]">
        <div className={gutter + ' text-[10px] text-[var(--k-muted)] text-right pr-2 pt-1.5'}>all day</div>
        {dates.map((d) => {
          const iso = toISODate(d)
          return (
            <AllDayCell
              key={iso}
              iso={iso}
              items={untimedByIso[iso] || []}
              events={eventsByIso[iso]?.allDay || []}
              canHover={canHover}
              isCompletedOn={isCompletedOn}
              onToggle={onToggle}
              onEditTask={onEditTask}
              onEventClick={onEventClick}
            />
          )
        })}
      </div>

      {/* Hours */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]" data-timegrid>
        <div className="flex relative" style={{ height: 24 * HOUR_PX }}>
          <div className={gutter + ' relative'}>
            {HOURS.slice(1).map((h) => (
              <div key={h} className="absolute right-2 -translate-y-1/2 text-[10px] text-[var(--k-muted)] whitespace-nowrap" style={{ top: h * HOUR_PX }}>
                {hourLabel(h)}
              </div>
            ))}
          </div>
          {dates.map((d) => {
            const iso = toISODate(d)
            const tasks = timedByIso[iso] || []
            const events = eventsByIso[iso]?.timed || []
            // Lay tasks and events out together so they share lanes.
            const items = [
              ...tasks,
              ...events.map((ev) => ({ id: `ev:${ev.id}`, start_time: hhmm(ev.startMin), duration_minutes: Math.max(15, ev.endMin - ev.startMin), __event: ev })),
            ]
            const positioned = layoutTasks(items)
            const isToday = isSameDay(d, now)
            return (
              <div key={iso} className="relative flex-1 min-w-0 border-l border-[var(--k-border)]" data-day={iso}>
                {HOURS.map((h) => <HourCell key={h} iso={iso} hour={h} onSlotClick={onSlotClick} />)}
                {positioned.map(({ task: item, startMin, endMin, lane, lanesInCluster }) => {
                  const top = startMin * MIN_PX
                  const height = Math.max(MIN_BLOCK_PX, (endMin - startMin) * MIN_PX - 2)
                  const width = 100 / lanesInCluster
                  return (
                    <div
                      key={item.id}
                      className="absolute pr-1 z-10"
                      style={{ top: top + 1, height, left: `calc(${lane * width}% + 1px)`, width: `calc(${width}% - 2px)` }}
                    >
                      {item.__event ? (
                        <EventChip event={item.__event} height={height} onOpen={onEventClick} />
                      ) : (
                        <TaskChip
                          task={item}
                          iso={iso}
                          height={height}
                          canHover={canHover}
                          completed={isCompletedOn(item, iso)}
                          onToggle={() => onToggle(item, iso)}
                          onEdit={() => onEditTask(item)}
                        />
                      )}
                    </div>
                  )
                })}
                {isToday && (
                  <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: minutesOfDay(now) * MIN_PX }} aria-hidden="true" data-now-line>
                    <div className="h-[2px] bg-[var(--k-now)]" />
                    <div className="absolute -left-[6px] -top-[5px] w-3 h-3 rounded-full bg-[var(--k-now)]" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
