import { ArrowLeft, ArrowRight, CloudOff, Plus, Settings, Share2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { change, go, newId, setMe, showToast, sync, useLocation, useRates, useTrip } from './data'
import { ExpenseForm } from './ExpenseForm'
import { PaymentForm } from './PaymentForm'
import { PayDetailsPanel, PayPanel, TamperNotice } from './PayPanels'
import { SettingsPanel } from './Settings'
import { CATEGORY_LOOK, showDay } from './ui'
import { formatMoney } from './core/money.js'
import { hasPay } from './core/pay.js'
import { balances, simplify, directDebts, suggestedPayments } from './core/settle.js'
import { CATEGORIES, expensePence, expenseShares, type Trip } from './core/trip.js'

const TABS = [['expenses', 'Expenses'], ['settle', 'Settle up'], ['totals', 'Totals']] as const
type Tab = (typeof TABS)[number][0]

export async function shareTrip(trip: Trip) {
  const url = `${location.origin}/t/${trip.id}`
  if (navigator.share) {
    try {
      return await navigator.share({ title: trip.name, text: `Add what you've spent on ${trip.name}`, url })
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    showToast('Trip link copied')
  } catch {
    showToast(url)
  }
}

export function TripPage({ id }: { id: string }) {
  const { trip, me, unsent, offline, missing } = useTrip(id)
  const { panel } = useLocation()
  useRates() // Fetch these now, in case there's no signal when it's time to add an expense.
  const [tab, setTab] = useState<Tab>('expenses')

  useEffect(() => { document.title = trip ? `${trip.name} · El Cheapo` : 'El Cheapo' }, [trip?.name])
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!
    link.href = `/api/manifest?trip=${id}${me ? `&me=${me}` : ''}`
    return () => { link.href = '/api/manifest' }
  }, [id, me])

  if (!trip) {
    return (
      <main className="page">
        {missing ? <><h1>No trip here</h1><p>The link may be missing a few characters. Ask for it again.</p></>
          : offline ? <><h1>Can't reach the trip</h1><p>You need a connection the first time you open one.</p>
            <button type="button" className="secondary" onClick={() => void sync(id)}>Try again</button></>
          : <p className="empty" role="status">Finding your trip…</p>}
        {(missing || offline) && <button type="button" className="secondary" onClick={() => go('/')}>Go to your trips</button>}
      </main>
    )
  }
  if (!me) return <Join trip={trip} />

  const net = balances(trip)
  const [action = '', a = '', b = ''] = panel.split('/')
  const editing = trip.expenses.find((e) => e.id === a && !e.deleted)
  return (
    <main className="page trip">
      <header className="top">
        <button type="button" className="icon" aria-label="All trips" onClick={() => go('/')}><ArrowLeft /></button>
        <h1>{trip.name}</h1>
        <button type="button" className="icon" aria-label="Share trip link" onClick={() => void shareTrip(trip)}><Share2 /></button>
        <button type="button" className="icon" aria-label="Trip settings" onClick={() => go('#settings')}><Settings /></button>
      </header>
      {(offline || (missing && unsent > 0)) && (
        <p className="notice" role="status"><CloudOff aria-hidden />
          {missing ? "The server doesn't have this trip" : navigator.onLine ? "Can't reach the server" : 'Offline'}{unsent ? `. ${unsent} ${unsent === 1 ? 'change' : 'changes'} waiting to send` : '. Showing the last copy'}</p>
      )}
      <TamperNotice trip={trip} me={me} />
      <Hero trip={trip} me={me} pence={net[me] ?? 0} />
      <div className="tabs" role="group" aria-label="View">
        {TABS.map(([key, text]) => (
          <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{text}</button>
        ))}
      </div>
      {tab === 'expenses' && <Expenses trip={trip} me={me} />}
      {tab === 'settle' && <SettleUp trip={trip} me={me} net={net} />}
      {tab === 'totals' && <Totals trip={trip} me={me} />}
      <div className="fab"><button type="button" className="primary" onClick={() => go('#add')}><Plus aria-hidden /> Add expense</button></div>

      {action === 'add' && <ExpenseForm trip={trip} me={me} />}
      {action === 'edit' && editing && <ExpenseForm trip={trip} me={me} existing={editing} />}
      {action === 'pay' && <PaymentForm trip={trip} me={me} from={a} to={b} />}
      {action === 'send' && <PayPanel key={a} trip={trip} me={me} to={a} />}
      {action === 'details' && <PayDetailsPanel trip={trip} me={me} />}
      {action === 'settings' && <SettingsPanel trip={trip} me={me} />}
    </main>
  )
}

function Join({ trip }: { trip: Trip }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const add = () => {
    const member = { id: newId(), name }
    const problem = change(trip.id, { type: 'member', member }, member.id)
    if (problem) return setError(problem)
    setMe(trip.id, member.id)
  }
  return (
    <main className="page">
      <div className="label big"><p>You're invited to</p><h1>{trip.name}</h1></div>
      <section>
        <h2>Which one are you?</h2>
        <ul className="rows">
          {trip.members.map((m) => (
            <li key={m.id}><button type="button" className="row" onClick={() => setMe(trip.id, m.id)}><strong className="grow">{m.name}</strong><ArrowRight aria-hidden className="faint" /></button></li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Not on the list?</h2>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); add() }}>
          <input aria-label="Your name" placeholder="Your name" maxLength={40} value={name} onChange={(e) => { setName(e.target.value); setError('') }} />
          <button type="submit" className="secondary">Join</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </main>
  )
}

function Hero({ trip, me, pence }: { trip: Trip; me: string; pence: number }) {
  const mine = suggestedPayments(trip).filter((t) => t.from === me || t.to === me)
  const name = (id: string) => trip.members.find((m) => m.id === id)?.name ?? 'someone'
  const some = trip.expenses.some((e) => !e.deleted)
  return (
    <div className="label">
      <p>{pence > 0 ? "You're owed" : pence < 0 ? 'You owe' : some ? "You're all square" : 'Nothing spent yet'}</p>
      <p className="price">{formatMoney(Math.abs(pence))}</p>
      {mine.length > 0 && (
        <ul>
          {mine.slice(0, 3).map((t) => (
            <li key={t.from + t.to}>{t.from === me ? `Pay ${name(t.to)}` : `${name(t.from)} pays you`} <b>{formatMoney(t.pence)}</b></li>
          ))}
          {mine.length > 3 && <li>and {mine.length - 3} more</li>}
        </ul>
      )}
    </div>
  )
}

function Expenses({ trip, me }: { trip: Trip; me: string }) {
  const name = (id: string) => (id === me ? 'You' : trip.members.find((m) => m.id === id)?.name ?? 'Someone')
  const lower = (id: string) => (id === me ? 'you' : name(id))
  const days = useMemo(() => {
    const items = [
      ...trip.expenses.map((e, i) => ({ kind: 'expense' as const, date: e.date, order: i, e })),
      ...trip.payments.map((p, i) => ({ kind: 'payment' as const, date: p.date, order: i, p })),
    ].filter((x) => !(x.kind === 'expense' ? x.e.deleted : x.p.deleted))
    items.sort((x, y) => y.date.localeCompare(x.date) || y.order - x.order)
    return [...groupByDate(items)]
  }, [trip])

  if (!days.length) {
    return (
      <div className="empty">
        <p>Add the first thing anyone paid for, in whatever currency it was.</p>
        <button type="button" className="secondary" onClick={() => void shareTrip(trip)}><Share2 aria-hidden /> Share the trip link</button>
      </div>
    )
  }
  const removePayment = (paymentId: string) => {
    change(trip.id, { type: 'deletePayment', paymentId })
    showToast('Payment deleted', () => change(trip.id, { type: 'restorePayment', paymentId }))
  }
  return days.map(([day, items]) => (
    <section key={day}>
      <h2>{showDay(day)}</h2>
      <ul className="rows">
        {items.map((x) => {
          if (x.kind === 'payment') {
            return (
              <li key={x.p.id} className="row">
                <span className="tile paid"><ArrowRight aria-hidden /></span>
                <span className="grow">{name(x.p.from)} paid {lower(x.p.to)} <b>{formatMoney(x.p.pence)}</b></span>
                <button type="button" className="text" onClick={() => removePayment(x.p.id)}>Delete</button>
              </li>
            )
          }
          const { Icon, label } = CATEGORY_LOOK[x.e.category]
          const pence = expensePence(x.e)
          const share = expenseShares(x.e)[me] ?? 0
          const mine = x.e.payer === me ? pence - share : -share
          return (
            <li key={x.e.id}>
              <button type="button" className="row" onClick={() => go(`#edit/${x.e.id}`)}>
                <span className="tile"><Icon aria-label={label} /></span>
                <span className="grow">
                  <strong>{x.e.title}</strong>
                  <small>{name(x.e.payer)} paid {formatMoney(x.e.amount, x.e.currency, x.e.digits)}</small>
                </span>
                <span className="figures">
                  <b>{formatMoney(pence)}</b>
                  <small>{mine > 0 ? <>you lent <span className="good">{formatMoney(mine)}</span></>
                    : mine < 0 ? <>you owe <span className="bad">{formatMoney(-mine)}</span></>
                    : share ? 'only you' : 'not you'}</small>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  ))
}
function groupByDate<T extends { date: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const x of items) map.set(x.date, [...(map.get(x.date) ?? []), x])
  return map
}

function SettleUp({ trip, me, net }: { trip: Trip; me: string; net: Record<string, number> }) {
  const name = (id: string) => (id === me ? 'You' : trip.members.find((m) => m.id === id)?.name ?? 'Someone')
  const lower = (id: string) => (id === me ? 'you' : name(id))
  const payments = suggestedPayments(trip)
  const saved = trip.simplify ? directDebts(trip).length - simplify(net).length : 0
  const biggest = Math.max(1, ...Object.values(net).map(Math.abs))
  return (
    <>
      <section>
        <h2>{payments.length ? `${payments.length} ${payments.length === 1 ? 'payment clears' : 'payments clear'} everything` : 'Everyone is square'}</h2>
        <ul className="rows">
          {payments.map((t) => (
            <li key={`${t.from}-${t.to}`} className="row">
              <span className="grow"><strong>{name(t.from)}</strong> {t.from === me ? 'pay' : 'pays'} <strong>{lower(t.to)}</strong></span>
              <b>{formatMoney(t.pence)}</b>
              {t.from === me && hasPay(trip.members.find((m) => m.id === t.to)?.pay)
                ? <button type="button" className="primary small" onClick={() => go(`#send/${t.to}`)}>Pay</button>
                : <button type="button" className="secondary small" onClick={() => go(`#pay/${t.from}/${t.to}`)}>Mark paid</button>}
            </li>
          ))}
        </ul>
        {payments.some((t) => t.to === me) && !hasPay(trip.members.find((m) => m.id === me)?.pay) && (
          <button type="button" className="secondary" onClick={() => go('#details')}>Let friends pay you by Monzo or PayPal</button>
        )}
        <label className="switch">
          <span className="grow"><strong>Simplify payments</strong>
            <small>{trip.simplify
              ? saved > 0 ? `Saves ${saved} ${saved === 1 ? 'payment' : 'payments'}. You may pay someone who didn't pay for you, but nobody's total changes.` : 'Uses as few payments as possible. Nobody’s total changes.'
              : 'Off, so everyone pays back exactly who paid for them.'}</small></span>
          <input type="checkbox" role="switch" checked={trip.simplify} onChange={(e) => change(trip.id, { type: 'simplify', on: e.target.checked })} />
        </label>
        {trip.members.length > 1 && <button type="button" className="text" onClick={() => go('#pay')}>Record a different payment</button>}
      </section>
      <section>
        <h2>Balances</h2>
        <ul className="bars">
          {[...trip.members].sort((a, b) => net[b.id]! - net[a.id]!).map((m) => {
            const v = net[m.id]!
            return (
              <li key={m.id}>
                <span>{m.id === me ? `${m.name} (you)` : m.name}</span>
                <span className="track"><i className={v >= 0 ? 'up' : 'down'} style={{ width: `${(Math.abs(v) / biggest) * 50}%` }} /></span>
                <b className={v > 0 ? 'good' : v < 0 ? 'bad' : ''}>{v > 0 ? '+' : ''}{formatMoney(v)}</b>
              </li>
            )
          })}
        </ul>
      </section>
    </>
  )
}

function Totals({ trip, me }: { trip: Trip; me: string }) {
  const expenses = trip.expenses.filter((e) => !e.deleted)
  const total = expenses.reduce((s, e) => s + expensePence(e), 0)
  const paid: Record<string, number> = {}
  const cost: Record<string, number> = {}
  for (const e of expenses) {
    paid[e.payer] = (paid[e.payer] ?? 0) + expensePence(e)
    for (const [id, v] of Object.entries(expenseShares(e))) cost[id] = (cost[id] ?? 0) + v
  }
  const groups = CATEGORIES
    .map((c) => ({ c, pence: expenses.filter((e) => e.category === c).reduce((s, e) => s + expensePence(e), 0) }))
    .filter((g) => g.pence).sort((a, b) => b.pence - a.pence)
  if (!total) return <p className="empty">Totals turn up once there's an expense.</p>
  return (
    <>
      <section className="pair">
        <div><p>The whole trip</p><p className="price">{formatMoney(total)}</p></div>
        <div><p>Your share</p><p className="price">{formatMoney(cost[me] ?? 0)}</p></div>
      </section>
      <section>
        <h2>Where it went</h2>
        <ul className="bars plain">
          {groups.map(({ c, pence }) => (
            <li key={c}>
              <span>{CATEGORY_LOOK[c].label}</span>
              <span className="track"><i style={{ width: `${(pence / groups[0]!.pence) * 100}%` }} /></span>
              <b>{formatMoney(pence)}</b>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Who paid for what</h2>
        <table>
          <thead><tr><th scope="col">Person</th><th scope="col">Paid</th><th scope="col">Share</th></tr></thead>
          <tbody>
            {trip.members.map((m) => (
              <tr key={m.id}><th scope="row">{m.name}</th><td>{formatMoney(paid[m.id] ?? 0)}</td><td>{formatMoney(cost[m.id] ?? 0)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
