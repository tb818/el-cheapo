import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { change, closePanel, newId, showToast, today, useRates } from './data'
import { allocate, currencyDigits, formatMoney, minorToInput, parseAmount, toPence } from './core/money.js'
import { CATEGORIES, splitProblem, type Category, type Expense, type SplitMode, type Trip } from './core/trip.js'
import { CATEGORY_LOOK, CurrencyPicker, Field, MemberSelect, Panel, showDay } from './ui'

const MODES: [SplitMode, string][] = [['equal', 'Equally'], ['exact', 'Amounts'], ['percent', 'Percent'], ['shares', 'Shares']]

/** Guess the category from the description until the person picks one. */
const HINTS: [Category, RegExp][] = [
  ['groceries', /supermarket|grocer|tesco|lidl|aldi|carrefour|mercadona|snacks/i],
  ['drinks', /beer|drink|wine|\bbar\b|\bpub\b|cocktail|pint|coffee|caf[eé]/i],
  ['food', /lunch|dinner|breakfast|brunch|pizza|restaurant|meal|tapas|paella|burger|sushi|ice cream|gelato/i],
  ['stay', /hotel|airbnb|hostel|villa|apartment|campsite|\brooms?\b/i],
  ['travel', /taxi|uber|bolt|train|flight|bus|ferry|petrol|fuel|parking|metro|tram|car hire|toll/i],
  ['fun', /ticket|museum|tour|entry|ski|surf|boat|gig|concert|festival/i],
  ['shopping', /shop|souvenir|gift|sun ?cream|market/i],
]
const guess = (title: string): Category => HINTS.find(([, re]) => re.test(title))?.[0] ?? 'other'

const trim = (n: number) => String(Number(n.toPrecision(6)))

export function ExpenseForm({ trip, me, existing }: { trip: Trip; me: string; existing?: Expense }) {
  const rates = useRates()
  const used = useMemo(() => [...new Set([...trip.expenses].reverse().map((e) => e.currency))], [trip])
  const [title, setTitle] = useState(existing?.title ?? '')
  const [amountText, setAmountText] = useState(existing ? minorToInput(existing.amount, existing.digits) : '')
  const [currency, setCurrency] = useState(existing?.currency ?? used[0] ?? 'GBP')
  const [payer, setPayer] = useState(existing?.payer ?? me)
  const [date, setDate] = useState(existing?.date ?? today())
  const [picked, setPicked] = useState<Category | null>(existing?.category ?? null)
  const [mode, setMode] = useState<SplitMode>(existing?.split.mode ?? 'equal')
  const [on, setOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(trip.members.map((m) => [m.id, existing ? m.id in existing.split.parts : true])))
  const [parts, setParts] = useState<Record<string, string>>(() => existing && existing.split.mode !== 'equal'
    ? Object.fromEntries(Object.entries(existing.split.parts).map(([id, v]) =>
      [id, existing.split.mode === 'exact' ? minorToInput(v, existing.digits) : String(v)]))
    : {})
  // An existing expense keeps the rate it was saved with, unless its currency changes.
  const [frozen, setFrozen] = useState(existing ? { rate: existing.rate, date: existing.rateDate } : null)
  const [manual, setManual] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [error, setError] = useState('')

  const digits = existing?.currency === currency ? existing.digits : currencyDigits(currency)
  const amount = parseAmount(amountText, digits)
  const live = rates?.gbpPer[currency]
  const manualRate = manual === null ? null : Number(manual.trim().replace(',', '.'))
  const rate = currency === 'GBP' ? 1 : manualRate ?? frozen?.rate ?? live ?? 0
  const rateDate = currency === 'GBP' ? today() : manual !== null ? 'manual' : frozen?.date ?? rates?.date ?? 'manual'
  const pence = amount && rate > 0 ? toPence(amount, digits, rate) : 0
  const category = picked ?? guess(title)

  const numbers: Record<string, number> = {}
  let badPart = false
  for (const m of trip.members) {
    if (mode === 'equal') {
      if (on[m.id]) numbers[m.id] = 1
      continue
    }
    const typed = parts[m.id]?.trim()
    if (!typed) continue
    const value = mode === 'exact' ? parseAmount(typed, digits) : Number(typed.replace(',', '.'))
    if (value === null || !Number.isFinite(value) || value < 0) badPart = true
    else if (value > 0) numbers[m.id] = value
  }
  const id = useState(() => existing?.id ?? newId())[0]
  const shares = pence ? allocate(pence, numbers, id) : {}
  const sum = Object.values(numbers).reduce((a, b) => a + b, 0)

  const pickMode = (next: SplitMode) => {
    setMode(next)
    if (next === mode) return
    const ids = trip.members.map((m) => m.id)
    if (next === 'shares') setParts(Object.fromEntries(ids.map((x) => [x, '1'])))
    else if (next === 'percent') setParts(Object.fromEntries(Object.entries(allocate(10000, Object.fromEntries(ids.map((x) => [x, 1])), id)).map(([x, v]) => [x, String(v / 100)])))
    else setParts({})
  }
  const pickCurrency = (code: string) => {
    setChoosing(false)
    if (code === currency) return
    setCurrency(code)
    setFrozen(null)
    setManual(null)
  }

  const save = () => {
    if (!title.trim()) return setError('Say what it was for')
    if (!amount) return setError(amountText.trim() ? `That isn't an amount in ${currency}` : 'Enter an amount')
    if (!(rate > 0)) return setError(`There's no exchange rate for ${currency} right now. Type one in`)
    if (badPart) return setError('One of the split numbers makes no sense')
    const split = { mode, parts: numbers }
    const problem = splitProblem(split, amount) ?? change(trip.id, {
      type: 'expense', expense: { id, title, category, date, payer, amount, currency, digits, rate, rateDate, split },
    })
    if (problem) return setError(problem)
    closePanel()
  }
  const remove = () => {
    change(trip.id, { type: 'deleteExpense', expenseId: id })
    closePanel()
    showToast(`${existing!.title} deleted`, () => change(trip.id, { type: 'restoreExpense', expenseId: id }))
  }

  const left = mode === 'exact' ? (amount ?? 0) - sum : mode === 'percent' ? Math.round((100 - sum) * 100) / 100 : 0
  const leftText = !left ? null : mode === 'exact'
    ? `${formatMoney(Math.abs(left), currency, digits)} ${left > 0 ? 'left to share out' : 'too much'}`
    : `${Math.abs(left)}% ${left > 0 ? 'left to share out' : 'too much'}`

  return (
    <Panel title={existing ? 'Edit expense' : 'Add expense'} footer={
      <>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {existing && <button type="button" className="danger" onClick={remove}>Delete</button>}
          <button type="submit" form="expense" className="primary grow">Save{pence ? ` ${formatMoney(pence)}` : ''}</button>
        </div>
      </>
    }>
      <form id="expense" className="stack" onSubmit={(e) => { e.preventDefault(); save() }} onChange={() => setError('')}>
        <div className="amount">
          <button type="button" aria-label={`Currency: ${currency}`} onClick={() => setChoosing(true)}>{currency}<ChevronDown aria-hidden /></button>
          <input autoFocus={!existing} aria-label="Amount" inputMode="decimal" autoComplete="off" placeholder={minorToInput(0, digits)} value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </div>
        {currency !== 'GBP' && (
          <div className="conversion">
            <p><b>{formatMoney(pence)}</b> {manual === null && (rate > 0
              ? <span>at 1 {currency} = £{trim(rate)}, {rateDate === 'manual' ? 'a rate you typed in' : `rate from ${showDay(rateDate)}`}</span>
              : <span>No rate for {currency} right now</span>)}</p>
            {manual === null
              ? <div>
                  <button type="button" className="text" onClick={() => setManual(rate > 0 ? trim(rate) : '')}>Use my own rate</button>
                  {frozen && live && live !== frozen.rate ? <button type="button" className="text" onClick={() => setFrozen(null)}>Use the latest rate</button> : null}
                </div>
              : <div className="rate">
                  <label htmlFor="rate">1 {currency} = £</label>
                  <input id="rate" inputMode="decimal" autoComplete="off" value={manual} onChange={(e) => setManual(e.target.value)} />
                  {(live || frozen) && <button type="button" className="text" onClick={() => setManual(null)}>Undo</button>}
                </div>}
          </div>
        )}
        <Field label="What was it for?">
          {(fid) => <input id={fid} maxLength={80} autoComplete="off" placeholder="Dinner, taxi, regrettable hat" value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <fieldset className="field">
          <legend>Category: {CATEGORY_LOOK[category].label.toLowerCase()}</legend>
          <div className="chips">
            {CATEGORIES.map((c) => {
              const { Icon, label } = CATEGORY_LOOK[c]
              return <button type="button" key={c} aria-pressed={c === category} aria-label={label} title={label} onClick={() => setPicked(c)}><Icon aria-hidden /></button>
            })}
          </div>
        </fieldset>
        <div className="two">
          <Field label="Who paid?">{(fid) => <MemberSelect id={fid} members={trip.members} me={me} value={payer} onChange={setPayer} />}</Field>
          <Field label="When?">{(fid) => <input id={fid} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        </div>
        <fieldset className="field">
          <legend>How to split it</legend>
          <div className="tabs" role="group" aria-label="Split type">
            {MODES.map(([key, text]) => <button type="button" key={key} aria-pressed={mode === key} onClick={() => pickMode(key)}>{text}</button>)}
          </div>
          <ul className="rows">
            {trip.members.map((m) => (
              <li key={m.id}>
                <label className="row">
                  {mode === 'equal' && <input type="checkbox" checked={on[m.id] ?? false} onChange={(e) => setOn({ ...on, [m.id]: e.target.checked })} />}
                  <span className="grow">{m.name}{m.id === me ? ' (you)' : ''}</span>
                  <span className="faint">{shares[m.id] ? formatMoney(shares[m.id]!) : ''}</span>
                  {mode !== 'equal' && (
                    <span className="part"><input inputMode="decimal" autoComplete="off" placeholder="0" aria-label={`${m.name}: ${mode === 'exact' ? currency : mode}`} value={parts[m.id] ?? ''} onChange={(e) => setParts({ ...parts, [m.id]: e.target.value })} />
                      {mode === 'percent' ? '%' : mode === 'exact' ? currency : ''}</span>
                  )}
                </label>
              </li>
            ))}
          </ul>
          {leftText && <p className="hint">{leftText}</p>}
        </fieldset>
        {currency !== 'GBP' && <p className="hint credit"><a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">Rates by Exchange Rate API</a>, updated daily. Saved with the expense, so it won't change later.</p>}
      </form>
      {choosing && (
        <CurrencyPicker codes={Object.keys(rates?.gbpPer ?? { GBP: 1, EUR: 1, USD: 1 })} recent={[...new Set(['GBP', ...used])].slice(0, 6)}
          value={currency} onPick={pickCurrency} onClose={() => setChoosing(false)} />
      )}
    </Panel>
  )
}
