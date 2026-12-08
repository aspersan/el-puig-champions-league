import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../database'
import { hasKnockoutMatches } from '../../../services/knockout'
import { getTournament, updateTournament } from '../../../services/tournaments'
import { jsonError, parseJsonBody, parsePositiveId } from '../../../utils/http-errors'
import { tournamentUpdateSchema } from '../../../validation/tournament'

function changesKnockoutConfiguration(
  current: { knockoutStart: string; thirdPlaceMatch: boolean; qualifiersPerGroup: number },
  patch: {
    knockoutStart?: string
    thirdPlaceMatch?: boolean
    qualifiersPerGroup?: number
  },
): boolean {
  return (
    (patch.knockoutStart !== undefined &&
      patch.knockoutStart !== current.knockoutStart) ||
    (patch.thirdPlaceMatch !== undefined &&
      patch.thirdPlaceMatch !== current.thirdPlaceMatch) ||
    (patch.qualifiersPerGroup !== undefined &&
      patch.qualifiersPerGroup !== current.qualifiersPerGroup)
  )
}

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, tournamentUpdateSchema)

  if (!body.ok) {
    return body.response
  }

  const db = getDatabase()
  const current = getTournament(db, parsedId.id)

  if (current === null) {
    return jsonError(event, 404, 'not_found')
  }

  if (
    changesKnockoutConfiguration(current, body.data) &&
    hasKnockoutMatches(db, parsedId.id)
  ) {
    return jsonError(event, 409, 'knockout_matches_exist')
  }

  const tournament = updateTournament(db, parsedId.id, body.data)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  return tournament
})
