import type { H3Event } from 'h3'
import { getDatabase } from '../database'
import { getTeam } from '../services/teams'
import { getTournament } from '../services/tournaments'
import {
  jsonError,
  parsePositiveId,
  type ApiErrorBody,
} from './http-errors'
import type { CrestImageType } from './team-crest'

export type CrestTeamTargetResult =
  | { ok: true; tournamentId: number; teamId: number }
  | { ok: false; response: ApiErrorBody }

export function normalizeCrestContentType(
  value: string | undefined,
): CrestImageType | null {
  if (value === undefined) {
    return null
  }

  const [type] = value.split(';', 1)
  const normalized = (type ?? '').trim().toLowerCase()

  if (normalized === 'image/png') {
    return 'image/png'
  }

  if (normalized === 'image/jpeg') {
    return 'image/jpeg'
  }

  if (normalized === 'image/webp') {
    return 'image/webp'
  }

  return null
}

export function resolveCrestTeamTarget(event: H3Event): CrestTeamTargetResult {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return { ok: false, response: parsedId.response }
  }

  const parsedTeamId = parsePositiveId(event, 'teamId')

  if (!parsedTeamId.ok) {
    return { ok: false, response: parsedTeamId.response }
  }

  const db = getDatabase()

  if (getTournament(db, parsedId.id) === null) {
    return {
      ok: false,
      response: jsonError(event, 404, 'not_found'),
    }
  }

  if (getTeam(db, parsedId.id, parsedTeamId.id) === null) {
    return {
      ok: false,
      response: jsonError(event, 404, 'not_found'),
    }
  }

  return { ok: true, tournamentId: parsedId.id, teamId: parsedTeamId.id }
}
