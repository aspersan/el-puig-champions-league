import type { MatchDto, MatchStatus } from '../../server/services/calendar'
import type { ApiErrorBody } from '../../server/utils/http-errors'
import type { TvDisplayState } from '../../server/validation/tv-display'

export type MatchAction = 'start' | 'finish' | 'reopen' | 'unstart'
export type SaveState = 'saved' | 'saving' | 'error'

export interface AdminDisplayResponse {
  display: TvDisplayState
  revision: number
}

/**
 * The admin display endpoint wraps the state together with the revision.
 * Unwrap it before building a PUT body so the strict schema only receives
 * the three display fields.
 */
export function buildDisplayUpdate(
  response: AdminDisplayResponse,
  change: Partial<TvDisplayState>,
): TvDisplayState {
  return { ...response.display, ...change }
}

export function displayStatesEqual(
  current: TvDisplayState | undefined,
  next: TvDisplayState,
): boolean {
  return current?.mode === next.mode
    && current.panel === next.panel
    && current.showNextMatchPopup === next.showNextMatchPopup
}

export function shouldOfferChampionScreen({
  champion,
  hasLiveMatch,
  displayMode,
  dismissed,
}: {
  champion: boolean
  hasLiveMatch: boolean
  displayMode: TvDisplayState['mode'] | undefined
  dismissed: boolean
}): boolean {
  return champion
    && !hasLiveMatch
    && displayMode !== undefined
    && displayMode !== 'champion'
    && !dismissed
}

/**
 * Merges a polled server display into the admin state. A save in progress
 * always wins, and older revisions are ignored so a request that started
 * before a save cannot overwrite the saved value. Equal values keep the
 * current object to avoid unnecessary re-renders.
 */
export function mergeServerDisplay(
  current: AdminDisplayResponse | undefined,
  server: AdminDisplayResponse,
  saving: boolean,
): AdminDisplayResponse | undefined {
  if (saving) return current
  if (current !== undefined && server.revision < current.revision) return current
  if (current !== undefined && displayStatesEqual(current.display, server.display)) {
    return current.revision === server.revision
      ? current
      : { display: current.display, revision: server.revision }
  }
  return server
}

export const matchStatusLabels: Record<MatchStatus, string> = {
  scheduled: 'Programado',
  live: 'En directo',
  finished: 'Finalizado',
}

export function defaultMatchId(matches: readonly Pick<MatchDto, 'id' | 'status' | 'matchOrder'>[]): number | undefined {
  const live = matches.find(match => match.status === 'live')
  if (live) return live.id

  let next: (typeof matches)[number] | undefined
  for (const match of matches) {
    if (match.status !== 'scheduled') continue
    if (!next || match.matchOrder < next.matchOrder || (match.matchOrder === next.matchOrder && match.id < next.id)) {
      next = match
    }
  }
  return next?.id
}

type MatchForActions = Pick<MatchDto, 'id' | 'status' | 'stage' | 'homeTeam' | 'awayTeam' | 'homeGoals' | 'awayGoals'>

export function matchActions(match: MatchForActions, liveMatchId: number | undefined) {
  const isLive = match.status === 'live'
  const anotherLive = liveMatchId !== undefined && liveMatchId !== match.id
  const teamsMissing = !match.homeTeam || !match.awayTeam
  const knockoutDraw = isLive && match.stage !== 'group' && match.homeGoals === match.awayGoals

  return {
    start: match.status === 'scheduled' && !teamsMissing && !anotherLive,
    finish: isLive && !knockoutDraw,
    reopen: match.status === 'finished' && !anotherLive,
    unstart: isLive,
    counters: isLive,
    knockoutDraw,
    anotherLive,
    teamsMissing,
  }
}

const errorMessages = new Map([
  ['another_match_live', 'Ya hay otro partido en directo.'],
  ['teams_missing', 'Asigna los dos equipos antes de iniciar el partido.'],
  ['match_not_scheduled', 'El partido ya no está programado.'],
  ['match_not_live', 'El partido ya no está en directo.'],
  ['match_not_finished', 'El partido ya no está finalizado.'],
  ['knockout_draw', 'Una eliminatoria no puede terminar en empate. Anota los penaltis en el marcador.'],
  ['not_found', 'No se encontró el torneo o el partido.'],
  ['no_knockout_matches', 'El torneo no tiene partidos de eliminatoria.'],
  ['bracket_incomplete', 'El cuadro de eliminatorias está incompleto.'],
  ['dependent_match_started', 'No se pueden actualizar los cruces porque un partido dependiente ya se inició.'],
])

export function describeAdminError(result: { status: number | null; error: ApiErrorBody }): string {
  if (result.status === null) return 'No se pudo conectar con el servidor.'
  return errorMessages.get(result.error.error) ?? 'No se pudieron guardar los cambios.'
}

export function describeAdvanceFailure(result: { status: number | null; error: ApiErrorBody }): string {
  return result.status === 409 && result.error.error === 'round_incomplete'
    ? ''
    : 'No se pudieron actualizar los cruces. El resultado se ha guardado.'
}
