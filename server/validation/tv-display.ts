import { z } from 'zod'

export const tvDisplayStateSchema = z.strictObject({
  mode: z.enum(['full', 'split', 'champion']),
  panel: z.enum(['standings', 'upcoming']),
  showNextMatchPopup: z.boolean(),
})

export type TvDisplayMode = z.infer<typeof tvDisplayStateSchema>['mode']
export type TvDisplayPanel = z.infer<typeof tvDisplayStateSchema>['panel']
export type TvDisplayState = z.infer<typeof tvDisplayStateSchema>
