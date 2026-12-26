import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { hasPay, type PayDetails } from './core/pay.js'
import type { Rates } from './core/rates.js'
import { applyOp, OpError, type Op, type OpBody, type Trip } from './core/trip.js'

/** What this phone knows about one trip: the server's last copy, and changes it hasn't sent yet. */
interface Saved {
  server: Trip | null
  queue: Op[]
  me: string | null
  /** Payment details this phone has accepted: your own as you saved them, and friends' as first seen or last checked. */
  trusted?: Record<string, PayDetails>
}

const PREFIX = 'trip:'
const POLL_MS = 12_000
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export function newId(length = 12): string {
  let out = ''
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte < ALPHABET.length * 4 && out.length < length) out += ALPHABET[byte % ALPHABET.length]
    }
  }
  return out
}
/** 22 characters is over 120 bits, so a trip link can't be guessed. */
export const newTripId = () => newId(22)

/** Today where the person is, not in UTC. */
export function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// --- Storage on this phone, with a change counter that React can watch ---

let version = 0
const listeners = new Set<() => void>()
function changed() {
  version++
  for (const l of listeners) l()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const useVersion = () => useSyncExternalStore(subscribe, () => version)
window.addEventListener('storage', changed)

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    showToast("This phone's storage is full, so changes may not be kept")
  }
  changed()
}
const read = (id: string): Saved => readJson<Saved>(PREFIX + id) ?? { server: null, queue: [], me: null }
// Always starts from what is stored, because another tab may have changed it.
const update = (id: string, change: (s: Saved) => Saved) => writeJson(PREFIX + id, change(read(id)))

/** The trip as this person should see it: the server's copy with their unsent changes on top. */
function view({ server, queue }: Saved, id: string): Trip | null {
  let trip = server
  for (const op of queue) {
    try {
      trip = applyOp(trip, id, op)
    } catch {
      // The server will reject it too, and that is when the person is told.
    }
  }
  return trip
}

// --- Payment details. Anyone with the link can change them, so each phone remembers what it saw. ---

/** Take friends' details at face value the first time. Yours never are, so a stranger can't quietly fill them in. */
function noteNewDetails(s: Saved): Saved {
  if (!s.me || !s.server) return s
  const trusted = { ...s.trusted }
  for (const m of s.server.members) if (m.id !== s.me && hasPay(m.pay)) trusted[m.id] ??= m.pay!
  return { ...s, trusted }
}
export const trustPay = (id: string, memberId: string, pay: PayDetails) =>
  update(id, (s) => ({ ...s, trusted: { ...s.trusted, [memberId]: pay } }))

export function savePayDetails(id: string, me: string, pay: PayDetails): string | null {
  const problem = change(id, { type: 'payDetails', memberId: me, pay }, me)
  if (problem) return problem
  trustPay(id, me, pay)
  writeJson('my-pay', pay)
  return null
}

// --- Messages at the bottom of the screen ---

export interface Toast { key: number; text: string; undo?: () => void }
let toast: Toast | null = null
let toastTimer = 0
export function showToast(text: string, undo?: () => void) {
  toast = { key: Date.now(), text, undo }
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(hideToast, undo ? 7000 : 4500)
  changed()
}
export function hideToast() {
  toast = null
  changed()
}
export function useToast() {
  useVersion()
  return toast
}

// --- Syncing ---

const missing = new Set<string>()
const offline = new Set<string>()
const busy = new Map<string, Promise<void>>()

export function sync(id: string): Promise<void> {
  const running = busy.get(id)
  if (running) return running
  const job = syncNow(id).finally(() => busy.delete(id))
  busy.set(id, job)
  return job
}

async function syncNow(id: string) {
  try {
    for (;;) {
      const { queue, server } = read(id)
      const sent = queue.slice(0, 200)
      const response = sent.length
        ? await fetch('/api/trip', { method: 'POST', body: JSON.stringify({ id, ops: sent }), signal: AbortSignal.timeout(20_000) })
        : await fetch(`/api/trip?id=${id}&rev=${server?.rev ?? -1}`, { signal: AbortSignal.timeout(20_000) })
      if (response.status === 404 || response.status === 400) {
        missing.add(id)
        changed()
        return
      }
      if (!response.ok) throw new Error(`Server answered ${response.status}`)
      if (response.status !== 204) {
        const { trip, rejected = [] } = await response.json() as { trip: Trip; rejected?: { id: string; error: string }[] }
        const done = new Set(sent.map((op) => op.id))
        // Someone may have left the trip on this phone while the request was in flight.
        if (localStorage.getItem(PREFIX + id) === null && !open.has(id)) return
        update(id, (s) => noteNewDetails({
          ...s,
          server: !s.server || trip.rev >= s.server.rev ? trip : s.server,
          queue: s.queue.filter((op) => !done.has(op.id)),
        }))
        if (rejected.length) showToast(`Couldn't save a change: ${rejected[0]!.error}`)
      }
      const wasMissing = missing.delete(id)
      if (offline.delete(id) || wasMissing) changed()
      if (!read(id).queue.length) return
    }
  } catch {
    if (!offline.has(id)) {
      offline.add(id)
      changed()
    }
  }
}

/** Trips currently on screen. */
const open = new Set<string>()

export interface TripState { trip: Trip | null; me: string | null; unsent: number; offline: boolean; missing: boolean; trusted: Record<string, PayDetails> }

export function useTrip(id: string): TripState {
  const v = useVersion()
  useEffect(() => {
    open.add(id)
    const tick = () => { if (document.visibilityState === 'visible') void sync(id) }
    tick()
    const timer = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('online', tick)
    return () => {
      open.delete(id)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('online', tick)
    }
  }, [id])
  return useMemo(() => {
    const saved = read(id)
    const trip = view(saved, id)
    const me = trip?.members.some((m) => m.id === saved.me) ? saved.me : null
    return { trip, me, unsent: saved.queue.length, offline: offline.has(id), missing: missing.has(id), trusted: saved.trusted ?? {} }
  }, [id, v])
}

export function useTrips(): { trip: Trip; me: string | null }[] {
  const v = useVersion()
  useEffect(() => {
    for (const id of tripIds()) void sync(id)
  }, [])
  return useMemo(() => tripIds()
    .map((id) => ({ trip: view(read(id), id), me: read(id).me }))
    .filter((t): t is { trip: Trip; me: string | null } => t.trip !== null)
    .sort((a, b) => lastTouched(b.trip).localeCompare(lastTouched(a.trip))), [v])
}
const lastTouched = (trip: Trip) => trip.log[0]?.at ?? trip.createdAt
const tripIds = () => Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length))

/** Make a change. Returns why it isn't allowed, or null once it's saved on this phone and on its way. */
export function change(id: string, body: OpBody, by?: string): string | null {
  const saved = read(id)
  const op: Op = { ...body, id: newId(16), at: new Date().toISOString(), by: by ?? saved.me ?? '' }
  try {
    applyOp(view(saved, id), id, op)
  } catch (error) {
    if (error instanceof OpError) return error.message
    throw error
  }
  update(id, (s) => ({ ...s, queue: [...s.queue, op] }))
  // If a sync is already running, it may have read the queue before this change went in.
  void sync(id).then(() => { if (read(id).queue.length && !offline.has(id)) void sync(id) })
  return null
}

export const setMe = (id: string, me: string | null) => update(id, (s) => {
  if (s.me === me) return s
  // What this phone took at face value for a friend isn't proof once that friend is you.
  const { [me ?? '']: _, ...trusted } = s.trusted ?? {}
  return noteNewDetails({ ...s, me, trusted })
})

export function forgetTrip(id: string) {
  localStorage.removeItem(PREFIX + id)
  changed()
}

// --- Exchange rates ---

interface SavedRates extends Rates { fetchedAt: number }
let ratesJob: Promise<void> | null = null
async function refreshRates() {
  const saved = readJson<SavedRates>('rates')
  if (saved && Date.now() - saved.fetchedAt < 3_600_000) return
  try {
    const response = await fetch('/api/rates', { signal: AbortSignal.timeout(15_000) })
    if (response.ok) writeJson('rates', { ...await response.json(), fetchedAt: Date.now() })
  } catch {
    // Offline: the last rates we saw still work, and the form shows their date.
  }
}
export function useRates(): Rates | null {
  const v = useVersion()
  useEffect(() => { ratesJob ??= refreshRates().finally(() => { ratesJob = null }) }, [])
  return useMemo(() => readJson<SavedRates>('rates'), [v])
}

// --- Navigation ---

export function go(path: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState']({ inApp: !replace || history.state?.inApp }, '', path)
  changed()
}
/** Close a panel: step back if we opened it, otherwise just drop it from the address. */
export function closePanel() {
  if (history.state?.inApp) history.back()
  else go(location.pathname, true)
}
window.addEventListener('popstate', changed)
export function useLocation() {
  useVersion()
  return { path: location.pathname, panel: location.hash.slice(1), query: location.search }
}
