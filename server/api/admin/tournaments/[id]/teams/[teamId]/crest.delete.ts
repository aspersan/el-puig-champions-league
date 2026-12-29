import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../../database'
import { removeTeamCrest } from '../../../../../../services/team-crests'
import { jsonError } from '../../../../../../utils/http-errors'
import { resolveCrestTeamTarget } from '../../../../../../utils/team-crest-http'

export default defineEventHandler((event) => {
  const target = resolveCrestTeamTarget(event)

  if (!target.ok) {
    return target.response
  }

  const result = removeTeamCrest(
    getDatabase(),
    target.tournamentId,
    target.teamId,
  )

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  return result.team
})
