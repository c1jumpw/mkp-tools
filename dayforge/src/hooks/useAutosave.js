/**
 * =============================================================================
 * FILE: src/hooks/useAutosave.js
 * VERSION: v2 (previously v1 — see REVISION HISTORY below)
 * =============================================================================
 * PURPOSE
 *   Generic debounced autosave: watches a payload object for changes and
 *   calls a save function automatically after a pause in editing, similar
 *   to Google Docs' background "Saving…" / "Saved" behavior — no explicit
 *   Save button required for changes to persist.
 *
 * KEY RESPONSIBILITIES
 *   - Detect real changes by comparing a JSON snapshot of the payload
 *     against the last successfully-saved snapshot (so re-renders with an
 *     unchanged payload don't trigger redundant saves).
 *   - Debounce: wait `delay` ms after the LAST change before saving, so
 *     rapid typing doesn't fire a save per keystroke.
 *   - Track status ('idle' | 'pending' | 'saving' | 'saved' | 'error') for
 *     a UI indicator.
 *   - Expose flush() to force an immediate save (bypassing the debounce),
 *     used when a modal is about to close — see TaskModal.jsx's
 *     handleRequestClose — so a very recent edit within the debounce
 *     window isn't lost if the user closes before it would have fired.
 *
 * NOT USED FOR CREATING NEW ENTRIES
 *   Autosave only makes sense for something that already EXISTS in the
 *   database — there's no "in-progress draft" concept for a brand-new task
 *   here (see TaskModal's `enabled: !isNew`). Creating a new task remains
 *   an explicit action (the "Add task" button), matching how Google Docs
 *   also requires an explicit "New document" action before autosave
 *   applies to it.
 *
 * EDGE CASES
 *   - If `enabled` is false, the hook does nothing (no watching, no
 *     saving) — used to gate autosave off for new/not-yet-created entries.
 *   - A save that throws sets status to 'error'. It is tried again when the
 *     payload next changes, when the app comes back to the foreground, or
 *     when the device comes back online (v2) — not on a timer, so a real,
 *     recurring problem (an expired session) isn't hidden behind an endless
 *     retry loop.
 *   - Leaving the app (v2): phones freeze or close a web app the moment it
 *     goes to the background, which used to lose anything typed inside the
 *     debounce window. The hook now saves immediately when the page is
 *     hidden (visibilitychange / pagehide). The request can still be cut
 *     off by the phone, so callers that must never lose text also keep a
 *     local copy (see NotesPanel's draft backup).
 *   - resetKey (v2): when the THING being edited changes (a different note
 *     opens in the same editor), pass its id as resetKey. The payload at
 *     that moment becomes the new "already saved" baseline, so opening a
 *     note doesn't re-save it unchanged (which also used to bump its
 *     "Edited" time).
 *
 * REVISION HISTORY
 *   v1  Debounced save, status, flush().
 *   v2  2026-12-09  Save on page hide; retry on return/online; resetKey;
 *                   hasUnsaved() for callers; overlapping saves are queued
 *                   so an older save can't finish after a newer one.
 * =============================================================================
 */

import { useEffect, useRef, useState } from 'react'

/**
 * @param {object} payload - what to save; compared by JSON value.
 * @param {(payload: object) => Promise<any>} saveFn - performs the save; throw to signal failure.
 * @param {object} [options]
 * @param {number} [options.delay=1200] - ms of quiet before saving.
 * @param {boolean} [options.enabled=true] - false turns the hook off.
 * @param {any} [options.resetKey] - identity of the thing being edited; a
 *   change re-baselines "saved" to the current payload (see EDGE CASES).
 * @returns {{status: string, flush: () => Promise<void>, hasUnsaved: () => boolean}}
 */
export function useAutosave(payload, saveFn, { delay = 1200, enabled = true, resetKey } = {}) {
  const [status, setStatus] = useState('idle')
  const timeoutRef = useRef(null)
  const payloadRef = useRef(payload)
  const saveFnRef = useRef(saveFn)
  const enabledRef = useRef(enabled)
  const savedSnapshotRef = useRef(JSON.stringify(payload)) // treat the initial payload as already "saved" (it came from the database)
  const inFlightRef = useRef(null) // promise of the save currently running, if any
  const resetKeyRef = useRef(resetKey)

  payloadRef.current = payload
  saveFnRef.current = saveFn
  enabledRef.current = enabled

  // A different item is now being edited: what's on screen IS what's saved.
  // Done during render (not in an effect) so the change-detection effect
  // below, which runs after this render, already sees the new baseline.
  if (resetKeyRef.current !== resetKey) {
    resetKeyRef.current = resetKey
    savedSnapshotRef.current = JSON.stringify(payload)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
  }

  /**
   * Saves now if anything is unsaved. Saves never overlap: a call made
   * while one is running waits for it, then saves again only if the
   * payload moved on in the meantime.
   */
  async function saveNow() {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    if (inFlightRef.current) await inFlightRef.current.catch(() => {})
    if (!enabledRef.current) return
    const toSave = payloadRef.current
    const snapshot = JSON.stringify(toSave)
    if (snapshot === savedSnapshotRef.current) return
    setStatus('saving')
    const run = (async () => {
      try {
        await saveFnRef.current(toSave)
        savedSnapshotRef.current = snapshot
        // Typed more while this save was running: that's still unsaved.
        setStatus(JSON.stringify(payloadRef.current) === snapshot ? 'saved' : 'pending')
      } catch {
        setStatus('error')
      }
    })()
    inFlightRef.current = run
    await run
    if (inFlightRef.current === run) inFlightRef.current = null
  }
  const saveNowRef = useRef(saveNow)
  saveNowRef.current = saveNow

  useEffect(() => {
    if (!enabled) return
    const currentSnapshot = JSON.stringify(payload)
    if (currentSnapshot === savedSnapshotRef.current) return // nothing actually changed

    setStatus('pending')
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    timeoutRef.current = setTimeout(() => saveNowRef.current(), delay)

    return () => clearTimeout(timeoutRef.current)
    // Only re-run when the payload's CONTENT changes, not on every render —
    // JSON.stringify(payload) as a dependency achieves value-based (not
    // reference-based) comparison, appropriate since callers construct a
    // fresh object each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(payload), enabled])

  // Save the moment the app is hidden or closed, and try again when it
  // comes back or the connection returns (v2 — see EDGE CASES).
  useEffect(() => {
    if (!enabled) return undefined
    const save = () => saveNowRef.current()
    const onVisibility = () => save() // hidden: save before the phone freezes us; visible: retry anything that failed
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', save)
    window.addEventListener('online', save)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', save)
      window.removeEventListener('online', save)
    }
  }, [enabled])

  /**
   * Forces an immediate save if there are unsaved changes, bypassing the
   * debounce timer. Returns once the save (or no-op) completes.
   */
  async function flush() {
    await saveNow()
  }

  /** True while the current payload differs from the last successful save. */
  function hasUnsaved() {
    return JSON.stringify(payloadRef.current) !== savedSnapshotRef.current
  }

  return { status, flush, hasUnsaved }
}
