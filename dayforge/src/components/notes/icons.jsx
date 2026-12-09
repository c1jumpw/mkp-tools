/**
 * =============================================================================
 * FILE: src/components/notes/icons.jsx
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   The small line icons used on the Notes screen (menu, search, pin,
 *   palette, label, archive, trash, …), drawn for DayForge in one consistent
 *   24px stroke style.
 *
 * USAGE
 *   <Icon name="archive" />   size defaults to 20px; `filled` fills shapes
 *   that have a solid version (the pin when a note is pinned).
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Icons are decorative (aria-hidden); the button around each one carries
 *     the accessible name.
 *   - An unknown name renders nothing rather than throwing.
 * =============================================================================
 */

// Each entry: the SVG children for a 24x24 viewBox, stroked with currentColor.
const PATHS = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  back: <path d="M20 12H5M11 6l-6 6 6 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  list: (
    <>
      <rect x="4" y="4.5" width="16" height="6" rx="1.5" />
      <rect x="4" y="13.5" width="16" height="6" rx="1.5" />
    </>
  ),
  bulb: (
    <>
      <path d="M9.5 18h5M10.5 21h3" />
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />
    </>
  ),
  label: (
    <>
      <path d="M3.5 11.6V4.5a1 1 0 0 1 1-1h7.1L20.5 12.4 12.4 20.5z" />
      <circle cx="8" cy="8" r="1.4" />
    </>
  ),
  labelOutline: <path d="M3.5 11.6V4.5a1 1 0 0 1 1-1h7.1L20.5 12.4 12.4 20.5z" />,
  pencil: (
    <>
      <path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  archive: (
    <>
      <rect x="3.5" y="4" width="17" height="4.5" rx="1" />
      <path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4" />
    </>
  ),
  unarchive: (
    <>
      <rect x="3.5" y="4" width="17" height="4.5" rx="1" />
      <path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M12 17v-5.5M9.5 14l2.5-2.5 2.5 2.5" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9.5 7V4.5h5V7" />
      <path d="M6 7l1 12.5a1 1 0 0 0 1 .9h8a1 1 0 0 0 1-.9L18 7M10 11v6M14 11v6" />
    </>
  ),
  deleteForever: (
    <>
      <path d="M4 7h16M9.5 7V4.5h5V7" />
      <path d="M6 7l1 12.5a1 1 0 0 0 1 .9h8a1 1 0 0 0 1-.9L18 7M10 11.5l4 4M14 11.5l-4 4" />
    </>
  ),
  restore: (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
      <path d="M4 4v4.5h4.5" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.1 0 1.7-.8 1.7-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1.1 0-.9.7-1.6 1.6-1.6h1.9a4.1 4.1 0 0 0 4.1-4.1C20.5 6.8 16.7 3.5 12 3.5z" />
      <circle cx="7.5" cy="11" r="1" />
      <circle cx="10" cy="7.3" r="1" />
      <circle cx="14.3" cy="7.3" r="1" />
      <circle cx="17" cy="11" r="1" />
    </>
  ),
  pin: (
    <>
      <path d="M9 3.5h6l-1 5.5 3 3V14H7v-2l3-3z" />
      <path d="M12 14v6.5" />
    </>
  ),
  more: (
    <>
      <circle cx="12" cy="5.5" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="12" cy="18.5" r="1.3" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  attach: <path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8L9.6 17.5a1.8 1.8 0 0 1-2.6-2.6L14.5 7.4" />,
  task: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <path d="M8 12.2l2.8 2.8L16.2 9.6" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="1.5" />
      <path d="M15.5 8.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9.5a1 1 0 0 0 1 1h3.5" />
    </>
  ),
  noColor: (
    <>
      <path d="M12 3.5s-6 6.6-6 10.6a6 6 0 0 0 12 0c0-4-6-10.6-6-10.6z" />
      <path d="M4 4l16 16" />
    </>
  ),
}

/**
 * One Notes-screen icon.
 * @param {object} props
 * @param {string} props.name - a key of PATHS.
 * @param {number} [props.size=20]
 * @param {boolean} [props.filled=false] - fill the shape (used for a pinned pin).
 * @param {string} [props.className]
 */
export default function Icon({ name, size = 20, filled = false, className = '' }) {
  const body = PATHS[name]
  if (!body) return null
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {body}
    </svg>
  )
}
