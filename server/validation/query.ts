import { z } from 'zod'

const NON_NEGATIVE_INTEGER_PATTERN = /^(0|[1-9]\d*)$/
const SINCE_MESSAGE = 'Expected a non-negative integer revision'
const PROVISIONAL_MESSAGE = 'Expected "true" or "false"'

export const liveStateQuerySchema = z.object({
  since: z
    .string()
    .regex(NON_NEGATIVE_INTEGER_PATTERN, { message: SINCE_MESSAGE })
    .transform((value) => Number(value))
    .refine((value) => Number.isSafeInteger(value), {
      message: SINCE_MESSAGE,
    })
    .optional(),
})

export const standingsQuerySchema = z
  .object({
    provisional: z
      .enum(['true', 'false'], { message: PROVISIONAL_MESSAGE })
      .optional(),
  })
  .transform((value) => ({
    provisional: value.provisional === 'true',
  }))

export type LiveStateQuery = z.infer<typeof liveStateQuerySchema>
export type StandingsQuery = z.infer<typeof standingsQuerySchema>
