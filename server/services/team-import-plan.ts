import { TEAM_IMPORT_ERROR_MESSAGES, type TeamImportLocation, type TeamImportPreview } from '../../shared/team-import'
import { CsvRecordLimitError, CsvSyntaxError, parseImportCsv } from '../utils/import-csv'
import { SHIRT_COLORS } from '../validation/shirt-colors'
import { teamCreateWithRosterSchema, type TeamCreateWithRosterInput } from '../validation/team'
import { teamNameKey } from './teams'

const TEAM = 'Nombre del equipo'
const CYCLE = 'Curso'
const COLOR = 'Color de la camiseta'
const CAPTAIN = 'Capitán (jugador 1)'
const EMAIL = 'Correo del Capitán'
const ROSTER = [CAPTAIN, ...Array.from({ length: 11 }, (_, i) => `Jugador ${i + 2}`)]
const HEADERS = [TEAM, CYCLE, COLOR, ...ROSTER, EMAIL]

export interface TeamImportCandidate {
  location: TeamImportLocation
  input: TeamCreateWithRosterInput
}

function normalizedLabel(value: string): string {
  return value.normalize('NFD').replace(/[\p{M}\s]/gu, '').toLowerCase()
}

export function redactImportText(value: string): string {
  // Free-text cells can contain a pasted address outside the email column.
  return value.replace(/\S+/g, token => token.includes('@') ? '[correo oculto]' : token)
}

function firstWord(value: string): string {
  const kept: string[] = []
  const openings: number[] = []
  for (const character of value) {
    if (character === '(') openings.push(kept.length)
    if (character === ')' && openings.length > 0) {
      kept.length = openings.pop() ?? kept.length
      kept.push(' ')
    } else {
      kept.push(character)
    }
  }
  return kept.join('').trim().split(/\s+/, 1)[0] ?? ''
}

function schemaIssue(path: readonly PropertyKey[], code: string, playerColumns: string[]) {
  const [field, section, index] = path
  switch (field) {
    case 'name':
      return { column: TEAM, code: 'invalid_team_name', message: 'El nombre del equipo debe tener de 1 a 60 caracteres.' }
    case 'cycle':
      return { column: CYCLE, code: 'invalid_cycle', message: 'El curso no puede superar los 80 caracteres.' }
    case 'captainEmail':
      return { column: EMAIL, code: 'invalid_captain_email', message: 'El correo del capitán no es válido.' }
    case 'roster': {
      if (section === 'players' && index === undefined) {
        return { column: CAPTAIN, code: 'roster_limit', message: 'Máximo 12 jugadores contando al capitán.' }
      }
      const column = typeof index === 'number' ? playerColumns[index] ?? CAPTAIN : CAPTAIN
      return code === 'custom'
        ? { column, code: 'duplicate_player', message: 'Nombre de jugador duplicado en el equipo.' }
        : { column, code: 'invalid_player_name', message: 'El nombre del jugador debe tener de 1 a 60 caracteres.' }
    }
    default:
      return { column: COLOR, code: 'invalid_value', message: 'Valor no válido.' }
  }
}

export function planTeamImport(
  csv: string,
  existingNames: ReadonlySet<string>,
  options: { firstWordOnly: boolean; maxTeams?: number },
) {
  const candidates: TeamImportCandidate[] = []
  const teams: TeamImportPreview['teams'] = []
  const errors: TeamImportPreview['errors'] = []
  const warnings: TeamImportPreview['warnings'] = []
  const changes: TeamImportPreview['changes'] = []
  let players = 0

  function result() {
    const report: TeamImportPreview = {
      counts: { teams: teams.length, players, errors: errors.length, warnings: warnings.length, changes: changes.length },
      teams, errors, warnings, changes,
    }
    return { candidates, report }
  }

  if (!csv.isWellFormed() || csv.includes('\uFFFD')) {
    errors.push({
      row: null, column: null, teamName: null, code: 'invalid_encoding',
      message: TEAM_IMPORT_ERROR_MESSAGES.invalid_encoding,
    })
    return result()
  }

  let rows: ReturnType<typeof parseImportCsv>
  try {
    rows = parseImportCsv(csv, (options.maxTeams ?? Infinity) + 1)
  } catch (issue) {
    if (issue instanceof CsvSyntaxError) {
      errors.push({ row: issue.line, column: issue.column, teamName: null, code: 'malformed_csv', message: issue.message })
    } else if (issue instanceof CsvRecordLimitError) {
      errors.push({
        row: issue.line, column: null, teamName: null, code: 'too_many_teams',
        message: `El CSV supera el límite de ${options.maxTeams} equipos por importación.`,
      })
    } else {
      throw issue
    }
    return result()
  }

  const [header, ...records] = rows
  const csvHeaders = header?.cells.map(normalizedLabel) ?? []
  const columns = new Map<string, number>()

  for (const column of HEADERS) {
    const key = normalizedLabel(column)
    const index = csvHeaders.indexOf(key)
    const location = { row: header?.line ?? 1, column, teamName: null }
    if (index === -1) {
      errors.push({ ...location, code: 'missing_header', message: 'falta la cabecera obligatoria.' })
    } else if (index !== csvHeaders.lastIndexOf(key)) {
      errors.push({ ...location, code: 'duplicate_header', message: 'la cabecera obligatoria está repetida.' })
    } else {
      columns.set(column, index)
    }
  }
  if (errors.length > 0) return result()

  const rosterColumns = [...ROSTER].sort((a, b) => (columns.get(a) ?? 0) - (columns.get(b) ?? 0))
  const seenNames = new Set<string>()
  for (const row of records) {
    const cell = (column: string) => row.cells[columns.get(column) ?? -1] ?? ''
    const name = cell(TEAM).trim()
    const teamName = redactImportText(name || '(sin nombre)')
    const at = (column: string | null) => ({ row: row.line, teamName, column })
    const nameKey = teamNameKey(name)

    if (nameKey) {
      if (seenNames.has(nameKey)) {
        errors.push({ ...at(TEAM), code: 'duplicate_team_in_csv', message: 'nombre de equipo duplicado en el CSV.' })
      }
      if (existingNames.has(nameKey)) {
        errors.push({ ...at(TEAM), code: 'duplicate_team_in_tournament', message: 'el nombre del equipo ya existe en el torneo.' })
      }
      seenNames.add(nameKey)
    }

    const color = normalizedLabel(cell(COLOR))
    const shirtColor = SHIRT_COLORS.find(({ name, hex }) =>
      color === normalizedLabel(name) || color === normalizedLabel(hex),
    )?.hex ?? null
    if (color && shirtColor === null) {
      warnings.push({ ...at(COLOR), code: 'unknown_color', message: 'color desconocido o ambiguo; se dejará sin color.' })
    }

    const rosterCells = rosterColumns.flatMap((column) => {
      const original = cell(column)
      const normalized = original.trim().replace(/\s+/g, ' ')
      if (!normalized) return []

      if (/[()]/.test(normalized) || normalized.split(' ').length >= 3) {
        warnings.push({
          ...at(column), code: 'review_player_name',
          message: 'el proyecto solo registra nombre de pila o pseudónimo: revisa esta celda.',
        })
      }
      const value = options.firstWordOnly ? firstWord(normalized) : normalized
      if (options.firstWordOnly && original !== value) {
        changes.push({ ...at(column), before: redactImportText(original), after: redactImportText(value) })
      }
      return value ? [{ column, value }] : []
    })
    const captain = rosterCells.find(({ column }) => column === CAPTAIN)?.value ?? null
    const otherPlayers = rosterCells.filter(({ column }) => column !== CAPTAIN)
    players += rosterCells.length
    teams.push({ row: row.line, teamName, playerCount: rosterCells.length, hasCaptain: captain !== null })

    if (captain === null) {
      warnings.push({ ...at(CAPTAIN), code: 'missing_captain', message: 'el equipo no tiene capitán.' })
    }
    const parsed = teamCreateWithRosterSchema.safeParse({
      name, cycle: cell(CYCLE), shirtColor, captainEmail: cell(EMAIL),
      roster: { captain, players: otherPlayers.map(({ value }) => value) },
    })
    if (!parsed.success) {
      const playerColumns = otherPlayers.map(({ column }) => column)
      for (const issue of parsed.error.issues) {
        errors.push({ ...at(null), ...schemaIssue(issue.path, issue.code, playerColumns) })
      }
    } else {
      candidates.push({ location: at(null), input: parsed.data })
    }
  }
  return result()
}
