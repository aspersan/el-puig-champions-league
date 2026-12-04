import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../database'
import { deleteTournament } from '../../../services/tournaments'
import { jsonError, parseJsonBody, parsePositiveId } from '../../../utils/http-errors'
import { tournamentDeleteSchema } from '../../../validation/tournament'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, tournamentDeleteSchema)

  if (!body.ok) {
    return body.response
  }

  const result = deleteTournament(
    getDatabase(),
    parsedId.id,
    body.data.confirmName,
  )

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'name_mismatch') {
    return jsonError(event, 409, 'name_mismatch')
  }

  return { ok: true }
})
