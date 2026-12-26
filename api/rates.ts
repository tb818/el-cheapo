import { invert, type Rates } from '../src/core/rates.js'

async function fetchJson(url: string): Promise<any> {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.json()
}

/** Around 160 currencies, refreshed daily. */
async function exchangeRateApi(): Promise<Rates> {
  const data = await fetchJson(process.env.RATES_URL ?? 'https://open.er-api.com/v6/latest/GBP')
  if (data.result !== 'success') throw new Error('ExchangeRate-API had no rates')
  return { date: new Date(data.time_last_update_unix * 1000).toISOString().slice(0, 10), gbpPer: invert(data.rates) }
}

/** Central bank rates for the major currencies, in case the first source is down. */
async function frankfurter(): Promise<Rates> {
  const data = await fetchJson('https://api.frankfurter.dev/v1/latest?base=GBP')
  return { date: data.date, gbpPer: invert(data.rates) }
}

export async function GET(): Promise<Response> {
  try {
    const rates = await exchangeRateApi().catch((error) => {
      console.error(error)
      return frankfurter()
    })
    return Response.json(rates, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400' } })
  } catch (error) {
    console.error(error)
    return Response.json({ error: 'No rates available' }, { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
}
