import { defineEventHandler, setResponseStatus } from 'h3'
import { getDatabase } from '../../../database'
import { createTournament } from '../../../services/tournaments'
import { parseJsonBody } from '../../../utils/http-errors'
import { tournamentCreateSchema } from '../../../validation/tournament'

export default defineEventHandler(async (event) => {
  const body = await parseJsonBody(event, tournamentCreateSchema)

  if (!body.ok) {
    return body.response
  }

  const tournament = createTournament(getDatabase(), body.data)
  setResponseStatus(event, 201)

  return tournament
})
