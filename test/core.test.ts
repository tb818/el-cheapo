import { describe, expect, it } from 'vitest'
import { allocate, parseAmount, toPence } from '../src/core/money'
import { payLink, readUsername } from '../src/core/pay'
import { balances, directDebts, simplify, suggestedPayments } from '../src/core/settle'
import { applyOp, expenseShares, type Expense, type Op, type OpBody, type Trip } from '../src/core/trip'

const T = 'A'.repeat(22)
let n = 0
const op = (body: OpBody): Op => ({ ...body, id: `op-${++n}-x`, at: '2026-12-26T10:00:00Z', by: 'anna' })
const people = ['anna', 'beth', 'carl', 'dave'].map((id) => ({ id, name: id }))
const start = () => applyOp(null, T, op({ type: 'create', name: 'Lisbon', members: people }))
const exp = (over: Partial<Expense> = {}): Expense => ({
  id: `exp-${++n}`, title: 'Lunch', category: 'food', date: '2026-12-26', payer: 'anna', amount: 1000, currency: 'GBP',
  digits: 2, rate: 1, rateDate: '2026-12-26', split: { mode: 'equal', parts: { anna: 1, beth: 1, carl: 1 } }, ...over,
})
const run = (trip: Trip, ...bodies: OpBody[]) => bodies.reduce((t, b) => applyOp(t, T, op(b)), trip)
const total = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0)

describe('money', () => {
  it('reads amounts the way people type them', () => {
    expect(parseAmount('12.5', 2)).toBe(1250)
    expect(parseAmount('12,50', 2)).toBe(1250)
    expect(parseAmount('1,234.50', 2)).toBe(123450)
    expect(parseAmount('1.234,50', 2)).toBe(123450)
    expect(parseAmount('1,234', 0)).toBe(1234)
    expect(parseAmount('.5', 2)).toBe(50)
    for (const bad of ['', '.', 'abc', '-5', '1.234', '1e5', '1,2,3']) expect(parseAmount(bad, 2)).toBeNull()
  })
  it('converts currencies with different decimal places', () => {
    expect(toPence(10000, 0, 0.005)).toBe(5000)
    expect(toPence(1500, 3, 2.5)).toBe(375)
  })
  it('never loses a penny', () => {
    expect(Object.values(allocate(1000, { a: 1, b: 1, c: 1 })).sort()).toEqual([333, 333, 334])
    for (let i = 0; i < 500; i++) {
      const weights = Object.fromEntries(Array.from({ length: 1 + (i % 9) }, (_, k) => [`p${k}`, Math.random() * 100 + 0.01]))
      const amount = Math.floor(Math.random() * 1e7)
      expect(total(allocate(amount, weights, String(i)))).toBe(amount)
    }
  })
  it('spreads the odd penny around', () => {
    const unlucky = new Set(Array.from({ length: 30 }, (_, i) =>
      Object.entries(allocate(100, { a: 1, b: 1, c: 1 }, `e${i}`)).find(([, v]) => v === 34)![0]))
    expect(unlucky.size).toBe(3)
  })
})

describe('settling up', () => {
  it('finds the true minimum where a greedy answer would not', () => {
    // Greedy pairs 6 with 5 and needs four payments; two self-contained groups need three.
    const net = { a: 600, b: 500, c: -400, d: -200, e: -500 }
    expect(simplify(net)).toHaveLength(3)
  })
  it('always clears every balance', () => {
    for (let i = 0; i < 150; i++) {
      const size = 2 + (i % 12) + (i % 25 === 0 ? 10 : 0)
      const net: Record<string, number> = {}
      for (let k = 0; k < size - 1; k++) net[`p${k}`] = Math.round((Math.random() - 0.5) * 20) * 100
      net.last = -total(net)
      const payments = simplify(net)
      for (const p of payments) {
        expect(p.pence).toBeGreaterThan(0)
        net[p.from]! += p.pence
        net[p.to]! -= p.pence
      }
      expect(Object.values(net).every((v) => v === 0)).toBe(true)
      expect(payments.length).toBeLessThan(size)
    }
  })
  it('collapses a chain of debts, unless told not to', () => {
    let trip = run(start(),
      { type: 'expense', expense: exp({ payer: 'beth', split: { mode: 'equal', parts: { anna: 1 } } }) },
      { type: 'expense', expense: exp({ payer: 'carl', split: { mode: 'equal', parts: { beth: 1 } } }) })
    expect(suggestedPayments(trip)).toEqual([{ from: 'anna', to: 'carl', pence: 1000 }])
    trip = run(trip, { type: 'simplify', on: false })
    expect(suggestedPayments(trip)).toHaveLength(2)
  })
  it('counts payments, and gives the same totals either way', () => {
    const trip = run(start(),
      { type: 'expense', expense: exp({ amount: 9999, payer: 'beth', currency: 'EUR', rate: 0.87 }) },
      { type: 'expense', expense: exp({ amount: 777 }) },
      { type: 'payment', payment: { id: 'pay-1', from: 'carl', to: 'beth', pence: 500, date: '2026-12-26' } })
    const net = balances(trip)
    expect(total(net)).toBe(0)
    const direct: Record<string, number> = { anna: 0, beth: 0, carl: 0, dave: 0 }
    for (const d of directDebts(trip)) { direct[d.to]! += d.pence; direct[d.from]! -= d.pence }
    expect(direct).toEqual(net)
  })
})

describe('changes', () => {
  it('ignores a repeated change', () => {
    const change = op({ type: 'expense', expense: exp() })
    const once = applyOp(start(), T, change)
    expect(applyOp(once, T, change)).toBe(once)
  })
  it('does not resurrect a deleted expense when an old edit arrives', () => {
    const e = exp()
    const trip = run(start(), { type: 'expense', expense: e }, { type: 'deleteExpense', expenseId: e.id },
      { type: 'expense', expense: { ...e, title: 'Late edit' } })
    expect(balances(trip).anna).toBe(0)
    expect(balances(run(trip, { type: 'restoreExpense', expenseId: e.id })).anna).not.toBe(0)
  })
  it('splits exactly, by share and by percentage', () => {
    expect(expenseShares(exp({ split: { mode: 'exact', parts: { anna: 250, beth: 750 } } }))).toEqual({ anna: 250, beth: 750 })
    expect(expenseShares(exp({ split: { mode: 'shares', parts: { anna: 1, beth: 3 } } }))).toEqual({ anna: 250, beth: 750 })
    expect(expenseShares(exp({ split: { mode: 'percent', parts: { anna: 12.5, beth: 87.5 } } }))).toEqual({ anna: 125, beth: 875 })
  })
  it('refuses nonsense', () => {
    const bad: Partial<Expense>[] = [
      { amount: 0 }, { amount: -5 }, { amount: 1.5 }, { payer: 'nobody' }, { rate: 0 }, { currency: 'EUR', rate: NaN }, { rate: 2 },
      { title: ' ' }, { date: 'soon' }, { split: { mode: 'exact', parts: { anna: 1 } } }, { split: { mode: 'percent', parts: { anna: 50 } } },
      { split: { mode: 'equal', parts: {} } }, { split: { mode: 'equal', parts: { ghost: 1 } } },
    ]
    for (const over of bad) expect(() => run(start(), { type: 'expense', expense: exp(over) }), JSON.stringify(over)).toThrow()
  })
  it('keeps people who are on an expense, and refuses duplicate names', () => {
    const trip = run(start(), { type: 'expense', expense: exp() })
    expect(() => run(trip, { type: 'removeMember', memberId: 'beth' })).toThrow(/beth/)
    expect(run(trip, { type: 'removeMember', memberId: 'dave' }).members).toHaveLength(3)
    expect(() => run(trip, { type: 'member', member: { id: 'new-1', name: 'BETH' } })).toThrow(/already/)
  })
})

describe('payment details', () => {
  const details = (pay: object, by = 'beth'): Op => ({ ...op({ type: 'payDetails', memberId: 'beth', pay }), by })
  const beth = (trip: Trip) => trip.members.find((m) => m.id === 'beth')!

  it('fills in the amount', () => {
    expect(payLink('monzo', 'beth-b', 1205, 'Lisbon & "Porto"?')).toBe('https://monzo.me/beth-b/12.05?d=Lisbon%20%26%20%22Porto%22%3F')
    expect(payLink('paypal', 'BethB', 100000, 'Lisbon')).toBe('https://paypal.me/BethB/1000.00GBP')
  })
  it('finds the username in what people paste, and nothing in other addresses', () => {
    for (const s of ['bethb', ' @bethb ', 'monzo.me/bethb', 'https://monzo.me/bethb/10.00?d=hi']) expect(readUsername('monzo', s)).toBe('bethb')
    for (const s of ['BethB', 'paypal.me/BethB', 'https://www.paypal.com/paypalme/BethB/25GBP']) expect(readUsername('paypal', s)).toBe('BethB')
    expect(readUsername('paypal', '  ')).toBe('')
    for (const s of ['https://evil.example/bethb', 'monzo.me.evil.example/bethb', 'beth/../dave', 'javascript:alert(1)', '..']) expect(readUsername('monzo', s)).toBeNull()
    for (const s of ['beth@example.com', 'beth-b', 'a'.repeat(21)]) expect(readUsername('paypal', s)).toBeNull()
  })
  it('are set by their owner, noted in the history, and can be removed', () => {
    const trip = applyOp(start(), T, details({ monzo: 'bethb', paypal: 'BethB', extra: 'x' }))
    expect(beth(trip).pay).toEqual({ monzo: 'bethb', paypal: 'BethB' })
    expect(trip.log[0]!.text).toContain('monzo.me/bethb')
    expect(beth(applyOp(trip, T, details({})))).toEqual({ id: 'beth', name: 'beth' })
    expect(() => applyOp(trip, T, details({ monzo: 'dave' }, 'dave'))).toThrow(/Only beth/)
    for (const bad of [{ monzo: 'x/../y' }, { paypal: 'a b' }, { monzo: 5 }, { monzo: '' }, null]) expect(() => applyOp(trip, T, details(bad as object))).toThrow()
  })
  it('survive a rename, and cannot be slipped in with one', () => {
    const trip = applyOp(start(), T, details({ monzo: 'bethb' }))
    const renamed = run(trip, { type: 'member', member: { id: 'beth', name: 'Bethany', pay: { monzo: 'dave' } } })
    expect(beth(renamed)).toEqual({ id: 'beth', name: 'Bethany', pay: { monzo: 'bethb' } })
    expect(beth(run(start(), { type: 'member', member: { id: 'beth', name: 'B', pay: { monzo: 'dave' } } })).pay).toBeUndefined()
  })
})
