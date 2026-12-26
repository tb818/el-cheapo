export interface Rates {
  /** Day the rates were published, YYYY-MM-DD */
  date: string
  /** Pounds per one unit of each currency */
  gbpPer: Record<string, number>
}

/** Turn "units per pound" into "pounds per unit", kept to 8 significant figures. */
export function invert(perPound: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = { GBP: 1 }
  for (const [code, value] of Object.entries(perPound)) {
    if (code !== 'GBP' && /^[A-Z]{3}$/.test(code) && typeof value === 'number' && value > 0) {
      out[code] = Number((1 / value).toPrecision(8))
    }
  }
  return out
}
