import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { applyKnockoutPairings } from '../../../../../services/knockout'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { knockoutPairingsSchema } from '../../../../../validation/knockout'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, knockoutPairingsSchema)

  if (!body.ok) {
    return body.response
  }

  const result = applyKnockoutPairings(
    getDatabase(),
    parsedId.id,
    body.data,
  )

  if (result.status === 'applied') {
    return { ok: true, revision: result.revision }
  }

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'match_not_found') {
    return jsonError(event, 404, 'match_not_found')
  }

  if (result.status === 'team_not_found') {
    return jsonError(event, 404, 'team_not_found')
  }

  if (
    result.status === 'pairings_mismatch' ||
    result.status === 'match_not_first_round' ||
    result.status === 'team_repeated' ||
    result.status === 'same_team'
  ) {
    return jsonError(event, 400, result.status)
  }

  return jsonError(event, 409, result.status)
})
