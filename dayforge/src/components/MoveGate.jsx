/**
 * =============================================================================
 * FILE: src/components/MoveGate.jsx
 * VERSION: v2 (2026-12-09; see REVISION HISTORY below)
 * =============================================================================
 * PURPOSE
 *   Sits between sign-in and the Dashboard. If this account hasn't had its
 *   data brought over from the old DayForge database yet, and this device
 *   is still signed in there, it runs the one-time move (lib/moveData.js)
 *   behind a progress screen, then shows the Dashboard. Everyone else goes
 *   straight through.
 *
 * DECISION (once per sign-in)
 *   - account already marked moved            -> Dashboard
 *   - no old sign-in on this device           -> Dashboard (nothing to bring;
 *     Login.jsx signs in to the old project with the same email + password
 *     whenever it can, so a returning person normally has one)
 *   - old sign-in present                     -> move, then Dashboard
 *
 * EDGE CASES
 *   - The move fails (offline, old project unreachable): the error is
 *     shown with Try again and Continue without my old data. Continuing
 *     doesn't mark anything, so the move is offered again next sign-in.
 *   - Some files couldn't be copied: the move still completes; the screen
 *     says how many, and the old database still has them.
 *   - The screenshot script's example account has no old sign-in, so it
 *     passes straight through.
 *   v2 (2026-12-09) — calendar-style planner restyle: the heading uses the
 *       body font (no condensed capitals); colors and the flat card come from
 *       the retuned theme (index.css v4). No behavior change.
 * =============================================================================
 */

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { hasLegacySessionStored } from '../lib/supabaseClient'
import { MOVED_META_KEY, getLegacyUser, moveMyData } from '../lib/moveData'

export default function MoveGate({ children }) {
  const { user } = useAuth()
  const alreadyMoved = !!user?.user_metadata?.[MOVED_META_KEY]
  // 'checking' | 'moving' | 'failed' | 'summary' | 'through'
  const [phase, setPhase] = useState(alreadyMoved || !hasLegacySessionStored() ? 'through' : 'checking')
  const [progress, setProgress] = useState({ step: 'Getting ready…', done: 0, total: 1 })
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const startedRef = useRef(false)

  /** Runs the move (or passes through if the old sign-in turns out to be gone). */
  async function run() {
    setError('')
    setPhase('checking')
    try {
      const oldUser = await getLegacyUser()
      if (!oldUser) { setPhase('through'); return }
      setPhase('moving')
      const res = await moveMyData(user, setProgress)
      const moved = Object.values(res.counts).reduce((a, b) => a + b, 0)
      // Nothing to tell: no rows and no file problems.
      if (moved === 0 && res.filesFailed === 0) { setPhase('through'); return }
      setResult({ ...res, moved })
      setPhase('summary')
    } catch (err) {
      setError(err.message || 'Something went wrong.')
      setPhase('failed')
    }
  }

  useEffect(() => {
    if (phase !== 'checking' || startedRef.current) return
    startedRef.current = true
    run()
    // Runs once per mount; `run` reads current state through closures at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (phase === 'through') return children

  const pct = Math.round((progress.done / Math.max(progress.total, 1)) * 100)
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="plate rounded-lg w-full max-w-sm p-6 rise-in" role="status" aria-live="polite">
        <p className="blueprint-tick uppercase mb-1">One-time update</p>
        <h1 className="font-medium text-xl mb-3">Moving your DayForge</h1>

        {(phase === 'checking' || phase === 'moving') && (
          <>
            <p className="text-sm text-[var(--color-muted)] mb-4">
              DayForge has a new home. Your tasks, notes and files are being brought over. Keep this page open; it usually takes under a minute.
            </p>
            <div className="h-2 rounded bg-[var(--color-ink)] border border-[var(--color-line)] overflow-hidden">
              <div className="h-full bg-[var(--color-ember)] transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-xs text-[var(--color-muted)] mt-2">{progress.step}</p>
          </>
        )}

        {phase === 'failed' && (
          <>
            <p className="text-sm text-[var(--color-ember)] mb-2" role="alert">The move didn&apos;t finish: {error}</p>
            <p className="text-sm text-[var(--color-muted)] mb-4">Nothing was lost. Your data is still in the old database, and trying again continues where it stopped.</p>
            <div className="flex flex-col gap-2">
              <button onClick={run} className="bg-[var(--color-ember)] text-[var(--color-ink)] text-sm font-semibold rounded px-4 py-2 hover:brightness-110 transition">Try again</button>
              <button onClick={() => setPhase('through')} className="text-sm text-[var(--color-muted)] hover:text-[var(--color-paper)] py-2">Continue without my old data for now</button>
            </div>
          </>
        )}

        {phase === 'summary' && result && (
          <>
            <p className="text-sm mb-3">All moved: {result.counts.notes || 0} notes, {result.counts.tasks || 0} tasks, {result.counts.routines || 0} routines{result.files ? `, ${result.files} files` : ''}.</p>
            {result.filesFailed > 0 && (
              <p className="text-sm text-[var(--color-ember)] mb-3">
                {result.filesFailed} file{result.filesFailed === 1 ? '' : 's'} couldn&apos;t be copied. {result.filesFailed === 1 ? 'It is' : 'They are'} still in the old database.
              </p>
            )}
            <button onClick={() => setPhase('through')} className="w-full bg-[var(--color-ember)] text-[var(--color-ink)] text-sm font-semibold rounded px-4 py-2 hover:brightness-110 transition">Open DayForge</button>
          </>
        )}
      </div>
    </div>
  )
}
