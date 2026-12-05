import { defineEventHandler, setResponseHeader } from 'h3'
import { getDatabase } from '../../../../database'
import { getTeam, toPublicTeamDto } from '../../../../services/teams'
import { getTournament } from '../../../../services/tournaments'
import { jsonError, parsePositiveId } from '../../../../utils/http-errors'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedTeamId = parsePositiveId(event, 'teamId')

  if (!parsedTeamId.ok) {
    return parsedTeamId.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null || tournament.status === 'draft') {
    return jsonError(event, 404, 'not_found')
  }

  const team = getTeam(db, parsedId.id, parsedTeamId.id)

  if (team === null) {
    return jsonError(event, 404, 'not_found')
  }

  return toPublicTeamDto(team)
})
