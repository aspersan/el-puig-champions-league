import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../database'
import { updateTournament } from '../../../services/tournaments'
import { jsonError, parseJsonBody, parsePositiveId } from '../../../utils/http-errors'
import { tournamentUpdateSchema } from '../../../validation/tournament'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, tournamentUpdateSchema)

  if (!body.ok) {
    return body.response
  }

  const tournament = updateTournament(getDatabase(), parsedId.id, body.data)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  return tournament
})
