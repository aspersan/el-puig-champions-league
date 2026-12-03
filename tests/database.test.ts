import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { closeDatabase, getDatabase } from '../server/database'

const originalDatabasePath = process.env.DATABASE_PATH

let tempDirectory: string
let databasePath: string

beforeAll(() => {
  closeDatabase()

  tempDirectory = mkdtempSync(join(tmpdir(), 'el-puig-champions-league-'))
  databasePath = join(tempDirectory, 'test.db')
  process.env.DATABASE_PATH = databasePath
})

afterEach(() => {
  closeDatabase()
})

afterAll(() => {
  closeDatabase()

  rmSync(tempDirectory, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  })

  if (originalDatabasePath === undefined) {
    delete process.env.DATABASE_PATH
    return
  }

  process.env.DATABASE_PATH = originalDatabasePath
})

describe('database connection', () => {
  it('applies the required SQLite pragmas', () => {
    const client = getDatabase().$client

    expect(client.name).toBe(databasePath)
    expect(client.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(client.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(client.pragma('busy_timeout', { simple: true })).toBe(5000)
    expect(client.pragma('synchronous', { simple: true })).toBe(1)
  })

  it('returns the same instance on successive calls', () => {
    const first = getDatabase()
    const second = getDatabase()

    expect(second).toBe(first)
  })

  it('opens a new connection after closeDatabase()', () => {
    const first = getDatabase()

    closeDatabase()

    const second = getDatabase()

    expect(second).not.toBe(first)
  })
})
