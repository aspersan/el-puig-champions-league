import { defineEventHandler, setResponseStatus } from 'h3'
import { getDatabase } from '../../../../database'
import { duplicateTournament } from '../../../../services/tournaments'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../utils/http-errors'
import { tournamentDuplicateSchema } from '../../../../validation/tournament'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, tournamentDuplicateSchema)

  if (!body.ok) {
    return body.response
  }

  const result = duplicateTournament(getDatabase(), parsedId.id, body.data)

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  setResponseStatus(event, 201)

  return result.tournament
})
