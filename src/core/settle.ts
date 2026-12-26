import { expensePence, expenseShares, type Trip } from './trip.js'

export interface Transfer { from: string; to: string; pence: number }

/** What each person is owed (positive) or owes (negative), in pence. Always sums to zero. */
export function balances(trip: Trip): Record<string, number> {
  const net: Record<string, number> = Object.fromEntries(trip.members.map((m) => [m.id, 0]))
  const add = (id: string, pence: number) => { net[id] = (net[id] ?? 0) + pence }
  for (const e of trip.expenses) {
    if (e.deleted) continue
    add(e.payer, expensePence(e))
    for (const [id, share] of Object.entries(expenseShares(e))) add(id, -share)
  }
  for (const p of trip.payments) {
    if (p.deleted) continue
    add(p.from, p.pence)
    add(p.to, -p.pence)
  }
  return net
}

/** Up to this many people with a balance, we find the true minimum. Beyond it, a close greedy answer. */
const EXACT_LIMIT = 16

/**
 * The fewest payments that clear every balance. A group whose balances sum to zero can settle in
 * (size - 1) payments, so the minimum comes from splitting people into as many such groups as possible.
 */
export function simplify(net: Record<string, number>): Transfer[] {
  const people = Object.entries(net).filter(([, v]) => v !== 0).sort(([a], [b]) => (a < b ? -1 : 1))
  if (people.length > EXACT_LIMIT) return greedy(people)
  const n = people.length
  const size = 1 << n
  const sum = new Float64Array(size)
  const best = new Int8Array(size)
  const last = new Int8Array(size)
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask)
    sum[mask] = sum[mask & (mask - 1)]! + people[low]![1]
    let top = -1
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i) && best[mask ^ (1 << i)]! > top) {
        top = best[mask ^ (1 << i)]!
        last[mask] = i
      }
    }
    best[mask] = top + (sum[mask] === 0 ? 1 : 0)
  }
  const out: Transfer[] = []
  let group: [string, number][] = []
  for (let mask = size - 1; mask > 0; mask ^= 1 << last[mask]!) {
    if (sum[mask] === 0 && group.length) {
      out.push(...greedy(group))
      group = []
    }
    group.push(people[last[mask]!]!)
  }
  out.push(...greedy(group))
  return out.sort((a, b) => b.pence - a.pence)
}

function greedy(people: [string, number][]): Transfer[] {
  const creditors = people.filter(([, v]) => v > 0).map(([id, v]) => ({ id, left: v }))
  const debtors = people.filter(([, v]) => v < 0).map(([id, v]) => ({ id, left: -v }))
  const out: Transfer[] = []
  while (creditors.length && debtors.length) {
    creditors.sort((a, b) => b.left - a.left)
    debtors.sort((a, b) => b.left - a.left)
    const to = creditors[0]!
    const from = debtors[0]!
    const pence = Math.min(to.left, from.left)
    out.push({ from: from.id, to: to.id, pence })
    to.left -= pence
    from.left -= pence
    if (!to.left) creditors.shift()
    if (!from.left) debtors.shift()
  }
  return out
}

/** Who owes whom directly, netted per pair, without rerouting anything through other people. */
export function directDebts(trip: Trip): Transfer[] {
  const owed = new Map<string, number>()
  const add = (from: string, to: string, pence: number) => {
    if (from === to) return
    const [a, b, signed] = from < to ? [from, to, pence] : [to, from, -pence]
    const key = `${a} ${b}`
    owed.set(key, (owed.get(key) ?? 0) + signed)
  }
  for (const e of trip.expenses) {
    if (!e.deleted) for (const [id, share] of Object.entries(expenseShares(e))) add(id, e.payer, share)
  }
  for (const p of trip.payments) if (!p.deleted) add(p.from, p.to, -p.pence)
  return [...owed]
    .filter(([, v]) => v !== 0)
    .map(([key, v]) => {
      const [a, b] = key.split(' ') as [string, string]
      return v > 0 ? { from: a, to: b, pence: v } : { from: b, to: a, pence: -v }
    })
    .sort((a, b) => b.pence - a.pence)
}

export const suggestedPayments = (trip: Trip) => (trip.simplify ? simplify(balances(trip)) : directDebts(trip))
