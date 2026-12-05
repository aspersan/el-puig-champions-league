import { defineEventHandler, setResponseStatus } from 'h3'
import { getDatabase } from '../../../../../database'
import { createTeam } from '../../../../../services/teams'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { teamCreateWithRosterSchema } from '../../../../../validation/team'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, teamCreateWithRosterSchema)

  if (!body.ok) {
    return body.response
  }

  const { roster, ...teamInput } = body.data
  const result = createTeam(getDatabase(), parsedId.id, teamInput, roster)

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'duplicate_name') {
    return jsonError(event, 409, 'duplicate_name')
  }

  setResponseStatus(event, 201)

  return result.team
})
