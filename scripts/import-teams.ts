import { closeSync, existsSync, openSync, readFileSync, realpathSync, statSync, unlinkSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { getDatabasePath } from '../server/database'
import * as schema from '../server/database/schema'
import type { TeamImportLocation, TeamImportPreview } from '../shared/team-import'
import { TeamImportWriteError, writeTeamImport } from '../server/services/team-import'
import { planTeamImport, redactImportText } from '../server/services/team-import-plan'
import { listTeams, teamNameKey } from '../server/services/teams'
import { getTournament } from '../server/services/tournaments'

interface ImportOptions {
  tournamentId: number
  firstWordOnly?: boolean
  apply?: boolean
}

class ImportError extends Error {}

function display(value: string): string {
  return JSON.stringify(redactImportText(value))
}

function describeLocation({ row, teamName, column }: TeamImportLocation) {
  return [
    row === null ? null : `fila ${row}`,
    teamName === null ? null : `equipo ${display(teamName)}`,
    column === null ? null : `columna ${typeof column === 'string' ? display(column) : column}`,
  ].filter(Boolean).join(', ')
}

function printReport(report: TeamImportPreview, print: (message: string) => void, apply: boolean) {
  for (const issue of report.errors) {
    const location = issue.code === 'malformed_csv' ? '' : describeLocation(issue)
    print(`ERROR: ${location ? `${location}: ` : ''}${issue.message}`)
  }
  for (const issue of report.warnings) {
    print(`AVISO: ${describeLocation(issue)}: ${issue.message}`)
  }
  if (!apply) {
    for (const change of report.changes) {
      print(`CAMBIO: ${describeLocation(change)}: ${display(change.before)} -> ${display(change.after)}`)
    }
  }
  const { teams, players, errors, warnings } = report.counts
  print(`Resumen: ${teams} equipos, ${players} jugadores, ${warnings} avisos, ${errors} errores.`)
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
      const { candidates, report } = planTeamImport(csv, existingNames, { firstWordOnly: options.firstWordOnly ?? false })
      if (tournament === null) {
        const message = `No existe el torneo con id ${options.tournamentId}.`
        report.errors.unshift({ row: null, column: null, teamName: null, code: 'not_found', message })
        report.counts.errors++
      }
      printReport(report, print, options.apply ?? false)
      if (report.counts.errors > 0 || tournament === null) return 1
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
        writeTeamImport(tx, tournament.id, candidates)
      }, { behavior: 'immediate' })
      print(`Importación completada: ${candidates.length} equipos guardados.`)
      return 0
    } finally {
      db.$client.close()
    }
  } catch (error) {
    // SQLite errors can contain bound values, including the captain's email.
    if (error instanceof TeamImportWriteError) {
      print(`ERROR: ${describeLocation(error.location)}, columnas de equipo y plantilla: no se pudo guardar el equipo; se anuló toda la importación.`)
      return 1
    }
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
