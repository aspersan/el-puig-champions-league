import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { updateMatch } from '../../../../../services/match-editing'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { matchUpdateSchema } from '../../../../../validation/match'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedMatchId = parsePositiveId(event, 'matchId')

  if (!parsedMatchId.ok) {
    return parsedMatchId.response
  }

  const body = await parseJsonBody(event, matchUpdateSchema)

  if (!body.ok) {
    return body.response
  }

  const result = updateMatch(
    getDatabase(),
    parsedId.id,
    parsedMatchId.id,
    body.data,
  )

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'match_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'match_not_editable') {
    return jsonError(event, 409, 'match_not_editable')
  }

  if (result.status === 'team_not_found') {
    return jsonError(event, 400, 'team_not_found')
  }

  if (result.status === 'team_not_in_group') {
    return jsonError(event, 400, 'team_not_in_group')
  }

  if (result.status === 'same_team') {
    return jsonError(event, 400, 'same_team')
  }

  if (result.status === 'teams_required') {
    return jsonError(event, 400, 'teams_required')
  }

  return result.match
})
