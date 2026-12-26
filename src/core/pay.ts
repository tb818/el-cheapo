import { minorToInput } from './money.js'

export const PROVIDERS = ['monzo', 'paypal'] as const
export type Provider = (typeof PROVIDERS)[number]
/** Usernames only. Links are always built here, so a trip can never hold an address that leads somewhere else. */
export type PayDetails = Partial<Record<Provider, string>>

export const PROVIDER_LOOK: Record<Provider, { label: string; prefix: string }> = {
  monzo: { label: 'Monzo', prefix: 'monzo.me/' },
  paypal: { label: 'PayPal', prefix: 'paypal.me/' },
}
// PayPal's rule is published. Monzo's isn't, so this only allows what is safe in an address.
const ALLOWED: Record<Provider, RegExp> = {
  monzo: /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/,
  paypal: /^[A-Za-z0-9]{1,20}$/,
}
const PASTED: Record<Provider, RegExp> = {
  monzo: /^(?:https?:\/\/)?(?:www\.)?monzo\.me\/([^/?#]+)(?:[/?#].*)?$/i,
  paypal: /^(?:https?:\/\/)?(?:www\.)?(?:paypal\.me|paypal\.com\/paypalme)\/([^/?#]+)(?:[/?#].*)?$/i,
}

export const isUsername = (provider: Provider, value: unknown): value is string =>
  typeof value === 'string' && ALLOWED[provider].test(value)

/** The username in whatever someone typed or pasted, '' if they left it blank, or null if there isn't one. */
export function readUsername(provider: Provider, typed: string): string | null {
  const s = typed.trim()
  if (!s) return ''
  const name = PASTED[provider].exec(s)?.[1] ?? s.replace(/^@/, '')
  return isUsername(provider, name) ? name : null
}

/** Opens the payment with the amount filled in. Neither service tells us whether it was then paid. */
export function payLink(provider: Provider, username: string, pence: number, note: string): string {
  const name = encodeURIComponent(username)
  const pounds = minorToInput(pence, 2)
  return provider === 'monzo'
    ? `https://monzo.me/${name}/${pounds}?d=${encodeURIComponent(note)}`
    : `https://paypal.me/${name}/${pounds}GBP`
}

export const samePay = (a: PayDetails = {}, b: PayDetails = {}) => PROVIDERS.every((p) => a[p] === b[p])
export const hasPay = (pay?: PayDetails) => PROVIDERS.some((p) => pay?.[p])
export const describePay = (pay: PayDetails = {}) =>
  PROVIDERS.filter((p) => pay[p]).map((p) => PROVIDER_LOOK[p].prefix + pay[p]).join(' and ')
