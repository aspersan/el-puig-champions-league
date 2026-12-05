import { describe, expect, it } from 'vitest'
import { toApiIssues } from '../server/utils/http-errors'
import {
  rosterSchema,
  teamCreateSchema,
  teamCreateWithRosterSchema,
  teamUpdateSchema,
} from '../server/validation/team'
import {
  SHIRT_COLORS,
  normalizeShirtColor,
} from '../server/validation/shirt-colors'

const VALID_EMAIL_254 =
  `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`
const EMAIL_255 = `${VALID_EMAIL_254}x`

const RESERVED_KEYS: Record<string, unknown> = {
  id: 1,
  tournamentId: 1,
  groupId: 1,
  badgePath: 'badges/team.webp',
  tiebreakOverride: 3,
}

function acceptsCreate(overrides: Record<string, unknown> = {}): boolean {
  return teamCreateSchema.safeParse({
    name: 'Equipo',
    ...overrides,
  }).success
}

function acceptsUpdate(overrides: Record<string, unknown> = {}): boolean {
  return teamUpdateSchema.safeParse(overrides).success
}

function issuePathsAndMessages(input: unknown): string[] {
  const result = teamCreateSchema.safeParse(input)

  if (result.success) {
    return []
  }

  return toApiIssues(result.error).map(
    ({ path, message }) => `${path}:${message}`,
  )
}

describe('teamCreateSchema', () => {
  it('trims the name and defaults the optional fields to null', () => {
    const result = teamCreateSchema.parse({ name: '  Equipo  ' })

    expect(result).toEqual({
      name: 'Equipo',
      shirtColor: null,
      cycle: null,
      captainEmail: null,
    })
  })

  it('rejects empty, whitespace-only and too long names', () => {
    expect(acceptsCreate({ name: '' })).toBe(false)
    expect(acceptsCreate({ name: '   ' })).toBe(false)
    expect(acceptsCreate({ name: 'a'.repeat(61) })).toBe(false)
    expect(acceptsCreate({ name: 'a'.repeat(60) })).toBe(true)
    expect(teamCreateSchema.parse({ name: `  ${'a'.repeat(60)}  ` }).name).toBe(
      'a'.repeat(60),
    )
  })

  it('accepts only the 14 allowed shirt colors and normalizes their case', () => {
    for (const { hex } of SHIRT_COLORS) {
      const result = teamCreateSchema.parse({
        name: 'Equipo',
        shirtColor: `  ${hex.toLowerCase()}  `,
      })

      expect(result.shirtColor).toBe(normalizeShirtColor(hex))
      expect(result.shirtColor).toBe(hex)
    }

    for (const shirtColor of ['#123456', '#FFF', 'DC2626', 'Rojo', 'Azul marino']) {
      expect(acceptsCreate({ shirtColor })).toBe(false)
    }
  })

  it('stores null when the shirt color is null, empty or whitespace-only', () => {
    for (const shirtColor of [null, '', '   ']) {
      expect(
        teamCreateSchema.parse({ name: 'Equipo', shirtColor }).shirtColor,
      ).toBeNull()
    }
  })

  it('accepts a cycle of up to 80 characters and converts empty text to null', () => {
    expect(acceptsCreate({ cycle: 'a'.repeat(80) })).toBe(true)
    expect(acceptsCreate({ cycle: 'a'.repeat(81) })).toBe(false)
    expect(teamCreateSchema.parse({ name: 'Equipo', cycle: '  ' }).cycle).toBeNull()
    expect(
      teamCreateSchema.parse({ name: 'Equipo', cycle: '  Ciclo  ' }).cycle,
    ).toBe('Ciclo')
  })

  it('accepts valid emails, rejects invalid ones and limits them to 254 characters', () => {
    expect(acceptsCreate({ captainEmail: 'capitan@example.com' })).toBe(true)
    expect(acceptsCreate({ captainEmail: VALID_EMAIL_254 })).toBe(true)
    expect(acceptsCreate({ captainEmail: EMAIL_255 })).toBe(false)

    for (const captainEmail of [
      'not-an-email',
      'capitan@',
      'a b@example.com',
      '@example.com',
    ]) {
      expect(acceptsCreate({ captainEmail })).toBe(false)
    }
  })

  it('trims the captain email without changing its case and converts empty text to null', () => {
    const result = teamCreateSchema.parse({
      name: 'Equipo',
      captainEmail: '  Capitan@Example.COM  ',
    })

    expect(result.captainEmail).toBe('Capitan@Example.COM')
    expect(
      teamCreateSchema.parse({ name: 'Equipo', captainEmail: '   ' })
        .captainEmail,
    ).toBeNull()
  })

  it('rejects every reserved key', () => {
    for (const [key, value] of Object.entries(RESERVED_KEYS)) {
      expect(acceptsCreate({ [key]: value })).toBe(false)
    }
  })

  it('reports issues with path, code and a message that never includes the received value', () => {
    const result = teamCreateSchema.safeParse({
      name: 'Equipo',
      shirtColor: 'verde lima',
      captainEmail: 'privado@',
    })

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    const issues = toApiIssues(result.error)

    expect(issues).toEqual(
      expect.arrayContaining([
        {
          path: 'shirtColor',
          code: 'custom',
          message: 'Expected one of the 14 allowed shirt colors',
        },
        {
          path: 'captainEmail',
          code: 'custom',
          message: 'Expected a valid email address',
        },
      ]),
    )

    for (const issue of issues) {
      expect(issue.message).not.toContain('verde lima')
      expect(issue.message).not.toContain('privado@')
    }
  })

  it('uses the expected message for a too long name', () => {
    expect(issuePathsAndMessages({ name: 'a'.repeat(61) })).toContain(
      'name:Expected 1-60 characters',
    )
  })

  it('truncates long unknown keys to 64 characters through toApiIssues', () => {
    const longKey = 'k'.repeat(80)
    const result = teamCreateSchema.safeParse({
      name: 'Equipo',
      [longKey]: true,
    })

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    const [issue] = toApiIssues(result.error)

    expect(issue).toEqual({
      path: 'k'.repeat(64),
      code: 'unrecognized_keys',
      message: `Unrecognized key: "${'k'.repeat(64)}"`,
    })
  })
})

describe('teamUpdateSchema', () => {
  it('accepts partial updates and rejects an empty object', () => {
    expect(acceptsUpdate({ name: 'Nuevo nombre' })).toBe(true)
    expect(acceptsUpdate({ shirtColor: '#dc2626' })).toBe(true)
    expect(acceptsUpdate({ cycle: 'Ciclo' })).toBe(true)
    expect(acceptsUpdate({ captainEmail: 'capitan@example.com' })).toBe(true)

    const result = teamUpdateSchema.safeParse({})

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    expect(result.error.issues).toEqual([
      expect.objectContaining({
        path: [],
        code: 'custom',
        message: 'At least one field must be provided',
      }),
    ])
  })

  it('applies the same field rules when a field is present', () => {
    expect(acceptsUpdate({ name: '' })).toBe(false)
    expect(acceptsUpdate({ name: '   ' })).toBe(false)
    expect(acceptsUpdate({ name: 'a'.repeat(61) })).toBe(false)
    expect(acceptsUpdate({ name: null })).toBe(false)
    expect(acceptsUpdate({ shirtColor: '#123456' })).toBe(false)
    expect(acceptsUpdate({ cycle: 'a'.repeat(81) })).toBe(false)
    expect(acceptsUpdate({ captainEmail: 'not-an-email' })).toBe(false)
    expect(acceptsUpdate({ captainEmail: EMAIL_255 })).toBe(false)
  })

  it('allows clearing the nullable fields with null or an empty string', () => {
    const result = teamUpdateSchema.parse({
      shirtColor: null,
      cycle: '',
      captainEmail: '   ',
    })

    expect(result.shirtColor).toBeNull()
    expect(result.cycle).toBeNull()
    expect(result.captainEmail).toBeNull()
  })

  it('normalizes the shirt color in updates', () => {
    expect(
      teamUpdateSchema.parse({ shirtColor: ' #dc2626 ' }).shirtColor,
    ).toBe('#DC2626')
  })

  it('rejects every reserved key', () => {
    for (const [key, value] of Object.entries(RESERVED_KEYS)) {
      expect(acceptsUpdate({ name: 'Equipo', [key]: value })).toBe(false)
    }
  })
})

describe('rosterSchema', () => {
  it('trims and collapses whitespace in the captain and player names', () => {
    const result = rosterSchema.parse({
      captain: '  Juan   Pérez  ',
      players: [' Ana\tMaría   López ', '  Pedro  '],
    })

    expect(result).toEqual({
      captain: 'Juan Pérez',
      players: ['Ana María López', 'Pedro'],
    })
  })

  it('accepts an empty roster', () => {
    expect(rosterSchema.parse({ captain: null, players: [] })).toEqual({
      captain: null,
      players: [],
    })
  })

  it('converts a blank captain to null', () => {
    for (const captain of ['', '   ', '\t\n']) {
      expect(rosterSchema.parse({ captain, players: [] }).captain).toBeNull()
    }
  })

  it('accepts 12 players including the captain and rejects 13', () => {
    const elevenPlayers = Array.from(
      { length: 11 },
      (_, index) => `Jugador ${index + 1}`,
    )
    const twelvePlayers = [...elevenPlayers, 'Jugador 12']

    expect(
      rosterSchema.safeParse({ captain: 'Capitán', players: elevenPlayers })
        .success,
    ).toBe(true)
    expect(
      rosterSchema.safeParse({ captain: 'Capitán', players: twelvePlayers })
        .success,
    ).toBe(false)
  })

  it('accepts 12 players without a captain and rejects 13', () => {
    const twelvePlayers = Array.from(
      { length: 12 },
      (_, index) => `Jugador ${index + 1}`,
    )

    expect(
      rosterSchema.safeParse({ captain: null, players: twelvePlayers }).success,
    ).toBe(true)

    const result = rosterSchema.safeParse({
      captain: null,
      players: [...twelvePlayers, 'Jugador 13'],
    })

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    expect(result.error.issues).toEqual([
      expect.objectContaining({
        path: ['players'],
        code: 'custom',
        message: 'A team can have at most 12 players including the captain',
      }),
    ])
  })

  it('reports the captain repeated in the player list at players.0', () => {
    const result = rosterSchema.safeParse({
      captain: 'Juan',
      players: ['  juan  ', 'Pedro'],
    })

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    expect(result.error.issues).toEqual([
      expect.objectContaining({
        path: ['players', 0],
        code: 'custom',
        message:
          'Player names must be unique (ignoring case and spaces)',
      }),
    ])
  })

  it('detects duplicates ignoring case and repeated spaces', () => {
    const result = rosterSchema.safeParse({
      captain: null,
      players: ['Juan Pérez', 'juan  pérez'],
    })

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    expect(result.error.issues).toEqual([
      expect.objectContaining({
        path: ['players', 1],
        code: 'custom',
        message:
          'Player names must be unique (ignoring case and spaces)',
      }),
    ])
  })

  it('does not treat compact names or accents as duplicates', () => {
    const result = rosterSchema.safeParse({
      captain: null,
      players: ['JuanPerez', 'Juan Perez', 'Jose', 'José'],
    })

    expect(result.success).toBe(true)
  })

  it('rejects empty and too long names at their paths', () => {
    const emptyResult = rosterSchema.safeParse({
      captain: null,
      players: ['', 'Pedro'],
    })

    expect(emptyResult.success).toBe(false)

    if (emptyResult.success) {
      throw new Error('Expected validation to fail')
    }

    expect(emptyResult.error.issues).toEqual([
      expect.objectContaining({
        path: ['players', 0],
        code: 'too_small',
        message: 'Expected 1-60 characters',
      }),
    ])

    const longResult = rosterSchema.safeParse({
      captain: 'a'.repeat(61),
      players: [],
    })

    expect(longResult.success).toBe(false)

    if (longResult.success) {
      throw new Error('Expected validation to fail')
    }

    expect(longResult.error.issues).toEqual([
      expect.objectContaining({
        path: ['captain'],
        code: 'too_big',
        message: 'Expected 1-60 characters',
      }),
    ])

    const longPlayerResult = rosterSchema.safeParse({
      captain: null,
      players: ['a'.repeat(61)],
    })

    expect(longPlayerResult.success).toBe(false)

    if (longPlayerResult.success) {
      throw new Error('Expected validation to fail')
    }

    expect(longPlayerResult.error.issues).toEqual([
      expect.objectContaining({
        path: ['players', 0],
        code: 'too_big',
        message: 'Expected 1-60 characters',
      }),
    ])
  })

  it('rejects extra keys', () => {
    expect(
      rosterSchema.safeParse({ captain: null, players: [], extra: true })
        .success,
    ).toBe(false)
  })
})

describe('teamCreateWithRosterSchema', () => {
  it('accepts a team without a roster and applies the create defaults', () => {
    expect(
      teamCreateWithRosterSchema.parse({ name: '  Equipo  ' }),
    ).toEqual({
      name: 'Equipo',
      shirtColor: null,
      cycle: null,
      captainEmail: null,
    })
  })

  it('accepts a valid roster and normalizes its names', () => {
    const result = teamCreateWithRosterSchema.parse({
      name: 'Equipo',
      roster: {
        captain: '  Juan   Pérez  ',
        players: [' Ana\tMaría   López ', '  Pedro  '],
      },
    })

    expect(result.roster).toEqual({
      captain: 'Juan Pérez',
      players: ['Ana María López', 'Pedro'],
    })
  })

  it('rejects unknown keys at the root', () => {
    for (const [key, value] of Object.entries(RESERVED_KEYS)) {
      expect(
        teamCreateWithRosterSchema.safeParse({ name: 'Equipo', [key]: value })
          .success,
      ).toBe(false)
    }

    expect(
      teamCreateWithRosterSchema.safeParse({ name: 'Equipo', extra: true })
        .success,
    ).toBe(false)
  })

  it('rejects unknown keys inside the roster', () => {
    const result = teamCreateWithRosterSchema.safeParse({
      name: 'Equipo',
      roster: { captain: null, players: [], extra: true },
    })

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    expect(toApiIssues(result.error)).toEqual([
      expect.objectContaining({
        path: 'roster.extra',
        code: 'unrecognized_keys',
      }),
    ])
  })

  it('rejects 13 players including the captain', () => {
    const players = Array.from(
      { length: 12 },
      (_, index) => `Jugador ${index + 1}`,
    )

    expect(
      teamCreateWithRosterSchema.safeParse({
        name: 'Equipo',
        roster: { captain: 'Capitán', players },
      }).success,
    ).toBe(false)
  })

  it('rejects a null roster', () => {
    const result = teamCreateWithRosterSchema.safeParse({
      name: 'Equipo',
      roster: null,
    })

    expect(result.success).toBe(false)

    if (result.success) {
      throw new Error('Expected validation to fail')
    }

    expect(toApiIssues(result.error)).toEqual([
      expect.objectContaining({
        path: 'roster',
        code: 'invalid_type',
      }),
    ])
  })
})
