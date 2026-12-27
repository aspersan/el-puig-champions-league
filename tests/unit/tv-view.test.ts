import { describe, expect, it } from 'vitest'
import type { MatchDto } from '../../server/services/calendar'
import type { LiveStateDto } from '../../server/services/match-live'
import {
  includesLiveGroupResult,
  orderTvGroups,
  selectTvUpcomingMatches,
  selectTvView,
  tvQualificationNote,
  tvStandingsChange,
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

describe('TV standings reorder', () => {
  function group(id: number, ...teams: number[]) {
    return {
      id,
      rows: teams.map((teamId, index) => ({
        position: index + 1,
        team: { id: teamId, name: '', badgePath: null, shirtColor: null },
      })),
    }
  }

  it('ignores the first load, a group switch, and a fresh response in the same order', () => {
    const first = group(1, 10, 20, 30)
    expect(tvStandingsChange(undefined, first)).toBeUndefined()
    expect(tvStandingsChange(first, group(2, 30, 20, 10))).toBeUndefined()
    expect(tvStandingsChange(first, group(1, 10, 20, 30))).toBeUndefined()
  })

  it('highlights every team that overtook another, but not any that fell or stayed put', () => {
    expect(tvStandingsChange(group(1, 10, 20, 30, 40, 50), group(1, 30, 40, 10, 20, 50)))
      .toEqual({ reordered: true, promoted: new Set([30, 40]) })
  })

  it('does not highlight a newly added team', () => {
    expect(tvStandingsChange(group(1, 10, 20, 30), group(1, 40, 10, 20)))
      .toEqual({ reordered: true, promoted: new Set() })
  })

  it('uses the displayed position even when the row order stays the same', () => {
    const current = group(1, 10, 20)
    current.rows[1]!.position = 1
    expect(tvStandingsChange(group(1, 10, 20), current))
      .toEqual({ reordered: false, promoted: new Set([20]) })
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

describe('TV group order', () => {
  const groups = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]

  it('moves the live group first and keeps the other groups in their original order', () => {
    expect(orderTvGroups(groups, 3).map(group => group.id)).toEqual([3, 1, 2, 4])
  })

  it('keeps the order when the live group is already first', () => {
    const ordered = orderTvGroups(groups, 1)
    expect(ordered.map(group => group.id)).toEqual([1, 2, 3, 4])
    expect(ordered).not.toBe(groups)
  })

  it('returns an unchanged copy for a null or unknown live group', () => {
    const noLive = orderTvGroups(groups, null)
    expect(noLive.map(group => group.id)).toEqual([1, 2, 3, 4])
    expect(noLive).not.toBe(groups)

    const unknown = orderTvGroups(groups, 99)
    expect(unknown.map(group => group.id)).toEqual([1, 2, 3, 4])
    expect(unknown).not.toBe(groups)
  })

  it('handles empty, single and six-group lists', () => {
    const empty: { id: number }[] = []
    const emptyOrdered = orderTvGroups(empty, 1)
    expect(emptyOrdered).toEqual([])
    expect(emptyOrdered).not.toBe(empty)

    const single = [{ id: 1 }]
    expect(orderTvGroups(single, 1)).toEqual(single)
    expect(orderTvGroups(single, null)).toEqual(single)

    const six = Array.from({ length: 6 }, (_, index) => ({ id: index + 1 }))
    expect(orderTvGroups(six, 4).map(group => group.id)).toEqual([4, 1, 2, 3, 5, 6])
    expect(orderTvGroups(six, 6).map(group => group.id)).toEqual([6, 1, 2, 3, 4, 5])
  })

  it('does not mutate the input array', () => {
    const input = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const ordered = orderTvGroups(input, 3)
    expect(input.map(group => group.id)).toEqual([1, 2, 3])
    expect(ordered.map(group => group.id)).toEqual([3, 1, 2])
  })
})

describe('TV standings presentation', () => {
  it('requests provisional standings only for a live group-stage match with a group', () => {
    expect(includesLiveGroupResult(match)).toBe(true)
    expect(includesLiveGroupResult({ ...match, groupId: null })).toBe(false)
    expect(includesLiveGroupResult({ ...match, stage: 'semifinal' })).toBe(false)
    expect(includesLiveGroupResult(null)).toBe(false)
  })

  it('uses the configured starting round and number of qualifying places', () => {
    expect(tvQualificationNote({ knockoutStart: 'semifinal', qualifiersPerGroup: 1 }))
      .toBe('Acceso a semifinales: primero de grupo.')
    expect(tvQualificationNote({ knockoutStart: 'quarterfinal', qualifiersPerGroup: 2 }))
      .toBe('Acceso a cuartos de final: 2 primeros de cada grupo.')
  })
})
