import { Bed, Beer, Car, CircleEllipsis, Search, ShoppingBag, ShoppingCart, Ticket, Utensils, X, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { closePanel } from './data'
import type { Category, Member } from './core/trip.js'

export const CATEGORY_LOOK: Record<Category, { label: string; Icon: LucideIcon }> = {
  food: { label: 'Eating out', Icon: Utensils },
  drinks: { label: 'Drinks', Icon: Beer },
  groceries: { label: 'Groceries', Icon: ShoppingCart },
  stay: { label: 'Somewhere to stay', Icon: Bed },
  travel: { label: 'Getting around', Icon: Car },
  fun: { label: 'Things to do', Icon: Ticket },
  shopping: { label: 'Shopping', Icon: ShoppingBag },
  other: { label: 'Other', Icon: CircleEllipsis },
}

/** A full-height panel over the page. Closes on Escape and the phone's back button. */
export function Panel({ title, onClose = closePanel, children, footer }: {
  title: string; onClose?: () => void; children: ReactNode; footer?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="panel" aria-label={title} onCancel={(e) => { e.preventDefault(); e.stopPropagation(); onClose() }}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}><X /></button>
      </header>
      <div className="panel-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

export function MemberSelect({ id, members, me, value, onChange }: {
  id: string; members: Member[]; me: string | null; value: string; onChange: (id: string) => void
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {members.map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (you)` : m.name}</option>)}
    </select>
  )
}

const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames('en-GB', { type: 'currency' }) : null
export const currencyName = (code: string) => {
  try {
    return names?.of(code) ?? code
  } catch {
    return code
  }
}

export function CurrencyPicker({ codes, recent, value, onPick, onClose }: {
  codes: string[]; recent: string[]; value: string; onPick: (code: string) => void; onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const found = useMemo(() => {
    const q = search.trim().toLowerCase()
    const all = codes.map((code) => ({ code, name: currencyName(code) })).sort((a, b) => a.name.localeCompare(b.name))
    if (q) return all.filter((c) => c.code.toLowerCase().startsWith(q) || c.name.toLowerCase().includes(q))
    return [...recent.map((code) => ({ code, name: currencyName(code) })), ...all.filter((c) => !recent.includes(c.code))]
  }, [codes, recent, search])
  return (
    <Panel title="Currency" onClose={onClose}>
      <div className="search">
        <Search aria-hidden />
        <input autoFocus type="search" aria-label="Search currencies" placeholder="Euro, THB, krona" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ul className="rows">
        {found.map((c) => (
          <li key={c.code}>
            <button type="button" className="row" aria-current={c.code === value || undefined} onClick={() => onPick(c.code)}>
              <span className="grow">{c.name}</span><b>{c.code}</b>
            </button>
          </li>
        ))}
      </ul>
      {!found.length && <p className="empty">No currency called that. Try its three-letter code.</p>}
    </Panel>
  )
}

const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const showDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`))
