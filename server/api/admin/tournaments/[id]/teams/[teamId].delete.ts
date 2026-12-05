import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { deleteTeam } from '../../../../../services/teams'
import { jsonError, parsePositiveId } from '../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedTeamId = parsePositiveId(event, 'teamId')

  if (!parsedTeamId.ok) {
    return parsedTeamId.response
  }

  const result = deleteTeam(getDatabase(), parsedId.id, parsedTeamId.id)

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'has_matches') {
    return jsonError(event, 409, 'team_has_matches')
  }

  return { ok: true }
})
