import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../database'
import { setActiveTournament } from '../../../services/tournaments'
import { jsonError, parseJsonBody } from '../../../utils/http-errors'
import { tournamentActiveSchema } from '../../../validation/tournament'

export default defineEventHandler(async (event) => {
  const body = await parseJsonBody(event, tournamentActiveSchema)

  if (!body.ok) return body.response

  const { tournamentId } = body.data

  if (!setActiveTournament(getDatabase(), tournamentId)) {
    return jsonError(event, 404, 'not_found')
  }

  return { activeTournamentId: tournamentId }
})
