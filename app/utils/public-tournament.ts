import type { MatchDto, MatchStage } from '../../server/services/calendar'
import type { GroupDto } from '../../server/services/groups'
import type { PublicTournamentDto } from '../../server/services/tournaments'
import type { TeamSummaryDto } from '../../server/services/teams'
import { normalizeSearchText } from './text-search'

const phases: readonly { stage: MatchStage; label: string }[] = [
  { stage: 'group', label: 'Fase de grupos' },
  { stage: 'quarterfinal', label: 'Cuartos' },
  { stage: 'semifinal', label: 'Semifinales' },
  { stage: 'third_place', label: 'Tercer puesto' },
  { stage: 'final', label: 'Final' },
]

export function groupSchedule(matches: readonly MatchDto[]) {
  const sorted = [...matches].sort((a, b) => a.matchOrder - b.matchOrder || a.id - b.id)
  const byPhase = phases
    .map(phase => ({ ...phase, matches: sorted.filter(match => match.stage === phase.stage) }))
    .filter(phase => phase.stage === 'group' || phase.matches.length)

  const byRound = new Map<number | null, MatchDto[]>()
  for (const match of sorted) {
    if (match.stage !== 'group') continue

    const round = byRound.get(match.roundNumber)
    if (round) round.push(match)
    else byRound.set(match.roundNumber, [match])
  }
  const rounds = [...byRound.keys()].sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
  return { phases: byPhase, rounds, byRound }
}

export function tournamentChampion(final: MatchDto | undefined, recordedChampion: string | null): string | null {
  if (!final) return recordedChampion
  if (final.status !== 'finished') return null

  if (final.homeGoals > final.awayGoals) return final.homeTeam?.name ?? recordedChampion
  if (final.awayGoals > final.homeGoals) return final.awayTeam?.name ?? recordedChampion
  return recordedChampion
}

export function formatGroupLabel(name: string): string {
  return /^grupo(?:\s|$)/i.test(name) ? name : `Grupo ${name}`
}

export function groupDisplayName(name: string): string {
  return name.replace(/^grupo\s+/i, '')
}

export function groupNamesById(groups: readonly Pick<GroupDto, 'id' | 'name'>[] | undefined) {
  return new Map(groups?.map(({ id, name }) => [id, groupDisplayName(name)]))
}

export function groupFixtureCounts(matches: readonly Pick<MatchDto, 'stage' | 'groupId'>[]) {
  const counts = new Map<number, number>()
  for (const { stage, groupId } of matches) {
    if (stage === 'group' && groupId !== null) counts.set(groupId, (counts.get(groupId) ?? 0) + 1)
  }
  return counts
}

export function groupStageSubtitle(
  groups: readonly Pick<GroupDto, 'teams'>[] | undefined,
  rules?: Partial<Pick<PublicTournamentDto, 'knockoutStart' | 'qualifiersPerGroup'>>,
): string {
  const firstGroup = groups?.[0]
  if (!groups || !firstGroup) return 'Consulta el reparto de equipos en la fase de grupos.'

  const size = firstGroup.teams.length
  const label = groups.length === 1 ? '1 grupo' : `${groups.length} grupos`
  const summary = groups.every(group => group.teams.length === size)
    ? `${label} de ${size} ${size === 1 ? 'equipo' : 'equipos'}.`
    : `${label} con distinto número de equipos.`

  const count = rules?.qualifiersPerGroup
  if (!count) return summary

  const round = rules.knockoutStart === 'quarterfinal' ? 'cuartos de final'
    : rules.knockoutStart === 'semifinal' ? 'semifinales'
      : 'la siguiente fase'
  const advancement = count === 1 ? `El líder de cada grupo avanza a ${round}.`
    : `Los ${count} primeros de cada grupo avanzan a ${round}.`
  return `${summary} ${advancement}`
}

export function standingsSubtitle(
  tournament: Pick<PublicTournamentDto, 'knockoutStart' | 'qualifiersPerGroup'>,
  liveGroup?: string,
): string {
  const round = tournament.knockoutStart === 'quarterfinal' ? 'cuartos de final' : 'semifinales'
  const count = tournament.qualifiersPerGroup
  const teams = count === 1 ? 'Los líderes' : `Los ${count} primeros de cada grupo`
  const base = `${teams} avanzan a ${round}`
  return liveGroup ? `${base} · ${formatGroupLabel(liveGroup)} actualizado con el partido en curso` : base
}

export function tournamentDate(date: string | null): string | undefined {
  if (!date) return

  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date))
}

export function homeTitleLines(name: string): string[] {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length <= 1) return words

  const last = words.at(-1) ?? ''
  const roman = /^(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})\.?$/
  if (words.length > 2 && (roman.test(last) || /^\d+$/.test(last))) {
    const edition = words.splice(-2).join(' ')
    words.push(edition)
  }
  const split = Math.ceil(words.length / 2)
  return [words.slice(0, split).join(' '), words.slice(split).join(' ')]
}

export function homePlayerCount(teams: readonly Pick<TeamSummaryDto, 'playerCount'>[] | undefined): number | undefined {
  return teams?.reduce((total, team) => total + team.playerCount, 0)
}

export function homeChampion(matches: readonly MatchDto[] | undefined, recordedChampion: string | null): string | null {
  if (!matches) return null
  const final = matches.find(match => match.stage === 'final')
  if (!final) return recordedChampion
  if (!final.homeTeam || !final.awayTeam || final.homeGoals === final.awayGoals) return null
  return tournamentChampion(final, null)
}

export function filterPublicTeams<T extends { id: number; name: string; cycle: string | null; groupId: number | null }>(
  teams: readonly T[],
  query: string,
  { groups, playerNames }: {
    groups?: readonly Pick<GroupDto, 'id' | 'name'>[]
    playerNames?: ReadonlyMap<number, string>
  } = {},
): T[] {
  const needle = normalizeSearchText(query)
  if (!needle) return [...teams]

  const groupLabels = new Map(groups?.map(({ id, name }) => [id, formatGroupLabel(name)]))
  return teams.filter(team => {
    const parts = [
      team.name,
      team.cycle,
      team.groupId === null ? undefined : groupLabels.get(team.groupId),
      playerNames?.get(team.id),
    ]
    const haystack = normalizeSearchText(parts.filter(part => part != null && part !== '').join(' '))
    return haystack.includes(needle)
  })
}
