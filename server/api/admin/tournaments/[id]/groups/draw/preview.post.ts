import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import {
  hasGroupStageMatches,
  listGroups,
} from '../../../../../../services/groups'
import { listTeams } from '../../../../../../services/teams'
import { getTournament } from '../../../../../../services/tournaments'
import { drawGroups } from '../../../../../../utils/draw'
import { jsonError, parsePositiveId } from '../../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  const groupIds = listGroups(db, parsedId.id).groups.map(
    (group) => group.id,
  )

  if (groupIds.length === 0) {
    return jsonError(event, 409, 'no_groups')
  }

  const teamIds = listTeams(db, parsedId.id).map((team) => team.id)

  if (teamIds.length === 0) {
    return jsonError(event, 409, 'no_teams')
  }

  if (hasGroupStageMatches(db, parsedId.id)) {
    return jsonError(event, 409, 'matches_exist')
  }

  return { assignments: drawGroups(teamIds, groupIds) }
})
