import { z } from 'zod'

const ID_MESSAGE = 'Expected a positive integer ID'
const LABEL_MESSAGE = 'Expected 1-40 characters'
const SCHEDULED_AT_MESSAGE =
  'Expected a UTC ISO instant with milliseconds (YYYY-MM-DDTHH:mm:ss.sssZ)'
const EMPTY_UPDATE_MESSAGE = 'At least one field must be provided'
const MATCH_IDS_MESSAGE = 'Expected at least one match ID'
const DUPLICATE_MATCH_ID_MESSAGE = 'Match IDs must be unique'
const DELTA_MESSAGE =
  'Expected a non-zero integer between -720 and 720'
const MAX_LABEL_LENGTH = 40

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

const idSchema = z.number().int().min(1, { message: ID_MESSAGE })

const labelSchema = z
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
      .min(1, { message: LABEL_MESSAGE })
      .max(MAX_LABEL_LENGTH, { message: LABEL_MESSAGE })
      .nullable(),
  )

export const matchUpdateSchema = z
  .strictObject({
    scheduledAt: z.iso
      .datetime({ precision: 3, message: SCHEDULED_AT_MESSAGE })
      .nullable()
      .optional(),
    homeTeamId: idSchema.nullable().optional(),
    awayTeamId: idSchema.nullable().optional(),
    homeLabel: labelSchema.optional(),
    awayLabel: labelSchema.optional(),
  })
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    { message: EMPTY_UPDATE_MESSAGE },
  )

export const matchOrderSchema = z
  .strictObject({
    matchIds: z.array(idSchema).min(1, { message: MATCH_IDS_MESSAGE }),
  })
  .superRefine((value, context) => {
    const seenMatchIds = new Set<number>()

    value.matchIds.forEach((matchId, index) => {
      if (seenMatchIds.has(matchId)) {
        context.addIssue({
          code: 'custom',
          path: ['matchIds', index],
          message: DUPLICATE_MATCH_ID_MESSAGE,
        })

        return
      }

      seenMatchIds.add(matchId)
    })
  })

export const matchShiftSchema = z.strictObject({
  fromMatchId: idSchema,
  deltaMinutes: z
    .number()
    .int({ message: DELTA_MESSAGE })
    .min(-720, { message: DELTA_MESSAGE })
    .max(720, { message: DELTA_MESSAGE })
    .refine((value) => value !== 0, { message: DELTA_MESSAGE }),
})

export type MatchUpdateInput = z.infer<typeof matchUpdateSchema>
export type MatchOrderInput = z.infer<typeof matchOrderSchema>
export type MatchShiftInput = z.infer<typeof matchShiftSchema>
