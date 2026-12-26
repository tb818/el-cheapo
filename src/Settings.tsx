import { Download, Share2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { change, forgetTrip, go, newId, setMe, showToast, useTrip } from './data'
import { toCsv } from './csv'
import { describePay } from './core/pay.js'
import { isInvolved, type Member, type Trip } from './core/trip.js'
import { shareTrip } from './Trip'
import { Field, MemberSelect, Panel } from './ui'

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function SettingsPanel({ trip, me }: { trip: Trip; me: string }) {
  const { unsent } = useTrip(trip.id)
  const [name, setName] = useState('')
  const [leaving, setLeaving] = useState(false)
  const tell = (problem: string | null) => { if (problem) showToast(problem) }

  const download = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([toCsv(trip)], { type: 'text/csv' }))
    link.download = `${trip.name.replace(/[^\p{L}\p{N} -]/gu, '')}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  }
  const add = () => {
    const problem = change(trip.id, { type: 'member', member: { id: newId(), name } })
    if (problem) showToast(problem)
    else setName('')
  }
  return (
    <Panel title="Trip settings">
      <div className="stack">
        <Field label="Trip name">
          {(id) => <Renamer id={id} value={trip.name} max={60} onSave={(v) => change(trip.id, { type: 'rename', name: v })} />}
        </Field>
        <section>
          <h3>People</h3>
          <ul className="people">
            {trip.members.map((m) => <Person key={m.id} trip={trip} member={m} me={me} tell={tell} />)}
          </ul>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); add() }}>
            <input aria-label="New person's name" placeholder="Add someone" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="secondary">Add</button>
          </form>
          <p className="hint">New people aren't added to expenses that already exist.</p>
        </section>
        <Field label="You are">{(id) => <MemberSelect id={id} members={trip.members} me={null} value={me} onChange={(v) => setMe(trip.id, v)} />}</Field>
        <section>
          <h3>How to pay you</h3>
          <p className="hint">{describePay(trip.members.find((m) => m.id === me)?.pay) || 'Add Monzo or PayPal, and friends who owe you can pay with the amount filled in.'}</p>
          <button type="button" className="secondary" onClick={() => go('#details')}>{trip.members.find((m) => m.id === me)?.pay ? 'Change' : 'Add Monzo or PayPal'}</button>
        </section>
        <section>
          <h3>Share and export</h3>
          <p className="hint">Anyone with the link can see and change this trip.</p>
          <div className="actions">
            <button type="button" className="secondary grow" onClick={() => void shareTrip(trip)}><Share2 aria-hidden /> Share link</button>
            <button type="button" className="secondary grow" onClick={download}><Download aria-hidden /> Spreadsheet</button>
          </div>
        </section>
        <section>
          <h3>What's happened</h3>
          <ul className="log">
            {trip.log.slice(0, 50).map((l) => <li key={l.id}><span>{l.by} {l.text}</span><time dateTime={l.at}>{when.format(new Date(l.at))}</time></li>)}
          </ul>
        </section>
        <section>
          {leaving
            ? <>
                <p>{unsent ? `${unsent} unsent ${unsent === 1 ? 'change' : 'changes'} will be lost. ` : ''}The trip stays for everyone else, and you can come back with the link.</p>
                <div className="actions">
                  <button type="button" className="secondary grow" onClick={() => setLeaving(false)}>Keep it</button>
                  <button type="button" className="danger grow" onClick={() => { go('/', true); forgetTrip(trip.id) }}>Remove</button>
                </div>
              </>
            : <button type="button" className="danger" onClick={() => setLeaving(true)}>Remove from this phone</button>}
        </section>
      </div>
    </Panel>
  )
}

function Person({ trip, member, me, tell }: { trip: Trip; member: Member; me: string; tell: (p: string | null) => void }) {
  const removable = member.id !== me && !isInvolved(trip, member.id)
  return (
    <li>
      <Renamer label={`Rename ${member.name}`} value={member.name} max={40} onSave={(name) => change(trip.id, { type: 'member', member: { ...member, name } })} />
      {removable && <button type="button" className="icon" aria-label={`Remove ${member.name}`} onClick={() => tell(change(trip.id, { type: 'removeMember', memberId: member.id }))}><Trash2 /></button>}
    </li>
  )
}

/** A name you can type over. Saves when you leave the box or press Enter, and puts the old one back if it isn't allowed. */
function Renamer({ id, label, value, max, onSave }: { id?: string; label?: string; value: string; max: number; onSave: (v: string) => string | null }) {
  const [draft, setDraft] = useState<string | null>(null)
  const finish = () => {
    if (draft !== null && draft.trim() !== value) {
      const problem = onSave(draft)
      if (problem) showToast(problem)
    }
    setDraft(null)
  }
  return <input id={id} aria-label={label} maxLength={max} value={draft ?? value} onChange={(e) => setDraft(e.target.value)} onBlur={finish}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}
