import { ExternalLink, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { change, closePanel, go, newId, savePayDetails, showToast, today, trustPay, useTrip } from './data'
import { formatMoney } from './core/money.js'
import { describePay, hasPay, payLink, PROVIDER_LOOK, PROVIDERS, readUsername, samePay, type PayDetails, type Provider } from './core/pay.js'
import { suggestedPayments } from './core/settle.js'
import type { Trip } from './core/trip.js'
import { Field, Panel } from './ui'

/** Pay someone what you owe them, in Monzo or PayPal, then say whether it went through. */
export function PayPanel({ trip, me, to }: { trip: Trip; me: string; to: string }) {
  const { trusted } = useTrip(trip.id)
  const payee = trip.members.find((m) => m.id === to)
  const owed = suggestedPayments(trip).find((t) => t.from === me && t.to === to)?.pence
  // Fixed once a payment is opened, so what gets recorded is what was actually asked for.
  const [opened, setOpened] = useState<{ provider: Provider; pence: number } | null>(null)
  const [error, setError] = useState('')
  const pence = opened?.pence ?? owed
  if (!payee || !pence) {
    return <Panel title="Pay"><p className="empty">Nothing to pay here. Someone may have already recorded it.</p></Panel>
  }
  const pay = payee.pay ?? {}
  const before = trusted[to]
  const changed = before !== undefined && !samePay(before, pay)

  const save = () => {
    const id = newId()
    const problem = change(trip.id, { type: 'payment', payment: { id, from: me, to, pence, date: today() } })
    if (problem) return setError(problem)
    closePanel()
    showToast(`${formatMoney(pence)} payment recorded`, () => change(trip.id, { type: 'deletePayment', paymentId: id }))
  }
  return (
    <Panel title={`Pay ${payee.name}`} footer={opened && (
      <>
        <p><strong>Did {formatMoney(pence)} go through in {PROVIDER_LOOK[opened.provider].label}?</strong> We can't see it from here.</p>
        {owed !== pence && <p className="error">What you owe {payee.name} has changed since you opened it. Check it isn't already recorded.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary grow" onClick={() => setOpened(null)}>Not yet</button>
          <button type="button" className="primary grow" onClick={save}>Yes, record it</button>
        </div>
      </>
    )}>
      <div className="stack">
        <div className="label"><p>You owe {payee.name}</p><p className="price">{formatMoney(pence)}</p></div>
        {changed ? (
          <section className="warning" role="alert">
            <h3><TriangleAlert aria-hidden /> {payee.name}'s payment details have changed</h3>
            <p>They were {describePay(before) || 'blank'}. Now they're {describePay(pay) || 'blank'}.</p>
            <p>Anyone with the trip link could have done that. Ask {payee.name} before you pay, and not in this app.</p>
            <button type="button" className="secondary" onClick={() => trustPay(trip.id, to, pay)}>I've checked with {payee.name}</button>
          </section>
        ) : hasPay(pay) ? (
          <section>
            {PROVIDERS.filter((p) => pay[p]).map((p) => (
              <a key={p} className="secondary pay" href={payLink(p, pay[p]!, pence, trip.name)} target="_blank" rel="noopener noreferrer"
                onClick={() => { trustPay(trip.id, to, pay); setOpened({ provider: p, pence }) }}>
                <span className="grow">Pay with {PROVIDER_LOOK[p].label}<small>{PROVIDER_LOOK[p].prefix}{pay[p]}</small></span><ExternalLink aria-hidden />
              </a>
            ))}
            <p><strong>Check the name before you send.</strong> If the payment page doesn't show {payee.name}'s, stop and ask them.</p>
            {pay.monzo && (pence > 10_000 || pence < 100) && <p className="hint">Monzo may refuse a link payment {pence < 100 ? 'under £1' : 'over £100'}. If it does, pay another way and mark it paid.</p>}
          </section>
        ) : <p>{payee.name} hasn't added Monzo or PayPal. They can do it from Trip settings on their own phone.</p>}
        <button type="button" className="text" onClick={() => go(`#pay/${me}/${to}`, true)}>Paid another way? Record it</button>
      </div>
    </Panel>
  )
}

/** Where your friends send your money. Only offered for yourself. */
export function PayDetailsPanel({ trip, me }: { trip: Trip; me: string }) {
  const { trusted } = useTrip(trip.id)
  const [typed, setTyped] = useState<Record<Provider, string>>(() => {
    // Not what the trip says, because that may be what someone else put there.
    const start = trusted[me] ?? myUsual()
    return { monzo: start.monzo ?? '', paypal: start.paypal ?? '' }
  })
  const [error, setError] = useState('')
  const save = () => {
    const pay: PayDetails = {}
    for (const p of PROVIDERS) {
      const name = readUsername(p, typed[p])
      if (name === null) return setError(`That isn't a ${PROVIDER_LOOK[p].label} username. It's the part after ${PROVIDER_LOOK[p].prefix}`)
      if (name) pay[p] = name
    }
    const problem = savePayDetails(trip.id, me, pay)
    if (problem) return setError(problem)
    closePanel()
    showToast(hasPay(pay) ? 'Payment details saved' : 'Payment details removed')
  }
  return (
    <Panel title="How to pay you" footer={
      <>{error && <p className="error" role="alert">{error}</p>}<button type="submit" form="details" className="primary">Save</button></>
    }>
      <form id="details" className="stack" onSubmit={(e) => { e.preventDefault(); save() }}>
        <p>Friends who owe you get a button that opens Monzo or PayPal with the amount filled in.</p>
        {PROVIDERS.map((p) => (
          <Field key={p} label={`${PROVIDER_LOOK[p].label} username`} hint={`The part after ${PROVIDER_LOOK[p].prefix}, or paste the whole link`}>
            {(id) => <input id={id} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={200} value={typed[p]}
              onChange={(e) => { setTyped({ ...typed, [p]: e.target.value }); setError('') }} />}
          </Field>
        ))}
        <p className="hint">Anyone with the trip link can see these, and could change them. If they do, this phone tells you next time you open the trip.</p>
      </form>
    </Panel>
  )
}

function myUsual(): PayDetails {
  try {
    return JSON.parse(localStorage.getItem('my-pay') ?? '{}') ?? {}
  } catch {
    return {}
  }
}

/** Shown when the trip's details for you aren't the ones you saved on this phone. */
export function TamperNotice({ trip, me }: { trip: Trip; me: string }) {
  const { trusted } = useTrip(trip.id)
  const pay = trip.members.find((m) => m.id === me)?.pay
  if (samePay(trusted[me], pay)) return null
  return (
    <section className="warning" role="alert">
      <h3><TriangleAlert aria-hidden /> Your payment details were changed</h3>
      <p>{hasPay(pay) ? <>Friends are now told to pay you at <strong>{describePay(pay)}</strong>.</> : 'They have been removed.'} It wasn't done on this phone.</p>
      <div className="actions">
        <button type="button" className="secondary grow" onClick={() => trustPay(trip.id, me, pay ?? {})}>That was me</button>
        <button type="button" className="primary grow" onClick={() => go('#details')}>Fix it</button>
      </div>
    </section>
  )
}
