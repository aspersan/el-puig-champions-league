import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { getTeam } from '../../../../../services/teams'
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

  const team = getTeam(getDatabase(), parsedId.id, parsedTeamId.id)

  if (team === null) {
    return jsonError(event, 404, 'not_found')
  }

  return team
})
