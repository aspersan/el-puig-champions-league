import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import { chooseTieWinner } from '../../../../../../services/tiebreak-decisions'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../../utils/http-errors'
import { tiebreakDecisionSchema } from '../../../../../../validation/tiebreak'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedGroupId = parsePositiveId(event, 'groupId')

  if (!parsedGroupId.ok) {
    return parsedGroupId.response
  }

  const body = await parseJsonBody(event, tiebreakDecisionSchema)

  if (!body.ok) {
    return body.response
  }

  const result = chooseTieWinner(
    getDatabase(),
    parsedId.id,
    parsedGroupId.id,
    body.data.teamId,
  )

  if (result.status === 'chosen') {
    return {
      ok: true,
      tiebreakOverride: result.tiebreakOverride,
      revision: result.revision,
    }
  }

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'group_not_found') {
    return jsonError(event, 404, 'group_not_found')
  }

  if (result.status === 'team_not_found') {
    return jsonError(event, 404, 'team_not_found')
  }

  return jsonError(event, 409, result.status)
})
