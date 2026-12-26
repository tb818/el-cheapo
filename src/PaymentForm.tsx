import { useState } from 'react'
import { change, closePanel, newId, showToast, today } from './data'
import { formatMoney, minorToInput, parseAmount } from './core/money.js'
import { suggestedPayments } from './core/settle.js'
import type { Trip } from './core/trip.js'
import { Field, MemberSelect, Panel } from './ui'

export function PaymentForm({ trip, me, from: startFrom, to: startTo }: { trip: Trip; me: string; from: string; to: string }) {
  const known = (id: string) => trip.members.some((m) => m.id === id)
  const suggested = suggestedPayments(trip).find((t) => t.from === startFrom && t.to === startTo)
  const [from, setFrom] = useState(known(startFrom) ? startFrom : me)
  const [to, setTo] = useState(known(startTo) ? startTo : trip.members.find((m) => m.id !== me)?.id ?? me)
  const [amount, setAmount] = useState(suggested ? minorToInput(suggested.pence, 2) : '')
  const [date, setDate] = useState(today())
  const [error, setError] = useState('')

  const save = () => {
    const pence = parseAmount(amount, 2)
    if (!pence) return setError('Enter an amount in pounds')
    const id = newId()
    const problem = change(trip.id, { type: 'payment', payment: { id, from, to, pence, date } })
    if (problem) return setError(problem)
    closePanel()
    showToast(`${formatMoney(pence)} payment recorded`, () => change(trip.id, { type: 'deletePayment', paymentId: id }))
  }
  return (
    <Panel title="Record a payment" footer={
      <>{error && <p className="error" role="alert">{error}</p>}<button type="submit" form="payment" className="primary">Save payment</button></>
    }>
      <form id="payment" className="stack" onSubmit={(e) => { e.preventDefault(); save() }} onChange={() => setError('')}>
        <div className="amount"><span>GBP</span>
          <input aria-label="Amount in pounds" inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="two">
          <Field label="Who paid?">{(id) => <MemberSelect id={id} members={trip.members} me={me} value={from} onChange={setFrom} />}</Field>
          <Field label="Who got it?">{(id) => <MemberSelect id={id} members={trip.members} me={me} value={to} onChange={setTo} />}</Field>
        </div>
        <Field label="When?">{(id) => <input id={id} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        <p className="hint">This only keeps the score. No actual money moves, so do that bit too.</p>
      </form>
    </Panel>
  )
}
