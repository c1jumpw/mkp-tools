/**
 * =============================================================================
 * FILE: src/components/planner/TopBar.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The planner's top bar and its ⋮ account menu.
 *   Computer: ☰ · DayForge · Today ‹ › · the day or week shown · Day/Week ·
 *   Unscheduled panel · light/dark · ⋮.
 *   Phone: ☰ · month (tap for a date picker) · Today · light/dark · ⋮.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - The ⋮ button keeps the accessible name "Account menu" and the menu
 *     keeps its item names (the guide and tests point at them).
 *   - Admin shows only for admins (role from useRole).
 *   - Help & guide is a real link so it opens like any page.
 * =============================================================================
 */

import { useState } from 'react'
import Icon from '../notes/icons'
import { ForgeMark } from '../notes/NotesSidebar'
import { Popover } from '../notes/Popovers'
import { MiniMonth } from './Navigation'

/** Menu entry inside the ⋮ popover. */
function MenuItem({ children, onClick, href, sub, danger }) {
  const cls = 'block w-full text-left px-4 py-2.5 text-sm hover:bg-[var(--k-hover)] ' + (danger ? 'text-[var(--color-ember)]' : '')
  const inner = (
    <>
      {children}
      {sub && <span className="block text-[11px] text-[var(--k-muted)]">{sub}</span>}
    </>
  )
  if (href) return <a role="menuitem" href={href} className={cls + ' no-underline'} style={{ textDecoration: 'none' }}>{inner}</a>
  return <button type="button" role="menuitem" onClick={onClick} className={cls}>{inner}</button>
}

/**
 * ⋮ account menu.
 * @param {object} props
 * @param {string|null} props.role
 * @param {{account: () => void, calendars: () => void, admin: () => void, refresh: () => void, tour: () => void, signOut: () => void}} props.actions
 */
export function AccountMenu({ role, actions }) {
  const [anchor, setAnchor] = useState(null)
  const run = (fn) => () => { setAnchor(null); fn() }
  return (
    <>
      <button
        type="button"
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        aria-label="Account menu"
        aria-expanded={!!anchor}
        title="Account menu"
        className="k-icon-btn"
      >
        <Icon name="more" />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} align="end" role="menu" label="Account menu">
          <div className="py-1.5 w-60">
            <MenuItem onClick={run(actions.account)}>Account settings</MenuItem>
            <MenuItem onClick={run(actions.calendars)} sub="Google Calendar and other calendars">Calendar connections</MenuItem>
            {role === 'admin' && <MenuItem onClick={run(actions.admin)} sub="Change log · admins">Admin</MenuItem>}
            <MenuItem onClick={run(actions.refresh)}>↻ Refresh app</MenuItem>
            <MenuItem onClick={run(actions.tour)}>Getting started tour</MenuItem>
            <MenuItem href="/guide/index.html">? Help &amp; guide</MenuItem>
            <div className="h-px bg-[var(--k-border)] my-1" />
            <MenuItem onClick={run(actions.signOut)} danger>Sign out</MenuItem>
          </div>
        </Popover>
      )}
    </>
  )
}

/**
 * @param {object} props
 * @param {boolean} props.narrow - phone layout.
 * @param {string} props.title - the day or week shown.
 * @param {Date} props.selected
 * @param {'day'|'week'} props.view
 * @param {(v: 'day'|'week') => void} props.onView
 * @param {() => void} props.onToday
 * @param {() => void} props.onPrev
 * @param {() => void} props.onNext
 * @param {(date: Date) => void} props.onPickDate
 * @param {() => void} props.onMenu - ☰
 * @param {'dark'|'light'} props.theme
 * @param {() => void} props.onToggleTheme
 * @param {boolean} props.showPanelToggle
 * @param {boolean} props.panelOpen
 * @param {() => void} props.onTogglePanel
 * @param {number} props.unscheduledCount
 * @param {React.ReactNode} props.accountMenu
 */
export default function TopBar({
  narrow, title, selected, view, onView, onToday, onPrev, onNext, onPickDate, onMenu, theme, onToggleTheme,
  showPanelToggle, panelOpen, onTogglePanel, unscheduledCount, accountMenu,
}) {
  const [pickerAnchor, setPickerAnchor] = useState(null)
  const themeButton = (
    <button
      type="button"
      onClick={onToggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      className="k-icon-btn"
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  )

  if (narrow) {
    return (
      <header className="flex items-center gap-0.5 px-1 h-14 flex-shrink-0" style={{ paddingTop: 'env(safe-area-inset-top)', boxSizing: 'content-box' }}>
        <button type="button" onClick={onMenu} aria-label="Main menu" title="Main menu" className="k-icon-btn"><Icon name="menu" /></button>
        <button
          type="button"
          onClick={(e) => setPickerAnchor(pickerAnchor ? null : e.currentTarget)}
          aria-label="Pick a date"
          className="flex items-center gap-1 px-2 h-10 rounded-full hover:bg-[var(--k-hover)] min-w-0"
        >
          <span className="text-lg font-medium truncate">{selected.toLocaleDateString(undefined, { month: 'long' })}</span>
          <Icon name="chevDown" size={18} />
        </button>
        <div className="flex-1" />
        <button type="button" onClick={onToday} aria-label="Today" title="Today" className="k-icon-btn relative">
          <Icon name="calendar" />
          <span className="absolute text-[9px] font-semibold mt-[5px]">{new Date().getDate()}</span>
        </button>
        {themeButton}
        {accountMenu}
        {pickerAnchor && (
          <Popover anchor={pickerAnchor} onClose={() => setPickerAnchor(null)} label="Pick a date">
            <div className="py-3 w-[280px]">
              <MiniMonth selected={selected} onPick={(d) => { onPickDate(d); setPickerAnchor(null) }} />
            </div>
          </Popover>
        )}
      </header>
    )
  }

  return (
    <header className="flex items-center gap-1 px-2 h-16 border-b border-[var(--k-border)] flex-shrink-0">
      <button type="button" onClick={onMenu} aria-label="Main menu" title="Main menu" className="k-icon-btn w-12 h-12"><Icon name="menu" size={22} /></button>
      <div className="flex items-center gap-2 pl-1 pr-6">
        <ForgeMark size={34} />
        <span className="[font-family:var(--font-display)] text-[22px] tracking-wide uppercase hidden lg:inline">DayForge</span>
      </div>
      <button type="button" onClick={onToday} className="h-9 px-4 rounded-md border border-[var(--k-border)] text-sm font-medium hover:bg-[var(--k-hover)] mr-2">
        Today
      </button>
      <button type="button" onClick={onPrev} aria-label={view === 'week' ? 'Previous week' : 'Previous day'} title={view === 'week' ? 'Previous week' : 'Previous day'} className="k-icon-btn"><Icon name="chevLeft" /></button>
      <button type="button" onClick={onNext} aria-label={view === 'week' ? 'Next week' : 'Next day'} title={view === 'week' ? 'Next week' : 'Next day'} className="k-icon-btn"><Icon name="chevRight" /></button>
      <h1 className="text-[20px] ml-2 truncate min-w-0" data-view-title>{title}</h1>
      <div className="flex-1" />
      <div role="group" aria-label="View" className="flex rounded-md border border-[var(--k-border)] overflow-hidden mr-1">
        {['day', 'week'].map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onView(v)}
            aria-pressed={view === v}
            className={'h-9 px-3.5 text-sm font-medium ' + (view === v ? 'bg-[var(--k-selected)]' : 'hover:bg-[var(--k-hover)]')}
          >
            {v === 'day' ? 'Day' : 'Week'}
          </button>
        ))}
      </div>
      {showPanelToggle && (
        <button
          type="button"
          onClick={onTogglePanel}
          aria-pressed={panelOpen}
          aria-label={panelOpen ? 'Hide Unscheduled' : 'Show Unscheduled'}
          title={panelOpen ? 'Hide Unscheduled' : 'Show Unscheduled'}
          className="k-icon-btn relative"
        >
          <Icon name="inbox" />
          {unscheduledCount > 0 && (
            <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--color-ember)] text-white text-[9px] font-semibold flex items-center justify-center">
              {unscheduledCount > 99 ? '99+' : unscheduledCount}
            </span>
          )}
        </button>
      )}
      {themeButton}
      {accountMenu}
    </header>
  )
}
