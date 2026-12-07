import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TOURNAMENT_TIMEZONE,
  estimateScheduledTimes,
  estimateSequentialScheduledTimes,
  type GroupStageTiming,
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
