import { existsSync, readdirSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { teamCrestSlug } from '../app/utils/team-badge'

async function main() {
  const { values } = parseArgs({
    options: { 'base-url': { type: 'string', default: 'http://localhost:3000' }, tournament: { type: 'string' } },
  })
  const base = new URL(values['base-url'])
  const id = values.tournament
  if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || !['http:', 'https:'].includes(base.protocol)) {
    throw new Error('Uso: node --import tsx scripts/check-team-crests.ts --tournament <id> [--base-url http://localhost:3000]')
  }

  const response = await fetch(new URL(`/api/tournaments/${id}/teams`, base), {
    redirect: 'error', signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error(`No se pudo consultar el torneo público (${response.status}).`)
  const body: { teams: { id: number; name: string; badgePath: string | null }[] } = await response.json()
  const directory = new URL('../public/escudos/', import.meta.url)
  const files = new Set(existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name)
    : [])
  const seen = new Map<string, number>()
  let issues = 0
  for (const team of body.teams) {
    if (team.badgePath && !team.badgePath.startsWith('/escudos/')) continue
    const slug = teamCrestSlug(team.name)
    const filename = team.badgePath ? team.badgePath.slice('/escudos/'.length) : slug ? `${slug}.webp` : ''
    const note = !filename ? 'el nombre no genera un nombre de fichero'
      : seen.has(filename) ? `comparte ${filename} con el equipo ${seen.get(filename)}`
        : !files.has(filename) ? `falta ${filename}` : ''
    if (note) {
      issues++
      console.log(`Equipo ${team.id} (${team.name}): ${note}.`)
    }
    if (filename && !seen.has(filename)) seen.set(filename, team.id)
  }
  console.log(`${body.teams.length} equipos comprobados; ${issues} avisos.`)
  process.exitCode = issues ? 1 : 0
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : 'No se pudo comprobar los escudos.')
  process.exitCode = 1
}
