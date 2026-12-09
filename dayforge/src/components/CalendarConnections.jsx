/**
 * =============================================================================
 * FILE: src/components/CalendarConnections.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   ⋮ › Calendar connections (also "Calendars" in the side menu):
 *     1. Show other calendars in DayForge — paste a private calendar link
 *        (Google Calendar's "Secret address in iCal format", or any .ics
 *        link); its events appear on the planner, read-only. Show/hide,
 *        recolor, rename, remove, refresh.
 *     2. Show DayForge in Google Calendar — a private link to add in Google
 *        Calendar under "From URL", with copy, make-a-new-link and turn-off.
 *     3. A note on two-way sync (planned; needs the owner's Google setup).
 *   All data work happens in hooks/useCalendarEvents.js (`calendars` prop).
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Both links are private: the dialog says so next to each.
 *   - Before migration 011 is applied it explains that, instead of failing.
 *   - Clipboard blocked: the link is selected so it can be copied by hand.
 *   - Full screen on phones, a centered card on computers.
 * =============================================================================
 */

import { useEffect, useRef, useState } from 'react'
import Icon from './notes/icons'
import { ConfirmDialog } from './notes/Dialogs'
import { CALENDAR_COLORS } from '../hooks/useCalendarEvents'

/** "Updated 3 min ago" / "Updating…" / the error. */
function statusText(st) {
  if (!st) return 'Not loaded yet'
  if (st.loading) return 'Updating…'
  if (st.error) return st.error
  if (!st.fetchedAt) return ''
  const mins = Math.round((Date.now() - st.fetchedAt) / 60000)
  return mins < 1 ? 'Updated just now' : `Updated ${mins} min ago`
}

/** A section with a heading and an icon. */
function Section({ icon, title, children }) {
  return (
    <section className="py-5 border-t border-[var(--k-border)] first:border-t-0 first:pt-2">
      <h3 className="flex items-center gap-3 text-base font-medium mb-3"><span className="text-[var(--k-muted)]"><Icon name={icon} /></span>{title}</h3>
      <div className="pl-0 sm:pl-9">{children}</div>
    </section>
  )
}

/**
 * @param {object} props
 * @param {ReturnType<import('../hooks/useCalendarEvents').useCalendarEvents>} props.calendars
 * @param {() => void} props.onClose
 */
export default function CalendarConnections({ calendars, onClose }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showHow, setShowHow] = useState(calendars.connections.length === 0)
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(null)

  // Escape closes, wherever the focus is (the confirm handles its own).
  const closeRef = useRef(onClose)
  closeRef.current = confirm ? null : onClose
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && closeRef.current && !e.defaultPrevented) closeRef.current() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  /** Adds the pasted link. */
  async function add(e) {
    e.preventDefault()
    setError('')
    const link = url.trim()
    if (!/^(https|webcal):\/\//i.test(link)) return setError('Paste the whole link, starting with https:// (or webcal://).')
    setBusy(true)
    try {
      await calendars.addConnection({ name: name.trim() || 'Google Calendar', url: link, color: CALENDAR_COLORS[calendars.connections.length % CALENDAR_COLORS.length] })
      setName('')
      setUrl('')
      setShowHow(false)
    } catch (err) {
      setError('Could not add it: ' + (err.message || 'unknown error'))
    } finally {
      setBusy(false)
    }
  }

  /** Runs a change, showing any failure. */
  async function attempt(fn, what) {
    setError('')
    try { await fn() } catch (err) { setError(`Could not ${what}: ${err.message || 'unknown error'}`) }
  }

  /** Copies the DayForge link (selects it if the clipboard is blocked). */
  async function copyFeed(e) {
    const input = e.currentTarget.parentElement.querySelector('input')
    try {
      await navigator.clipboard.writeText(calendars.feedUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      input?.select()
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-[var(--k-scrim)] flex items-stretch sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Calendar connections"
        onClick={(e) => e.stopPropagation()}
        className="k-pop bg-[var(--k-elevated)] text-[var(--k-text)] w-full sm:max-w-xl sm:rounded-xl shadow-[var(--k-shadow-lg)] flex flex-col max-h-full sm:max-h-[88vh]"
      >
        <div className="flex items-center gap-2 px-4 sm:px-6 h-14 flex-shrink-0 border-b border-[var(--k-border)]" style={{ paddingTop: 'env(safe-area-inset-top)', boxSizing: 'content-box' }}>
          <h2 className="flex-1 text-lg font-medium">Calendar connections</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="k-icon-btn"><Icon name="close" /></button>
        </div>

        <div className="overflow-y-auto px-4 sm:px-6 pb-6">
          {error && <p className="mt-4 text-sm text-[var(--k-accent)]">{error}</p>}
          {calendars.setupNeeded ? (
            <p className="text-sm text-[var(--k-muted)] mt-5">
              Calendar connections need a one-time database update first (migration 011 in Supabase). After it's run, use ⋮ › Refresh app.
            </p>
          ) : (
            <>
              <Section icon="calendar" title="Show other calendars in DayForge">
                <p className="text-sm text-[var(--k-muted)] mb-3">Events appear on your planner next to your tasks. They're read-only here; change them in their own calendar.</p>
                {calendars.connections.length > 0 && (
                  <ul className="mb-4 divide-y divide-[var(--k-border)] border border-[var(--k-border)] rounded-lg">
                    {calendars.connections.map((c, i) => {
                      const st = calendars.status[c.id]
                      const color = c.color || CALENDAR_COLORS[i % CALENDAR_COLORS.length]
                      return (
                        <li key={c.id} className="flex items-center gap-2 px-3 py-2.5" data-calendar-connection={c.id}>
                          <input
                            type="checkbox"
                            checked={c.enabled}
                            onChange={(e) => attempt(() => calendars.updateConnection(c.id, { enabled: e.target.checked }), 'change it')}
                            aria-label={`Show ${c.name}`}
                            className="w-4 h-4 flex-shrink-0"
                            style={{ accentColor: color }}
                          />
                          <button
                            type="button"
                            title="Change color"
                            aria-label={`Change the color of ${c.name}`}
                            onClick={() => attempt(() => calendars.updateConnection(c.id, { color: CALENDAR_COLORS[(CALENDAR_COLORS.indexOf(color) + 1) % CALENDAR_COLORS.length] }), 'change the color')}
                            className="w-4 h-4 rounded-full flex-shrink-0"
                            style={{ background: color }}
                          />
                          <div className="flex-1 min-w-0">
                            <input
                              defaultValue={c.name}
                              aria-label={`Name of ${c.name}`}
                              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.name) attempt(() => calendars.updateConnection(c.id, { name: v }), 'rename it') }}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                              className="w-full bg-transparent text-sm font-medium outline-none"
                            />
                            <p className={'text-xs truncate ' + (st?.error ? 'text-[var(--k-accent)]' : 'text-[var(--k-muted)]')}>{statusText(st)}</p>
                          </div>
                          <button type="button" onClick={() => calendars.refresh()} aria-label={`Refresh ${c.name}`} title="Refresh" className="k-icon-btn k-icon-btn--sm"><Icon name="restore" size={18} /></button>
                          <button
                            type="button"
                            onClick={() => setConfirm({ message: `Remove "${c.name}" from DayForge? Its events stop showing here; the calendar itself isn't changed.`, label: 'Remove', run: () => calendars.removeConnection(c.id) })}
                            aria-label={`Remove ${c.name}`}
                            title="Remove"
                            className="k-icon-btn k-icon-btn--sm"
                          >
                            <Icon name="trash" size={18} />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                <form onSubmit={add} className="space-y-2" aria-label="Add a calendar">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Name (e.g. Work calendar)"
                    aria-label="Calendar name"
                    maxLength={60}
                    className="w-full h-10 px-3 rounded-md bg-transparent border border-[var(--k-border)] text-sm outline-none focus:border-[var(--k-accent)]"
                  />
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="Paste the secret iCal link"
                    aria-label="Calendar link"
                    autoComplete="off"
                    className="w-full h-10 px-3 rounded-md bg-transparent border border-[var(--k-border)] text-sm outline-none focus:border-[var(--k-accent)]"
                  />
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => setShowHow((s) => !s)} className="text-sm text-[var(--k-muted)] hover:text-[var(--k-text)]" aria-expanded={showHow}>
                      {showHow ? 'Hide how to find it' : 'Where do I find this link?'}
                    </button>
                    <div className="flex-1" />
                    <button type="submit" disabled={busy || !url.trim()} className="h-9 px-5 rounded-full text-sm font-medium bg-[var(--color-ember)] text-white disabled:opacity-40">
                      {busy ? 'Adding…' : 'Add calendar'}
                    </button>
                  </div>
                </form>
                {showHow && (
                  <ol className="mt-3 text-sm space-y-1.5 list-decimal pl-5 text-[var(--k-text)]">
                    <li>On a computer, open <b>Google Calendar</b>, then the gear › <b>Settings</b>.</li>
                    <li>On the left, under <b>Settings for my calendars</b>, click the calendar to show.</li>
                    <li>Scroll to <b>Integrate calendar</b> and copy <b>Secret address in iCal format</b>.</li>
                    <li>Paste it above and click <b>Add calendar</b>. Repeat for each calendar you want.</li>
                  </ol>
                )}
                <p className="text-xs text-[var(--k-muted)] mt-3">Keep that link private: anyone with it can see the calendar. DayForge keeps it in your account only. It updates when you open DayForge and every 15 minutes.</p>
              </Section>

              <Section icon="link" title="Show DayForge in Google Calendar">
                <p className="text-sm text-[var(--k-muted)] mb-3">Your timed tasks (not pinned or unscheduled ones) appear in Google Calendar as a separate calendar you can show or hide.</p>
                {calendars.hasFeed ? (
                  <>
                    <div className="flex items-center gap-2">
                      <input readOnly value={calendars.feedUrl} aria-label="Your DayForge calendar link" onFocus={(e) => e.target.select()} className="flex-1 min-w-0 h-10 px-3 rounded-md bg-[var(--k-hover)] text-xs outline-none" />
                      <button type="button" onClick={copyFeed} className="h-10 px-4 rounded-md border border-[var(--k-border)] text-sm font-medium hover:bg-[var(--k-hover)]">{copied ? 'Copied' : 'Copy'}</button>
                    </div>
                    <ol className="mt-3 text-sm space-y-1.5 list-decimal pl-5">
                      <li>In Google Calendar on a computer, next to <b>Other calendars</b>, click <b>+</b> › <b>From URL</b>.</li>
                      <li>Paste the link and click <b>Add calendar</b>.</li>
                    </ol>
                    <p className="text-xs text-[var(--k-muted)] mt-3">Google checks the link on its own schedule, usually every few hours (sometimes up to a day), so changes show up there later. Keep the link private.</p>
                    <div className="flex gap-2 mt-3">
                      <button type="button" onClick={() => setConfirm({ message: 'Make a new link? The current one stops working, so anywhere you added it needs the new one.', label: 'New link', run: calendars.resetFeed })} className="h-9 px-4 rounded-md text-sm hover:bg-[var(--k-hover)]">Make a new link</button>
                      <button type="button" onClick={() => setConfirm({ message: 'Turn off the DayForge link? Google Calendar stops getting updates from it.', label: 'Turn off', run: calendars.removeFeed })} className="h-9 px-4 rounded-md text-sm hover:bg-[var(--k-hover)]">Turn off</button>
                    </div>
                  </>
                ) : (
                  <button type="button" onClick={() => attempt(calendars.createFeed, 'create the link')} className="h-9 px-5 rounded-full text-sm font-medium border border-[var(--k-border)] hover:bg-[var(--k-hover)]">
                    Create my private link
                  </button>
                )}
              </Section>

              <Section icon="repeat" title="Two-way sync with Google (coming)">
                <p className="text-sm text-[var(--k-muted)]">Edit in either place and both update right away, by signing in with Google. This needs a one-time Google Cloud setup by the DayForge owner first; until then, the two links above cover showing each calendar in the other.</p>
              </Section>
            </>
          )}
        </div>
      </div>
      {confirm && (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel={confirm.label}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => { const run = confirm.run; setConfirm(null); await attempt(run, 'do that') }}
        />
      )}
    </div>
  )
}
