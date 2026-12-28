import { z } from 'zod'
import { TIEBREAKER_CRITERIA } from '../services/standings'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const MAX_URL_LENGTH = 500

function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false
  }

  const date = new Date(`${value}T00:00:00.000Z`)

  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)

    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function nullableText(maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value))
}

const dateSchema = z
  .string()
  .refine(isRealDate, { message: 'Expected a real date in YYYY-MM-DD format' })
  .nullable()
  .optional()

const timeSchema = z
  .string()
  .regex(TIME_PATTERN, { message: 'Expected a time in HH:MM format' })
  .nullable()
  .optional()

const articleUrlSchema = z
  .string()
  .trim()
  .max(MAX_URL_LENGTH)
  .nullable()
  .optional()
  .refine(
    (value) => value === null || value === undefined || value === '' || isHttpUrl(value),
    { message: 'Expected an http or https URL' },
  )
  .transform((value) => (value === '' ? null : value))

const nameSchema = z.string().trim().min(1).max(100)

const statusSchema = z.enum(['draft', 'in_progress', 'finished'])
const completenessSchema = z.enum(['complete', 'partial', 'basic'])
const knockoutStartSchema = z.enum(['quarterfinal', 'semifinal'])
const pointsSchema = z.number().int().min(0).max(20)
const durationSchema = z.number().int().min(1).max(240)
const qualifiersPerGroupSchema = z.number().int().min(1).max(16)
const breakBetweenMinSchema = z.number().int().min(0).max(120)

/**
 * Lenient shape used to read stored tiebreakers, so legacy rows that predate
 * the manual-last rule still load through toTournamentDto.
 */
export const tiebreakerListSchema = z
  .array(z.enum(TIEBREAKER_CRITERIA))
  .min(1)
  .refine((values) => new Set(values).size === values.length, {
    message: 'Tiebreaker criteria must not be repeated',
  })

/**
 * Input shape for create/update: a manual tie-break can only be requested when
 * 'manual' is the last criterion, matching what chooseTieWinner accepts.
 */
export const tournamentTiebreakerInputSchema = tiebreakerListSchema.refine(
  (values) => values[values.length - 1] === 'manual',
  { message: "The 'manual' criterion must be the last tiebreaker" },
)

export const tournamentCreateSchema = z.strictObject({
  name: nameSchema,
  editionLabel: nullableText(100).default(null),
  year: z.number().int().min(1900).max(2200).nullable().optional().default(null),
  date: dateSchema.default(null),
  startTime: timeSchema.default(null),
  location: nullableText(100).default(null),
  notes: nullableText(2000).default(null),
  articleUrl: articleUrlSchema.default(null),
  status: statusSchema.default('draft'),
  completeness: completenessSchema.default('complete'),
  championName: nullableText(100).default(null),
  runnerUpName: nullableText(100).default(null),
  pointsWin: pointsSchema.default(3),
  pointsDraw: pointsSchema.default(1),
  pointsLoss: pointsSchema.default(0),
  tiebreakers: tournamentTiebreakerInputSchema.default(() => [
    ...TIEBREAKER_CRITERIA,
  ]),
  qualifiersPerGroup: qualifiersPerGroupSchema.default(1),
  thirdPlaceMatch: z.boolean().default(false),
  knockoutStart: knockoutStartSchema.default('semifinal'),
  durationGroupMin: durationSchema.nullable().optional().default(null),
  durationQuarterfinalMin: durationSchema.nullable().optional().default(null),
  durationSemifinalMin: durationSchema.nullable().optional().default(null),
  durationThirdPlaceMin: durationSchema.nullable().optional().default(null),
  durationFinalMin: durationSchema.nullable().optional().default(null),
  breakBetweenMin: breakBetweenMinSchema.default(0),
})

export const tournamentUpdateSchema = z
  .strictObject({
    name: nameSchema.optional(),
    editionLabel: nullableText(100),
    year: z.number().int().min(1900).max(2200).nullable().optional(),
    date: dateSchema,
    startTime: timeSchema,
    location: nullableText(100),
    notes: nullableText(2000),
    articleUrl: articleUrlSchema,
    status: statusSchema.optional(),
    completeness: completenessSchema.optional(),
    championName: nullableText(100),
    runnerUpName: nullableText(100),
    pointsWin: pointsSchema.optional(),
    pointsDraw: pointsSchema.optional(),
    pointsLoss: pointsSchema.optional(),
    tiebreakers: tournamentTiebreakerInputSchema.optional(),
    qualifiersPerGroup: qualifiersPerGroupSchema.optional(),
    thirdPlaceMatch: z.boolean().optional(),
    knockoutStart: knockoutStartSchema.optional(),
    durationGroupMin: durationSchema.nullable().optional(),
    durationQuarterfinalMin: durationSchema.nullable().optional(),
    durationSemifinalMin: durationSchema.nullable().optional(),
    durationThirdPlaceMin: durationSchema.nullable().optional(),
    durationFinalMin: durationSchema.nullable().optional(),
    breakBetweenMin: breakBetweenMinSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field must be provided',
  })

export const tournamentDeleteSchema = z.strictObject({
  confirmName: z.string(),
})

export const tournamentActiveSchema = z.strictObject({
  tournamentId: z.int('Selecciona un torneo válido.').positive('Selecciona un torneo válido.').nullable(),
})

export const tournamentDuplicateSchema = z.strictObject({
  name: nameSchema,
  date: dateSchema.default(null),
})

export type TournamentCreateInput = z.infer<typeof tournamentCreateSchema>
export type TournamentUpdateInput = z.infer<typeof tournamentUpdateSchema>
export type TournamentDeleteInput = z.infer<typeof tournamentDeleteSchema>
export type TournamentDuplicateInput = z.infer<typeof tournamentDuplicateSchema>
