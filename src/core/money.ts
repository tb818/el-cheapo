/** Number of decimal places a currency uses (JPY 0, GBP 2, KWD 3). */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

export function formatMoney(minor: number, currency = 'GBP', digits = currencyDigits(currency)): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(minor / 10 ** digits)
}

/**
 * Parse what a person typed into minor units, or null if it isn't a sensible amount.
 * Accepts "1,234.50" and the continental "12,50".
 */
export function parseAmount(text: string, digits: number): number | null {
  let s = text.replace(/[\s'’]/g, '')
  if (!s) return null
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replaceAll('.', '').replace(',', '.')
  else if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) s = s.replaceAll(',', '')
  else if (/^\d*,\d*$/.test(s)) s = s.replace(',', '.')
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s)
  if (!m || !(m[1] || m[2])) return null
  const fraction = m[2] ?? ''
  if (fraction.length > digits) return null
  const value = Number((m[1] || '0') + fraction.padEnd(digits, '0'))
  return Number.isSafeInteger(value) ? value : null
}

/** Minor units as plain text for an input box. */
export const minorToInput = (minor: number, digits: number) => (minor / 10 ** digits).toFixed(digits)

/** Convert minor units of any currency into GBP pence. `rate` is pounds per one unit. */
export const toPence = (amount: number, digits: number, rate: number) => Math.round((amount / 10 ** digits) * rate * 100)

/**
 * Share `total` out in proportion to `weights`, in whole pence that add up to exactly `total`.
 * Leftover pennies go to the largest remainders; `seed` rotates ties so it isn't always
 * the same person who loses out.
 */
export function allocate(total: number, weights: Record<string, number>, seed = ''): Record<string, number> {
  const entries = Object.entries(weights).filter(([, w]) => w > 0).sort(([a], [b]) => (a < b ? -1 : 1))
  if (!entries.length) return {}
  const scaled = entries.map(([id, w]) => [id, BigInt(Math.round(w * 10_000))] as const)
  const sum = scaled.reduce((s, [, w]) => s + w, 0n)
  if (sum === 0n) return {}
  let offset = 0
  for (const c of seed) offset = (offset * 31 + c.charCodeAt(0)) >>> 0
  const n = scaled.length
  const rows = scaled.map(([id, w], i) => {
    const product = BigInt(total) * w
    return { id, share: Number(product / sum), rest: product % sum, tie: (i + offset) % n }
  })
  let left = total - rows.reduce((s, r) => s + r.share, 0)
  const order = [...rows].sort((a, b) => (a.rest === b.rest ? a.tie - b.tie : a.rest > b.rest ? -1 : 1))
  for (const row of order) {
    if (left-- <= 0) break
    row.share++
  }
  return Object.fromEntries(rows.map((r) => [r.id, r.share]))
}
