import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { advanceKnockoutBracket } from '../../../../../services/knockout'
import { jsonError, parsePositiveId } from '../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const result = advanceKnockoutBracket(getDatabase(), parsedId.id)

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'advanced') {
    return {
      ok: true,
      filledCount: result.filledCount,
      revision: result.revision,
    }
  }

  return jsonError(event, 409, result.status)
})
