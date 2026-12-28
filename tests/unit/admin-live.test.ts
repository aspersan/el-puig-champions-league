import { describe, expect, it } from 'vitest'
import type { MatchDto } from '../../server/services/calendar'
import { tvDisplayStateSchema } from '../../server/validation/tv-display'
import {
  buildDisplayUpdate,
  defaultMatchId,
  describeAdminError,
  describeAdvanceFailure,
  matchActions,
  mergeServerDisplay,
  shouldOfferChampionScreen,
  type AdminDisplayResponse,
} from '../../app/utils/admin-live'

function match(overrides: Partial<MatchDto> = {}): MatchDto {
  return {
    id: 1,
    tournamentId: 1,
    stage: 'group',
    groupId: 1,
    roundNumber: 1,
    matchOrder: 1,
    homeTeam: { id: 1, name: 'Local', shirtColor: null, badgePath: null },
    awayTeam: { id: 2, name: 'Visitante', shirtColor: null, badgePath: null },
    homeLabel: null,
    awayLabel: null,
    scheduledAt: null,
    status: 'scheduled',
    homeGoals: 0,
    awayGoals: 0,
    homeFouls: 0,
    awayFouls: 0,
    ...overrides,
  }
}

describe('default admin match', () => {
  it('prefers the live match over earlier scheduled matches', () => {
    expect(defaultMatchId([match(), match({ id: 2, status: 'live', matchOrder: 2 })])).toBe(2)
  })

  it('chooses by match order and then by ID, ignoring finished matches', () => {
    expect(defaultMatchId([
      match({ id: 3, matchOrder: 2 }),
      match({ id: 8, matchOrder: 1 }),
      match({ id: 1, status: 'finished', matchOrder: 0 }),
      match({ id: 4, matchOrder: 1 }),
    ])).toBe(4)
  })

  it('leaves selection empty if there are no scheduled or live matches', () => {
    expect(defaultMatchId([match({ status: 'finished' })])).toBeUndefined()
    expect(defaultMatchId([])).toBeUndefined()
  })
})

describe('enabled match actions', () => {
  it('only starts a scheduled match with two teams and no other live match', () => {
    expect(matchActions(match(), undefined)).toMatchObject({
      start: true, finish: false, reopen: false, unstart: false, counters: false,
    })
    expect(matchActions(match({ homeTeam: null }), undefined)).toMatchObject({ start: false, teamsMissing: true })
    expect(matchActions(match({ awayTeam: null }), undefined).start).toBe(false)
    expect(matchActions(match(), 2)).toMatchObject({ start: false, anotherLive: true })
  })

  it('permits counters, finish and undo during a live group match, including a draw', () => {
    expect(matchActions(match({ status: 'live' }), 1)).toMatchObject({
      start: false, finish: true, reopen: false, unstart: true, counters: true,
    })
  })

  it.each(['quarterfinal', 'semifinal', 'third_place', 'final'] as const)('only finishes a %s with a winner', (stage) => {
    expect(matchActions(match({ status: 'live', stage }), 1)).toMatchObject({
      finish: false, knockoutDraw: true, unstart: true, counters: true,
    })
    expect(matchActions(match({ status: 'live', stage, awayGoals: 1 }), 1).finish).toBe(true)
  })

  it('only reopens a finished match if no other match is live', () => {
    const finished = match({ status: 'finished' })
    expect(matchActions(finished, undefined)).toMatchObject({
      start: false, finish: false, reopen: true, unstart: false, counters: false,
    })
    expect(matchActions(finished, 2).reopen).toBe(false)
  })
})

describe('admin TV display updates', () => {
  const response = {
    display: { mode: 'full' as const, panel: 'standings' as const, showNextMatchPopup: true },
    revision: 9,
  }

  it('unwraps the admin response and sends only the strict display fields', () => {
    const payload = buildDisplayUpdate(response, { mode: 'split' })

    expect(payload).toEqual({ mode: 'split', panel: 'standings', showNextMatchPopup: true })
    expect(tvDisplayStateSchema.safeParse(payload).success).toBe(true)
  })

  it('preserves the next-match flag and the other field while changing the panel', () => {
    expect(buildDisplayUpdate(response, { panel: 'upcoming' })).toEqual({
      mode: 'full',
      panel: 'upcoming',
      showNextMatchPopup: true,
    })
  })

  it('sets the champion mode while preserving the panel and the legacy next-match flag', () => {
    const current = {
      display: { mode: 'split' as const, panel: 'upcoming' as const, showNextMatchPopup: true },
      revision: 12,
    }
    const payload = buildDisplayUpdate(current, { mode: 'champion' })

    expect(payload).toEqual({ mode: 'champion', panel: 'upcoming', showNextMatchPopup: true })
    expect(tvDisplayStateSchema.safeParse(payload).success).toBe(true)
  })

  it('preserves the champion mode and the legacy next-match flag while changing the panel', () => {
    const current = {
      display: { mode: 'champion' as const, panel: 'upcoming' as const, showNextMatchPopup: true },
      revision: 12,
    }
    const payload = buildDisplayUpdate(current, { panel: 'standings' })

    expect(payload).toEqual({ mode: 'champion', panel: 'standings', showNextMatchPopup: true })
    expect(tvDisplayStateSchema.safeParse(payload).success).toBe(true)
  })
})

describe('admin TV display sync', () => {
  const current: AdminDisplayResponse = {
    display: { mode: 'full', panel: 'standings', showNextMatchPopup: false },
    revision: 9,
  }

  it('never overwrites a display while a save is in progress', () => {
    const server = {
      display: { mode: 'split' as const, panel: 'upcoming' as const, showNextMatchPopup: true },
      revision: 10,
    }

    expect(mergeServerDisplay(current, server, true)).toBe(current)
  })

  it('ignores older revisions and keeps the current object when values match', () => {
    const older = { ...current, revision: 8 }
    const same = { ...current }
    for (const server of [older, same]) {
      expect(mergeServerDisplay(current, server, false)).toBe(current)
    }
  })

  it('applies a newer server state and bumps the revision when only the revision changed', () => {
    const changed = {
      display: { mode: 'split' as const, panel: 'upcoming' as const, showNextMatchPopup: true },
      revision: 10,
    }
    const bumped = { ...current, revision: 11 }

    expect(mergeServerDisplay(current, changed, false)).toBe(changed)
    expect(mergeServerDisplay(current, bumped, false)).toEqual(bumped)
    expect(mergeServerDisplay(current, bumped, false)?.display).toBe(current.display)
  })

  it('initialises the state with the first server response', () => {
    expect(mergeServerDisplay(undefined, current, false)).toBe(current)
  })

  it('accepts a newer champion mode while preserving the legacy next-match flag and ignores older ones', () => {
    const champion: AdminDisplayResponse = {
      display: { mode: 'champion', panel: 'standings', showNextMatchPopup: false },
      revision: 10,
    }
    const older = { ...champion, revision: 8 }

    expect(mergeServerDisplay(current, champion, false)).toBe(champion)
    expect(mergeServerDisplay(current, older, false)).toBe(current)
  })

  it('keeps the current champion display object when only the revision changes', () => {
    const champion: AdminDisplayResponse = {
      display: { mode: 'champion', panel: 'standings', showNextMatchPopup: true },
      revision: 12,
    }
    const bumped = { ...champion, revision: 13 }

    expect(mergeServerDisplay(champion, bumped, false)).toEqual(bumped)
    expect(mergeServerDisplay(champion, bumped, false)?.display).toBe(champion.display)
  })

  it('treats a changed mode or legacy flag as a new server state in champion mode', () => {
    const sameRevision = { ...current, revision: 12 }
    const toChampion = {
      display: { mode: 'champion' as const, panel: 'standings' as const, showNextMatchPopup: false },
      revision: 12,
    }
    const legacyChanged = {
      display: { mode: 'champion' as const, panel: 'standings' as const, showNextMatchPopup: true },
      revision: 12,
    }

    expect(mergeServerDisplay(sameRevision, toChampion, false)).toBe(toChampion)
    expect(mergeServerDisplay(toChampion, legacyChanged, false)).toBe(legacyChanged)
  })
})

describe('champion screen prompt', () => {
  const offer = {
    champion: true,
    hasLiveMatch: false,
    displayMode: 'full' as const,
    dismissed: false,
  }

  it('offers the champion screen when a champion is decided, nothing is live, the display is not in champion mode and it was not dismissed', () => {
    expect(shouldOfferChampionScreen(offer)).toBe(true)
    expect(shouldOfferChampionScreen({ ...offer, displayMode: 'split' })).toBe(true)
  })

  it('does not offer it when no champion can be derived', () => {
    expect(shouldOfferChampionScreen({ ...offer, champion: false })).toBe(false)
  })

  it('does not offer it while a match is live', () => {
    expect(shouldOfferChampionScreen({ ...offer, hasLiveMatch: true })).toBe(false)
  })

  it('does not offer it when the display is already showing the champion', () => {
    expect(shouldOfferChampionScreen({ ...offer, displayMode: 'champion' })).toBe(false)
  })

  it('does not offer it when it was dismissed for this visit', () => {
    expect(shouldOfferChampionScreen({ ...offer, dismissed: true })).toBe(false)
  })

  it('does not offer it before the display state is loaded', () => {
    expect(shouldOfferChampionScreen({ ...offer, displayMode: undefined })).toBe(false)
  })
})

describe('admin error messages', () => {
  it('translates known conflicts and uses safe fallbacks for network and unknown failures', () => {
    expect(describeAdminError({ status: 409, error: { error: 'another_match_live' } })).toBe('Ya hay otro partido en directo.')
    expect(describeAdminError({ status: 409, error: { error: 'match_not_live' } })).toBe('El partido ya no está en directo.')
    expect(describeAdminError({ status: null, error: { error: 'request_failed' } })).toBe('No se pudo conectar con el servidor.')
    expect(describeAdminError({ status: 500, error: { error: 'internal_error' } })).toBe('No se pudieron guardar los cambios.')
  })

  it('silences only the expected incomplete-round conflict and confirms the save on an advance failure', () => {
    expect(describeAdvanceFailure({ status: 409, error: { error: 'round_incomplete' } })).toBe('')
    for (const [status, error] of [
      [409, 'dependent_match_started'], [500, 'round_incomplete'], [null, 'request_failed'],
    ] as const) {
      expect(describeAdvanceFailure({ status, error: { error } }))
        .toBe('No se pudieron actualizar los cruces. El resultado se ha guardado.')
    }
  })
})
