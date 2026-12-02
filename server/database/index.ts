import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/better-sqlite3'

const DEFAULT_DATABASE_PATH = './data/puig.db'

type Database = ReturnType<typeof drizzle>

let database: Database | null = null

function getDatabasePath(): string {
  const configuredPath = process.env.DATABASE_PATH?.trim()

  return resolve(configuredPath || DEFAULT_DATABASE_PATH)
}

export function getDatabase(): Database {
  if (database) {
    return database
  }

  const databasePath = getDatabasePath()
  mkdirSync(dirname(databasePath), { recursive: true })

  database = drizzle({
    connection: {
      source: databasePath,
    },
  })

  database.$client.pragma('foreign_keys = ON')
  database.$client.pragma('journal_mode = WAL')
  database.$client.pragma('busy_timeout = 5000')
  database.$client.pragma('synchronous = NORMAL')

  return database
}

export function closeDatabase(): void {
  if (!database) {
    return
  }

  database.$client.close()
  database = null
}
