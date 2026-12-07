import { z } from 'zod'

export const tiebreakDecisionSchema = z.strictObject({
  teamId: z
    .number()
    .int({ message: 'Expected a positive integer ID' })
    .min(1, { message: 'Expected a positive integer ID' }),
})

export type TiebreakDecisionInput = z.infer<typeof tiebreakDecisionSchema>
