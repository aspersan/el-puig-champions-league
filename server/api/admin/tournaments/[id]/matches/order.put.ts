import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { reorderMatches } from '../../../../../services/match-editing'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { matchOrderSchema } from '../../../../../validation/match'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, matchOrderSchema)

  if (!body.ok) {
    return body.response
  }

  const result = reorderMatches(getDatabase(), parsedId.id, body.data)

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'ids_mismatch') {
    return jsonError(event, 400, 'ids_mismatch')
  }

  if (result.status === 'started_match_moved') {
    return jsonError(event, 409, 'started_match_moved')
  }

  return { ok: true }
})
