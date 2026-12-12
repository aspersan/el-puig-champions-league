import { z } from 'zod'

export const teamImportBodySchema = z.strictObject({
  csv: z.string(),
  firstWordOnly: z.boolean(),
})
