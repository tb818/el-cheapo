import { expensePence, expenseShares, type Trip } from './core/trip.js'

/** Quote a cell, and stop spreadsheets from running text that looks like a formula. */
const cell = (v: string | number) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export function toCsv(trip: Trip): string {
  const name = (id: string) => trip.members.find((m) => m.id === id)?.name ?? ''
  const pounds = (pence: number) => (pence / 100).toFixed(2)
  const rows: (string | number)[][] = [
    ['Date', 'Description', 'Category', 'Paid by', 'Amount', 'Currency', 'Rate to GBP', 'GBP', ...trip.members.map((m) => `${m.name} share (GBP)`)],
  ]
  for (const e of trip.expenses.filter((x) => !x.deleted)) {
    const shares = expenseShares(e)
    rows.push([e.date, e.title, e.category, name(e.payer), (e.amount / 10 ** e.digits).toFixed(e.digits), e.currency, e.rate,
      pounds(expensePence(e)), ...trip.members.map((m) => pounds(shares[m.id] ?? 0))])
  }
  for (const p of trip.payments.filter((x) => !x.deleted)) {
    rows.push([p.date, `Payment to ${name(p.to)}`, 'payment', name(p.from), pounds(p.pence), 'GBP', 1, pounds(p.pence), ...trip.members.map(() => '')])
  }
  return '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
}
