import { describe, expect, it } from 'vitest'
import type { MatchDto } from '../../server/services/calendar'
import type { LiveStateDto } from '../../server/services/match-live'
import {
  includesLiveGroupResult,
  selectTvGroup,
  selectTvUpcomingMatches,
  selectTvView,
  tvQualificationNote,
} from '../../app/utils/tv-view'

const match: MatchDto = {
  id: 1, tournamentId: 7, stage: 'group', groupId: 2, roundNumber: 1, matchOrder: 1,
  homeTeam: null, awayTeam: null, homeLabel: null, awayLabel: null, scheduledAt: null,
  status: 'live', homeGoals: 2, awayGoals: 1, homeFouls: 0, awayFouls: 0,
}
const live: LiveStateDto = {
  liveMatch: match,
  upcomingMatches: [],
  display: { mode: 'split', panel: 'standings', showNextMatchPopup: false },
  revision: 6,
}

describe('TV view selection', () => {
  it('uses the waiting screen whenever there is no live match', () => {
    expect(selectTvView({ ...live, liveMatch: null })).toBe('waiting')
    expect(selectTvView({ liveMatch: null, display: { ...live.display, mode: 'full' } })).toBe('waiting')
  })

  it('keeps the full view regardless of the configured panel', () => {
    expect(selectTvView({ liveMatch: match, display: { ...live.display, mode: 'full', panel: 'upcoming' } })).toBe('full')
  })

  it('selects the configured panel in split mode', () => {
    expect(selectTvView(live)).toBe('standings')
    expect(selectTvView({ liveMatch: match, display: { ...live.display, panel: 'upcoming' } })).toBe('upcoming')
  })
})

describe('TV upcoming matches', () => {
  const scheduled = [
    { ...match, id: 2, matchOrder: 2, status: 'scheduled' as const },
    { ...match, id: 3, matchOrder: 3, status: 'finished' as const },
    { ...match, id: 4, matchOrder: 4, status: 'scheduled' as const },
  ]

  it('keeps every pending match in match order and excludes the live one', () => {
    expect(selectTvUpcomingMatches(scheduled, 1).map(item => item.id)).toEqual([2, 4])
    expect(selectTvUpcomingMatches([match, ...scheduled], 1).map(item => item.id)).toEqual([2, 4])
  })

  it('returns an empty list when matches have not loaded yet', () => {
    expect(selectTvUpcomingMatches(undefined, 1)).toEqual([])
    expect(selectTvUpcomingMatches([], 1)).toEqual([])
  })
})

describe('TV standings presentation', () => {
  it('requests provisional standings only for a live group-stage match with a group', () => {
    expect(includesLiveGroupResult(match)).toBe(true)
    expect(includesLiveGroupResult({ ...match, groupId: null })).toBe(false)
    expect(includesLiveGroupResult({ ...match, stage: 'semifinal' })).toBe(false)
    expect(includesLiveGroupResult(null)).toBe(false)
  })

  it('uses a valid manual selection, then the live group, then the first group', () => {
    const groups = [{ id: 1 }, { id: 2 }, { id: 3 }]
    expect(selectTvGroup(groups, 3, 2)).toBe(3)
    expect(selectTvGroup(groups, 4, 2)).toBe(2)
    expect(selectTvGroup(groups, null, null)).toBe(1)
    expect(selectTvGroup([], null, 2)).toBeNull()
  })

  it('uses the configured starting round and number of qualifying places', () => {
    expect(tvQualificationNote({ knockoutStart: 'semifinal', qualifiersPerGroup: 1 }))
      .toBe('Acceso a semifinales: primero de grupo.')
    expect(tvQualificationNote({ knockoutStart: 'quarterfinal', qualifiersPerGroup: 2 }))
      .toBe('Acceso a cuartos de final: 2 primeros de cada grupo.')
  })
})
