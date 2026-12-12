import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseImportCsv } from '../server/utils/import-csv'
import { runTeamImport } from '../scripts/import-teams'
import { closeDatabase } from '../server/database'
import * as schema from '../server/database/schema'
import { planTeamImport } from '../server/services/team-import-plan'
import { createTeam, getTeam, listTeams } from '../server/services/teams'
import { createTournament } from '../server/services/tournaments'
import { rosterSchema, teamCreateSchema } from '../server/validation/team'
import { tournamentCreateSchema } from '../server/validation/tournament'
import { createTestDatabase, destroyTestDatabase, type TestDatabase } from './helpers/database'

const headers = [
  'Nombre del equipo', 'Curso', 'Color de la camiseta', 'Capitán (jugador 1)',
  ...Array.from({ length: 11 }, (_, i) => `Jugador ${i + 2}`),
  'Correo del Capitán', 'Escudo', '',
]

function row(values: Record<number, string> = {}) {
  return headers.map((_, index) => values[index] ?? (index === 0 ? 'Equipo Prueba 1' : ''))
}

function csv(rows: string[][], labels = headers) {
  const encode = (cell: string) => /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell
  return [labels, ...rows].map((record) => record.map(encode).join(',')).join('\r\n')
}

describe('shared team import planning', () => {
  it('reports all missing and duplicated required headers without mapping partial records', () => {
    const labels = headers.map(label => label === 'Jugador 12' ? ' CURSO ' : label)
    const { candidates, report } = planTeamImport(csv([row()], labels), new Set(), { firstWordOnly: false })
    expect(candidates).toEqual([])
    expect(report.counts).toEqual({ teams: 0, players: 0, errors: 2, warnings: 0, changes: 0 })
    expect(report.errors).toMatchObject([
      { code: 'duplicate_header', row: 1, column: 'Curso' },
      { code: 'missing_header', row: 1, column: 'Jugador 12' },
    ])
  })

  it('reports duplicates produced by first-word conversion in the original player column', () => {
    const text = csv([row({ 3: 'Ada Uno', 14: 'ADA Dos' })])
    const { candidates, report } = planTeamImport(text, new Set(), { firstWordOnly: true })
    expect(candidates).toEqual([])
    expect(report.errors).toMatchObject([{ code: 'duplicate_player', row: 2, column: 'Jugador 12' }])
    expect(report.changes).toMatchObject([{ before: 'Ada Uno', after: 'Ada' }, { before: 'ADA Dos', after: 'ADA' }])
  })
})

describe('team import with synthetic records', () => {
  let fixture: TestDatabase
  let tournamentId: number
  let messages: string[]

  beforeEach(() => {
    fixture = createTestDatabase()
    tournamentId = createTournament(fixture.db, tournamentCreateSchema.parse({ name: 'Torneo de prueba' })).id
    messages = []
  })

  afterEach(() => destroyTestDatabase(fixture))

  function run(text: string, options: { apply?: boolean; firstWordOnly?: boolean; tournamentId?: number } = {}) {
    return runTeamImport(text, { tournamentId, ...options }, (message) => messages.push(message))
  }

  function teams() {
    return listTeams(fixture.db, tournamentId)
  }

  it('imports normalized headers, BOM, quoted commas, newlines, emoji, gaps and trailing spaces', async () => {
    const labels = headers.map((label) => `  ${label.normalize('NFD').toUpperCase().replaceAll(' ', '\t  ')}  `)
    const text = '\uFEFF' + csv([
      row({
        0: ' Equipo Prueba, "Uno" 🏆 ',
        1: ' Ciclo  A\r\nNivel de prueba ',
        2: ' ÁZUL\t MARINO ',
        3: ' Jugador   A ',
        5: ' Jugador B ',
        14: '  Jugador C  ',
        15: 'capitan@example.invalid',
        16: 'ignorado',
      }),
    ], labels)
    expect(await run(text, { apply: true })).toBe(0)
    const [team] = teams()
    expect(team?.name).toBe('Equipo Prueba, "Uno" 🏆')
    const detail = getTeam(fixture.db, tournamentId, team?.id ?? 0)
    expect(detail).toMatchObject({
      cycle: 'Ciclo  A\r\nNivel de prueba',
      shirtColor: '#1E3A8A',
      captainEmail: 'capitan@example.invalid',
      badgePath: null,
      players: [
        { name: 'Jugador A', isCaptain: true, sortOrder: 0 },
        { name: 'Jugador B', isCaptain: false, sortOrder: 1 },
        { name: 'Jugador C', isCaptain: false, sortOrder: 2 },
      ],
    })
    expect(messages.join('\n')).not.toContain('capitan@example.invalid')
    expect(readdirSync(fixture.tempDirectory).filter((file) => file.startsWith('test.db.bak-'))).toHaveLength(1)
  })

  it('keeps player order when the CSV roster columns are reordered', async () => {
    const order = [14, ...[...headers.keys()].filter((index) => index !== 14)]
    const record = row({ 3: 'Jugador A', 4: 'Jugador B', 14: 'Jugador C' })
    const text = csv([order.map((index) => record[index] ?? '')], order.map((index) => headers[index] ?? ''))
    expect(await run(text, { apply: true })).toBe(0)
    expect(getTeam(fixture.db, tournamentId, teams()[0]?.id ?? 0)?.players.map(({ name }) => name))
      .toEqual(['Jugador A', 'Jugador C', 'Jugador B'])
  })

  it('warns without promoting another player if the captain is missing', async () => {
    expect(await run(csv([row({ 14: 'Jugador A' })]), { apply: true })).toBe(0)
    expect(messages.join('\n')).toContain('columna "Capitán (jugador 1)": el equipo no tiene capitán')
    expect(getTeam(fixture.db, tournamentId, teams()[0]?.id ?? 0)?.players).toMatchObject([
      { name: 'Jugador A', isCaptain: false, sortOrder: 1 },
    ])
  })

  it('accepts 12 players, ignores a 13th extra column, and shares the server limit', async () => {
    const full = row(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 3, `Jugador ${i + 1}`])))
    expect(await run(csv([[...full, 'Jugador extra']], [...headers, 'Jugador 13']), { apply: true })).toBe(0)
    expect(teams()[0]?.playerCount).toBe(12)
    expect(rosterSchema.safeParse({ captain: full[3], players: [...full.slice(4, 15), 'Jugador extra'] }).success).toBe(false)
  })

  it('reports the column of a duplicate player, ignoring case and collapsing whitespace', async () => {
    expect(await run(csv([row({ 3: 'Jugador A', 14: ' jugador   a ' })]), { apply: true })).toBe(1)
    expect(messages.join('\n')).toContain('columna "Jugador 12": Nombre de jugador duplicado')
    expect(teams()).toEqual([])
  })

  it('checks duplicate team names in the CSV and the tournament with the server rule', async () => {
    createTeam(fixture.db, tournamentId, teamCreateSchema.parse({ name: 'Equipo Prueba 1' }))
    const text = csv([row(), row({ 0: ' EQUIPO PRUEBA 1 ' })])
    expect(await run(text, { apply: true })).toBe(1)
    expect(messages.join('\n')).toContain('fila 2, equipo "Equipo Prueba 1", columna "Nombre del equipo": el nombre del equipo ya existe')
    expect(messages.join('\n')).toContain('fila 3, equipo "EQUIPO PRUEBA 1", columna "Nombre del equipo": nombre de equipo duplicado')
    expect(teams()).toHaveLength(1)
  })

  it('reports an invalid captain email without echoing any addresses', async () => {
    const text = csv([row({ 0: 'Equipo Prueba nombre@example.invalid', 3: 'otro@example.invalid Nombre', 15: 'privado@@example.invalid' })])
    expect(await run(text, { firstWordOnly: true })).toBe(1)
    expect(messages.join('\n')).toContain('columna "Correo del Capitán": El correo del capitán no es válido')
    expect(messages.join('\n')).not.toContain('@')
  })

  it.each(['Ultravioleta', 'Rojo y azul'])('imports a null color with a warning for %s', async (color) => {
    expect(await run(csv([row({ 2: color, 3: 'Jugador A' })]), { apply: true })).toBe(0)
    expect(messages.join('\n')).toContain('columna "Color de la camiseta": color desconocido o ambiguo')
    expect(teams()[0]?.shirtColor).toBeNull()
  })

  it('warns about parentheses and three words and previews every first-word change', async () => {
    const text = csv([row({ 3: 'Jose Antonio', 4: '(Alias (viejo)) Jugador A', 14: 'Nombre De Prueba' })])
    expect(await run(text, { firstWordOnly: true })).toBe(0)
    const output = messages.join('\n')
    expect(output).toContain('"Jose Antonio" -> "Jose"')
    expect(output).toContain('"(Alias (viejo)) Jugador A" -> "Jugador"')
    expect(output).toContain('"Nombre De Prueba" -> "Nombre"')
    expect(output).toContain('1 equipos, 3 jugadores, 2 avisos, 0 errores')
    expect(await run(text, { firstWordOnly: true, apply: true })).toBe(0)
    expect(getTeam(fixture.db, tournamentId, teams()[0]?.id ?? 0)?.players.map(({ name }) => name))
      .toEqual(['Jose', 'Jugador', 'Nombre'])
  })

  it('rejects missing headers, empty and overlong team names, and overlong cycles', async () => {
    expect(await run(csv([], headers.filter((header) => header !== 'Jugador 12')))).toBe(1)
    expect(messages.join('\n')).toContain('columna "Jugador 12": falta la cabecera obligatoria')
    expect(await run(csv([row({ 0: ' ', 1: 'A'.repeat(81) }), row({ 0: 'P'.repeat(61) })]))).toBe(1)
    expect(messages.join('\n')).toContain('equipo "(sin nombre)", columna "Nombre del equipo"')
    expect(messages.join('\n')).toContain('columna "Curso": El curso no puede superar los 80 caracteres')
    expect(messages.join('\n')).toContain('2 equipos, 0 jugadores, 2 avisos, 3 errores')
  })

  it('reports the physical line of records after multiline cells and rejects malformed quotes', () => {
    expect(parseImportCsv('"a","b\r\nb" \r\nc,d')).toEqual([
      { line: 1, cells: ['a', 'b\r\nb'] },
      { line: 3, cells: ['c', 'd'] },
    ])
    expect(() => parseImportCsv('a,b\r\nc,"d')).toThrow('fila 2, columna 2')
    expect(() => parseImportCsv('"a"x,b')).toThrow('fila 1, columna 1')
  })

  it('refuses a missing tournament and a missing database without creating a file', async () => {
    expect(await run(csv([]), { tournamentId: tournamentId + 1, apply: true })).toBe(1)
    expect(messages.join('\n')).toContain('No existe el torneo')
    const withoutDatabase = join(fixture.tempDirectory, 'inexistente.db')
    process.env.DATABASE_PATH = withoutDatabase
    expect(await run(csv([]), { apply: true })).toBe(1)
    expect(messages.join('\n')).toContain('No existe el archivo de la base de datos')
    expect(readdirSync(fixture.tempDirectory)).not.toContain('inexistente.db')
  })

  it('dry-runs a stopped WAL database without changing the file or creating sidecars or backups', async () => {
    closeDatabase()
    const before = readFileSync(fixture.databasePath)
    const files = readdirSync(fixture.tempDirectory)
    expect(await run(csv([row({ 3: 'Jugador A' })]))).toBe(0)
    expect(readFileSync(fixture.databasePath)).toEqual(before)
    expect(readdirSync(fixture.tempDirectory)).toEqual(files)
  })

  it('blocks the whole apply when the last row fails validation', async () => {
    const before = readdirSync(fixture.tempDirectory)
    expect(await run(csv([row({ 3: 'Jugador A' }), row({ 0: 'Equipo Prueba 2', 15: 'correo inválido' })]), { apply: true })).toBe(1)
    expect(teams()).toEqual([])
    expect(fixture.db.select().from(schema.players).all()).toEqual([])
    expect(readdirSync(fixture.tempDirectory)).toEqual(before)
  })

  it('rolls back earlier writes if the last roster insert fails and keeps a pre-import backup', async () => {
    createTeam(fixture.db, tournamentId, teamCreateSchema.parse({ name: 'Equipo previo' }))
    fixture.db.$client.exec(`
      CREATE TRIGGER reject_test_player BEFORE INSERT ON players
      WHEN NEW.name = 'Jugador Fallo'
      BEGIN SELECT RAISE(ABORT, 'fallo de prueba'); END
    `)
    const text = csv([row({ 3: 'Jugador A' }), row({ 0: 'Equipo Prueba 2', 3: 'Jugador Fallo' })])
    expect(await run(text, { apply: true })).toBe(1)
    expect(messages.join('\n')).toContain('fila 3, equipo "Equipo Prueba 2"')
    expect(teams().map(({ name }) => name)).toEqual(['Equipo previo'])
    expect(fixture.db.select().from(schema.players).all()).toEqual([])

    const backups = readdirSync(fixture.tempDirectory).filter((file) => file.startsWith('test.db.bak-'))
    expect(backups).toHaveLength(1)
    const backup = drizzle({
      connection: { source: join(fixture.tempDirectory, backups[0] ?? ''), readonly: true, fileMustExist: true },
      schema,
    })
    try {
      expect(listTeams(backup, tournamentId).map(({ name }) => name)).toEqual(['Equipo previo'])
    } finally {
      backup.$client.close()
    }
  })
})
