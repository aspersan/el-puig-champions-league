import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../database'
import { getTournament } from '../../../../services/tournaments'
import { getTournamentStandings } from '../../../../services/tournament-standings'
import {
  jsonError,
  parsePositiveId,
  parseQuery,
} from '../../../../utils/http-errors'
import { standingsQuerySchema } from '../../../../validation/query'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const query = parseQuery(event, standingsQuerySchema)

  if (!query.ok) {
    return query.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  const standings = getTournamentStandings(db, parsedId.id, {
    provisional: query.data.provisional,
  })

  if (standings === null) {
    return jsonError(event, 404, 'not_found')
  }

  return standings
})
