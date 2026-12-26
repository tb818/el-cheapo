import { allocate, formatMoney, toPence } from './money.js'
import { describePay, hasPay, isUsername, PROVIDERS, samePay, type PayDetails } from './pay.js'

export type SplitMode = 'equal' | 'shares' | 'percent' | 'exact'
export const CATEGORIES = ['food', 'drinks', 'groceries', 'stay', 'travel', 'fun', 'shopping', 'other'] as const
export type Category = (typeof CATEGORIES)[number]

export interface Member { id: string; name: string; pay?: PayDetails }
export interface Expense {
  id: string
  title: string
  category: Category
  /** Calendar day, YYYY-MM-DD */
  date: string
  payer: string
  /** Minor units of `currency` */
  amount: number
  currency: string
  digits: number
  /** Pounds per one unit of `currency`, fixed when the expense is saved */
  rate: number
  /** Day the rate is from, or 'manual' */
  rateDate: string
  split: { mode: SplitMode; parts: Record<string, number> }
  deleted?: boolean
}
export interface Payment { id: string; from: string; to: string; pence: number; date: string; deleted?: boolean }
export interface LogEntry { id: string; at: string; by: string; text: string }
export interface Trip {
  id: string
  name: string
  createdAt: string
  rev: number
  simplify: boolean
  members: Member[]
  expenses: Expense[]
  payments: Payment[]
  log: LogEntry[]
}

/** Every change is an operation, so phones can queue them offline and the server can replay them. */
export type OpBody =
  | { type: 'create'; name: string; members: Member[] }
  | { type: 'rename'; name: string }
  | { type: 'simplify'; on: boolean }
  | { type: 'member'; member: Member }
  | { type: 'removeMember'; memberId: string }
  | { type: 'payDetails'; memberId: string; pay: PayDetails }
  | { type: 'expense'; expense: Expense }
  | { type: 'deleteExpense' | 'restoreExpense'; expenseId: string }
  | { type: 'payment'; payment: Payment }
  | { type: 'deletePayment' | 'restorePayment'; paymentId: string }
export type Op = OpBody & { id: string; at: string; by: string }

export class OpError extends Error {}

const LOG_LIMIT = 300
const MAX_AMOUNT = 1e12
const MAX_PENCE = 1e11

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new OpError(message)
}
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(v)
const isDay = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
const isCount = (v: unknown, max: number): v is number => Number.isSafeInteger(v) && (v as number) > 0 && (v as number) <= max

function text(value: unknown, max: number, what: string): string {
  check(typeof value === 'string', `${what} is missing`)
  const clean = value.trim().replace(/\s+/g, ' ')
  check(clean, `${what} can't be blank`)
  check(clean.length <= max, `${what} is too long`)
  return clean
}

export const expensePence = (e: Expense) => toPence(e.amount, e.digits, e.rate)
export const expenseShares = (e: Expense) => allocate(expensePence(e), e.split.parts, e.id)

/** Why a split doesn't work, or null if it does. */
export function splitProblem(split: Expense['split'], amount: number): string | null {
  const values = Object.values(split.parts)
  if (!values.length || !values.some((v) => v > 0)) return 'Pick at least one person to split with'
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > MAX_AMOUNT)) return 'That split has a number that makes no sense'
  const sum = values.reduce((a, b) => a + b, 0)
  if (split.mode === 'percent' && Math.abs(sum - 100) > 0.011) return 'Percentages need to add up to 100'
  if (split.mode === 'exact' && sum !== amount) return "The amounts don't add up to the total"
  return null
}

function cleanMember(trip: Trip, m: Member): Member {
  check(isId(m?.id), 'Bad person')
  const name = text(m.name, 40, 'Name')
  const clash = trip.members.some((o) => o.id !== m.id && o.name.toLowerCase() === name.toLowerCase())
  check(!clash, `There's already a ${name} on this trip`)
  // Payment details only ever change through their own operation, so a rename can't slip new ones in.
  const pay = trip.members.find((o) => o.id === m.id)?.pay
  return pay ? { id: m.id, name, pay } : { id: m.id, name }
}

function cleanPay(pay: PayDetails): PayDetails {
  check(pay && typeof pay === 'object', 'Bad payment details')
  const clean: PayDetails = {}
  for (const p of PROVIDERS) {
    if (pay[p] === undefined) continue
    check(isUsername(p, pay[p]), 'That username has something in it that it can\'t have')
    clean[p] = pay[p]
  }
  return clean
}

function cleanExpense(trip: Trip, e: Expense): Expense {
  check(isId(e?.id), 'Bad expense')
  const known = new Set(trip.members.map((m) => m.id))
  check(known.has(e.payer), 'Whoever paid is no longer on the trip')
  check(isDay(e.date), 'Pick a date')
  check(typeof e.currency === 'string' && /^[A-Z]{3}$/.test(e.currency), 'Pick a currency')
  check(Number.isInteger(e.digits) && e.digits >= 0 && e.digits <= 4, 'Bad currency')
  check(isCount(e.amount, MAX_AMOUNT), 'Enter an amount')
  check(Number.isFinite(e.rate) && e.rate > 0, 'Enter an exchange rate')
  check(e.currency !== 'GBP' || e.rate === 1, 'A pound is a pound')
  check(e.rateDate === 'manual' || isDay(e.rateDate), 'Bad exchange rate date')
  check(['equal', 'shares', 'percent', 'exact'].includes(e.split?.mode), 'Bad split')
  check(e.split.parts && typeof e.split.parts === 'object', 'Bad split')
  const parts = Object.fromEntries(Object.entries(e.split.parts).filter(([, v]) => v !== 0))
  check(Object.keys(parts).every((id) => known.has(id)), 'Someone in the split is no longer on the trip')
  const split = { mode: e.split.mode, parts }
  const problem = splitProblem(split, e.amount)
  check(!problem, problem ?? '')
  const clean: Expense = {
    id: e.id, title: text(e.title, 80, 'Description'),
    category: CATEGORIES.includes(e.category) ? e.category : 'other',
    date: e.date, payer: e.payer, amount: e.amount, currency: e.currency, digits: e.digits,
    rate: e.rate, rateDate: e.rateDate, split,
  }
  check(expensePence(clean) >= 1, 'That comes to less than a penny')
  check(expensePence(clean) <= MAX_PENCE, 'That is too much money')
  return clean
}

function cleanPayment(trip: Trip, p: Payment): Payment {
  check(isId(p?.id), 'Bad payment')
  const known = new Set(trip.members.map((m) => m.id))
  check(known.has(p.from) && known.has(p.to), 'Someone in that payment is no longer on the trip')
  check(p.from !== p.to, "You can't pay yourself back")
  check(isCount(p.pence, MAX_PENCE), 'Enter an amount')
  check(isDay(p.date), 'Pick a date')
  return { id: p.id, from: p.from, to: p.to, pence: p.pence, date: p.date }
}

function upsert<T extends { id: string }>(list: T[], item: T, max: number): boolean {
  const i = list.findIndex((x) => x.id === item.id)
  if (i >= 0) {
    list[i] = item
    return false
  }
  check(list.length < max, 'This trip is full')
  list.push(item)
  return true
}

/** Apply one change and return the new trip. Throws OpError if it isn't allowed. Repeats are ignored. */
export function applyOp(current: Trip | null, tripId: string, op: Op): Trip {
  check(isId(op?.id) && typeof op.at === 'string' && !Number.isNaN(Date.parse(op.at)), 'Bad change')
  if (op.type === 'create') {
    if (current) return current
    const trip: Trip = {
      id: tripId, name: text(op.name, 60, 'Trip name'), createdAt: op.at, rev: 0, simplify: true,
      members: [], expenses: [], payments: [], log: [],
    }
    check(Array.isArray(op.members) && op.members.length >= 1 && op.members.length <= 60, 'Add some people')
    for (const m of op.members) trip.members.push(cleanMember(trip, m))
    check(new Set(trip.members.map((m) => m.id)).size === trip.members.length, 'Bad people')
    return record(trip, op, 'started the trip')
  }
  check(current, 'This trip no longer exists')
  if (current.log.some((l) => l.id === op.id)) return current
  const trip = structuredClone(current)
  const name = (id: string) => trip.members.find((m) => m.id === id)?.name ?? 'someone'

  switch (op.type) {
    case 'rename':
      trip.name = text(op.name, 60, 'Trip name')
      return record(trip, op, `renamed the trip to ${trip.name}`)
    case 'simplify':
      trip.simplify = op.on === true
      return record(trip, op, `turned simplified payments ${trip.simplify ? 'on' : 'off'}`)
    case 'member': {
      const member = cleanMember(trip, op.member)
      const before = trip.members.find((m) => m.id === member.id)?.name
      upsert(trip.members, member, 60)
      return record(trip, op, before ? `renamed ${before} to ${member.name}` : `added ${member.name}`)
    }
    case 'removeMember': {
      const who = name(op.memberId)
      check(!isInvolved(trip, op.memberId), `${who} is on an expense or payment, so can't be removed`)
      check(trip.members.length > 1, 'A trip needs at least one person')
      trip.members = trip.members.filter((m) => m.id !== op.memberId)
      return record(trip, op, `removed ${who}`)
    }
    case 'payDetails': {
      const member = trip.members.find((m) => m.id === op.memberId)
      check(member, 'That person is no longer on the trip')
      check(op.by === member.id, `Only ${member.name} can change how they're paid`)
      const pay = cleanPay(op.pay)
      if (samePay(member.pay, pay)) return current
      if (hasPay(pay)) member.pay = pay
      else delete member.pay
      return record(trip, op, hasPay(pay) ? `set their payment details to ${describePay(pay)}` : 'removed their payment details')
    }
    case 'expense': {
      const expense = cleanExpense(trip, op.expense)
      const before = trip.expenses.find((e) => e.id === expense.id)
      // An offline edit must not bring back something a friend has since deleted.
      if (before?.deleted) expense.deleted = true
      const added = upsert(trip.expenses, expense, 2000)
      return record(trip, op, `${added ? 'added' : 'edited'} ${expense.title} (${formatMoney(expense.amount, expense.currency, expense.digits)})`)
    }
    case 'deleteExpense':
    case 'restoreExpense': {
      const expense = trip.expenses.find((e) => e.id === op.expenseId)
      check(expense, 'That expense no longer exists')
      if (op.type === 'deleteExpense') expense.deleted = true
      else delete expense.deleted
      return record(trip, op, `${op.type === 'deleteExpense' ? 'deleted' : 'restored'} ${expense.title}`)
    }
    case 'payment': {
      const payment = cleanPayment(trip, op.payment)
      if (trip.payments.find((p) => p.id === payment.id)?.deleted) payment.deleted = true
      upsert(trip.payments, payment, 2000)
      return record(trip, op, `recorded ${name(payment.from)} paying ${name(payment.to)} ${formatMoney(payment.pence)}`)
    }
    case 'deletePayment':
    case 'restorePayment': {
      const payment = trip.payments.find((p) => p.id === op.paymentId)
      check(payment, 'That payment no longer exists')
      if (op.type === 'deletePayment') payment.deleted = true
      else delete payment.deleted
      return record(trip, op, `${op.type === 'deletePayment' ? 'deleted' : 'restored'} ${name(payment.from)}'s payment to ${name(payment.to)}`)
    }
    default:
      throw new OpError('This app is out of date. Reload it and try again')
  }
}

function record(trip: Trip, op: Op, what: string): Trip {
  trip.rev++
  const by = trip.members.find((m) => m.id === op.by)?.name ?? 'Someone'
  trip.log = [{ id: op.id, at: op.at, by, text: what }, ...trip.log].slice(0, LOG_LIMIT)
  return trip
}

/** Deleted items count too, because they can be restored. */
export function isInvolved(trip: Trip, memberId: string): boolean {
  return trip.expenses.some((e) => e.payer === memberId || memberId in e.split.parts)
    || trip.payments.some((p) => p.from === memberId || p.to === memberId)
}
