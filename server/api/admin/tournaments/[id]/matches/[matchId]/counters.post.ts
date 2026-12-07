import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import { adjustMatchCounter } from '../../../../../../services/match-live'
import { getTournament } from '../../../../../../services/tournaments'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../../utils/http-errors'
import { matchCounterAdjustmentSchema } from '../../../../../../validation/match-live'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedMatchId = parsePositiveId(event, 'matchId')

  if (!parsedMatchId.ok) {
    return parsedMatchId.response
  }

  const body = await parseJsonBody(event, matchCounterAdjustmentSchema)

  if (!body.ok) {
    return body.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  const result = adjustMatchCounter(
    db,
    parsedId.id,
    parsedMatchId.id,
    body.data,
  )

  if (
    result.status === 'tournament_not_found' ||
    result.status === 'match_not_found'
  ) {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'match_not_live') {
    return jsonError(event, 409, 'match_not_live')
  }

  const updatedTournament = getTournament(db, parsedId.id)

  if (updatedTournament === null) {
    throw new Error('Tournament disappeared after adjusting the counter')
  }

  return {
    match: result.match,
    revision: updatedTournament.revision,
    changed: result.changed,
  }
})
