import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { deleteKnockoutBracket } from '../../../../../services/knockout'
import { jsonError, parsePositiveId } from '../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const result = deleteKnockoutBracket(getDatabase(), parsedId.id)

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'matches_started') {
    return jsonError(event, 409, 'matches_started')
  }

  return { ok: true, count: result.count }
})
