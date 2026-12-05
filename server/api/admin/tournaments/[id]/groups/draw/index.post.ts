import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import { applyDraw } from '../../../../../../services/groups'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../../utils/http-errors'
import { drawApplySchema } from '../../../../../../validation/group'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, drawApplySchema)

  if (!body.ok) {
    return body.response
  }

  const result = applyDraw(
    getDatabase(),
    parsedId.id,
    body.data.assignments,
  )

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'group_not_found') {
    return jsonError(event, 400, 'group_not_found')
  }

  if (result.status === 'team_not_found') {
    return jsonError(event, 400, 'team_not_found')
  }

  if (result.status === 'group_repeated') {
    return jsonError(event, 400, 'group_repeated')
  }

  if (result.status === 'team_repeated') {
    return jsonError(event, 400, 'team_repeated')
  }

  if (result.status === 'teams_missing') {
    return jsonError(event, 409, 'teams_missing')
  }

  if (result.status === 'matches_exist') {
    return jsonError(event, 409, 'matches_exist')
  }

  return { ok: true }
})
