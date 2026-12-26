import { dropPayDetails } from '../src/core/retired.js'
import { applyOp, OpError, type Op, type Trip } from '../src/core/trip.js'
import { NoDatabaseError, store } from '../server/store.js'

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const goodId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9]{22}$/.test(id)

/** Say plainly when storage is the problem, without passing on any details of the database. */
async function guard(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work()
  } catch (error) {
    console.error(error)
    return json({ error: error instanceof NoDatabaseError ? error.message : "The database isn't answering" }, 503)
  }
}

export const GET = (request: Request) => guard(() => read(request))
export const POST = (request: Request) => guard(() => write(request))

/** GET /api/trip?id=…&rev=… returns the trip, or 204 when the caller already has that revision. */
async function read(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const id = params.get('id')
  if (!goodId(id)) return json({ error: 'Bad trip link' }, 400)
  const trip = await store().load(id, Number(params.get('rev') ?? -1))
  if (!trip) return json({ error: 'Trip not found' }, 404)
  if (trip === 'same') return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  return json({ trip: dropPayDetails(trip) })
}

/** POST { id, ops } applies the changes in order. Ones that aren't allowed come back in `rejected`. */
async function write(request: Request): Promise<Response> {
  const raw = await request.text()
  if (raw.length > 1_000_000) return json({ error: 'Too much at once' }, 413)
  let body: { id?: unknown; ops?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'Bad request' }, 400)
  }
  const { id, ops } = body ?? {}
  if (!goodId(id) || !Array.isArray(ops) || !ops.length || ops.length > 500) return json({ error: 'Bad request' }, 400)

  for (let attempt = 0; attempt < 8; attempt++) {
    const stored = await store().load(id) as Trip | null
    const before = stored && dropPayDetails(stored)
    let trip = before
    const rejected: { id: string; error: string }[] = []
    for (const op of ops as Op[]) {
      try {
        trip = applyOp(trip, id, op)
      } catch (error) {
        if (!(error instanceof OpError)) console.error(error)
        rejected.push({ id: String(op?.id), error: error instanceof OpError ? error.message : 'That change was not valid' })
      }
    }
    if (!trip) return json({ error: 'Trip not found', rejected }, 404)
    if (trip === before || await store().save(trip, before?.rev ?? null)) return json({ trip, rejected })
    await new Promise((r) => setTimeout(r, 40 * 2 ** attempt * Math.random()))
  }
  return json({ error: 'Busy, try again' }, 503)
}
