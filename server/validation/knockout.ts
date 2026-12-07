import { z } from 'zod'

const idSchema = z.number().int().min(1)

const pairingSchema = z.strictObject({
  matchId: idSchema,
  homeTeamId: idSchema,
  awayTeamId: idSchema,
})

export const knockoutPairingsSchema = z
  .strictObject({
    mode: z.enum(['classification', 'manual']),
    pairings: z.array(pairingSchema).optional(),
  })
  .superRefine((value, context) => {
    if (value.mode === 'classification') {
      if (value.pairings !== undefined) {
        context.addIssue({
          code: 'custom',
          path: ['pairings'],
          message: 'Pairings are only allowed in manual mode',
        })
      }

      return
    }

    const pairings = value.pairings

    if (pairings === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['pairings'],
        message: 'Pairings are required in manual mode',
      })

      return
    }

    if (pairings.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['pairings'],
        message: 'Expected at least one pairing',
      })

      return
    }

    const matchIndexById = new Map<number, number>()

    pairings.forEach((pairing, index) => {
      if (matchIndexById.has(pairing.matchId)) {
        context.addIssue({
          code: 'custom',
          path: ['pairings', index, 'matchId'],
          message: 'Match IDs must be unique',
        })

        return
      }

      matchIndexById.set(pairing.matchId, index)
    })

    const pairingIndexByTeamId = new Map<number, number>()

    pairings.forEach((pairing, index) => {
      const slots = [
        ['homeTeamId', pairing.homeTeamId],
        ['awayTeamId', pairing.awayTeamId],
      ] as const

      for (const [field, teamId] of slots) {
        const previousIndex = pairingIndexByTeamId.get(teamId)

        if (previousIndex === undefined) {
          pairingIndexByTeamId.set(teamId, index)
          continue
        }

        if (previousIndex !== index) {
          context.addIssue({
            code: 'custom',
            path: ['pairings', index, field],
            message: 'Team IDs must be unique',
          })
        }
      }
    })

    pairings.forEach((pairing, index) => {
      if (pairing.homeTeamId === pairing.awayTeamId) {
        context.addIssue({
          code: 'custom',
          path: ['pairings', index, 'awayTeamId'],
          message: 'Home and away teams must differ',
        })
      }
    })
  })

export type KnockoutPairingsInput = z.infer<typeof knockoutPairingsSchema>
