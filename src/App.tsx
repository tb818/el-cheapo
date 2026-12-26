import { ChevronRight, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { change, go, hideToast, newId, newTripId, setMe, useLocation, useToast, useTrips } from './data'
import { formatMoney } from './core/money.js'
import { balances } from './core/settle.js'
import { Field } from './ui'
import { TripPage } from './Trip'

export function App() {
  const { path, query } = useLocation()
  const tripId = /^\/t\/([A-Za-z0-9]{22})\/?$/.exec(path)?.[1]

  // An app installed from a trip page opens with ?me=…, so it knows who you are.
  useEffect(() => {
    const me = new URLSearchParams(query).get('me')
    if (!tripId || !me) return
    setMe(tripId, me)
    go(path, true)
  }, [tripId, query, path])

  return (
    <>
      {tripId ? <TripPage key={tripId} id={tripId} /> : path === '/new' ? <NewTrip /> : <Home />}
      <ToastBar />
    </>
  )
}

function ToastBar() {
  const toast = useToast()
  const ref = useRef<HTMLDivElement>(null)
  // Reopening the popover puts it above any panel opened since the last message.
  useEffect(() => {
    ref.current?.hidePopover?.()
    if (toast) ref.current?.showPopover?.()
  }, [toast])
  return (
    <div ref={ref} popover="manual" className="toast-area" role="status">
      {toast && (
        <div className="toast" key={toast.key}>
          <span>{toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo!(); hideToast() }}>Undo</button>}
        </div>
      )}
    </div>
  )
}

function Standing({ pence }: { pence: number }) {
  if (pence === 0) return <span className="standing">All square</span>
  return pence > 0
    ? <span className="standing">You're owed <b className="good">{formatMoney(pence)}</b></span>
    : <span className="standing">You owe <b className="bad">{formatMoney(-pence)}</b></span>
}

function Home() {
  const trips = useTrips()
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState('')
  useEffect(() => { document.title = 'El Cheapo' }, [])
  const openLink = () => {
    const id = /(?:^|\/t\/)([A-Za-z0-9]{22})(?![A-Za-z0-9])/.exec(link.trim())?.[1]
    if (id) go(`/t/${id}`)
    else setLinkError("That isn't a trip link. It should have /t/ in it")
  }
  return (
    <main className="page">
      <div className="label big">
        <h1>El Cheapo</h1>
        <p>Split trip costs down to the last penny</p>
        <button type="button" className="primary" onClick={() => go('/new')}><Plus aria-hidden /> New trip</button>
      </div>
      {trips.length > 0 && (
        <section>
          <h2>Your trips</h2>
          <ul className="rows">
            {trips.map(({ trip, me }) => (
              <li key={trip.id}>
                <button type="button" className="row" onClick={() => go(`/t/${trip.id}`)}>
                  <span className="grow">
                    <strong>{trip.name}</strong>
                    <small>{trip.members.length === 1 ? 'Just you so far' : trip.members.map((m) => m.name).join(', ')}</small>
                  </span>
                  {me && me in balances(trip) && <Standing pence={balances(trip)[me]!} />}
                  <ChevronRight aria-hidden className="faint" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Been sent a trip?</h2>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); openLink() }}>
          <input aria-label="Trip link" placeholder="Paste the link" value={link} onChange={(e) => { setLink(e.target.value); setLinkError('') }} />
          <button type="submit" className="secondary">Open</button>
        </form>
        {linkError && <p className="error" role="alert">{linkError}</p>}
      </section>
    </main>
  )
}

function NewTrip() {
  const [name, setName] = useState('')
  const [mine, setMine] = useState(() => localStorage.getItem('my-name') ?? '')
  const [others, setOthers] = useState([{ id: newId(), name: '' }])
  const [error, setError] = useState('')

  const create = () => {
    if (!name.trim()) return setError('Give the trip a name')
    if (!mine.trim()) return setError('Add your own name')
    const id = newTripId()
    const me = { id: newId(), name: mine }
    const problem = change(id, { type: 'create', name, members: [me, ...others.filter((o) => o.name.trim())] }, me.id)
    if (problem) return setError(problem)
    localStorage.setItem('my-name', mine.trim())
    setMe(id, me.id)
    go(`/t/${id}`, true)
  }
  const edit = (id: string, value: string) => setOthers((list) => {
    const next = list.map((o) => (o.id === id ? { ...o, name: value } : o))
    return next.at(-1)!.name.trim() ? [...next, { id: newId(), name: '' }] : next
  })

  return (
    <main className="page">
      <header className="top">
        <h1>New trip</h1>
        <button type="button" className="icon" aria-label="Cancel" onClick={() => go('/', true)}><X /></button>
      </header>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); create() }}>
        <Field label="Where are you off to?">
          {(id) => <input id={id} autoFocus maxLength={60} placeholder="Lisbon" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Your name">
          {(id) => <input id={id} maxLength={40} autoComplete="given-name" value={mine} onChange={(e) => setMine(e.target.value)} />}
        </Field>
        <fieldset className="field">
          <legend>Who else is coming?</legend>
          {others.map((o, i) => (
            <input key={o.id} maxLength={40} aria-label={`Person ${i + 2}`} placeholder="Add a name" value={o.name} onChange={(e) => edit(o.id, e.target.value)} />
          ))}
          <p className="hint">You can add more people later, or they can add themselves from the link.</p>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary">Create trip</button>
      </form>
    </main>
  )
}
