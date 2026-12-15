export const DEFAULT_TOURNAMENT_TIMEZONE = 'Europe/Madrid'

export interface GroupStageTiming {
  date: string | null
  startTime: string | null
  durationMinutes: number | null
  breakMinutes: number
  timezone: string
}

interface DateParts {
  year: number
  month: number
  day: number
}

interface TimeParts {
  hour: number
  minute: number
}

interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const HOUR_IN_MILLISECONDS = 60 * 60 * 1000
const MINUTE_IN_MILLISECONDS = 60 * 1000

function parseDate(date: string): DateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)

  if (match === null) {
    throw new Error(`Invalid tournament date: ${date}`)
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`Invalid tournament date: ${date}`)
  }

  return { year, month, day }
}

function parseTime(startTime: string): TimeParts {
  const match = /^(\d{2}):(\d{2})$/.exec(startTime)

  if (match === null) {
    throw new Error(`Invalid tournament start time: ${startTime}`)
  }

  const hour = Number(match[1])
  const minute = Number(match[2])

  if (hour > 23 || minute > 59) {
    throw new Error(`Invalid tournament start time: ${startTime}`)
  }

  return { hour, minute }
}

function createFormatter(timezone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
  } catch {
    throw new Error(`Invalid timezone: ${timezone}`)
  }
}

function partValue(
  parts: readonly Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number {
  const part = parts.find((candidate) => candidate.type === type)

  if (part === undefined) {
    throw new Error(`Failed to read the ${type} of a zoned date`)
  }

  const value = Number(part.value)

  if (!Number.isFinite(value)) {
    throw new Error(`Failed to read the ${type} of a zoned date`)
  }

  return value
}

function wallClockAt(
  formatter: Intl.DateTimeFormat,
  instant: number,
): WallClock {
  const parts = formatter.formatToParts(new Date(instant))

  return {
    year: partValue(parts, 'year'),
    month: partValue(parts, 'month'),
    day: partValue(parts, 'day'),
    hour: partValue(parts, 'hour'),
    minute: partValue(parts, 'minute'),
    second: partValue(parts, 'second'),
  }
}

function wallClockAsUtc(clock: WallClock): number {
  return Date.UTC(
    clock.year,
    clock.month - 1,
    clock.day,
    clock.hour,
    clock.minute,
    clock.second,
  )
}

function offsetAt(formatter: Intl.DateTimeFormat, instant: number): number {
  return wallClockAsUtc(wallClockAt(formatter, instant)) - instant
}

export function estimateScheduledTimes(
  matchCount: number,
  timing: GroupStageTiming,
): (string | null)[] {
  if (matchCount === 0) {
    return []
  }

  if (
    timing.date === null ||
    timing.startTime === null ||
    timing.durationMinutes === null
  ) {
    return Array.from({ length: matchCount }, () => null)
  }

  const date = parseDate(timing.date)
  const time = parseTime(timing.startTime)
  const wallAsUtc = Date.UTC(
    date.year,
    date.month - 1,
    date.day,
    time.hour,
    time.minute,
  )
  const formatter = createFormatter(timing.timezone)
  const offsets = new Set<number>()

  for (const delta of [-48, 0, 48]) {
    offsets.add(offsetAt(formatter, wallAsUtc + delta * HOUR_IN_MILLISECONDS))
  }

  const candidates = [...offsets].map((offset) => wallAsUtc - offset)
  const validCandidates = candidates.filter(
    (candidate) =>
      wallClockAsUtc(wallClockAt(formatter, candidate)) === wallAsUtc,
  )
  let startInstant: number

  if (validCandidates.length === 1) {
    const onlyCandidate = validCandidates[0]

    if (onlyCandidate === undefined) {
      throw new Error('Failed to resolve the tournament start time')
    }

    startInstant = onlyCandidate
  } else if (validCandidates.length > 1) {
    startInstant = Math.min(...validCandidates)
  } else {
    const [firstCandidate] = candidates

    if (firstCandidate === undefined) {
      throw new Error('Failed to resolve the tournament start time')
    }

    startInstant = Math.max(...candidates)
  }

  const interval =
    (timing.durationMinutes + timing.breakMinutes) * MINUTE_IN_MILLISECONDS

  return Array.from({ length: matchCount }, (_, index) =>
    new Date(startInstant + index * interval).toISOString(),
  )
}

export type RecalculationStage =
  | 'group'
  | 'quarterfinal'
  | 'semifinal'
  | 'third_place'
  | 'final'

export interface RecalculationMatch {
  id: number
  stage: RecalculationStage
  status: 'scheduled' | 'live' | 'finished'
  matchOrder: number
  scheduledAt: string | null
}

export interface RecalculationTiming extends GroupStageTiming {
  durationQuarterfinalMin: number | null
  durationSemifinalMin: number | null
  durationThirdPlaceMin: number | null
  durationFinalMin: number | null
}

export interface RecalculatedScheduledTime {
  matchId: number
  scheduledAt: string | null
}

function recalculationDurationForStage(
  stage: RecalculationStage,
  timing: RecalculationTiming,
): number | null {
  switch (stage) {
    case 'quarterfinal':
      return timing.durationQuarterfinalMin
    case 'semifinal':
      return timing.durationSemifinalMin
    case 'third_place':
      return timing.durationThirdPlaceMin
    case 'final':
      return timing.durationFinalMin
    case 'group':
      return timing.durationMinutes
  }
}

function compareRecalculationMatches(
  first: RecalculationMatch,
  second: RecalculationMatch,
): number {
  if (first.matchOrder !== second.matchOrder) {
    return first.matchOrder - second.matchOrder
  }

  return first.id - second.id
}

export function planScheduledTimeRecalculation(
  matches: readonly RecalculationMatch[],
  timing: RecalculationTiming,
): RecalculatedScheduledTime[] {
  const sortedMatches = [...matches].sort(compareRecalculationMatches)
  const groupMatches = sortedMatches.filter(
    (match) => match.stage === 'group',
  )
  const knockoutMatches = sortedMatches.filter(
    (match) => match.stage !== 'group',
  )
  const groupTimes = estimateScheduledTimes(groupMatches.length, {
    date: timing.date,
    startTime: timing.startTime,
    durationMinutes: timing.durationMinutes,
    breakMinutes: timing.breakMinutes,
    timezone: timing.timezone,
  })
  let latestGroupInstant: number | null = null
  let invalidPreservedGroupTime = false

  groupMatches.forEach((match, index) => {
    if (match.status === 'scheduled') {
      const computed = groupTimes[index] ?? null

      if (computed === null) {
        return
      }

      const instant = Date.parse(computed)

      if (latestGroupInstant === null || instant > latestGroupInstant) {
        latestGroupInstant = instant
      }

      return
    }

    if (match.scheduledAt === null) {
      return
    }

    const instant = Date.parse(match.scheduledAt)

    if (Number.isNaN(instant)) {
      invalidPreservedGroupTime = true
      return
    }

    if (latestGroupInstant === null || instant > latestGroupInstant) {
      latestGroupInstant = instant
    }
  })

  let startAt: string | null = null

  if (
    !invalidPreservedGroupTime &&
    latestGroupInstant !== null &&
    timing.durationMinutes !== null
  ) {
    startAt = new Date(
      latestGroupInstant +
        (timing.durationMinutes + timing.breakMinutes) * MINUTE_IN_MILLISECONDS,
    ).toISOString()
  }

  const knockoutTimes = estimateSequentialScheduledTimes({
    startAt,
    durationsMinutes: knockoutMatches.map((match) =>
      recalculationDurationForStage(match.stage, timing),
    ),
    breakMinutes: timing.breakMinutes,
  })

  let groupIndex = 0
  let knockoutIndex = 0

  return sortedMatches.map((match) => {
    if (match.stage === 'group') {
      const index = groupIndex
      groupIndex += 1

      return {
        matchId: match.id,
        scheduledAt:
          match.status === 'scheduled'
            ? (groupTimes[index] ?? null)
            : match.scheduledAt,
      }
    }

    const index = knockoutIndex
    knockoutIndex += 1

    return {
      matchId: match.id,
      scheduledAt:
        match.status === 'scheduled'
          ? (knockoutTimes[index] ?? null)
          : match.scheduledAt,
    }
  })
}

export interface SequentialScheduleInput {
  startAt: string | null
  durationsMinutes: readonly (number | null)[]
  breakMinutes: number
}

export function estimateSequentialScheduledTimes(
  input: SequentialScheduleInput,
): (string | null)[] {
  const { startAt, durationsMinutes, breakMinutes } = input

  if (durationsMinutes.length === 0) {
    return []
  }

  if (!Number.isFinite(breakMinutes) || breakMinutes < 0) {
    throw new Error(`Invalid break between matches: ${breakMinutes}`)
  }

  for (const duration of durationsMinutes) {
    if (duration !== null && (!Number.isFinite(duration) || duration < 0)) {
      throw new Error(`Invalid match duration: ${duration}`)
    }
  }

  if (startAt === null) {
    return durationsMinutes.map(() => null)
  }

  const startInstant = Date.parse(startAt)

  if (Number.isNaN(startInstant)) {
    throw new Error(`Invalid start instant: ${startAt}`)
  }

  let cursor: number | null = startInstant

  return durationsMinutes.map((duration) => {
    if (cursor === null || duration === null) {
      cursor = null
      return null
    }

    const value = new Date(cursor).toISOString()
    cursor += (duration + breakMinutes) * MINUTE_IN_MILLISECONDS

    return value
  })
}
