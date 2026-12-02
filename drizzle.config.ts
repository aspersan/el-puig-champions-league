import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { defineConfig } from 'drizzle-kit'

const DEFAULT_DATABASE_PATH = './data/puig.db'
const databasePath = process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH

mkdirSync(dirname(databasePath), { recursive: true })

export default defineConfig({
  dialect: 'sqlite',
  schema: './server/database/schema.ts',
  out: './server/database/migrations',
  dbCredentials: {
    url: databasePath,
  },
})
