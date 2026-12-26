import { PGlite } from '@electric-sql/pglite'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { databaseUrl, fileStore, postgresStore } from '../server/store'
import { applyOp, type Op, type Trip } from '../src/core/trip'

const dir = mkdtempSync(join(tmpdir(), 'cheapo-'))
process.env.DATA_DIR = dir
const { GET, POST } = await import('../api/trip')
const id = 'B'.repeat(22)
const at = '2026-12-26T10:00:00Z'
const create: Op = { id: 'op-create', at, by: 'anna', type: 'create', name: 'Rome', members: [{ id: 'anna', name: 'Anna' }] }
const post = (body: unknown) => POST(new Request('http://x/api/trip', { method: 'POST', body: JSON.stringify(body) }))
const get = (q: string) => GET(new Request(`http://x/api/trip?${q}`))

describe('api', () => {
  it('keeps everyone’s changes when they all save at once', async () => {
    expect((await get(`id=${id}`)).status).toBe(404)
    expect((await post({ id, ops: [create] })).status).toBe(200)
    const replies = await Promise.all(Array.from({ length: 5 }, (_, i) =>
      post({ id, ops: [{ id: `op-m${i}`, at, by: 'anna', type: 'member', member: { id: `mem-${i}`, name: `Friend ${i}` } }] })))
    expect(replies.every((r) => r.status === 200)).toBe(true)
    const { trip } = await (await get(`id=${id}`)).json()
    expect(trip.members).toHaveLength(6)
    expect((await get(`id=${id}&rev=${trip.rev}`)).status).toBe(204)
  })
  it('saves the good changes and reports the bad ones', async () => {
    const body = await (await post({ id, ops: [
      { id: 'op-bad1', at, by: 'anna', type: 'rename', name: '' }, { id: 'op-good', at, by: 'anna', type: 'rename', name: 'Milan' }, null,
    ] })).json()
    expect(body.trip.name).toBe('Milan')
    expect(body.rejected).toHaveLength(2)
  })
  it('never hands out payment usernames saved before they were retired, and drops them on the next change', async () => {
    const old = 'C'.repeat(22)
    const files = fileStore(dir)
    const trip = applyOp(null, old, create)
    const withPay = { ...trip, members: [{ ...trip.members[0]!, pay: { monzo: 'example-anna' } }],
      log: [{ id: 'op-pay1', at, by: 'Anna', text: 'set their payment details to monzo.me/example-anna' }, ...trip.log] }
    await files.save(withPay, null)
    const shown = await (await get(`id=${old}`)).text()
    expect(shown).toContain('Anna')
    expect(shown).not.toContain('example-anna')
    const { trip: after } = await (await post({ id: old, ops: [{ id: 'op-ren1', at, by: 'anna', type: 'rename', name: 'Pisa' }] })).json()
    expect(after).toMatchObject({ name: 'Pisa', members: [{ id: 'anna', name: 'Anna' }] })
    expect(JSON.stringify(await files.load(old))).not.toContain('example-anna')
  })
  it('refuses junk', async () => {
    for (const body of [{}, { id: '../../etc/passwd', ops: [create] }, { id, ops: [] }, null]) expect((await post(body)).status).toBe(400)
    expect((await get('id=short')).status).toBe(400)
  })
})

const db = new PGlite()
describe.each([
  ['files', () => fileStore(join(dir, 'other'))],
  ['postgres', () => postgresStore(async (text, values) => (await db.query(text, values)).rows as Record<string, any>[])],
])('%s store', (_, make) => {
  it('only saves on top of the revision that was read', async () => {
    const store = make()
    const trip = applyOp(null, id, create)
    expect(await store.load(id)).toBeNull()
    expect(await store.save(trip, null)).toBe(true)
    expect(await store.save(trip, null)).toBe(false)
    expect(await store.load(id)).toEqual(trip)
    expect(await store.load(id, trip.rev)).toBe('same')
    const next: Trip = { ...trip, rev: trip.rev + 1, name: 'It’s "Rome"' }
    expect(await store.save(next, trip.rev)).toBe(true)
    expect(await store.save(next, trip.rev)).toBe(false)
    expect(await store.load(id)).toEqual(next)
  })
})

it('finds the database address with or without a prefix', () => {
  const url = 'postgresql://db.example/x'
  expect(databaseUrl({ DATABASE_URL: url })).toBe(url)
  expect(databaseUrl({ STORAGE_DATABASE_URL: url })).toBe(url)
  expect(databaseUrl({ POSTGRES_URL: url })).toBe(url)
  expect(databaseUrl({ OTHER: url, DATABASE_URL: '' })).toBeUndefined()
})
