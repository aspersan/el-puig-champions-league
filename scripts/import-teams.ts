import { closeSync, existsSync, openSync, readFileSync, realpathSync, statSync, unlinkSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { getDatabasePath } from '../server/database'
import * as schema from '../server/database/schema'
import { createTeam, listTeams, teamNameKey } from '../server/services/teams'
import { getTournament } from '../server/services/tournaments'
import { SHIRT_COLORS } from '../server/validation/shirt-colors'
import { teamCreateWithRosterSchema, type TeamCreateWithRosterInput } from '../server/validation/team'
import { CsvSyntaxError, parseImportCsv } from './import-csv'

const TEAM = 'Nombre del equipo'
const CYCLE = 'Curso'
const COLOR = 'Color de la camiseta'
const CAPTAIN = 'Capitán (jugador 1)'
const EMAIL = 'Correo del Capitán'
const ROSTER = [CAPTAIN, ...Array.from({ length: 11 }, (_, i) => `Jugador ${i + 2}`)]
const HEADERS = [TEAM, CYCLE, COLOR, ...ROSTER, EMAIL]

interface ImportOptions {
  tournamentId: number
  firstWordOnly?: boolean
  apply?: boolean
}

interface Candidate {
  location: string
  input: TeamCreateWithRosterInput
}

class ImportError extends Error {}

function normalizedLabel(value: string): string {
  return value.normalize('NFD').replace(/[\p{M}\s]/gu, '').toLowerCase()
}

function display(value: string): string {
  // Free-text cells can contain a pasted address, even outside the email column.
  return JSON.stringify(value.replace(/\S*@\S*/g, '[correo oculto]'))
}

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function firstWord(value: string): string {
  while (/\([^()]*\)/.test(value)) {
    value = value.replace(/\([^()]*\)/g, ' ')
  }
  return value.trim().split(/\s+/, 1)[0] ?? ''
}

function schemaMessage(field: string, issueCode: string): string {
  switch (field) {
    case 'name': return 'El nombre del equipo debe tener de 1 a 60 caracteres.'
    case 'cycle': return 'El curso no puede superar los 80 caracteres.'
    case 'captainEmail': return 'El correo del capitán no es válido.'
    case 'roster':
      return issueCode === 'custom'
        ? 'Nombre de jugador duplicado en el equipo.'
        : 'El nombre del jugador debe tener de 1 a 60 caracteres.'
    default: return 'Valor no válido.'
  }
}

function planImport(
  csv: string,
  existingNames: ReadonlySet<string>,
  options: ImportOptions,
  print: (message: string) => void,
  tournamentFound: boolean,
) {
  const candidates: Candidate[] = []
  let errors = 0
  let warnings = 0
  let players = 0
  let teams = 0

  function error(message: string) {
    errors++
    print(`ERROR: ${message}`)
  }

  function warn(message: string) {
    warnings++
    print(`AVISO: ${message}`)
  }

  function report() {
    print(`Resumen: ${teams} equipos, ${players} jugadores, ${warnings} avisos, ${errors} errores.`)
    return { candidates, errors }
  }

  if (!tournamentFound) error(`No existe el torneo con id ${options.tournamentId}.`)

  let rows: ReturnType<typeof parseImportCsv>
  try {
    rows = parseImportCsv(csv)
  } catch (issue) {
    if (!(issue instanceof CsvSyntaxError)) throw issue
    error(issue.message)
    return report()
  }

  const [header, ...records] = rows
  const csvHeaders = header?.cells.map(normalizedLabel) ?? []
  const columns = new Map<string, number>()

  for (const name of HEADERS) {
    const key = normalizedLabel(name)
    const index = csvHeaders.indexOf(key)
    const location = `fila ${header?.line ?? 1}, columna ${display(name)}`
    if (index === -1) {
      error(`${location}: falta la cabecera obligatoria.`)
    } else if (index !== csvHeaders.lastIndexOf(key)) {
      error(`${location}: la cabecera obligatoria está repetida.`)
    } else {
      columns.set(name, index)
    }
  }
  if (columns.size !== HEADERS.length) return report()

  const rosterColumns = [...ROSTER].sort((a, b) => (columns.get(a) ?? 0) - (columns.get(b) ?? 0))
  const seenNames = new Set<string>()
  for (const row of records) {
    const cell = (column: string) => row.cells[columns.get(column) ?? -1] ?? ''
    const name = cell(TEAM).trim()
    const location = `fila ${row.line}, equipo ${display(name || '(sin nombre)')}`
    const at = (column: string) => `${location}, columna ${display(column)}`
    const nameKey = teamNameKey(name)
    teams++

    if (nameKey) {
      if (seenNames.has(nameKey)) error(`${at(TEAM)}: nombre de equipo duplicado en el CSV.`)
      if (existingNames.has(nameKey)) error(`${at(TEAM)}: el nombre del equipo ya existe en el torneo.`)
      seenNames.add(nameKey)
    }

    const color = normalizedLabel(cell(COLOR))
    const shirtColor = SHIRT_COLORS.find(({ name, hex }) =>
      color === normalizedLabel(name) || color === normalizedLabel(hex),
    )?.hex ?? null
    if (color && shirtColor === null) {
      warn(`${at(COLOR)}: color desconocido o ambiguo; se dejará sin color.`)
    }

    const rosterCells = rosterColumns.flatMap((column) => {
      const original = cell(column)
      const normalized = collapseWhitespace(original)
      if (!normalized) return []

      if (/[()]/.test(normalized) || normalized.split(' ').length >= 3) {
        warn(`${at(column)}: el proyecto solo registra nombre de pila o pseudónimo: revisa esta celda.`)
      }

      const value = options.firstWordOnly ? firstWord(normalized) : normalized
      if (options.firstWordOnly && !options.apply && original !== value) {
        print(`CAMBIO: ${at(column)}: ${display(original)} -> ${display(value)}`)
      }
      return value ? [{ column, value }] : []
    })
    const captain = rosterCells.find(({ column }) => column === CAPTAIN)?.value ?? null
    const otherPlayers = rosterCells.filter(({ column }) => column !== CAPTAIN)
    players += rosterCells.length

    if (captain === null) warn(`${at(CAPTAIN)}: el equipo no tiene capitán.`)

    const parsed = teamCreateWithRosterSchema.safeParse({
      name,
      cycle: cell(CYCLE),
      shirtColor,
      captainEmail: cell(EMAIL),
      roster: { captain, players: otherPlayers.map(({ value }) => value) },
    })

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [field, section, index] = issue.path
        if (field === 'roster' && section === 'players' && index === undefined) {
          error(`${at(CAPTAIN)} a ${display(ROSTER.at(-1) ?? '')}: máximo 12 jugadores contando al capitán.`)
          continue
        }
        const column = field === 'roster'
          ? otherPlayers[typeof index === 'number' ? index : -1]?.column ?? CAPTAIN
          : { name: TEAM, cycle: CYCLE, shirtColor: COLOR, captainEmail: EMAIL }[String(field)] ?? TEAM
        error(`${at(column)}: ${schemaMessage(String(field), issue.code)}`)
      }
    } else {
      candidates.push({ location, input: parsed.data })
    }
  }
  return report()
}

function openPreviewDatabase(databasePath: string) {
  // A normal read-only WAL connection can create -wal and -shm files when
  // the app is stopped. Read a clean database into memory in that case.
  const path = realpathSync(databasePath)
  const walPath = `${path}-wal`
  const journalPath = `${path}-journal`
  const hasWal = existsSync(walPath)
  if (hasWal && !existsSync(`${path}-shm`)) {
    throw new ImportError('La base tiene un WAL pendiente sin archivo de memoria compartida. Abre y cierra la aplicación antes de repetir la simulación.')
  }
  if (hasWal || existsSync(journalPath)) {
    return drizzle({ connection: { source: path, readonly: true, fileMustExist: true }, schema })
  }

  const before = statSync(path, { bigint: true })
  const bytes = readFileSync(path)
  const after = statSync(path, { bigint: true })
  if (before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs ||
      before.size !== after.size || before.ino !== after.ino ||
      existsSync(walPath) || existsSync(journalPath)) {
    throw new ImportError('La base de datos cambió durante la lectura; repite la simulación.')
  }

  // SQLite header bytes 18–19 select WAL (2) or rollback (1). The clean
  // snapshot contains all committed pages; memory databases cannot use WAL.
  if (bytes[18] === 2 && bytes[19] === 2) {
    bytes[18] = 1
    bytes[19] = 1
  }
  return drizzle({ connection: { source: bytes, readonly: true }, schema })
}

export async function runTeamImport(
  csv: string,
  options: ImportOptions,
  print: (message: string) => void,
): Promise<number> {
  const databasePath = getDatabasePath()

  try {
    if (options.apply) {
      print('AVISO: detén la aplicación antes de aplicar la importación.')
      print(`Base de datos: ${display(databasePath)}`)
    } else {
      print('Simulación: no se guardarán equipos ni se creará una copia de seguridad.')
    }
    if (!statSync(databasePath, { throwIfNoEntry: false })?.isFile()) {
      throw new ImportError(`No existe el archivo de la base de datos: ${display(databasePath)}.`)
    }

    const db = options.apply
      ? drizzle({ connection: { source: databasePath, fileMustExist: true }, schema })
      : openPreviewDatabase(databasePath)
    try {
      const version = db.$client.pragma('data_version', { simple: true })
      const tournament = getTournament(db, options.tournamentId)
      if (tournament !== null) print(`Torneo ${tournament.id}: ${display(tournament.name)}`)

      const existingTeams = tournament === null ? [] : listTeams(db, tournament.id)
      const existingNames = new Set(existingTeams.map(({ name }) => teamNameKey(name)))
      const { candidates, errors } = planImport(csv, existingNames, options, print, tournament !== null)
      if (errors > 0 || tournament === null) return 1
      if (!options.apply || candidates.length === 0) return 0

      const timestamp = new Date().toISOString().replaceAll(':', '-')
      const backupPath = `${databasePath}.bak-${timestamp}`
      try {
        closeSync(openSync(backupPath, 'wx', 0o600))
        try {
          await db.$client.backup(backupPath)
        } catch (error) {
          unlinkSync(backupPath)
          throw error
        }
      } catch {
        throw new ImportError('No se pudo crear la copia de seguridad; no se ha importado ningún equipo.')
      }
      print(`Copia de seguridad: ${display(backupPath)}`)

      db.$client.pragma('foreign_keys = ON')
      db.transaction((tx) => {
        if (db.$client.pragma('data_version', { simple: true }) !== version) {
          throw new ImportError('La base de datos cambió durante la importación; detén la aplicación y vuelve a intentarlo.')
        }
        for (const candidate of candidates) {
          try {
            const { roster, ...input } = candidate.input
            const result = createTeam(tx, tournament.id, input, roster)
            if (result.status !== 'created') throw new Error()
          } catch {
            throw new ImportError(`${candidate.location}, columnas de equipo y plantilla: no se pudo guardar el equipo; se anuló toda la importación.`)
          }
        }
      }, { behavior: 'immediate' })
      print(`Importación completada: ${candidates.length} equipos guardados.`)
      return 0
    } finally {
      db.$client.close()
    }
  } catch (error) {
    // SQLite errors can contain bound values, including the captain's email.
    print(`ERROR: ${error instanceof ImportError ? error.message : 'No se pudo completar la importación. Comprueba el acceso y el estado de la base de datos.'}`)
    return 1
  }
}

async function main(): Promise<number> {
  const print = (message: string) => console.log(message)
  let values
  try {
    const args = parseArgs({
      options: {
        file: { type: 'string' },
        tournament: { type: 'string' },
        'first-word-only': { type: 'boolean' },
        apply: { type: 'boolean' },
      },
    })
    values = args.values
  } catch {
    print('ERROR: argumentos no válidos.')
    return 1
  }

  const tournamentId = Number(values.tournament)
  if (!values.file || !/^\d+$/.test(values.tournament ?? '') ||
      !Number.isSafeInteger(tournamentId) || tournamentId < 1) {
    print('Uso: npm run db:import:teams -- --file <ruta.csv> --tournament <id> [--first-word-only] [--apply]')
    return 1
  }

  let csv: string
  try {
    csv = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(values.file))
  } catch {
    print('ERROR: no se pudo leer el CSV como un archivo UTF-8.')
    return 1
  }
  return runTeamImport(csv, { tournamentId, firstWordOnly: values['first-word-only'], apply: values.apply }, print)
}

if (import.meta.main) {
  process.exitCode = await main()
}
