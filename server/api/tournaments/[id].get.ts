import { defineEventHandler, setResponseHeader } from 'h3'
import { getDatabase } from '../../database'
import {
  getTournament,
  toPublicTournamentDto,
} from '../../services/tournaments'
import { jsonError, parsePositiveId } from '../../utils/http-errors'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const tournament = getTournament(getDatabase(), parsedId.id)

  if (tournament === null || tournament.status === 'draft') {
    return jsonError(event, 404, 'not_found')
  }

  return toPublicTournamentDto(tournament)
})
