/**
 * =============================================================================
 * FILE: src/components/Login.jsx
 * VERSION: v2 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Sign in / create account screen.
 *
 * THE MOVE TO THE NEW DATABASE (v2)
 *   DayForge's accounts now live in a different Supabase project than
 *   before, so a returning person has no account there yet. Sign in
 *   handles that without them needing to know:
 *     1. Try the new project. Works -> done. (Also signs in to the OLD
 *        project in the background with the same details, if this device
 *        isn't already, so MoveGate can bring their data over.)
 *     2. New project says wrong details -> try the OLD project with the
 *        same email + password. If that works they're a returning person:
 *        create their account in the new project with the same details
 *        (so their password doesn't change), and MoveGate moves the data.
 *     3. Neither works -> the usual "wrong email or password" message.
 *
 * EDGE CASES
 *   - If the new project requires confirming the email, step 2 can't sign
 *     them in right away: they're told to check their inbox, then sign in.
 *   - The old project being unreachable never blocks signing in.
 *
 * REVISION HISTORY
 *   v1  Sign in / sign up against one project.
 *   v2  2026-12-09  Returning people are carried over to the new project.
 * =============================================================================
 */
import { useState } from 'react'
import { supabase, getLegacySupabase, hasLegacySessionStored } from '../lib/supabaseClient'

/** Signs in to the OLD project; resolves true on success, false otherwise (never throws). */
async function legacySignIn(email, password) {
  try {
    const { data, error } = await getLegacySupabase().auth.signInWithPassword({ email, password })
    return !error && !!data?.session
  } catch {
    return false
  }
}

export default function Login() {
  const [mode, setMode] = useState('signin') // 'signin' | 'signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setInfo('')
    setBusy(true)
    try {
      if (mode === 'signin') {
        // The old sign-in must exist BEFORE the new session appears, because
        // the new session immediately mounts MoveGate, which looks for it.
        if (!hasLegacySessionStored()) await legacySignIn(email, password)
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) {
          // Not in the new database (or a different password there). Only
          // carry them over if THESE details are right for the old one — a
          // typo must never become their new password.
          if (!(await legacySignIn(email, password))) throw error
          const { data: created, error: signUpErr } = await supabase.auth.signUp({
            email, password, options: { emailRedirectTo: window.location.origin },
          })
          if (signUpErr) {
            if (/already registered/i.test(signUpErr.message || '')) {
              throw new Error('This email already has an account in DayForge’s new home (it’s shared with your other MKC tools, like PingPath). Sign in with that password and your DayForge data will follow.')
            }
            throw signUpErr
          }
          if (!created.session) {
            setInfo('DayForge has moved to a new home. If this is your first time there, we sent a confirmation link to your email: open it, then sign in here. If you already use this email for another MKC tool (like PingPath), sign in with that password instead. Either way your data follows.')
          }
        }
      } else {
        const { error } = await supabase.auth.signUp({ email, password })
        if (error) throw error
        setInfo('Account created. If email confirmation is enabled on your Supabase project, check your inbox, then sign in.')
      }
    } catch (err) {
      setError(err.message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm rise-in">
        <div className="flex items-center gap-2 mb-8 justify-center">
          <svg width="28" height="28" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="6" fill="var(--color-surface)" />
            <path d="M8 22 L16 8 L20 8 L14 18 L24 18 L14 26 Z" fill="var(--color-ember)" />
          </svg>
          <span className="[font-family:var(--font-display)] text-2xl tracking-wide uppercase">DayForge</span>
        </div>

        {mode === 'signin' && hasLegacySessionStored() && (
          <p className="text-sm text-[var(--color-muted)] mb-3 text-center">
            DayForge has a new home. Sign in once more with your usual email and password, and everything comes with you.
          </p>
        )}
        <form onSubmit={handleSubmit} className="plate rounded-lg p-6 space-y-4">
          <div>
            <label className="blueprint-tick uppercase block mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[var(--color-ink)] border border-[var(--color-line)] rounded px-3 py-2 text-sm focus:border-[var(--color-ember)] outline-none"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label className="blueprint-tick uppercase block mb-1">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-[var(--color-ink)] border border-[var(--color-line)] rounded px-3 py-2 text-sm focus:border-[var(--color-ember)] outline-none"
              placeholder="••••••••"
            />
          </div>

          {error && <p className="text-sm text-[var(--color-ember)]">{error}</p>}
          {info && <p className="text-sm text-[var(--color-good)]">{info}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full bg-[var(--color-ember)] hover:brightness-110 transition rounded py-2 text-sm font-semibold text-[var(--color-ink)] disabled:opacity-60"
          >
            {busy ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <button
          onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setInfo('') }}
          className="w-full text-center text-sm text-[var(--color-muted)] mt-4 hover:text-[var(--color-paper)] transition"
        >
          {mode === 'signin' ? "First time here? Create your account" : 'Already have an account? Sign in'}
        </button>
      </div>
    </div>
  )
}
