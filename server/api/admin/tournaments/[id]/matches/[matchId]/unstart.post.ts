import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import { unstartMatch } from '../../../../../../services/match-live'
import { getTournament } from '../../../../../../services/tournaments'
import {
  jsonError,
  parsePositiveId,
} from '../../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedMatchId = parsePositiveId(event, 'matchId')

  if (!parsedMatchId.ok) {
    return parsedMatchId.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  const result = unstartMatch(db, parsedId.id, parsedMatchId.id)

  if (
    result.status === 'tournament_not_found' ||
    result.status === 'match_not_found'
  ) {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'unstarted') {
    const updatedTournament = getTournament(db, parsedId.id)

    if (updatedTournament === null) {
      throw new Error('Tournament disappeared after unstarting the match')
    }

    return { match: result.match, revision: updatedTournament.revision }
  }

  return jsonError(event, 409, result.status)
})
