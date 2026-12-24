import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, type Stats } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import type { Database } from '../server/database'
import * as schema from '../server/database/schema'
import { generateGroupCalendar, listMatches, type MatchDto } from '../server/services/calendar'
import { assignTeamToGroup, createGroup } from '../server/services/groups'
import { advanceKnockoutBracket, applyKnockoutPairings, generateKnockoutBracket } from '../server/services/knockout'
import { adjustMatchCounter, finishMatch, startMatch } from '../server/services/match-live'
import { createTeam } from '../server/services/teams'
import { createTournament } from '../server/services/tournaments'
import { groupCreateSchema } from '../server/validation/group'
import { rosterSchema, teamCreateSchema } from '../server/validation/team'
import { tournamentCreateSchema } from '../server/validation/tournament'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const DEMO_PATH = 'data/demo.sqlite'
const DEMO_APPLICATION_ID = 0x4550444d
const IN_USE = 'La base de datos de demostración está bloqueada o en uso. Detén el servidor de desarrollo que la esté usando y vuelve a intentarlo.'

const groups = [
  { name: 'Grupo A', teams: ['Cometas de Ópalo', 'Brújulas del Alba', 'Atlético Neblina', 'Luciérnagas del Faro'] },
  { name: 'Grupo B', teams: ['Truenos de Papel', 'Club Deportivo Aurora Boreal', 'Marea Violeta', 'Búhos de Medianoche'] },
  { name: 'Grupo C', teams: ['Órbita Naranja', 'Centellas del Valle', 'Dunas de Cristal', 'Alerces del Viento'] },
  { name: 'Grupo D', teams: ['Quimeras del Este', 'Vórtice Azul', 'Fulgor Lunar', 'Dragones de Cobalto'] },
]
type Result = readonly [homeGoals: number, awayGoals: number, homeFouls: number, awayFouls: number]
type DemoStage = 'directo' | 'semifinales' | 'final' | 'campeon'
export type DemoEditions = 1 | 2

export function parseDemoStage(args: readonly string[]): DemoStage {
  if (args.length === 0) return 'directo'
  if (args.length === 1) {
    switch (args[0]) {
      case '--stage=semifinales': return 'semifinales'
      case '--stage=final': return 'final'
      case '--stage=campeon': return 'campeon'
    }
  }
  throw new Error('Fase no válida. Usa --stage=semifinales, --stage=final o --stage=campeon. Omite la opción para el partido en directo.')
}

export function parseDemoOptions(args: readonly string[]): { stage: DemoStage; editions: DemoEditions } {
  let editions: DemoEditions | undefined
  const stageArgs = args.filter((arg) => {
    if (!arg.startsWith('--editions=')) return true
    if (editions !== undefined || (arg !== '--editions=1' && arg !== '--editions=2')) {
      throw new Error('Ediciones no válidas. Usa --editions=1 o --editions=2.')
    }
    editions = arg === '--editions=2' ? 2 : 1
    return false
  })
  return { stage: parseDemoStage(stageArgs), editions: editions ?? 1 }
}

const finishedResults: readonly Result[] = [
  [2, 0, 3, 1], [1, 1, 2, 4], [0, 3, 1, 2], [4, 2, 3, 3],
  [0, 0, 0, 2], [2, 1, 4, 1], [5, 2, 2, 3], [1, 3, 1, 4],
  [3, 3, 2, 0], [1, 0, 4, 2],
]

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
}

function statIfPresent(path: string): Stats | undefined {
  try {
    return lstatSync(path)
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') throw error
  }
}

function canonicalPath(path: string): string {
  try {
    return realpathSync.native(path)
  } catch (error) {
    const parent = dirname(path)
    if (errorCode(error) !== 'ENOENT' || parent === path || statIfPresent(path)) throw error
    // Resolve existing ancestors even if the configured database has not been created.
    return join(canonicalPath(parent), relative(parent, path))
  }
}

export function assertDevelopment(...environments: (string | undefined)[]): void {
  if (environments.some(value => value?.trim().toLowerCase() === 'production')) {
    throw new Error('No se puede generar la base de datos de demostración con NODE_ENV=production.')
  }
}

function assertNoSidecars(target: string): void {
  if (['-wal', '-shm', '-journal'].some(suffix => statIfPresent(`${target}${suffix}`))) {
    throw new Error(IN_USE)
  }
}

function isSqliteLocked(error: unknown): boolean {
  const code = errorCode(error)
  return code?.startsWith('SQLITE_BUSY') === true || code?.startsWith('SQLITE_LOCKED') === true
}

export function assertSafeDemoTarget(target: string, protectedPaths: readonly string[]): void {
  const directory = statIfPresent(dirname(target))
  const file = statIfPresent(target)
  if ((directory && !directory.isDirectory()) || (file && (!file.isFile() || file.nlink !== 1))) {
    throw new Error('La ruta de demostración debe ser un archivo normal, sin enlaces.')
  }

  const destination = canonicalPath(target)
  if (protectedPaths.some(path => relative(destination, canonicalPath(path)) === '')) {
    throw new Error('La ruta de demostración coincide con una base de datos protegida. Revisa DATABASE_PATH antes de volver a intentarlo.')
  }
  assertNoSidecars(target)
  if (!file) return

  try {
    const existing = drizzle({ connection: { source: target, readonly: true, fileMustExist: true, timeout: 0 } }).$client
    try {
      if (existing.pragma('application_id', { simple: true }) !== DEMO_APPLICATION_ID) {
        throw new Error('El archivo existente no es una base de datos de demostración generada por este comando.')
      }
    } finally {
      existing.close()
    }

    // Also detect a lock on a recognized database using a rollback journal.
    const lockCheck = drizzle({ connection: { source: target, fileMustExist: true, timeout: 0 } }).$client
    try {
      lockCheck.exec('BEGIN EXCLUSIVE')
      lockCheck.exec('ROLLBACK')
    } finally {
      lockCheck.close()
    }
  } catch (error) {
    if (isSqliteLocked(error)) throw new Error(IN_USE)
    if (errorCode(error) === 'SQLITE_NOTADB') {
      throw new Error('El archivo existente no es una base de datos de demostración generada por este comando.')
    }
    throw error
  }
  assertNoSidecars(target)
}

function loadDotEnv() {
  const path = join(ROOT, '.env')
  if (!statIfPresent(path)) return {}
  return parseEnv(readFileSync(path, 'utf8'))
}

function recordResult(db: Database, match: MatchDto, result: Result, complete: boolean): void {
  const { id, tournamentId } = match
  if (startMatch(db, tournamentId, id).status !== 'started') {
    throw new Error(`No se pudo iniciar el partido de demostración ${id}.`)
  }
  const [homeGoals, awayGoals, homeFouls, awayFouls] = result
  const counters = [
    { side: 'home', counter: 'goals', value: homeGoals },
    { side: 'away', counter: 'goals', value: awayGoals },
    { side: 'home', counter: 'fouls', value: homeFouls },
    { side: 'away', counter: 'fouls', value: awayFouls },
  ] as const
  for (const { side, counter, value } of counters) {
    for (let count = 0; count < value; count++) {
      const adjustment = adjustMatchCounter(db, tournamentId, id, { side, counter, delta: 1 })
      if (adjustment.status !== 'adjusted' || !adjustment.changed) {
        throw new Error(`No se pudo actualizar el partido de demostración ${id}.`)
      }
    }
  }
  if (complete && finishMatch(db, tournamentId, id).status !== 'finished') {
    throw new Error(`No se pudo finalizar el partido de demostración ${id}.`)
  }
}

function seedLiveStage(db: Database, matches: MatchDto[], firstGroupId: number | undefined): void {
  const secondRound = matches.filter(match => match.roundNumber === 2)
  const completed = [...matches.filter(match => match.roundNumber === 1), ...secondRound.slice(0, 2)]
  const live = secondRound.slice(2).find(match => match.groupId === firstGroupId)
  if (completed.length !== finishedResults.length || !live) {
    throw new Error('El calendario no contiene los partidos esperados para la demostración.')
  }

  for (const [index, result] of finishedResults.entries()) {
    recordResult(db, completed[index], result, true)
  }
  recordResult(db, live, [2, 1, 3, 2], false)
}

function seedKnockoutStage(db: Database, tournamentId: number, matches: MatchDto[], stage: Exclude<DemoStage, 'directo'>): void {
  for (const [index, match] of matches.entries()) {
    if (!match.homeTeam || !match.awayTeam) throw new Error('Faltan equipos en el calendario de demostración.')

    // Keep distinct points within each group while varying scores and fouls.
    const winnerGoals = 1 + index % 4
    const loserGoals = index % winnerGoals
    const [homeGoals, awayGoals] = match.homeTeam.id < match.awayTeam.id
      ? [winnerGoals, loserGoals]
      : [loserGoals, winnerGoals]
    recordResult(db, match, [homeGoals, awayGoals, index % 5, (index + 2) % 4], true)
  }

  const bracket = generateKnockoutBracket(db, tournamentId)
  if (bracket.status !== 'generated') throw new Error(`No se pudo generar la eliminatoria de demostración (${bracket.status}).`)
  const pairings = applyKnockoutPairings(db, tournamentId, { mode: 'classification' })
  if (pairings.status !== 'applied') throw new Error(`No se pudieron asignar los cruces de demostración (${pairings.status}).`)
  if (stage === 'semifinales') return

  const semifinals = listMatches(db, tournamentId).filter(match => match.stage === 'semifinal')
  const [first, second] = semifinals
  if (semifinals.length !== 2) throw new Error('El cuadro de demostración no contiene dos semifinales.')
  recordResult(db, first, [3, 1, 2, 4], true)
  recordResult(db, second, [1, 2, 3, 1], true)

  const advance = advanceKnockoutBracket(db, tournamentId)
  if (advance.status !== 'advanced' || advance.filledCount !== 1) {
    throw new Error('No se pudo completar el cruce de la final de demostración.')
  }
  if (stage === 'final') return

  const final = listMatches(db, tournamentId).find(match => match.stage === 'final')
  if (!final) throw new Error('No se encontró la final de demostración.')
  recordResult(db, final, [3, 2, 3, 2], true)
}

function seedOldEdition(db: Database): void {
  const tournament = createTournament(db, tournamentCreateSchema.parse({
    name: 'El Puig Champions League VIII', editionLabel: 'VIII', date: '2025-12-19', year: 2025,
    status: 'finished', location: 'Institut Puig Castellar · Santa Coloma de Gramenet', startTime: '09:00',
    durationGroupMin: 8, durationSemifinalMin: 12, durationFinalMin: 15, breakBetweenMin: 2, qualifiersPerGroup: 4,
  }))
  const group = createGroup(db, tournament.id, groupCreateSchema.parse({ name: 'Grupo A' }))
  if (group.status !== 'created') throw new Error('No se pudo crear el grupo de la edición anterior.')
  for (const name of ['Cumbres de Sal', 'Faros de Poniente', 'Ruedas de Plata', 'Ecos del Norte']) {
    const team = createTeam(db, tournament.id, teamCreateSchema.parse({ name }))
    if (team.status !== 'created') throw new Error(`No se pudo crear el equipo ${name} de la edición anterior.`)
    const assignment = assignTeamToGroup(db, tournament.id, team.team.id, group.group.id)
    if (assignment.status !== 'assigned') throw new Error(`No se pudo asignar el equipo ${name} de la edición anterior.`)
  }
  if (generateGroupCalendar(db, tournament.id).status !== 'generated') {
    throw new Error('No se pudo generar el calendario de la edición anterior.')
  }
  const groupResults: readonly Result[] = [
    [2, 0, 1, 2], [3, 1, 2, 0], [2, 1, 3, 1], [3, 0, 0, 2], [2, 0, 1, 3], [4, 1, 2, 1],
  ]
  for (const [index, match] of listMatches(db, tournament.id).entries()) {
    recordResult(db, match, groupResults[index] ?? [1, 0, 0, 0], true)
  }
  if (generateKnockoutBracket(db, tournament.id).status !== 'generated') throw new Error('No se pudo generar el cuadro de la edición anterior.')
  if (applyKnockoutPairings(db, tournament.id, { mode: 'classification' }).status !== 'applied') {
    throw new Error('No se pudieron asignar los cruces de la edición anterior.')
  }
  const semifinals = listMatches(db, tournament.id).filter(match => match.stage === 'semifinal')
  if (semifinals.length !== 2) throw new Error('El cuadro de la edición anterior no tiene dos semifinales.')
  recordResult(db, semifinals[0]!, [2, 0, 1, 2], true)
  recordResult(db, semifinals[1]!, [1, 3, 2, 1], true)
  if (advanceKnockoutBracket(db, tournament.id).status !== 'advanced') throw new Error('No se pudo completar la final de la edición anterior.')
  const final = listMatches(db, tournament.id).find(match => match.stage === 'final')
  if (!final) throw new Error('No se encontró la final de la edición anterior.')
  recordResult(db, final, [3, 2, 2, 1], true)
}

function seedTournament(db: Database, stage: DemoStage): void {
  const tournament = createTournament(db, tournamentCreateSchema.parse({
    name: 'El Puig Champions League IX',
    editionLabel: 'IX',
    date: '2026-12-18',
    year: 2026,
    status: 'in_progress',
    location: 'Institut Puig Castellar · Santa Coloma de Gramenet',
    startTime: '09:00',
    durationGroupMin: 8,
    durationSemifinalMin: stage === 'directo' ? null : 12,
    durationFinalMin: stage === 'directo' ? null : 15,
    breakBetweenMin: 2,
  }))

  let firstGroupId: number | undefined
  for (const { name, teams } of groups) {
    const group = createGroup(db, tournament.id, groupCreateSchema.parse({ name }))
    if (group.status !== 'created') throw new Error(`No se pudo crear ${name}.`)
    firstGroupId ??= group.group.id
    for (const teamName of teams) {
      const roster = teamName === 'Cometas de Ópalo'
        ? rosterSchema.parse({ captain: 'Capitana Prisma', players: ['Eco del Alba', 'Rayo de Tiza'] })
        : undefined
      const team = createTeam(db, tournament.id, teamCreateSchema.parse({ name: teamName }), roster)
      if (team.status !== 'created') throw new Error(`No se pudo crear el equipo ${teamName}.`)
      const assignment = assignTeamToGroup(db, tournament.id, team.team.id, group.group.id)
      if (assignment.status !== 'assigned') throw new Error(`No se pudo asignar el equipo ${teamName}.`)
    }
  }

  const calendar = generateGroupCalendar(db, tournament.id)
  if (calendar.status !== 'generated' || calendar.matchCount !== 24) {
    throw new Error('No se pudo generar el calendario de demostración de 24 partidos.')
  }
  const matches = listMatches(db, tournament.id)
  if (stage === 'directo') {
    seedLiveStage(db, matches, firstGroupId)
  } else {
    seedKnockoutStage(db, tournament.id, matches, stage)
  }
}

function seedDemo(stage: DemoStage, editions: DemoEditions = 1): string {
  assertDevelopment(process.env.NODE_ENV)
  const dotenv = loadDotEnv()
  assertDevelopment(dotenv.NODE_ENV)
  const target = join(ROOT, DEMO_PATH)
  const protectedPaths = [
    join(ROOT, 'data/puig.db'),
    ...[process.env.DATABASE_PATH, dotenv.DATABASE_PATH]
      .flatMap(value => value?.trim() ? [resolve(ROOT, value.trim())] : []),
  ]
  assertSafeDemoTarget(target, protectedPaths)

  mkdirSync(dirname(target), { recursive: true })
  const directory = mkdtempSync(join(dirname(target), '.seed-demo-'))
  const temporary = join(directory, 'demo.sqlite')
  try {
    const db = drizzle({ connection: { source: temporary }, schema })
    const client = db.$client
    try {
      client.pragma('foreign_keys = ON')
      migrate(db, { migrationsFolder: join(ROOT, 'server/database/migrations') })
      process.env.TOURNAMENT_TIMEZONE ??= dotenv.TOURNAMENT_TIMEZONE ?? 'Europe/Madrid'
      if (editions === 2) seedOldEdition(db)
      seedTournament(db, stage)
      client.pragma(`application_id = ${DEMO_APPLICATION_ID}`)
    } finally {
      client.close()
    }

    assertSafeDemoTarget(target, protectedPaths)
    try {
      renameSync(temporary, target)
    } catch (error) {
      if (['EBUSY', 'EACCES', 'EPERM'].some(code => code === errorCode(error))) throw new Error(IN_USE)
      throw error
    }
    return target
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  try {
    const { stage, editions } = parseDemoOptions(process.argv.slice(2))
    const target = seedDemo(stage, editions)
    console.log(`Fase de demostración: ${stage}`)
    console.log(`Ediciones de demostración: ${editions}`)
    console.log(`Base de datos de demostración creada: ${target}`)
    console.log('Para abrirla en PowerShell:')
    console.log(`  $env:DATABASE_PATH="${DEMO_PATH}"; npm run dev`)
    console.log('Para volver a la base de datos habitual, detén el servidor y ejecuta:')
    console.log('  Remove-Item Env:DATABASE_PATH')
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'No se pudo generar la base de datos de demostración.')
    process.exitCode = 1
  }
}
