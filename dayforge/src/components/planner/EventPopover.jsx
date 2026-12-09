/**
 * =============================================================================
 * FILE: src/components/planner/EventPopover.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Details of a connected-calendar event (Google etc.), shown when it's
 *   clicked on the planner: title, day and time, place, which calendar,
 *   and its description. Read-only — change it in its own calendar.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Long descriptions are cut to 8 lines; links in them are clickable.
 *   - An event link (URL property) is shown when the feed provides one.
 * =============================================================================
 */

import Icon from '../notes/icons'
import { Popover } from '../notes/Popovers'
import { linkifyText } from '../../lib/linkify'

/** "Wed, Dec 9 · 9:00 – 9:30 AM", or "… · All day". */
function whenText(event) {
  const day = event.start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  if (event.allDay) return `${day} · All day`
  const t = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${day} · ${t(event.start)} – ${t(event.end)}`
}

/**
 * @param {object} props
 * @param {object} props.event
 * @param {HTMLElement} props.anchor
 * @param {() => void} props.onClose
 */
export default function EventPopover({ event, anchor, onClose }) {
  return (
    <Popover anchor={anchor} onClose={onClose} label={event.title}>
      <div className="w-[320px] max-w-[calc(100vw-16px)] p-4 pr-3">
        <div className="flex items-start gap-3">
          <span className="mt-1.5 w-3 h-3 rounded-sm flex-shrink-0" style={{ background: event.color || 'var(--cat-ext)' }} />
          <div className="flex-1 min-w-0">
            <h3 className="text-lg leading-6 break-words">{event.title}</h3>
            <p className="text-sm text-[var(--k-muted)] mt-0.5">{whenText(event)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="k-icon-btn k-icon-btn--sm -mt-1"><Icon name="close" size={18} /></button>
        </div>
        {event.location && (
          <p className="text-sm mt-3 flex gap-3"><span className="text-[var(--k-muted)] w-3" aria-hidden="true">⌖</span><span className="break-words min-w-0">{linkifyText(event.location)}</span></p>
        )}
        <p className="text-sm mt-2 flex gap-3 text-[var(--k-muted)]"><Icon name="calendar" size={14} /><span>{event.calendarName || 'Connected calendar'} · read-only</span></p>
        {event.description && (
          <p className="text-sm mt-3 whitespace-pre-wrap break-words line-clamp-[8]">{linkifyText(event.description)}</p>
        )}
        {event.url && (
          <a href={event.url} target="_blank" rel="noreferrer" className="inline-block text-sm mt-3">Open event</a>
        )}
      </div>
    </Popover>
  )
}
