import { z } from 'zod'
import { normalizeShirtColor, type ShirtColor } from './shirt-colors'

const NAME_MESSAGE = 'Expected 1-60 characters'
const SHIRT_COLOR_MESSAGE = 'Expected one of the 14 allowed shirt colors'
const EMAIL_MESSAGE = 'Expected a valid email address'
const ROSTER_LIMIT_MESSAGE =
  'A team can have at most 12 players including the captain'
const DUPLICATE_PLAYER_MESSAGE =
  'Player names must be unique (ignoring case and spaces)'
const EMPTY_UPDATE_MESSAGE = 'At least one field must be provided'
const MAX_ROSTER_SIZE = 12
const MAX_NAME_LENGTH = 60
const MAX_CYCLE_LENGTH = 80
const MAX_EMAIL_LENGTH = 254

const teamNameSchema = z
  .string()
  .trim()
  .min(1, { message: NAME_MESSAGE })
  .max(MAX_NAME_LENGTH, { message: NAME_MESSAGE })

const shirtColorSchema = z
  .string()
  .nullable()
  .optional()
  .superRefine((value, context) => {
    if (value === null || value === undefined || value.trim() === '') {
      return
    }

    if (normalizeShirtColor(value) === null) {
      context.addIssue({
        code: 'custom',
        message: SHIRT_COLOR_MESSAGE,
      })
    }
  })
  .transform((value): ShirtColor | null | undefined => {
    if (value === undefined) {
      return undefined
    }

    if (value === null || value.trim() === '') {
      return null
    }

    return normalizeShirtColor(value)
  })

const cycleSchema = z
  .string()
  .trim()
  .max(MAX_CYCLE_LENGTH)
  .nullable()
  .optional()
  .transform((value) => (value === '' ? null : value))

const emailAddressSchema = z.email()

const captainEmailSchema = z
  .string()
  .trim()
  .max(MAX_EMAIL_LENGTH)
  .nullable()
  .optional()
  .refine(
    (value) =>
      value === null ||
      value === undefined ||
      value === '' ||
      emailAddressSchema.safeParse(value).success,
    { message: EMAIL_MESSAGE },
  )
  .transform((value) => (value === '' ? null : value))

export const teamCreateSchema = z.strictObject({
  name: teamNameSchema,
  shirtColor: shirtColorSchema.default(null),
  cycle: cycleSchema.default(null),
  captainEmail: captainEmailSchema.default(null),
})

export const teamUpdateSchema = z
  .strictObject({
    name: teamNameSchema.optional(),
    shirtColor: shirtColorSchema,
    cycle: cycleSchema,
    captainEmail: captainEmailSchema,
  })
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    { message: EMPTY_UPDATE_MESSAGE },
  )

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

const captainNameSchema = z
  .string()
  .nullable()
  .transform((value) => {
    if (value === null) {
      return null
    }

    const collapsed = collapseWhitespace(value)

    return collapsed === '' ? null : collapsed
  })
  .pipe(
    z
      .string()
      .min(1, { message: NAME_MESSAGE })
      .max(MAX_NAME_LENGTH, { message: NAME_MESSAGE })
      .nullable(),
  )

const playerNameSchema = z
  .string()
  .transform(collapseWhitespace)
  .pipe(
    z
      .string()
      .min(1, { message: NAME_MESSAGE })
      .max(MAX_NAME_LENGTH, { message: NAME_MESSAGE }),
  )

function duplicateNameKey(name: string): string {
  return collapseWhitespace(name).toLowerCase()
}

export const rosterSchema = z
  .strictObject({
    captain: captainNameSchema,
    players: z.array(playerNameSchema),
  })
  .superRefine((roster, context) => {
    const totalPlayers =
      roster.players.length + (roster.captain === null ? 0 : 1)

    if (totalPlayers > MAX_ROSTER_SIZE) {
      context.addIssue({
        code: 'custom',
        path: ['players'],
        message: ROSTER_LIMIT_MESSAGE,
      })
    }

    const seenNames = new Set<string>()

    if (roster.captain !== null) {
      seenNames.add(duplicateNameKey(roster.captain))
    }

    roster.players.forEach((playerName, index) => {
      const key = duplicateNameKey(playerName)

      if (seenNames.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['players', index],
          message: DUPLICATE_PLAYER_MESSAGE,
        })

        return
      }

      seenNames.add(key)
    })
  })

export const teamCreateWithRosterSchema = teamCreateSchema.extend({
  roster: rosterSchema.optional(),
})

export type TeamCreateInput = z.infer<typeof teamCreateSchema>
export type TeamCreateWithRosterInput = z.infer<
  typeof teamCreateWithRosterSchema
>
export type TeamUpdateInput = z.infer<typeof teamUpdateSchema>
export type RosterInput = z.infer<typeof rosterSchema>
