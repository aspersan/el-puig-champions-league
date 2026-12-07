import { z } from 'zod'

export const matchCounterAdjustmentSchema = z.strictObject({
  counter: z.enum(['goals', 'fouls']),
  side: z.enum(['home', 'away']),
  delta: z.union([z.literal(1), z.literal(-1)]),
})

export type MatchCounterAdjustmentInput = z.infer<
  typeof matchCounterAdjustmentSchema
>
