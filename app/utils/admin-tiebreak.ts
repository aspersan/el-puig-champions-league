import type { GroupStandingsDto, StandingsRowDto, UnresolvedTieDto } from '../../server/services/tournament-standings'

export function tieCrossesCutoff(rows: readonly Pick<StandingsRowDto, 'qualifies'>[]) {
  return rows.some(row => row.qualifies) && rows.some(row => !row.qualifies)
}

export function tiebreakOptions(group: Pick<GroupStandingsDto, 'rows'>, tie: UnresolvedTieDto) {
  const teamIds = new Set(tie.teamIds)
  return group.rows.filter(row => teamIds.has(row.team.id)).sort((first, second) => first.position - second.position)
}

export function groupTiebreaks(group: GroupStandingsDto) {
  return group.unresolvedTies.map(tie => {
    const options = tiebreakOptions(group, tie)
    return {
      teamIds: tie.teamIds,
      options,
      actionable: group.complete && tieCrossesCutoff(options),
    }
  })
}
