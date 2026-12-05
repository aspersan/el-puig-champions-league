import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import { assignTeamToGroup } from '../../../../../../services/groups'
import { getTournament } from '../../../../../../services/tournaments'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../../utils/http-errors'
import { teamGroupAssignmentSchema } from '../../../../../../validation/group'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedTeamId = parsePositiveId(event, 'teamId')

  if (!parsedTeamId.ok) {
    return parsedTeamId.response
  }

  const body = await parseJsonBody(event, teamGroupAssignmentSchema)

  if (!body.ok) {
    return body.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  const result = assignTeamToGroup(
    db,
    parsedId.id,
    parsedTeamId.id,
    body.data.groupId,
  )

  if (result.status === 'team_not_found') {
    return jsonError(event, 404, 'team_not_found')
  }

  if (result.status === 'group_not_found') {
    return jsonError(event, 404, 'group_not_found')
  }

  if (result.status === 'team_has_matches') {
    return jsonError(event, 409, 'team_has_group_matches')
  }

  return { ok: true }
})
