import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import { clearTiebreakDecisions } from '../../../../../../services/tiebreak-decisions'
import {
  jsonError,
  parsePositiveId,
} from '../../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedGroupId = parsePositiveId(event, 'groupId')

  if (!parsedGroupId.ok) {
    return parsedGroupId.response
  }

  const result = clearTiebreakDecisions(
    getDatabase(),
    parsedId.id,
    parsedGroupId.id,
  )

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'group_not_found') {
    return jsonError(event, 404, 'group_not_found')
  }

  return { ok: true, count: result.count, revision: result.revision }
})
