import { eq } from 'drizzle-orm'
import type { Database } from '../database'
import { tournaments } from '../database/schema'
import {
  tvDisplayStateSchema,
  type TvDisplayState,
} from '../validation/tv-display'
import { bumpTournamentRevision } from './calendar'

export const DEFAULT_TV_DISPLAY_STATE: TvDisplayState = {
  mode: 'full',
  panel: 'standings',
  showNextMatchPopup: false,
}

export interface TvDisplayStateDto {
  display: TvDisplayState
  revision: number
}

export type UpdateTvDisplayStateResult =
  | {
      status: 'updated' | 'unchanged'
      display: TvDisplayState
      revision: number
    }
  | { status: 'tournament_not_found' }

export function parseTvDisplayState(value: string): TvDisplayState {
  let parsed: unknown

  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error('Stored tournament tv display state is not valid JSON')
  }

  const result = tvDisplayStateSchema.safeParse(parsed)

  if (!result.success) {
    throw new Error('Stored tournament tv display state is invalid')
  }

  return result.data
}

function isSameTvDisplayState(
  current: TvDisplayState,
  next: TvDisplayState,
): boolean {
  return (
    current.mode === next.mode &&
    current.panel === next.panel &&
    current.showNextMatchPopup === next.showNextMatchPopup
  )
}

export function getTvDisplayState(
  db: Database,
  tournamentId: number,
): TvDisplayStateDto | null {
  const row = db
    .select({
      revision: tournaments.revision,
      tvDisplayState: tournaments.tvDisplayState,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  if (row === undefined) {
    return null
  }

  return {
    display: parseTvDisplayState(row.tvDisplayState),
    revision: row.revision,
  }
}

export function updateTvDisplayState(
  db: Database,
  tournamentId: number,
  state: TvDisplayState,
): UpdateTvDisplayStateResult {
  return db.transaction((tx): UpdateTvDisplayStateResult => {
    const row = tx
      .select({
        revision: tournaments.revision,
        tvDisplayState: tournaments.tvDisplayState,
      })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (row === undefined) {
      return { status: 'tournament_not_found' }
    }

    const current = parseTvDisplayState(row.tvDisplayState)

    // Unlike Phase 8 manual match edits, an identical tv display update is a
    // real no-op: it does not write the row and does not bump the revision.
    if (isSameTvDisplayState(current, state)) {
      return { status: 'unchanged', display: current, revision: row.revision }
    }

    tx.update(tournaments)
      .set({ tvDisplayState: JSON.stringify(state) })
      .where(eq(tournaments.id, tournamentId))
      .run()

    bumpTournamentRevision(tx, tournamentId)

    const updated = tx
      .select({ revision: tournaments.revision })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (updated === undefined) {
      throw new Error('Tournament disappeared after updating its tv display')
    }

    return { status: 'updated', display: state, revision: updated.revision }
  })
}
