import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../server/database'
import * as schema from '../server/database/schema'
import { getAdminTournamentList, setActiveTournament } from '../server/services/tournaments'

const MIGRATIONS = fileURLToPath(new URL('../server/database/migrations', import.meta.url))
const JOURNAL = 'meta/_journal.json'
const TIMESTAMP = '2026-01-01T10:00:00.000Z'

let directory: string
let databasePath: string
let db: Database

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'puig-tournament-settings-'))
  databasePath = join(directory, 'synthetic.sqlite')
  db = drizzle({ connection: { source: databasePath }, schema })
  db.$client.pragma('foreign_keys = ON')
  db.$client.pragma('journal_mode = WAL')
})

afterEach(() => {
  db.$client.close()
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

function migrateThrough0001() {
  const previous = join(directory, 'previous')
  mkdirSync(join(previous, 'meta'), { recursive: true })
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, JOURNAL), 'utf8')) as {
    entries: { tag: string }[]
  }
  const entries = journal.entries.slice(0, 2)
  expect(entries.map(({ tag }) => tag)).toEqual(['0000_init_schema', '0001_dear_owl'])
  for (const { tag } of entries) {
    copyFileSync(join(MIGRATIONS, `${tag}.sql`), join(previous, `${tag}.sql`))
  }
  writeFileSync(join(previous, JOURNAL), JSON.stringify({ ...journal, entries }))
  migrate(db, { migrationsFolder: previous })
}

describe('tournament settings migration', () => {
  it('creates an empty singleton table with a fixed key and a foreign key on a fresh database', () => {
    migrate(db, { migrationsFolder: MIGRATIONS })
    expect(db.select().from(schema.tournamentSettings).all()).toEqual([])
    expect(getAdminTournamentList(db)).toEqual({ tournaments: [], defaultTournamentId: null, publicCurrentId: null })
    expect(() => db.insert(schema.tournamentSettings).values({ id: 2 }).run())
      .toThrow(/CHECK constraint failed/)
    expect(() => db.insert(schema.tournamentSettings).values({ id: 1, activeTournamentId: 99 }).run())
      .toThrow(/FOREIGN KEY constraint failed/)
    db.insert(schema.tournamentSettings).values({ id: 1 }).run()
    expect(() => db.insert(schema.tournamentSettings).values({ id: 1 }).run())
      .toThrow(/UNIQUE constraint failed/)
  })

  it('upgrades a populated 0001 database without changing any existing rows', () => {
    migrateThrough0001()
    db.insert(schema.tournaments).values({
      id: 14, name: 'Edición sintética', status: 'finished', revision: 6,
      createdAt: TIMESTAMP, updatedAt: TIMESTAMP,
      tvDisplayState: '{"mode":"split","panel":"upcoming","showNextMatchPopup":false}',
    }).run()
    db.insert(schema.groups).values({ id: 5, tournamentId: 14, name: 'Grupo A', sortOrder: 1 }).run()
    db.insert(schema.teams).values([
      { id: 7, tournamentId: 14, name: 'Equipo A', groupId: 5 },
      { id: 9, tournamentId: 14, name: 'Equipo B', groupId: 5 },
    ]).run()
    db.insert(schema.players).values({ teamId: 7, name: 'Jugador ficticio', sortOrder: 0 }).run()
    db.insert(schema.matches).values({
      tournamentId: 14, stage: 'group', groupId: 5, matchOrder: 1,
      homeTeamId: 7, awayTeamId: 9, status: 'finished', homeGoals: 2,
    }).run()
    const snapshot = () => ({
      tournaments: db.select().from(schema.tournaments).all(),
      groups: db.select().from(schema.groups).all(),
      teams: db.select().from(schema.teams).all(),
      players: db.select().from(schema.players).all(),
      matches: db.select().from(schema.matches).all(),
    })
    const before = snapshot()

    migrate(db, { migrationsFolder: MIGRATIONS })

    expect(snapshot()).toEqual(before)
    expect(db.select().from(schema.tournamentSettings).all()).toEqual([])
    expect(db.$client.pragma('foreign_key_check')).toEqual([])
    expect(getAdminTournamentList(db)).toMatchObject({
      defaultTournamentId: 14, publicCurrentId: 14,
      tournaments: [{ id: 14, isActive: false, teamCount: 2, groupCount: 1 }],
    })
  })

  it('takes the SQLite writer lock before checking an activation target', () => {
    migrate(db, { migrationsFolder: MIGRATIONS })
    const other = drizzle({ connection: { source: databasePath, timeout: 0 }, schema })
    other.$client.pragma('foreign_keys = ON')
    try {
      db.transaction(() => {
        expect(() => setActiveTournament(other, 99)).toThrow(/database is locked/)
      }, { behavior: 'immediate' })
      expect(setActiveTournament(other, 99)).toBe(false)
      expect(other.select().from(schema.tournamentSettings).all()).toEqual([])
    } finally {
      other.$client.close()
    }
  })
})
