import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { updateTeam } from '../../../../../services/teams'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { teamUpdateSchema } from '../../../../../validation/team'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedTeamId = parsePositiveId(event, 'teamId')

  if (!parsedTeamId.ok) {
    return parsedTeamId.response
  }

  const body = await parseJsonBody(event, teamUpdateSchema)

  if (!body.ok) {
    return body.response
  }

  const result = updateTeam(
    getDatabase(),
    parsedId.id,
    parsedTeamId.id,
    body.data,
  )

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'duplicate_name') {
    return jsonError(event, 409, 'duplicate_name')
  }

  return result.team
})
