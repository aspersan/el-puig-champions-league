import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { shiftScheduledTimes } from '../../../../../services/match-editing'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { matchShiftSchema } from '../../../../../validation/match'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, matchShiftSchema)

  if (!body.ok) {
    return body.response
  }

  const result = shiftScheduledTimes(
    getDatabase(),
    parsedId.id,
    body.data,
  )

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'match_not_found') {
    return jsonError(event, 400, 'match_not_found')
  }

  return { ok: true, shiftedCount: result.shiftedCount }
})
