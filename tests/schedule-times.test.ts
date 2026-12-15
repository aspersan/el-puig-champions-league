import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TOURNAMENT_TIMEZONE,
  estimateScheduledTimes,
  estimateSequentialScheduledTimes,
  planScheduledTimeRecalculation,
  type GroupStageTiming,
  type RecalculationMatch,
  type RecalculationTiming,
} from '../server/utils/schedule-times'

const BASE_TIMING: GroupStageTiming = {
  date: '2026-12-18',
  startTime: '09:00',
  durationMinutes: 20,
  breakMinutes: 5,
  timezone: DEFAULT_TOURNAMENT_TIMEZONE,
}

const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

function timing(overrides: Partial<GroupStageTiming>): GroupStageTiming {
  return { ...BASE_TIMING, ...overrides }
}

describe('estimateScheduledTimes', () => {
  it('uses the default Madrid timezone constant', () => {
    expect(DEFAULT_TOURNAMENT_TIMEZONE).toBe('Europe/Madrid')
  })

  it('estimates a winter morning schedule with breaks', () => {
    expect(estimateScheduledTimes(3, BASE_TIMING)).toEqual([
      '2026-12-18T08:00:00.000Z',
      '2026-12-18T08:25:00.000Z',
      '2026-12-18T08:50:00.000Z',
    ])
  })

  it('estimates consecutive matches without a break', () => {
    expect(
      estimateScheduledTimes(
        3,
        timing({ durationMinutes: 20, breakMinutes: 0 }),
      ),
    ).toEqual([
      '2026-12-18T08:00:00.000Z',
      '2026-12-18T08:20:00.000Z',
      '2026-12-18T08:40:00.000Z',
    ])
  })

  it('handles a schedule that crosses local midnight', () => {
    expect(
      estimateScheduledTimes(
        3,
        timing({ startTime: '23:40', durationMinutes: 20, breakMinutes: 5 }),
      ),
    ).toEqual([
      '2026-12-18T22:40:00.000Z',
      '2026-12-18T23:05:00.000Z',
      '2026-12-18T23:30:00.000Z',
    ])
  })

  it('returns nulls when the date, start time or duration is missing', () => {
    expect(estimateScheduledTimes(3, timing({ date: null }))).toEqual([
      null,
      null,
      null,
    ])
    expect(estimateScheduledTimes(2, timing({ startTime: null }))).toEqual([
      null,
      null,
    ])
    expect(
      estimateScheduledTimes(4, timing({ durationMinutes: null })),
    ).toEqual([null, null, null, null])
    expect(
      estimateScheduledTimes(1, {
        date: null,
        startTime: null,
        durationMinutes: null,
        breakMinutes: 0,
        timezone: 'Not/AZone',
      }),
    ).toEqual([null])
  })

  it('returns an empty list for zero matches without validating the timezone', () => {
    expect(estimateScheduledTimes(0, BASE_TIMING)).toEqual([])
    expect(
      estimateScheduledTimes(0, timing({ timezone: 'Not/AZone' })),
    ).toEqual([])
  })

  it('formats every computed time as a UTC ISO instant', () => {
    const values = estimateScheduledTimes(5, BASE_TIMING)

    expect(values).toHaveLength(5)

    for (const value of values) {
      expect(value).toMatch(ISO_INSTANT_PATTERN)
    }
  })

  it('resolves the spring forward gap by moving the start later', () => {
    expect(
      estimateScheduledTimes(4, {
        date: '2026-03-29',
        startTime: '01:30',
        durationMinutes: 30,
        breakMinutes: 0,
        timezone: DEFAULT_TOURNAMENT_TIMEZONE,
      }),
    ).toEqual([
      '2026-03-29T00:30:00.000Z',
      '2026-03-29T01:00:00.000Z',
      '2026-03-29T01:30:00.000Z',
      '2026-03-29T02:00:00.000Z',
    ])
    expect(
      estimateScheduledTimes(2, {
        date: '2026-03-29',
        startTime: '03:30',
        durationMinutes: 30,
        breakMinutes: 0,
        timezone: DEFAULT_TOURNAMENT_TIMEZONE,
      }),
    ).toEqual(['2026-03-29T01:30:00.000Z', '2026-03-29T02:00:00.000Z'])
    expect(
      estimateScheduledTimes(1, {
        date: '2026-03-29',
        startTime: '02:30',
        durationMinutes: 30,
        breakMinutes: 0,
        timezone: DEFAULT_TOURNAMENT_TIMEZONE,
      }),
    ).toEqual(['2026-03-29T01:30:00.000Z'])
  })

  it('resolves the autumn overlap with the earlier instant', () => {
    expect(
      estimateScheduledTimes(4, {
        date: '2026-10-25',
        startTime: '01:30',
        durationMinutes: 30,
        breakMinutes: 0,
        timezone: DEFAULT_TOURNAMENT_TIMEZONE,
      }),
    ).toEqual([
      '2026-10-24T23:30:00.000Z',
      '2026-10-25T00:00:00.000Z',
      '2026-10-25T00:30:00.000Z',
      '2026-10-25T01:00:00.000Z',
    ])
    expect(
      estimateScheduledTimes(2, {
        date: '2026-10-25',
        startTime: '03:30',
        durationMinutes: 30,
        breakMinutes: 0,
        timezone: DEFAULT_TOURNAMENT_TIMEZONE,
      }),
    ).toEqual(['2026-10-25T02:30:00.000Z', '2026-10-25T03:00:00.000Z'])
    expect(
      estimateScheduledTimes(1, {
        date: '2026-10-25',
        startTime: '02:30',
        durationMinutes: 30,
        breakMinutes: 0,
        timezone: DEFAULT_TOURNAMENT_TIMEZONE,
      }),
    ).toEqual(['2026-10-25T00:30:00.000Z'])
  })

  it('throws a clear error for an invalid timezone only when computing times', () => {
    expect(() =>
      estimateScheduledTimes(1, timing({ timezone: 'Not/AZone' })),
    ).toThrow(/timezone/i)
    expect(() =>
      estimateScheduledTimes(
        2,
        timing({ date: null, timezone: 'Not/AZone' }),
      ),
    ).not.toThrow()
    expect(
      estimateScheduledTimes(
        2,
        timing({ date: null, timezone: 'Not/AZone' }),
      ),
    ).toEqual([null, null])
  })
})

const BASE_RECALCULATION_TIMING: RecalculationTiming = {
  date: '2026-12-18',
  startTime: '09:00',
  durationMinutes: 20,
  breakMinutes: 5,
  timezone: DEFAULT_TOURNAMENT_TIMEZONE,
  durationQuarterfinalMin: 25,
  durationSemifinalMin: 30,
  durationThirdPlaceMin: 15,
  durationFinalMin: 40,
}

function recalculationTiming(
  overrides: Partial<RecalculationTiming>,
): RecalculationTiming {
  return { ...BASE_RECALCULATION_TIMING, ...overrides }
}

function recalculationMatch(
  overrides: Partial<RecalculationMatch> &
    Pick<RecalculationMatch, 'id' | 'stage'>,
): RecalculationMatch {
  return {
    status: 'scheduled',
    matchOrder: overrides.id,
    scheduledAt: null,
    ...overrides,
  }
}

function scheduledTimesById(
  plan: ReturnType<typeof planScheduledTimeRecalculation>,
): Record<number, string | null> {
  return Object.fromEntries(
    plan.map((entry) => [entry.matchId, entry.scheduledAt]),
  )
}

describe('planScheduledTimeRecalculation', () => {
  it('estimates three scheduled group matches from the group timing', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({ id: 1, stage: 'group', matchOrder: 1 }),
        recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
        recalculationMatch({ id: 3, stage: 'group', matchOrder: 3 }),
      ],
      BASE_RECALCULATION_TIMING,
    )

    expect(plan).toEqual([
      { matchId: 1, scheduledAt: '2026-12-18T08:00:00.000Z' },
      { matchId: 2, scheduledAt: '2026-12-18T08:25:00.000Z' },
      { matchId: 3, scheduledAt: '2026-12-18T08:50:00.000Z' },
    ])
  })

  it('anchors the knockout stage after the last group match and uses stage durations', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({ id: 1, stage: 'group', matchOrder: 1 }),
        recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
        recalculationMatch({ id: 3, stage: 'semifinal', matchOrder: 3 }),
        recalculationMatch({ id: 4, stage: 'semifinal', matchOrder: 4 }),
        recalculationMatch({ id: 5, stage: 'final', matchOrder: 5 }),
      ],
      BASE_RECALCULATION_TIMING,
    )

    expect(scheduledTimesById(plan)).toEqual({
      1: '2026-12-18T08:00:00.000Z',
      2: '2026-12-18T08:25:00.000Z',
      3: '2026-12-18T08:50:00.000Z',
      4: '2026-12-18T09:25:00.000Z',
      5: '2026-12-18T10:00:00.000Z',
    })
  })

  it('uses the third-place duration instead of the previous stage duration', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({ id: 1, stage: 'group', matchOrder: 1 }),
        recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
        recalculationMatch({ id: 3, stage: 'semifinal', matchOrder: 3 }),
        recalculationMatch({ id: 4, stage: 'semifinal', matchOrder: 4 }),
        recalculationMatch({ id: 5, stage: 'third_place', matchOrder: 5 }),
        recalculationMatch({ id: 6, stage: 'final', matchOrder: 6 }),
      ],
      BASE_RECALCULATION_TIMING,
    )

    expect(scheduledTimesById(plan)).toEqual({
      1: '2026-12-18T08:00:00.000Z',
      2: '2026-12-18T08:25:00.000Z',
      3: '2026-12-18T08:50:00.000Z',
      4: '2026-12-18T09:25:00.000Z',
      5: '2026-12-18T10:00:00.000Z',
      6: '2026-12-18T10:20:00.000Z',
    })
  })

  it('keeps a finished group time and anchors on the latest effective group time', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({
          id: 1,
          stage: 'group',
          matchOrder: 1,
          status: 'finished',
          scheduledAt: '2026-12-18T09:10:00.000Z',
        }),
        recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
        recalculationMatch({ id: 3, stage: 'semifinal', matchOrder: 3 }),
        recalculationMatch({ id: 4, stage: 'final', matchOrder: 4 }),
      ],
      BASE_RECALCULATION_TIMING,
    )

    expect(scheduledTimesById(plan)).toEqual({
      1: '2026-12-18T09:10:00.000Z',
      2: '2026-12-18T08:25:00.000Z',
      3: '2026-12-18T09:35:00.000Z',
      4: '2026-12-18T10:10:00.000Z',
    })
  })

  it('keeps a live knockout time while recomputing later scheduled matches', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({ id: 1, stage: 'group', matchOrder: 1 }),
        recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
        recalculationMatch({
          id: 3,
          stage: 'semifinal',
          matchOrder: 3,
          status: 'live',
          scheduledAt: '2026-12-18T10:15:00.000Z',
        }),
        recalculationMatch({ id: 4, stage: 'semifinal', matchOrder: 4 }),
        recalculationMatch({ id: 5, stage: 'final', matchOrder: 5 }),
      ],
      BASE_RECALCULATION_TIMING,
    )

    expect(scheduledTimesById(plan)).toEqual({
      1: '2026-12-18T08:00:00.000Z',
      2: '2026-12-18T08:25:00.000Z',
      3: '2026-12-18T10:15:00.000Z',
      4: '2026-12-18T09:25:00.000Z',
      5: '2026-12-18T10:00:00.000Z',
    })
  })

  it.each<{
    label: string
    overrides: Partial<RecalculationTiming>
  }>([
    { label: 'date', overrides: { date: null } },
    { label: 'start time', overrides: { startTime: null } },
    { label: 'group duration', overrides: { durationMinutes: null } },
  ])(
    'returns nulls for every scheduled match when the $label is missing',
    ({ overrides }) => {
      const plan = planScheduledTimeRecalculation(
        [
          recalculationMatch({ id: 1, stage: 'group', matchOrder: 1 }),
          recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
          recalculationMatch({ id: 3, stage: 'semifinal', matchOrder: 3 }),
          recalculationMatch({ id: 4, stage: 'final', matchOrder: 4 }),
        ],
        recalculationTiming(overrides),
      )

      expect(plan).toEqual([
        { matchId: 1, scheduledAt: null },
        { matchId: 2, scheduledAt: null },
        { matchId: 3, scheduledAt: null },
        { matchId: 4, scheduledAt: null },
      ])
    },
  )

  it('clears a match and every later knockout match when the semifinal duration is missing', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({ id: 1, stage: 'group', matchOrder: 1 }),
        recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
        recalculationMatch({ id: 3, stage: 'semifinal', matchOrder: 3 }),
        recalculationMatch({ id: 4, stage: 'semifinal', matchOrder: 4 }),
        recalculationMatch({ id: 5, stage: 'final', matchOrder: 5 }),
      ],
      recalculationTiming({ durationSemifinalMin: null }),
    )

    expect(scheduledTimesById(plan)).toEqual({
      1: '2026-12-18T08:00:00.000Z',
      2: '2026-12-18T08:25:00.000Z',
      3: null,
      4: null,
      5: null,
    })
  })

  it('uses a null knockout anchor when a preserved group timestamp is invalid', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({
          id: 1,
          stage: 'group',
          matchOrder: 1,
          status: 'finished',
          scheduledAt: 'not-a-date',
        }),
        recalculationMatch({ id: 2, stage: 'group', matchOrder: 2 }),
        recalculationMatch({ id: 3, stage: 'semifinal', matchOrder: 3 }),
        recalculationMatch({ id: 4, stage: 'final', matchOrder: 4 }),
      ],
      BASE_RECALCULATION_TIMING,
    )

    expect(scheduledTimesById(plan)).toEqual({
      1: 'not-a-date',
      2: '2026-12-18T08:25:00.000Z',
      3: null,
      4: null,
    })
  })

  it('processes shuffled input by match order and id', () => {
    const plan = planScheduledTimeRecalculation(
      [
        recalculationMatch({ id: 20, stage: 'group', matchOrder: 2 }),
        recalculationMatch({ id: 10, stage: 'group', matchOrder: 1 }),
        recalculationMatch({ id: 5, stage: 'group', matchOrder: 1 }),
      ],
      BASE_RECALCULATION_TIMING,
    )

    expect(plan).toEqual([
      { matchId: 5, scheduledAt: '2026-12-18T08:00:00.000Z' },
      { matchId: 10, scheduledAt: '2026-12-18T08:25:00.000Z' },
      { matchId: 20, scheduledAt: '2026-12-18T08:50:00.000Z' },
    ])
  })
})

describe('estimateSequentialScheduledTimes', () => {
  it('uses the duration of each match plus the break between matches', () => {
    expect(
      estimateSequentialScheduledTimes({
        startAt: '2026-12-18T10:00:00.000Z',
        durationsMinutes: [20, 30, 15, 40],
        breakMinutes: 5,
      }),
    ).toEqual([
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:25:00.000Z',
      '2026-12-18T11:00:00.000Z',
      '2026-12-18T11:20:00.000Z',
    ])
  })

  it('adds durations in UTC so DST changes do not shift the sequence', () => {
    expect(
      estimateSequentialScheduledTimes({
        startAt: '2026-03-29T00:30:00.000Z',
        durationsMinutes: [60, 60],
        breakMinutes: 0,
      }),
    ).toEqual(['2026-03-29T00:30:00.000Z', '2026-03-29T01:30:00.000Z'])
  })

  it('returns all nulls when the start is unknown', () => {
    expect(
      estimateSequentialScheduledTimes({
        startAt: null,
        durationsMinutes: [20, 30, null],
        breakMinutes: 5,
      }),
    ).toEqual([null, null, null])
  })

  it('returns an empty list when there are no matches', () => {
    expect(
      estimateSequentialScheduledTimes({
        startAt: '2026-12-18T10:00:00.000Z',
        durationsMinutes: [],
        breakMinutes: 5,
      }),
    ).toEqual([])
  })

  it('nulls a match and every later match after the first null duration', () => {
    expect(
      estimateSequentialScheduledTimes({
        startAt: '2026-12-18T10:00:00.000Z',
        durationsMinutes: [20, null, 30],
        breakMinutes: 5,
      }),
    ).toEqual(['2026-12-18T10:00:00.000Z', null, null])
  })

  it('throws for an invalid start instant', () => {
    expect(() =>
      estimateSequentialScheduledTimes({
        startAt: 'not-a-date',
        durationsMinutes: [20],
        breakMinutes: 0,
      }),
    ).toThrow(/start/i)
  })

  it('throws for a negative duration', () => {
    expect(() =>
      estimateSequentialScheduledTimes({
        startAt: '2026-12-18T10:00:00.000Z',
        durationsMinutes: [20, -1],
        breakMinutes: 0,
      }),
    ).toThrow(/duration/i)
  })

  it('throws for a negative break', () => {
    expect(() =>
      estimateSequentialScheduledTimes({
        startAt: '2026-12-18T10:00:00.000Z',
        durationsMinutes: [20],
        breakMinutes: -1,
      }),
    ).toThrow(/break/i)
  })
})
