import { neon } from '@neondatabase/serverless'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Trip } from '../src/core/trip.js'

/**
 * One JSON document per trip. `save` only succeeds if the stored revision is still `from`
 * (null for a new trip), and returns false if someone else saved first.
 */
export interface Store {
  /** Returns 'same' when the stored revision is `knownRev`, so an unchanged trip isn't sent again. */
  load(id: string, knownRev?: number): Promise<Trip | 'same' | null>
  save(trip: Trip, from: number | null): Promise<boolean>
}

export type Query = (text: string, values: unknown[]) => Promise<Record<string, any>[]>

export function postgresStore(query: Query): Store {
  let ready: Promise<unknown> | undefined
  const run: Query = async (text, values) => {
    ready ??= query('create table if not exists trips (id text primary key, rev integer not null, doc jsonb not null, updated_at timestamptz not null default now())', [])
    try {
      await ready
    } catch (error) {
      ready = undefined
      throw error
    }
    return query(text, values)
  }
  return {
    async load(id, knownRev = -1) {
      const [row] = await run('select case when rev = $2 then null else doc end as doc from trips where id = $1', [id, knownRev])
      return row ? (row.doc ?? 'same') : null
    },
    async save(trip, from) {
      const doc = JSON.stringify(trip)
      const rows = from === null
        ? await run('insert into trips (id, rev, doc) values ($1, $2, $3::jsonb) on conflict do nothing returning id', [trip.id, trip.rev, doc])
        : await run('update trips set rev = $2, doc = $3::jsonb, updated_at = now() where id = $1 and rev = $4 returning id', [trip.id, trip.rev, doc, from])
      return rows.length === 1
    },
  }
}

/** For running on a laptop: plain files in a folder. */
export function fileStore(dir: string): Store {
  const file = (id: string) => join(dir, `${id}.json`)
  const read = async (id: string): Promise<Trip | null> => {
    const body = await readFile(file(id), 'utf8').catch(() => null)
    return body ? JSON.parse(body) : null
  }
  let queue: Promise<unknown> = Promise.resolve()
  return {
    async load(id, knownRev) {
      const trip = await read(id)
      return trip && trip.rev === knownRev ? 'same' : trip
    },
    save(trip, from) {
      const run = queue.then(async () => {
        if (((await read(trip.id))?.rev ?? null) !== from) return false
        await mkdir(dir, { recursive: true })
        // Write then rename, so a reader never sees half a file.
        await writeFile(`${file(trip.id)}.tmp`, JSON.stringify(trip))
        await rename(`${file(trip.id)}.tmp`, file(trip.id))
        return true
      })
      queue = run.catch(() => {})
      return run
    },
  }
}

export class NoDatabaseError extends Error {}

/** Vercel can put a prefix on the names it sets, such as STORAGE_DATABASE_URL, so accept those too. */
export function databaseUrl(env: Record<string, string | undefined>): string | undefined {
  const find = (ending: string) => env[ending] ?? Object.entries(env).find(([k, v]) => k.endsWith(`_${ending}`) && v)?.[1]
  const url = find('DATABASE_URL') ?? find('POSTGRES_URL') ?? env.STORAGE_URL
  return url && /^postgres(ql)?:\/\//.test(url) ? url : undefined
}

let shared: Store | undefined
export function store(): Store {
  if (shared) return shared
  if (process.env.DATA_DIR) return (shared = fileStore(process.env.DATA_DIR))
  const url = databaseUrl(process.env)
  if (!url) throw new NoDatabaseError('No database is connected. Add one under Storage in the Vercel project, then redeploy')
  const sql = neon(url)
  return (shared = postgresStore((text, values) => sql.query(text, values)))
}
