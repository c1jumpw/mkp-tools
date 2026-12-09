/**
 * =============================================================================
 * FILE: src/components/planner/SidePanel.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The planner's right-hand panel (the "Unscheduled" tab on a phone). It
 *   replaces the old Quick add, Pinned and Tray boxes with:
 *     - AddTaskBox: one "Add a task…" box. One task per line (paste a list
 *       to add several), Personal/Work, To-do/Reminder/Event, and a pin
 *       toggle that sends them to Pinned instead of Unscheduled.
 *     - Pinned: reminders that stay in view, no time slot.
 *     - Unscheduled: tasks without a date (drop a calendar block here to
 *       unschedule it; drag one onto the calendar to give it a time).
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Pinned reminders toggle their own `completed` flag (as before);
 *     unscheduled tasks use the per-day completion for the shown day.
 *   - The drop zone id stays 'tray' (Dashboard's drag handler expects it).
 *   - Clear all asks first (ConfirmDialog) and can't be undone.
 *   - Rows drag by the whole row with a mouse, by the grip on touch screens.
 * =============================================================================
 */

import { useState } from 'react'
import { useDraggable, useDroppable } from '@dnd-kit/core'
import Icon from '../notes/icons'
import { ConfirmDialog } from '../notes/Dialogs'
import { linkifyText } from '../../lib/linkify'
import { catColors } from '../../lib/taskDisplay'

// The draggable block is a group (it holds real buttons), not one big button.
const DRAG_ATTRS = { role: 'group', roleDescription: 'draggable task' }

const TYPES = [
  { key: 'todo', label: 'To-do' },
  { key: 'reminder', label: 'Reminder' },
  { key: 'event', label: 'Event' },
]

/** Small rounded toggle chip. */
function Chip({ on, onClick, children, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      className={
        'h-7 px-2.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ' +
        (on ? 'bg-[var(--k-selected)] border-transparent text-[var(--k-text)]' : 'border-[var(--k-border)] text-[var(--k-muted)] hover:bg-[var(--k-hover)]')
      }
    >
      {children}
    </button>
  )
}

/**
 * "Add a task…": one line per task.
 * @param {object} props
 * @param {(rows: object[], pinned: boolean) => Promise<void>} props.onAdd
 */
export function AddTaskBox({ onAdd }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState('personal')
  const [type, setType] = useState('todo')
  const [pinned, setPinned] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  /** Adds every non-empty line as a task. */
  async function submit() {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length || busy) return
    setBusy(true)
    setError('')
    try {
      await onAdd(lines.map((title) => ({ title, category, type })), pinned)
      setText('')
    } catch (err) {
      setError('Could not add: ' + (err.message || 'unknown error'))
    } finally {
      setBusy(false)
    }
  }

  const expanded = open || !!text
  return (
    <div
      className={'rounded-lg border border-[var(--k-border)] bg-[var(--k-bg)] ' + (expanded ? 'shadow-[var(--k-shadow)]' : '')}
      onFocus={() => setOpen(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
    >
      <div className="flex items-start gap-2 px-3 py-2.5">
        <span className="text-[var(--color-ember)] mt-0.5"><Icon name="plus" size={20} /></span>
        <textarea
          value={text}
          rows={expanded ? Math.min(6, Math.max(2, text.split('\n').length)) : 1}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() }
          }}
          placeholder={pinned ? 'Pin a reminder…' : 'Add a task…'}
          aria-label="Add a task"
          className="flex-1 min-w-0 bg-transparent outline-none resize-none text-[15px] leading-6"
        />
      </div>
      {expanded && (
        <div className="px-3 pb-2.5 space-y-2">
          <p className="text-[11px] text-[var(--k-muted)]">Enter adds it. Paste a list to add one task per line.</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip on={category === 'personal'} onClick={() => setCategory('personal')}>
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--cat-personal)' }} /> Personal
            </Chip>
            <Chip on={category === 'work'} onClick={() => setCategory('work')}>
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--cat-work)' }} /> Work
            </Chip>
            <span className="w-px h-5 bg-[var(--k-border)] mx-0.5" aria-hidden="true" />
            {TYPES.map((t) => (
              <Chip key={t.key} on={type === t.key} onClick={() => setType(t.key)}>{t.label}</Chip>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Chip on={pinned} onClick={() => setPinned((p) => !p)} label="Pin it (always in view, no time)">
              <Icon name="pin" size={14} filled={pinned} /> Pin
            </Chip>
            <div className="flex-1" />
            <button
              type="button"
              onClick={submit}
              disabled={busy || !text.trim()}
              className="h-8 px-4 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white disabled:opacity-40"
            >
              {pinned ? 'Pin' : 'Add'}
            </button>
          </div>
          {error && <p className="text-xs text-[var(--k-accent)]">{error}</p>}
        </div>
      )}
    </div>
  )
}

/**
 * A task as a list row (Pinned / Unscheduled).
 * @param {object} props
 * @param {object} props.task
 * @param {boolean} props.done
 * @param {() => void} props.onToggle
 * @param {() => void} props.onEdit
 * @param {() => void} props.onDelete
 * @param {boolean} props.draggable
 * @param {boolean} props.canHover
 */
export function TaskRow({ task, done, onToggle, onEdit, onDelete, draggable, canHover }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `${task.id}@row`,
    data: { task },
    disabled: !draggable,
    attributes: DRAG_ATTRS,
  })
  const c = catColors(task)
  const dragAll = draggable && canHover ? { ...listeners, ...attributes } : {}
  return (
    <div
      ref={setNodeRef}
      {...dragAll}
      onClick={onEdit}
      data-task-row={task.id}
      className={'group flex items-start gap-2.5 px-2 py-2 rounded-lg cursor-pointer hover:bg-[var(--k-hover)] ' + (isDragging ? 'opacity-50 relative z-30 bg-[var(--k-elevated)] shadow-[var(--k-shadow)]' : '')}
      style={{ transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined }}
    >
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onToggle() }}
        aria-label={done ? 'Mark not done' : 'Mark done'}
        className="mt-0.5 w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center flex-shrink-0"
        style={{ borderColor: c.fg, background: done ? c.fg : 'transparent' }}
      >
        {done && <span style={{ color: 'var(--k-bg)' }}><Icon name="check" size={12} /></span>}
      </button>
      <div className="flex-1 min-w-0">
        <div className={'text-sm leading-5 break-words ' + (done ? 'line-through text-[var(--k-muted)]' : '')}>{linkifyText(task.title)}</div>
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--k-muted)] mt-0.5">
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.fg }} />
          <span className="capitalize">{task.category}</span>
          {task.type !== 'todo' && <span>· {task.type === 'reminder' ? 'Reminder' : 'Event'}</span>}
          {task.recurrence !== 'none' && <Icon name="repeat" size={11} />}
        </div>
      </div>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onDelete() }}
        aria-label={`Delete ${task.title}`}
        title="Delete"
        className={'k-icon-btn k-icon-btn--sm -my-1 ' + (canHover ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100' : '')}
      >
        <Icon name="trash" size={16} />
      </button>
      {draggable && !canHover && (
        <button type="button" {...listeners} {...attributes} role="button" onClick={(e) => e.stopPropagation()} aria-label={`Drag ${task.title}`} className="touch-none k-icon-btn k-icon-btn--sm -my-1">
          <Icon name="grip" size={16} />
        </button>
      )}
    </div>
  )
}

/** Section heading with a count and a Clear all action. */
function SectionHead({ title, count, onClear, clearLabel }) {
  return (
    <div className="flex items-center gap-2 px-2 pt-4 pb-1">
      <h2 className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--k-muted)]">{title}</h2>
      {count > 0 && <span className="text-[11px] text-[var(--k-muted)]">{count}</span>}
      <div className="flex-1" />
      {count > 0 && (
        <button type="button" onClick={onClear} className="text-xs text-[var(--k-muted)] hover:text-[var(--k-text)] px-2 py-1 rounded hover:bg-[var(--k-hover)]">
          {clearLabel}
        </button>
      )}
    </div>
  )
}

/**
 * @param {object} props
 * @param {object[]} props.pinned
 * @param {object[]} props.unscheduled
 * @param {string} props.dateISO - day used for unscheduled completion ticks.
 * @param {(task: object, iso: string) => boolean} props.isCompletedOn
 * @param {(task: object, iso: string) => void} props.onToggleDay
 * @param {(task: object) => void} props.onTogglePinned
 * @param {(task: object) => void} props.onEdit
 * @param {(task: object) => void} props.onDelete
 * @param {(rows: object[], pinned: boolean) => Promise<void>} props.onAdd
 * @param {() => Promise<void>} props.onClearPinned
 * @param {() => Promise<void>} props.onClearUnscheduled
 * @param {boolean} props.canHover
 * @param {boolean} [props.allowDrag=true] - false on the phone tab (no calendar beside it to drop on).
 */
export default function SidePanel({
  pinned, unscheduled, dateISO, isCompletedOn, onToggleDay, onTogglePinned, onEdit, onDelete, onAdd,
  onClearPinned, onClearUnscheduled, canHover, allowDrag = true,
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'tray' })
  const [confirm, setConfirm] = useState(null)
  const [deleting, setDeleting] = useState(null)

  return (
    <div className="h-full overflow-y-auto px-3 pb-24 pt-3" data-side-panel>
      <AddTaskBox onAdd={onAdd} />

      <SectionHead
        title="Pinned"
        count={pinned.length}
        clearLabel="Clear all"
        onClear={() => setConfirm({ message: `Remove all ${pinned.length} pinned reminder${pinned.length === 1 ? '' : 's'}? This can't be undone.`, run: onClearPinned })}
      />
      {pinned.length === 0 ? (
        <p className="text-xs text-[var(--k-muted)] px-2 pb-2">Nothing pinned. Turn on Pin when adding to keep a reminder in view.</p>
      ) : (
        pinned.map((t) => (
          <TaskRow key={t.id} task={t} done={!!t.completed} onToggle={() => onTogglePinned(t)} onEdit={() => onEdit(t)} onDelete={() => setDeleting(t)} draggable={false} canHover={canHover} />
        ))
      )}

      <div ref={setNodeRef} data-drop="tray" className={'rounded-xl mt-1 pb-2 transition-colors ' + (isOver ? 'bg-[var(--k-press)]' : '')}>
        <SectionHead
          title="Unscheduled"
          count={unscheduled.length}
          clearLabel="Clear all"
          onClear={() => setConfirm({ message: `Remove all ${unscheduled.length} unscheduled task${unscheduled.length === 1 ? '' : 's'}? This can't be undone.`, run: onClearUnscheduled })}
        />
        {unscheduled.length === 0 ? (
          <p className="text-xs text-[var(--k-muted)] px-2 pb-3">
            Nothing waiting. Tasks without a date land here; drag one onto the calendar to give it a time.
          </p>
        ) : (
          unscheduled.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              done={isCompletedOn(t, dateISO)}
              onToggle={() => onToggleDay(t, dateISO)}
              onEdit={() => onEdit(t)}
              onDelete={() => setDeleting(t)}
              draggable={allowDrag}
              canHover={canHover}
            />
          ))
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel="Remove"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => { const run = confirm.run; setConfirm(null); await run() }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          message={`Delete "${deleting.title}"? This can't be undone.`}
          confirmLabel="Delete"
          onCancel={() => setDeleting(null)}
          onConfirm={async () => { const t = deleting; setDeleting(null); await onDelete(t) }}
        />
      )}
    </div>
  )
}
