import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { closeDatabase, getDatabase } from '../../server/database'

const MIGRATIONS_FOLDER = fileURLToPath(
  new URL('../../server/database/migrations', import.meta.url),
)

export interface TestDatabase {
  databasePath: string
  tempDirectory: string
  db: ReturnType<typeof getDatabase>
  restoreEnvironment: () => void
}

export function createTestDatabase(): TestDatabase {
  closeDatabase()

  const previousDatabasePath = process.env.DATABASE_PATH
  const tempDirectory = mkdtempSync(join(tmpdir(), 'el-puig-champions-league-'))
  const databasePath = join(tempDirectory, 'test.db')

  process.env.DATABASE_PATH = databasePath

  const restoreEnvironment = (): void => {
    if (previousDatabasePath === undefined) {
      delete process.env.DATABASE_PATH
      return
    }

    process.env.DATABASE_PATH = previousDatabasePath
  }

  try {
    const db = getDatabase()
    migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })

    return { databasePath, tempDirectory, db, restoreEnvironment }
  } catch (error) {
    closeDatabase()
    rmSync(tempDirectory, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    })
    restoreEnvironment()
    throw error
  }
}

export function destroyTestDatabase(testDatabase: TestDatabase): void {
  closeDatabase()

  rmSync(testDatabase.tempDirectory, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  })

  testDatabase.restoreEnvironment()
}
