import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertDevelopment, assertSafeDemoTarget, parseDemoOptions, parseDemoStage } from '../../scripts/seed-demo'

let directory: string
let target: string

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'puig-demo-safety-'))
  target = join(directory, 'demo.sqlite')
})

afterEach(() => {
  rmSync(directory, { recursive: true, force: true })
})

describe('demo database safety', () => {
  it('defaults to the live stage and accepts the three knockout stages', () => {
    expect(parseDemoStage([])).toBe('directo')
    for (const stage of ['semifinales', 'final', 'campeon']) {
      expect(parseDemoStage([`--stage=${stage}`])).toBe(stage)
    }
  })

  it('rejects unknown stages and extra arguments', () => {
    expect(() => parseDemoStage(['--stage=otro'])).toThrow('Fase no válida')
    expect(() => parseDemoStage(['--stage=final', '--stage=campeon'])).toThrow('Fase no válida')
  })

  it('combines the stage with the optional editions flag', () => {
    expect(parseDemoOptions([])).toEqual({ stage: 'directo', editions: 1 })
    expect(parseDemoOptions(['--editions=2'])).toEqual({ stage: 'directo', editions: 2 })
    expect(parseDemoOptions(['--editions=2', '--stage=final'])).toEqual({ stage: 'final', editions: 2 })
    expect(parseDemoOptions(['--editions=1'])).toEqual({ stage: 'directo', editions: 1 })
    expect(() => parseDemoOptions(['--editions=3'])).toThrow('Ediciones no válidas')
    expect(() => parseDemoOptions(['--editions=2', '--editions=2'])).toThrow('Ediciones no válidas')
  })

  it('refuses production in either environment source', () => {
    expect(() => assertDevelopment('production', undefined)).toThrow('NODE_ENV=production')
    expect(() => assertDevelopment(undefined, 'production')).toThrow('NODE_ENV=production')
    expect(() => assertDevelopment('development', undefined)).not.toThrow()
  })

  it('refuses a target that matches a protected path before opening it', () => {
    writeFileSync(target, 'protected content')
    expect(() => assertSafeDemoTarget(target, [join(directory, '.', 'demo.sqlite')]))
      .toThrow('base de datos protegida')
    expect(readFileSync(target, 'utf8')).toBe('protected content')
  })

  it('refuses an existing unmarked SQLite database and leaves its data intact', () => {
    const client = drizzle({ connection: { source: target } }).$client
    try {
      client.exec('CREATE TABLE saved (value TEXT); INSERT INTO saved VALUES (\'protected\')')
      expect(() => assertSafeDemoTarget(target, [])).toThrow('no es una base de datos de demostración')
      expect(client.prepare('SELECT value FROM saved').pluck().get()).toBe('protected')
    } finally {
      client.close()
    }
  })

  it('reports an in-use database in Spanish when WAL sidecars are present', () => {
    const client = drizzle({ connection: { source: target } }).$client
    try {
      client.pragma('journal_mode = WAL')
      client.exec('CREATE TABLE demo (value TEXT)')
      expect(() => assertSafeDemoTarget(target, [])).toThrow('Detén el servidor de desarrollo')
    } finally {
      client.close()
    }
  })
})
